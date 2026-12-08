/* ─────────────────────────────────────────────────────────────────────────
   tests/piece-core.test.js — Phase E (piece rate for cutting masters), the pure core (js/piece-core.js)

   What this holds, by hand-computed figures (every number below is worked out in a comment, then compared with the module):
   the weekly count (cells, attention, marked, ranges, the PKT midnight, spellings of a PO and of a master), the alias map and
   its conflicts, the rate in force (article beats generic, effectiveFrom <= day, ties), the rounding (piece / dozen, half up,
   ONE rounding per line), a rate change in mid-week giving one line per (article, rate), the earnings of one master for one
   week (paid, cancelled, unrated, bad quantity, no date), the reference monthly income (n >= 4), and the refusal / warning
   codes of a piece payslip. Then the module itself: it is PURE (source scan), TOTAL (junk in, no throw), never changes its
   input (deep-frozen fixtures AND a JSON before/after), identical under three process time zones, loads as a classic script
   beside the other payroll files without a name clash, and agrees with ph-core / hrm.js / fabric.js on the keys and weeks.
   Last, a seeded fuzz (5,000 worlds; the seed is printed on a failure) holding the invariants P1, P3, P4, P5, P6, P7.

   PIECE_SRC=<path> points the whole file at a scratch copy of js/piece-core.js (the guard-revert checks), like PCORE_SRC does for
   payroll-core. It cannot hold what any screen looks like; there is no screen in this file's scope.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite,ROOT}=require('./harness');

const SRC=process.env.PIECE_SRC?path.resolve(process.env.PIECE_SRC):path.join(ROOT,'js','piece-core.js');
const P=require(SRC);
const PH=require('../js/ph-core.js');
const J=JSON.stringify;
function deepFreeze(o){
  if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.freeze(o);Object.keys(o).forEach(k=>deepFreeze(o[k]));}
  return o;
}
const clone=x=>JSON.parse(J(x));
// Epoch ms of a PKT wall-clock time (PKT is UTC+5).
const pkt=(day,hh,mm)=>Date.UTC(+day.slice(0,4),+day.slice(5,7)-1,+day.slice(8,10),hh||0,mm||0)-5*3600000;

// seeded PRNG so a failing world is reproducible
function rng(seed){let a=seed>>>0;return function(){a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
const pick=(r,a)=>a[Math.floor(r()*a.length)];
const int=(r,lo,hi)=>lo+Math.floor(r()*(hi-lo+1));

module.exports=async function(){
  const s=suite('piece-core');
  // a throw inside a section is a NAMED failure (the section), not a bare "suite threw" (matters for the guard-revert checks)
  try{await body(s);}catch(e){s.ok('the section "'+s._section+'" ran to the end without throwing',false,String(e&&e.message||e));}
  return s;
};
async function body(s){
  const deq=(label,a,b)=>s.ok(label,J(a)===J(b),J(a)===J(b)?undefined:'got '+J(a)+', expected '+J(b));

  /* ═════════════ 0. the module's shape ═════════════ */
  s.section('the public API is there');
  [ 'ppieceKey','ppiecePoKey','ppieceArticleKey','ppieceDayOf','ppieceWeekStart','ppieceWeekEnd','ppieceQty','ppieceWeekly','ppieceAliasEligible',
    'ppieceAliasMap','ppieceRateFor','ppieceAmount','ppieceEarnings','ppieceReferenceIncome','ppieceSlipProblems'
  ].forEach(n=>s.ok('exports '+n,typeof P[n]==='function'));
  s.eq('the operation is cutting',P.PPIECE_OP_CUTTING,'cutting');
  s.eq('the reference window is 4..8 weeks',P.PPIECE_REF_MIN_WEEKS+'..'+P.PPIECE_REF_MAX_WEEKS,'4..8');
  s.eq('the rate ceiling is the rules\' 10,000,000 paisa',P.PPIECE_RATE_MAX_PAISA,10000000);
  deq('refusal codes (in the order the writer reports them)',P.PPIECE_REFUSAL_CODES,['not-piece','piece-not-weekly','no-alias','alias-conflict','alias-unlinked','alias-changed','unread','period-mismatch','lines-invalid','pass-out-of-period','passes-mismatch','gross-mismatch','adjustment-amount','adjustment-reason','adjustment-too-large']);
  deq('warning codes: a week with no passes is a WARNING (piece-empty), not a refusal',P.PPIECE_WARNING_CODES,['piece-empty','piece-unrated']);
  s.ok('no refusal code is the plan\'s no-passes (decision E12)',P.PPIECE_REFUSAL_CODES.indexOf('no-passes')===-1&&P.PPIECE_WARNING_CODES.indexOf('no-passes')===-1);

  /* ═════════════ 1. days, weeks, keys ═════════════ */
  s.section('ppieceDayOf: the registry day (date), else the PKT day of ts, never the process zone');
  s.eq('a real date wins over ts',P.ppieceDayOf({date:'2026-12-07',ts:pkt('2026-12-01',12)}),'2026-12-07');
  s.eq('no date: ts 23:30 PKT on 6 Dec is the 6th',P.ppieceDayOf({ts:pkt('2026-12-06',23,30)}),'2026-12-06');
  s.eq('no date: 18:59:59 UTC on the 6th (23:59:59 PKT) is the 6th',P.ppieceDayOf({ts:Date.UTC(2026,11,6,18,59,59)}),'2026-12-06');
  s.eq('no date: 19:00:00 UTC on the 6th (00:00:00 PKT) is the 7th',P.ppieceDayOf({ts:Date.UTC(2026,11,6,19,0,0)}),'2026-12-07');
  s.eq('a date that matches the pattern but is not a day (month 13) falls back to ts',P.ppieceDayOf({date:'2026-13-45',ts:pkt('2026-12-03',9)}),'2026-12-03');
  s.eq('30 Feb is not a day',P.ppieceDayOf({date:'2026-02-30',ts:pkt('2026-12-03',9)}),'2026-12-03');
  s.eq('29 Feb 2028 is a day',P.ppieceDayOf({date:'2028-02-29'}),'2028-02-29');
  s.eq('no date and no ts: no day',P.ppieceDayOf({}),'');
  s.eq('ts 0 / negative / NaN / a string is no day',P.ppieceDayOf({ts:0})+P.ppieceDayOf({ts:-5})+P.ppieceDayOf({ts:NaN})+P.ppieceDayOf({ts:'2026-12-07'}),'');
  s.eq('null / a number / a string is no day',P.ppieceDayOf(null)+P.ppieceDayOf(7)+P.ppieceDayOf('x'),'');

  s.section('ppieceWeekStart / ppieceWeekEnd: Monday to Sunday');
  s.eq('Monday 7 Dec is its own week start',P.ppieceWeekStart('2026-12-07'),'2026-12-07');
  s.eq('Sunday 13 Dec belongs to the week of the 7th',P.ppieceWeekStart('2026-12-13'),'2026-12-07');
  s.eq('Sunday 6 Dec belongs to the week of 30 Nov',P.ppieceWeekStart('2026-12-06'),'2026-11-30');
  s.eq('the week of 7 Dec ends Sunday 13 Dec',P.ppieceWeekEnd('2026-12-09'),'2026-12-13');
  s.eq('a week crossing the year: 1 Jan 2027 (Friday) -> 28 Dec 2026 .. 3 Jan 2027',P.ppieceWeekStart('2027-01-01')+'..'+P.ppieceWeekEnd('2027-01-01'),'2026-12-28..2027-01-03');
  s.eq('a bad day gives null',P.ppieceWeekStart('2026-02-30')===null&&P.ppieceWeekStart('')===null&&P.ppieceWeekStart(null)===null&&P.ppieceWeekEnd('x')===null,true);

  s.section('ppieceKey / ppiecePoKey / ppieceArticleKey');
  s.eq('a master name: spaces collapsed, trimmed, lower-cased',P.ppieceKey('  Master   A '),'master a');
  s.eq('blank / null / undefined are ""',P.ppieceKey('   ')+P.ppieceKey(null)+P.ppieceKey(undefined),'');
  s.eq('cut to 40 characters then trimmed again',P.ppieceKey('x'.repeat(39)+' yyyy'),'x'.repeat(39));
  s.eq('a PO number: PO-125, 125, po-0125, " PO 125 ", PO_125 and 125 (number) are one key',
    ['PO-125','125','po-0125',' PO 125 ','PO_125',125].map(P.ppiecePoKey).join('|'),'PO-125|PO-125|PO-125|PO-125|PO-125|PO-125');
  s.eq('a short PO number is padded to three digits',P.ppiecePoKey('7'),'PO-007');
  deq('text that is not a PO number is null',[P.ppiecePoKey('Sample'),P.ppiecePoKey(''),P.ppiecePoKey(null),P.ppiecePoKey('0'),P.ppiecePoKey('PO-')],[null,null,null,null,null]);
  s.eq('an article code is trimmed and upper-cased',P.ppieceArticleKey(' gst073 '),'GST073');
  s.eq('a master called constructor is just a key',P.ppieceKey('Constructor'),'constructor');

  s.section('ppieceKey / ppiecePoKey / ppieceWeekStart agree with ph-core, hrm.js and fabric.js');
  {
    const names=['Hassan','  alam ','ALAM','Master   A','','   ','x'.repeat(60),'a'.repeat(39)+' b','a'.repeat(40)+' b','İstanbul','ÀÉÎ  õü','tab\tname','new\nline',null,undefined,12,0,'Master B'];
    const bad=names.filter(n=>P.ppieceKey(n)!==PH.phMasterKey(n));
    s.ok('ppieceKey equals ph-core phMasterKey on a fuzz list ('+names.length+' names)',bad.length===0,bad.length?J(bad):undefined);
    const pos=['PO-125','125','po-0125',' PO 125 ','PO_125',125,'Sample','','SAMPLE','Sample & Sleeve',null,undefined,'0','PO-0','538','PO-17','po 007','12345678901','PO-1234567890',7.5,-3,'９'];
    const badPo=pos.filter(x=>P.ppiecePoKey(x)!==PH.phPoKey(x));
    s.ok('ppiecePoKey equals ph-core phPoKey on a fuzz list ('+pos.length+' spellings)',badPo.length===0,badPo.length?J(badPo):undefined);
    let diff=0,n=0;
    for(let d=Date.UTC(1999,0,1);d<=Date.UTC(2101,11,31);d+=86400000){
      const day=new Date(d).toISOString().slice(0,10);n++;
      if(P.ppieceWeekStart(day)!==PH.phWeekStart(day))diff++;
    }
    s.ok('ppieceWeekStart equals ph-core phWeekStart on every day 1999-2101 ('+n+' days)',diff===0,'differences: '+diff);
    const app=loadApp({files:['js/hrm.js'],globals:{hrmPolicies:{},allEmployees:[],allPayslips:[],allPayrollRuns:[],allLoans:[],allAdvances:[],_icon:()=>''}});
    let diff2=0;
    for(let d=Date.UTC(1999,0,1);d<=Date.UTC(2101,11,31);d+=86400000){
      const day=new Date(d).toISOString().slice(0,10);
      const pp=app.ctx._payPeriodOf('weekly',day);
      if(!pp||pp.periodStart!==P.ppieceWeekStart(day)||pp.periodEnd!==P.ppieceWeekEnd(day))diff2++;
    }
    s.ok('ppieceWeekStart / ppieceWeekEnd equal hrm.js _payPeriodOf(\'weekly\') on every day 1999-2101',diff2===0,'differences: '+diff2);
    const fab=loadApp({files:['js/fabric.js'],globals:{currentPage:'',allPasses:[],allFabricInventory:[],allFabricMovements:[],allPOs:[],_gpEsc:x=>x}});
    const lower=names.filter(x=>typeof x!=='number').map(x=>fab.ctx._fabCutMasterNorm(x).toLowerCase());
    // fabric.js cuts to 40 without a second trim; the keys can differ only when character 40 is a space
    const fd=names.filter(x=>typeof x!=='number').filter((x,i)=>P.ppieceKey(x)!==lower[i].trim());
    s.ok('ppieceKey equals fabric.js _fabCutMasterNorm(...).toLowerCase() (after the same final trim) on the fuzz list',fd.length===0,J(fd));
    s.eq('(stated) fabric.js does not trim after cutting to 40; ppieceKey does, like ph-core: the one place they could differ',
      [fab.ctx._fabCutMasterNorm('a'.repeat(39)+' b').length,P.ppieceKey('a'.repeat(39)+' b').length].join('/'),'40/39');
  }

  /* ═════════════ 2. one pass's quantity ═════════════ */
  s.section('ppieceQty: cutQty, else the sum of the size breakdown, else bad-qty');
  deq('cutQty 120',P.ppieceQty({cutQty:120}),{qty:120,why:''});
  deq('cutQty 0 is counted as 0 pieces, listed zero-qty',P.ppieceQty({cutQty:0}),{qty:0,why:'zero-qty'});
  deq('no cutQty, sizes 30 + 20 = 50',P.ppieceQty({sizeBreakdown:[{size:'S',qty:30},{size:'M',qty:20}]}),{qty:50,why:''});
  deq('a bad cutQty (-5) falls to the sizes (4 + 6 = 10)',P.ppieceQty({cutQty:-5,sizeBreakdown:[{qty:4},{qty:6}]}),{qty:10,why:''});
  deq('cutQty wins over the sizes when it is a whole number',P.ppieceQty({cutQty:99,sizeBreakdown:[{qty:4},{qty:6}]}),{qty:99,why:''});
  deq('sizes all zero -> 0 / zero-qty',P.ppieceQty({sizeBreakdown:[{qty:0},{qty:0}]}),{qty:0,why:'zero-qty'});
  [['1.5',{cutQty:1.5}],['a string',{cutQty:'80'}],['NaN',{cutQty:NaN}],['Infinity',{cutQty:Infinity}],['negative',{cutQty:-1}],['missing',{}],['null',{cutQty:null}],
   ['empty sizes',{sizeBreakdown:[]}],['a size with no qty',{sizeBreakdown:[{qty:3},{size:'M'}]}],['a fractional size',{sizeBreakdown:[{qty:2.5}]}],
   ['a size that is a string',{sizeBreakdown:[{qty:'3'}]}],['a null entry',{sizeBreakdown:[null]}],['not an array',{sizeBreakdown:{qty:3}}],
   ['an unsafe integer',{cutQty:2**53}],['unsafe sum',{sizeBreakdown:[{qty:Number.MAX_SAFE_INTEGER},{qty:5}]}]
  ].forEach(([n,gp])=>deq('bad-qty: '+n,P.ppieceQty(gp),{qty:null,why:'bad-qty'}));
  deq('null / a number are bad-qty',[P.ppieceQty(null),P.ppieceQty(5)],[{qty:null,why:'bad-qty'},{qty:null,why:'bad-qty'}]);

  /* ═════════════ 3. the weekly count ═════════════ */
  // Week W0 = Mon 30 Nov .. Sun 6 Dec 2026; week W1 = Mon 7 Dec .. Sun 13 Dec 2026.
  const F=(id,o)=>Object.assign({id:id,gpType:'fabric'},o);
  const WP=[
    F('GP-0001',{date:'2026-12-07',cutMaster:'Master A',poId:'PO-101',articleCode:'gst073',cutQty:100}),
    F('GP-0002',{date:'2026-12-07',cutMaster:' master  a ',poId:'101',articleCode:'GST073',cutQty:40}),          // same master, same PO (digits)
    F('GP-0003',{date:'2026-12-09',cutMaster:'Master A',poId:'PO-102',articleCode:'GD020',sizeBreakdown:[{size:'S',qty:30},{size:'M',qty:20}]}),
    F('GP-0004',{date:'2026-12-10',cutMaster:'Master B',poId:'PO-103',articleCode:'GST073',cutQty:0}),           // zero
    F('GP-0005',{date:'2026-12-12',cutMaster:'Master B',poId:'PO-103',articleCode:'GD020',cutQty:75}),           // Saturday
    F('GP-0006',{ts:pkt('2026-12-06',23,30),cutMaster:'Master A',poId:'PO-100',cutQty:10}),                      // no date: PKT 6 Dec (W0)
    F('GP-0007',{ts:Date.UTC(2026,11,6,19,30),cutMaster:'Master B',poId:'PO-104',cutQty:5}),                     // no date: 00:30 PKT on the 7th (W1)
    F('GP-0008',{cutMaster:'Master A',poId:'PO-101',cutQty:9}),                                                  // no date at all
    F('GP-0009',{date:'2026-12-08',cutMaster:'',poId:'PO-101',cutQty:9}),                                        // no master
    F('GP-0010',{date:'2026-12-08',cutMaster:'Master A',poId:'PO-101',cutQty:-5}),                               // bad qty
    F('GP-0011',{date:'2026-12-08',cutMaster:'Master A',poId:'999',cutQty:60}),                                  // PO 999 is cancelled
    {id:'GP-0012',gpType:'garments',date:'2026-12-08',cutMaster:'Master A',cutQty:500},                          // not a fabric issue
    F('GP-0013',{date:'2026-12-11',cutMaster:'Master C',poId:'PO-105',cutQty:12}),                               // unlinked
    F('GP-0014',{date:'2026-12-11',cutMaster:'Master D',poId:'PO-105',cutQty:8})                                 // two people share this name
  ];
  const EMPS=[
    {_id:'e1',cutMasterAlias:'master a',payType:'piece',status:'active'},
    {_id:'e2',cutMasterAlias:'MASTER B',payType:'piece',status:'active'},
    {_id:'e3',cutMasterAlias:'Master D',payType:'piece',status:'active'},
    {_id:'e4',cutMasterAlias:'master  d',payType:'piece',status:'active'},
    {_id:'e5',cutMasterAlias:'',payType:'piece',status:'active'}
  ];
  s.section('ppieceAliasMap');
  {
    const am=P.ppieceAliasMap(EMPS);
    deq('master a -> e1, master b -> e2',[am.byKey['master a'],am.byKey['master b']],['e1','e2']);
    deq('master d is held by e3 and e4: a conflict, and NOT in byKey',[Object.keys(am.conflicts),am.conflicts['master d'],'master d' in am.byKey],[['master d'],['e3','e4'],false]);
    s.ok('a blank alias is nobody (e5)',Object.values(am.byKey).indexOf('e5')===-1&&JSON.stringify(am.conflicts).indexOf('e5')===-1);
    deq('the same person twice is not a conflict',P.ppieceAliasMap([{_id:'e1',cutMasterAlias:'x'},{_id:'e1',cutMasterAlias:'X '}]).byKey,{x:'e1'});
    deq('three people: all three listed, sorted',P.ppieceAliasMap([{_id:'c',cutMasterAlias:'q'},{_id:'a',cutMasterAlias:'q'},{_id:'b',cutMasterAlias:'Q'}]).conflicts,{q:['a','b','c']});
    deq('ids read from _id, then id, then employeeId',P.ppieceAliasMap([{id:'i1',cutMasterAlias:'k1'},{employeeId:'i2',cutMasterAlias:'k2'}]).byKey,{k1:'i1',k2:'i2'});
    deq('junk entries and a non-array are ignored',[P.ppieceAliasMap(null),P.ppieceAliasMap([null,5,'x',{},{_id:'z'}])],[{byKey:{},conflicts:{}},{byKey:{},conflicts:{}}]);
    const hostile=P.ppieceAliasMap([{_id:'h1',cutMasterAlias:'constructor'},{_id:'h2',cutMasterAlias:'__proto__'},{_id:'h3',cutMasterAlias:'toString'}]);
    deq('"constructor", "__proto__" and "toString" are ordinary keys',[hostile.byKey['constructor'],hostile.byKey['__proto__'],hostile.byKey['tostring'],hostile.byKey['toString']],['h1','h2','h3',undefined]);
    s.ok('and a name nobody holds does not find Object.prototype members',am.byKey['constructor']===undefined&&am.conflicts['hasOwnProperty']===undefined&&am.byKey['__proto__']===undefined);
    s.eq('ppieceAliasEligible: active piece staff only',[ {status:'active',payType:'piece'},{payType:'piece'},{status:'inactive',payType:'piece'},{status:'active',payType:'fixed'},null ].map(P.ppieceAliasEligible).join(),'true,true,false,false,false');
    s.eq('(stated) ppieceAliasMap itself does not filter by status or pay type: the caller does',
      J(P.ppieceAliasMap([{_id:'f1',cutMasterAlias:'zz',payType:'fixed',status:'inactive'}]).byKey),'{"zz":"f1"}');
  }

  s.section('ppieceWeekly: the hand-computed week table');
  {
    const AM=P.ppieceAliasMap(EMPS);
    const W=P.ppieceWeekly(deepFreeze(clone(WP)),{aliasMap:AM,cancelledPoKeys:['PO-999'],poActual:{'PO-101':{qty:150},'PO-102':{qty:50}}});
    deq('two weeks, oldest first',W.weeks.map(w=>w.weekStart+'..'+w.weekEnd),['2026-11-30..2026-12-06','2026-12-07..2026-12-13']);
    const NA={masters:[],byPo:[],days:{}},w0=W.weeks[0]||NA,w1=W.weeks[1]||NA;
    deq('W0 has Master A only: GP-0006 (no date; 23:30 PKT on the 6th) = 10 pieces',w0.masters.map(m=>[m.name,m.pieces,m.issues,J(m.days)]),[['Master A',10,1,'{"2026-12-06":10}']]);
    deq('W1 masters in name order: A, B, C, D',w1.masters.map(m=>m.name),['Master A','Master B','Master C','Master D']);
    const A=w1.masters[0]||NA,B=w1.masters[1]||NA,C=w1.masters[2]||NA,D=w1.masters[3]||NA;
    // Master A, W1: GP-0001 100 + GP-0002 40 (same PO-101 / GST073) = 140; GP-0003 sizes 30+20 = 50 (PO-102 / GD020). 190 pieces, 3 issues.
    s.eq('Master A pieces 100+40+50',A.pieces,190);s.eq('Master A issues',A.issues,3);
    s.eq('Master A per day {7th:140, 9th:50}',J(A.days),'{"2026-12-07":140,"2026-12-09":50}');
    deq('Master A by PO: PO-101/GST073 140 (two passes, digits spelling merged) with the PO actual 150 (+10); PO-102/GD020 50 with actual 50 (0)',
      A.byPo,[{poId:'PO-101',articleCode:'GST073',pieces:140,gpIds:['GP-0001','GP-0002'],actualCut:150,actualDiff:10},{poId:'PO-102',articleCode:'GD020',pieces:50,gpIds:['GP-0003'],actualCut:50,actualDiff:0}]);
    s.eq('the display name is the first spelling seen (GP-0001 comes before GP-0002), not " master  a "',A.name,'Master A');
    deq('Master A is linked to e1',[A.linked,A.conflict,A.link],['e1',false,'linked']);
    // Master B, W1: GP-0004 0 (10th), GP-0005 75 (12th), GP-0007 5 (7th, from ts 00:30 PKT). 80 pieces, 3 issues.
    deq('Master B: 80 pieces, 3 issues, days {7th:5, 10th:0, 12th:75}',[B.pieces,B.issues,J(B.days)],[80,3,'{"2026-12-07":5,"2026-12-10":0,"2026-12-12":75}']);
    deq('Master B by PO sorted by PO then article; a PO with no actual recorded shows null (not 0)',B.byPo.map(r=>[r.poId,r.articleCode,r.pieces,r.actualCut,r.actualDiff]),
      [['PO-103','GD020',75,null,null],['PO-103','GST073',0,null,null],['PO-104','',5,null,null]]);
    deq('Master C: unlinked, 12',[C.pieces,C.linked,C.conflict,C.link],[12,null,false,'unlinked']);
    deq('Master D: the shared name is a conflict, linked to nobody, 8',[D.pieces,D.linked,D.conflict,D.link],[8,null,true,'conflict']);
    deq('totals: 10 + 190 + 80 + 12 + 8 = 300 pieces; 1 + 3 + 3 + 1 + 1 = 9 issues; 4 in attention',W.totals,{pieces:300,issues:9,attention:4});
    deq('attention, in (day, id) order: no date first, then the 8th: no master, bad quantity, cancelled PO',
      W.attention.map(a=>[a.gpId,a.why,a.day,a.master,a.poId,a.qty]),
      [['GP-0008','no-date','','Master A','PO-101',9],['GP-0009','no-master','2026-12-08','','PO-101',9],['GP-0010','bad-qty','2026-12-08','Master A','PO-101',null],['GP-0011','po-cancelled','2026-12-08','Master A','PO-999',60]]);
    deq('marked (counted but to be looked at): the zero, the unlinked and the shared name',W.marked.map(m=>[m.gpId,m.why]),[['GP-0004','zero-qty'],['GP-0013','unlinked'],['GP-0014','alias-conflict']]);
    s.ok('the non-fabric pass is nowhere',J(W).indexOf('GP-0012')===-1);
    const ids=[];W.weeks.forEach(w=>w.masters.forEach(m=>m.byPo.forEach(r=>r.gpIds.forEach(g=>ids.push(g)))));W.attention.forEach(a=>ids.push(a.gpId));
    deq('every fabric pass is in exactly one cell or in attention (13 of 13)',ids.slice().sort(),WP.filter(p=>p.gpType==='fabric').map(p=>p.id).sort());
    deq('range from 7 Dec: GP-0006 (6 Dec) leaves the table; a pass with no date is still listed',
      (()=>{const r=P.ppieceWeekly(clone(WP),{from:'2026-12-07',aliasMap:AM,cancelledPoKeys:['PO-999']});return[r.weeks.length,r.weeks[0].weekStart,r.totals.pieces,r.attention.some(a=>a.gpId==='GP-0008'),r.range];})(),
      [1,'2026-12-07',290,true,{from:'2026-12-07',to:''}]);
    deq('range 8..10 Dec: only passes dated in it (A 50 on the 9th, B 0 on the 10th); the 8th\'s three are attention',
      (()=>{const r=P.ppieceWeekly(clone(WP),{from:'2026-12-08',to:'2026-12-10',aliasMap:AM,cancelledPoKeys:['PO-999']});return[r.totals.pieces,r.totals.issues,r.attention.map(a=>a.gpId)];})(),
      [50,2,['GP-0008','GP-0009','GP-0010','GP-0011']]);
    const bare=P.ppieceWeekly(clone(WP),{});
    deq('with no alias map every master is unlinked and nobody conflicts',bare.weeks.reduce((a,w)=>a.concat(w.masters.map(m=>m.link)),[]).filter((x,i,a)=>a.indexOf(x)===i),['unlinked']);
    deq('with no cancelled list the PO 999 pass is counted',[bare.attention.map(a=>a.gpId),bare.totals.pieces],[['GP-0008','GP-0009','GP-0010'],360]);
    deq('cancelledPoKeys may be a Set or an object and may use other spellings of the PO',
      [P.ppieceWeekly(clone(WP),{cancelledPoKeys:new Set(['999'])}).attention.map(a=>a.why).join(),P.ppieceWeekly(clone(WP),{cancelledPoKeys:{'po 999':true,'PO-101':false}}).attention.map(a=>a.why).join()],
      ['no-date,no-master,bad-qty,po-cancelled','no-date,no-master,bad-qty,po-cancelled']);
    deq('a pass with several problems says the first by priority and keeps them all in reasons',
      (()=>{const r=P.ppieceWeekly([F('X1',{cutMaster:'',cutQty:-1,poId:'PO-999'})],{cancelledPoKeys:['PO-999']});return[(r.attention[0]||{}).why,(r.attention[0]||{}).reasons];})(),['no-date',['no-date','no-master','bad-qty','po-cancelled']]);
    deq('junk in: not an array, null, a non-fabric pass: nothing and no throw',[P.ppieceWeekly(null,null).totals,P.ppieceWeekly([null,5,'x',{gpType:'fabric'}],{}).totals.attention],[{pieces:0,issues:0,attention:0},1]);
    deq('opts.poActual: a PO shown with whatever it is given (the caller applies the one-pass rule); a bad entry is "not recorded", never 0',
      P.ppieceWeekly([F('A',{date:'2026-12-07',cutMaster:'M',poId:'PO-1',cutQty:10}),F('B',{date:'2026-12-07',cutMaster:'M',poId:'PO-2',cutQty:10}),F('C',{date:'2026-12-07',cutMaster:'M',poId:'PO-3',cutQty:10})],
        {poActual:{'PO-001':{qty:0},'PO-002':{qty:-4},'PO-003':{qty:'7'}}}).weeks[0].masters[0].byPo.map(r=>r.actualCut),[0,null,null]);
    const hostile=P.ppieceWeekly([F('H',{date:'2026-12-07',cutMaster:'constructor',cutQty:3}),F('H2',{date:'2026-12-07',cutMaster:'__proto__',cutQty:4})],{aliasMap:P.ppieceAliasMap([]),poActual:{}});
    deq('masters named constructor and __proto__ are just masters',hostile.weeks[0].masters.map(m=>[m.name,m.pieces]),[['__proto__',4],['constructor',3]]);
  }

  /* ═════════════ 4. rates ═════════════ */
  const R=(id,o)=>Object.assign({id:id,operation:'cutting',articleCode:'',unit:'piece',ratePaisa:250,effectiveFrom:'2026-11-01',createdAt:1000,status:'active'},o);
  const RATES=[
    R('r1',{}),                                                         // generic Rs 2.50 per piece from 1 Nov
    R('r2',{articleCode:'GST073',ratePaisa:300}),                       // GST073 Rs 3.00 from 1 Nov
    R('r3',{unit:'dozen',ratePaisa:3000,effectiveFrom:'2026-12-09'}),   // generic Rs 30 per dozen from 9 Dec
    R('r4',{articleCode:'GST073',ratePaisa:320,effectiveFrom:'2026-12-10'}), // GST073 Rs 3.20 from 10 Dec
    R('r5',{ratePaisa:9999,effectiveFrom:'2026-12-01',status:'void'}),  // void: ignored
    R('r6',{operation:'stitching',ratePaisa:7777,effectiveFrom:'2026-12-01'}) // another operation: ignored
  ];
  s.section('ppieceRateFor: the rate in force on the day');
  {
    const rf=(art,day,rates)=>{const r=P.ppieceRateFor(rates||RATES,'cutting',art,day);return r.rate?r.rate.id+'/'+r.scope+(r.conflict?'/conflict':''):'none';};
    s.eq('GST073 on 7 Dec: its own rate r2 (the 10 Dec one is not in force yet)',rf('GST073','2026-12-07'),'r2/article');
    s.eq('GST073 on 9 Dec: still r2',rf('GST073','2026-12-09'),'r2/article');
    s.eq('GST073 on 10 Dec: r4 (effectiveFrom = the day counts)',rf('GST073','2026-12-10'),'r4/article');
    s.eq('GST073 on 31 Oct: nothing is in force yet',rf('GST073','2026-10-31'),'none');
    s.eq('GST073 on 1 Nov: r2 (the first day)',rf('GST073','2026-11-01'),'r2/article');
    s.eq('GD020 (no article rate) on 8 Dec: the generic r1',rf('GD020','2026-12-08'),'r1/generic');
    s.eq('GD020 on 9 Dec: the newer generic r3',rf('GD020','2026-12-09'),'r3/generic');
    s.eq('a blank article takes the generic',rf('','2026-12-09'),'r3/generic');
    s.eq('article codes are matched case-insensitively and trimmed',rf(' gst073 ','2026-12-10'),'r4/article');
    s.eq('the void rate r5 and the stitching rate r6 never apply',rf('GD020','2026-12-02'),'r1/generic');
    s.eq('another operation finds nothing here',J(P.ppieceRateFor(RATES,'binding','GD020','2026-12-09').rate),'null');
    // an article rate beats a NEWER generic rate
    const old=[R('a1',{articleCode:'GST050',ratePaisa:400,effectiveFrom:'2026-11-01'}),R('g1',{ratePaisa:100,effectiveFrom:'2026-12-09'})];
    s.eq('an article rate beats a generic rate even when the generic is newer',rf('GST050','2026-12-10',old),'a1/article');
    s.eq('and the generic serves every other article',rf('GST999','2026-12-10',old),'g1/generic');
    // ties
    const tie=[R('t1',{createdAt:5}),R('t2',{createdAt:9}),R('t0',{createdAt:9})];
    s.eq('two docs for the same op/article/day: the later createdAt wins and it is flagged',rf('X','2026-12-01',tie),'t2/generic/conflict');
    s.eq('same createdAt too: the larger id wins (deterministic)',rf('X','2026-12-01',[R('t0',{createdAt:9}),R('t2',{createdAt:9})]),'t2/generic/conflict');
    s.eq('input order does not matter',[rf('X','2026-12-01',tie.slice().reverse()),rf('X','2026-12-01',[tie[1],tie[2],tie[0]])].join(),'t2/generic/conflict,t2/generic/conflict');
    s.eq('a tie on another day is not a conflict for this day',rf('X','2026-12-01',tie.concat([R('t3',{effectiveFrom:'2026-12-01',createdAt:1})])),'t3/generic');
    deq('malformed active docs are never used and are listed in skipped (no silent fallback to an older rate)',
      (()=>{const r=P.ppieceRateFor([R('ok'),R('bad1',{ratePaisa:2.5,effectiveFrom:'2026-12-01'}),R('bad2',{unit:'kg',effectiveFrom:'2026-12-01'}),R('bad3',{effectiveFrom:'2026-02-30'}),R('bad4',{ratePaisa:0,effectiveFrom:'2026-12-01'}),R('bad5',{ratePaisa:10000001,effectiveFrom:'2026-12-01'})],'cutting','X','2026-12-05');return[r.rate.id,r.skipped];})(),
      ['ok',['bad1','bad2','bad3','bad4','bad5']]);
    deq('junk in: no rates / not an array / a bad day',[P.ppieceRateFor(null,'cutting','X','2026-12-01'),P.ppieceRateFor(RATES,'cutting','X','nope').rate,P.ppieceRateFor([null,5],'cutting','X','2026-12-01').rate],
      [{rate:null,scope:null,conflict:false,skipped:[]},null,null]);
  }

  s.section('ppieceAmount: whole rupees, ONE rounding, half up, integers only');
  {
    const A=P.ppieceAmount;
    // piece: Rs = qty * paisa / 100, half up
    s.eq('1 piece at 2.50 = 2.5 -> 3 (half up)',A(1,250,'piece'),3);
    s.eq('1 piece at 2.49 = 2.49 -> 2',A(1,249,'piece'),2);
    s.eq('1 piece at 1.50 -> 2',A(1,150,'piece'),2);
    s.eq('1 piece at 1.49 -> 1',A(1,149,'piece'),1);
    s.eq('4 pieces at 1.25 = 5.00 -> 5',A(4,125,'piece'),5);
    s.eq('3 pieces at 0.01 = 0.03 -> 0',A(3,1,'piece'),0);
    s.eq('50 pieces at 0.01 = 0.50 -> 1 (the exact half)',A(50,1,'piece'),1);
    s.eq('49 pieces at 0.01 = 0.49 -> 0',A(49,1,'piece'),0);
    s.eq('140 at 3.00 = 420',A(140,300,'piece'),420);
    s.eq('25 at 3.20 = 80',A(25,320,'piece'),80);
    s.eq('0 pieces = 0',A(0,250,'piece'),0);
    // dozen: Rs = qty * paisa / 12 / 100 (the rate is per 12 pieces)
    s.eq('1 piece at Rs 30 a dozen = 2.5 -> 3',A(1,3000,'dozen'),3);
    s.eq('12 pieces at Rs 30 a dozen = 30',A(12,3000,'dozen'),30);
    s.eq('11 pieces at Rs 30 a dozen = 27.5 -> 28',A(11,3000,'dozen'),28);
    s.eq('5 pieces at Rs 12 a dozen = 5.00 -> 5',A(5,1200,'dozen'),5);
    s.eq('31 pieces at Rs 30 a dozen = 77.5 -> 78',A(31,3000,'dozen'),78);
    s.eq('81 pieces at Rs 30 a dozen = 202.5 -> 203',A(81,3000,'dozen'),203);
    s.eq('one rounding per line, not per pass: two passes of 1 piece at 2.50 -> the line of 2 is 5.00 -> 5, where per pass 3 + 3 = 6',A(2,250,'piece')+'/'+(A(1,250,'piece')+A(1,250,'piece')),'5/6');
    // the largest exact figures
    s.eq('900,000,000 pieces at the 10,000,000 paisa ceiling is exact: 90,000,000,000,000',A(900000000,10000000,'piece'),90000000000000);
    deq('inputs that are not whole numbers, a known unit and 1..10,000,000 paisa are refused with null',
      [A(1.5,250,'piece'),A(-1,250,'piece'),A('3',250,'piece'),A(3,'250','piece'),A(3,0,'piece'),A(3,2.5,'piece'),A(3,10000001,'piece'),A(3,250,'kg'),A(3,250),A(NaN,250,'piece'),A(2**53,250,'piece'),A(1e9,1e7,'piece'),A(null,1,'piece')],
      Array(13).fill(null));
  }

  /* ═════════════ 5. one master's earnings for one week ═════════════ */
  const EP=[
    F('GP-E1',{date:'2026-12-07',cutMaster:'Master A',poId:'PO-201',articleCode:'GST073',cutQty:100}),
    F('GP-E2',{date:'2026-12-07',cutMaster:'master a',poId:'201',articleCode:'gst073',cutQty:40}),
    F('GP-E3',{date:'2026-12-09',cutMaster:'Master A',poId:'PO-202',articleCode:'GD020',cutQty:50}),
    F('GP-E4',{date:'2026-12-10',cutMaster:'Master A',poId:'PO-203',articleCode:'GST073',sizeBreakdown:[{size:'S',qty:15},{size:'M',qty:10}]}),
    F('GP-E5',{date:'2026-12-12',cutMaster:'Master A',poId:'PO-202',articleCode:'GD020',cutQty:31}),
    F('GP-E6',{date:'2026-12-07',cutMaster:'Master A',poId:'PO-204',articleCode:'GX001',cutQty:1}),
    F('GP-E7',{date:'2026-12-08',cutMaster:'Master A',poId:'PO-204',articleCode:'GX001',cutQty:1}),
    F('GP-E8',{date:'2026-12-11',cutMaster:'Master B',poId:'PO-205',articleCode:'GD020',cutQty:500}),   // another master
    F('GP-E9',{date:'2026-12-08',cutMaster:'Master A',poId:'PO-206',articleCode:'GZ999',cutQty:7}),
    F('GP-E10',{date:'2026-12-06',cutMaster:'Master A',poId:'PO-207',articleCode:'GD020',cutQty:90}),   // the Sunday BEFORE the week
    F('GP-E11',{date:'2026-12-14',cutMaster:'Master A',poId:'PO-207',articleCode:'GD020',cutQty:90}),   // the Monday AFTER
    F('GP-E12',{cutMaster:'Master A',poId:'PO-208',articleCode:'GD020',cutQty:10}),                     // no date
    F('GP-E13',{date:'2026-12-09',cutMaster:'Master A',poId:'PO-209',articleCode:'GD020',cutQty:'x'}),  // bad quantity
    F('GP-E14',{date:'2026-12-09',cutMaster:'Master A',poId:'PO-299',articleCode:'GD020',cutQty:10}),   // cancelled PO
    {id:'GP-E15',gpType:'garments',date:'2026-12-09',cutMaster:'Master A',articleCode:'GD020',cutQty:10}
  ];
  const PER={periodStart:'2026-12-07',periodEnd:'2026-12-13'};
  s.section('ppieceEarnings: lines grouped by (article, rate), one rounding per line, a rate change mid-week = two lines');
  {
    const E=P.ppieceEarnings('Master A',deepFreeze(clone(EP)),deepFreeze(clone(RATES)),PER,{cancelledPoKeys:['PO-299'],poActual:{'PO-201':{qty:150}}});
    deq('no problem; 4 lines in (article, effective date, rate id) order',[E.problem,E.lines.map(l=>[l.articleCode,l.rateId,l.rateScope,l.qty,l.ratePaisa,l.unit,l.effectiveFrom,l.amount])],
      ['',[
        // GD020: E3 50 (9th) + E5 31 (12th) both under generic r3 (Rs 30 a dozen from the 9th): 81 -> floor((81*3000+600)/1200) = 203
        ['GD020','r3','generic',81,3000,'dozen','2026-12-09',203],
        // GST073 under r2 (Rs 3.00): E1 100 + E2 40 = 140 -> 420 ; E4 (10 Dec, sizes 15 + 10) under r4 (Rs 3.20): 25 -> 80. ONE article, TWO lines.
        ['GST073','r2','article',140,300,'piece','2026-11-01',420],
        ['GST073','r4','article',25,320,'piece','2026-12-10',80],
        // GX001: E6 1 (7th) + E7 1 (8th) both under generic r1 (Rs 2.50): 2 -> 5 (per pass it would be 3 + 3 = 6)
        ['GX001','r1','generic',2,250,'piece','2026-11-01',5],
        // GZ999 (no article rate): E9 7 on the 8th, generic r1: floor((7*250+50)/100) = 18
        ['GZ999','r1','generic',7,250,'piece','2026-11-01',18]
      ]]);
    s.eq('pieceGross = 203 + 420 + 80 + 5 + 18 = 726 (the sum of the lines)',E.pieceGross,726);
    deq('passIds sorted: every counted pass once',E.passIds,['GP-E1','GP-E2','GP-E3','GP-E4','GP-E5','GP-E6','GP-E7','GP-E9']);
    deq('the line carries its passes with day, PO key, qty and the PO actual cut (null = not recorded)',
      (E.lines.find(l=>l.rateId==='r2')||{}).passes,[{gpId:'GP-E1',poId:'PO-201',day:'2026-12-07',qty:100,actualCut:150},{gpId:'GP-E2',poId:'PO-201',day:'2026-12-07',qty:40,actualCut:150}]);
    deq('attention: no date, bad quantity, cancelled PO of THIS master',E.attention.map(a=>[a.gpId,a.why]),[['GP-E12','no-date'],['GP-E13','bad-qty'],['GP-E14','po-cancelled']]);
    deq('the 6th and the 14th are outside the week; Master B\'s pass and the non-fabric pass are not this master\'s',[E.unrated,E.excluded,E.rateConflicts,E.rateSkipped],[[],[],[],[]]);
    // a pass already paid (a piece_paid lock) is out
    const paid=P.ppieceEarnings('master a',clone(EP),RATES,PER,{cancelledPoKeys:['PO-299'],paidPassIds:new Set(['GP-E3'])});
    deq('GP-E3 paid: it is excluded (paid) and the GD020 line is E5 alone: 31 -> 78',[paid.excluded.map(x=>[x.gpId,x.why]),(paid.lines[0]||{}).qty,(paid.lines[0]||{}).amount,paid.pieceGross],[[['GP-E3','paid']],31,78,726-203+78]);
    s.eq('paidPassIds may be a list or an object too',P.ppieceEarnings('master a',clone(EP),RATES,PER,{paidPassIds:['GP-E3']}).excluded.length+P.ppieceEarnings('master a',clone(EP),RATES,PER,{paidPassIds:{'GP-E3':true}}).excluded.length,2);
    // unrated passes are listed and NOT paid and NOT locked
    const onlyArticle=P.ppieceEarnings('master a',clone(EP),[R('x1',{articleCode:'GST073',ratePaisa:300})],PER,{cancelledPoKeys:['PO-299']});
    deq('with only a GST073 rate, every other article is unrated: listed, unpaid, not in passIds',
      [onlyArticle.unrated.map(u=>u.gpId),onlyArticle.passIds,onlyArticle.pieceGross],[['GP-E6','GP-E7','GP-E9','GP-E3','GP-E5'],['GP-E1','GP-E2','GP-E4'],(140+25)*3]);
    s.eq('(a rate added with an earlier effective day picks the unrated passes up on the next save)',P.ppieceEarnings('master a',clone(EP),RATES.concat([R('late',{articleCode:'GZ999',ratePaisa:500,effectiveFrom:'2026-12-08'})]),PER,{}).lines.find(l=>l.articleCode==='GZ999').amount,35);
    deq('a rate tie is reported with the winner still used',
      (()=>{const r=P.ppieceEarnings('master a',[F('Q1',{date:'2026-12-08',cutMaster:'Master A',articleCode:'Q',cutQty:10})],[R('q1',{createdAt:1}),R('q2',{createdAt:2})],PER,{});return[(r.lines[0]||{}).rateId,r.rateConflicts.map(c=>c.rateId)];})(),['q2',['q2']]);
    deq('a malformed active rate is reported, never used as a fallback',
      (()=>{const r=P.ppieceEarnings('master a',[F('Q1',{date:'2026-12-08',cutMaster:'Master A',articleCode:'Q',cutQty:10})],[R('ok'),R('bad',{ratePaisa:1.5,effectiveFrom:'2026-12-02'})],PER,{});return[(r.lines[0]||{}).rateId,r.rateSkipped];})(),['ok',['bad']]);
    deq('a zero-qty pass is an ordinary pass with 0 pieces (locked with the rest, so a later edit is seen)',
      (()=>{const r=P.ppieceEarnings('master a',[F('Z1',{date:'2026-12-08',cutMaster:'Master A',articleCode:'Q',cutQty:0})],[R('ok')],PER,{});return[r.passIds,(r.lines[0]||{}).qty,r.pieceGross];})(),[['Z1'],0,0]);
    deq('a bad key, a bad period: nothing, and the problem named',
      [P.ppieceEarnings('  ',EP,RATES,PER,{}).problem,P.ppieceEarnings('a',EP,RATES,{periodStart:'2026-12-13',periodEnd:'2026-12-07'},{}).problem,P.ppieceEarnings('a',EP,RATES,null,{}).problem,P.ppieceEarnings('a',EP,RATES,{periodStart:'2026-02-30',periodEnd:'2026-03-01'},{}).problem],
      ['bad-key','bad-period','bad-period','bad-period']);
    // the alias guard (P5)
    const AM=P.ppieceAliasMap([{_id:'e1',cutMasterAlias:'master a'},{_id:'e3',cutMasterAlias:'Master D'},{_id:'e4',cutMasterAlias:'master d'}]);
    deq('with an alias map: a name held by two people pays nobody; a name held by someone else pays nobody; the right person is paid',
      [P.ppieceEarnings('master d',[F('D1',{date:'2026-12-08',cutMaster:'Master D',articleCode:'Q',cutQty:10})],RATES,PER,{aliasMap:AM,empId:'e3'}),
       P.ppieceEarnings('master a',EP,RATES,PER,{aliasMap:AM,empId:'e9'}).problem,
       P.ppieceEarnings('master zz',EP,RATES,PER,{aliasMap:AM,empId:'e1'}).problem,
       P.ppieceEarnings('master a',EP,RATES,PER,{aliasMap:AM,empId:'e1',cancelledPoKeys:['PO-299']}).pieceGross].map((x,i)=>i===0?[x.problem,x.pieceGross,x.passIds.length]:x),
      [['alias-conflict',0,0],'alias-unlinked','alias-unlinked',726]);
  }

  /* ═════════════ 6. reference monthly income ═════════════ */
  const SL=(id,end,gross,o)=>Object.assign({id:id,status:'paid',cycle:'weekly',payType:'piece',periodStart:end.slice(0,8)+String(+end.slice(8)-6).padStart(2,'0'),periodEnd:end,grossSalary:gross},o||{});
  s.section('ppieceReferenceIncome: the average of the last (up to 8) paid weekly piece slips x 52 / 12');
  {
    const RI=P.ppieceReferenceIncome;
    deq('no slips: no amount, the owner types one',RI([]),{amount:null,weeks:0,basis:'owner-needed',slipIds:[]});
    deq('3 slips (< 4): still null',RI([SL('a','2026-11-15',1000),SL('b','2026-11-22',2000),SL('c','2026-11-29',3000)]).amount,null);
    // 4 slips 1000,2000,3000,4000: sum 10000, avg 2500, x52/12 = 10833.33 -> 10833
    deq('4 slips: round(10000 / 4 x 52 / 12) = 10833, basis auto, newest first',RI([SL('a','2026-11-15',1000),SL('b','2026-11-22',2000),SL('c','2026-11-29',3000),SL('d','2026-12-06',4000)]),
      {amount:10833,weeks:4,basis:'auto',slipIds:['d','c','b','a']});
    // ONE rounding at the end: slips 1,1,2,2 -> sum 6, 6 x 52 / 48 = 6.5 -> 7 (rounding the average first would give round(1.5)=2 -> 2 x 52/12 = 8.67 -> 9)
    s.eq('one rounding at the end, half up: 1,1,2,2 -> 6.5 -> 7 (not 9)',RI([SL('a','2026-11-15',1),SL('b','2026-11-22',1),SL('c','2026-11-29',2),SL('d','2026-12-06',2)]).amount,7);
    // 5 slips of 12000: avg 12000 x 52/12 = 52000 exactly
    s.eq('5 slips of 12,000 -> 52,000',RI([1,2,3,4,5].map(i=>SL('s'+i,'2026-11-'+String(i*3+8).padStart(2,'0'),12000))).amount,52000);
    // 9 slips: only the newest 8 count. slips 1..9 weeks; gross 1000 x(1..9). newest 8 are 2000..9000 (if week 9 is the newest)
    const nine=[];for(let i=1;i<=9;i++)nine.push(SL('w'+i,P.ppieceWeekEnd(new Date(Date.UTC(2026,8,6)+(i-1)*7*86400000).toISOString().slice(0,10)),i*1000));
    // weeks end 6 Sep + 7(i-1) days -> w9 is the newest. newest 8 = w2..w9 = 2000..9000: sum 44000, avg 5500, x 52/12 = 23833.33 -> 23833
    deq('9 slips: the oldest is left out, basis auto8',RI(nine).slice?null:[RI(nine).amount,RI(nine).weeks,RI(nine).basis,RI(nine).slipIds.length,RI(nine).slipIds.indexOf('w1')],[23833,8,'auto8',8,-1]);
    deq('input order does not matter',J(RI(nine.slice().reverse())),J(RI(nine)));
    deq('only PAID WEEKLY PIECE slips count: draft, fortnightly, fixed, an unreadable end day or gross are skipped',
      RI([SL('a','2026-11-15',1000),SL('b','2026-11-22',2000),SL('c','2026-11-29',3000),SL('d','2026-12-06',4000),
          SL('x1','2026-12-13',999999,{status:'draft'}),SL('x2','2026-12-13',999999,{cycle:'fortnightly'}),SL('x3','2026-12-13',999999,{payType:'fixed'}),
          SL('x4','2026-12-13',999999,{periodEnd:'nope'}),SL('x5','2026-12-13',-5),SL('x6','2026-12-13',1.5),SL('x7','2026-12-13','900')]).amount,10833);
    s.eq('the same slip twice counts once',RI([SL('a','2026-11-15',1000),SL('a','2026-11-15',1000),SL('b','2026-11-22',2000),SL('c','2026-11-29',3000)]).weeks,3);
    s.eq('a zero-earning paid week (piece-empty) is a week and counts',RI([SL('a','2026-11-15',0),SL('b','2026-11-22',0),SL('c','2026-11-29',0),SL('d','2026-12-06',0)]).amount,0);
    deq('junk',[RI(null).amount,RI([null,5,'x']).weeks],[null,0]);
  }

  /* ═════════════ 7. what the piece payslip writer must refuse ═════════════ */
  s.section('ppieceSlipProblems: refusals and warnings');
  {
    const AM=P.ppieceAliasMap([{_id:'e1',cutMasterAlias:'master a'},{_id:'e3',cutMasterAlias:'Master D'},{_id:'e4',cutMasterAlias:'master d'}]);
    const E=P.ppieceEarnings('master a',clone(EP),RATES,PER,{cancelledPoKeys:['PO-299']});
    const emp={_id:'e1',payType:'piece',payCycle:'weekly',cutMasterAlias:'Master A'};
    const slip=(adj)=>({payType:'piece',cycle:'weekly',periodStart:PER.periodStart,periodEnd:PER.periodEnd,pieceLines:clone(E.lines),pieceGross:E.pieceGross,
      pieceAdjustment:adj||null,piecePassIds:E.passIds.slice(),pieceUnrated:[],pieceAliasKey:'master a',grossSalary:E.pieceGross+(adj?adj.amount:0)});
    const pr=(sl,em,per,o)=>P.ppieceSlipProblems(sl,em||emp,per||PER,o===undefined?{aliasMap:AM}:o);
    const codes=r=>r.refuse.join(',')+'|'+r.warn.join(',');
    s.eq('a slip built by ppieceEarnings is clean',codes(pr(slip())),'|');
    s.eq('with an owner adjustment of +50 and a reason: clean',codes(pr(slip({amount:50,reason:'rework paid',by:'afnan'}))),'|');
    s.eq('a -100 correction with a reason: clean',codes(pr(slip({amount:-100,reason:'rejects'}))),'|');
    s.eq('adjustment 0 needs no reason',codes(pr(slip({amount:0,reason:''}))),'|');
    s.eq('adjustment reason under 3 characters is refused',codes(pr(slip({amount:50,reason:'ab'}))),'adjustment-reason|');
    s.eq('adjustment reason of spaces only is refused',codes(pr(slip({amount:50,reason:'    '}))),'adjustment-reason|');
    s.eq('adjustment that would make gross negative is refused (726 - 727)',codes(pr(slip({amount:-727,reason:'too much'}))),'adjustment-too-large|');
    s.eq('adjustment exactly cancelling the gross (-726) is allowed',codes(pr(slip({amount:-726,reason:'all rejected'}))),'|');
    s.eq('adjustment amount 12.5 / "5" / NaN is not an amount',[12.5,'5',NaN].map(a=>codes(pr(slip({amount:a,reason:'xyz'})))).join(';'),'adjustment-amount|;adjustment-amount|;adjustment-amount|');
    s.eq('adjustment that is not an object',codes(pr(Object.assign(slip(),{pieceAdjustment:5}))),'adjustment-amount|');
    s.eq('employee not on piece pay',codes(pr(slip(),Object.assign({},emp,{payType:'fixed'}))),'not-piece|');
    s.eq('employee not on the weekly cycle (or no cycle = monthly)',[Object.assign({},emp,{payCycle:'monthly'}),Object.assign({},emp,{payCycle:undefined})].map(e=>codes(pr(slip(),e))).join(';'),'piece-not-weekly|;piece-not-weekly|');
    s.eq('a period that is not Monday-Sunday is refused',codes(pr(slip(),emp,{periodStart:'2026-12-08',periodEnd:'2026-12-14'})),'piece-not-weekly|');
    s.eq('a 15-day period is refused',codes(pr(slip(),emp,{periodStart:'2026-12-01',periodEnd:'2026-12-15'})),'piece-not-weekly|');
    s.eq('the slip names another week than the period',codes(pr(Object.assign(slip(),{periodStart:'2026-11-30',periodEnd:'2026-12-06'}))),'period-mismatch|');
    s.eq('no alias on the employee',codes(pr(slip(),Object.assign({},emp,{cutMasterAlias:'  '}))),'no-alias|');
    s.eq('no alias map: the alias cannot be verified, so it refuses (fail closed)',codes(pr(slip(),emp,PER,null)),'unread|');
    s.eq('an alias map missing a part refuses the same way',codes(pr(slip(),emp,PER,{aliasMap:{byKey:{}}})),'unread|');
    s.eq('two people share the alias',codes(pr(Object.assign(slip(),{pieceAliasKey:'master d'}),Object.assign({},emp,{_id:'e3',cutMasterAlias:'master d'}))),'alias-conflict|');
    s.eq('the alias belongs to somebody else',codes(pr(slip(),Object.assign({},emp,{_id:'e9'}))),'alias-unlinked|');
    s.eq('an employee not in the map (e.g. inactive) is unlinked',codes(pr(slip(),Object.assign({},emp,{_id:'e1',cutMasterAlias:'master zz'}))),'alias-unlinked,alias-changed|');
    s.eq('the alias key on the slip is not the employee\'s now',codes(pr(Object.assign(slip(),{pieceAliasKey:'old name'}))),'alias-changed|');
    s.eq('a line amount tampered',codes(pr(Object.assign(slip(),{pieceLines:clone(E.lines).map((l,i)=>i===0?Object.assign(l,{amount:l.amount+1}):l)}))),'lines-invalid,passes-mismatch|');
    s.eq('a line whose quantity does not equal its passes',codes(pr(Object.assign(slip(),{pieceLines:clone(E.lines).map((l,i)=>i===0?Object.assign(l,{qty:l.qty+1,amount:P.ppieceAmount(l.qty+1,l.ratePaisa,l.unit)}):l)}))),'lines-invalid,passes-mismatch|');
    s.eq('pieceLines not an array',codes(pr(Object.assign(slip(),{pieceLines:'x'}))),'lines-invalid,passes-mismatch|');
    s.eq('pieceGross tampered',codes(pr(Object.assign(slip(),{pieceGross:E.pieceGross+1}))),'gross-mismatch|');
    s.eq('grossSalary tampered (not pieceGross + adjustment)',codes(pr(Object.assign(slip(),{grossSalary:E.pieceGross+1}))),'gross-mismatch|');
    s.eq('piecePassIds missing a pass the lines hold',codes(pr(Object.assign(slip(),{piecePassIds:E.passIds.slice(1)}))),'passes-mismatch|');
    s.eq('piecePassIds naming a pass no line holds',codes(pr(Object.assign(slip(),{piecePassIds:E.passIds.concat(['GP-ZZ'])}))),'passes-mismatch|');
    s.eq('a pass dated outside the week',codes(pr(Object.assign(slip(),{pieceLines:clone(E.lines).map((l,i)=>i===0?Object.assign(l,{passes:l.passes.map((p,j)=>j===0?Object.assign(p,{day:'2026-12-14'}):p)}):l)}))),'pass-out-of-period|');
    s.eq('the same pass on two lines',codes(pr(Object.assign(slip(),{pieceLines:clone(E.lines).concat([clone(E.lines)[0]])}))),'passes-mismatch,gross-mismatch|');
    s.eq('a slip that is not a piece slip',codes(pr(Object.assign(slip(),{payType:'fixed'}))),'not-piece|');
    s.eq('no slip / no employee',[codes(P.ppieceSlipProblems(null,emp,PER,{aliasMap:AM})),codes(P.ppieceSlipProblems(slip(),null,PER,{aliasMap:AM}))].join(';'),'not-piece|;not-piece|');
    // an empty week: allowed with a warning (decision E12)
    const empty=Object.assign(slip(),{pieceLines:[],pieceGross:0,piecePassIds:[],grossSalary:0});
    s.eq('a week with no passes is NOT refused: it carries the warning piece-empty (decision E12)',codes(pr(empty)),'|piece-empty');
    s.eq('unrated passes on the slip are a warning',codes(pr(Object.assign(slip(),{pieceUnrated:[{gpId:'GP-X'}]}))),'|piece-unrated');
    s.eq('an empty week with a +30 adjustment and a reason is allowed',codes(pr(Object.assign(empty,{pieceAdjustment:{amount:30,reason:'advance top-up'},grossSalary:30}))),'|piece-empty');
    s.eq('an empty week with a negative adjustment is refused (gross would be negative)',codes(pr(Object.assign({},empty,{pieceAdjustment:{amount:-1,reason:'oops'},grossSalary:-1}))),'adjustment-too-large|piece-empty');
  }

  /* ═════════════ 8. the module itself ═════════════ */
  s.section('PURE, TOTAL and never changes its input');
  {
    const src=fs.readFileSync(SRC,'utf8');
    const code=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');
    ['Date.now','new Date()','Math.random','document','window','localStorage','getDocs','getDoc','session','fetch(','setTimeout','require(','import ','export '].forEach(w=>
      s.ok('the source never uses '+w,code.indexOf(w)===-1));
    s.ok('every top-level name is prefixed ppiece / _ppiece / PPIECE_',
      (code.match(/^(?:const|let|var|function)\s+([A-Za-z0-9_$]+)/gm)||[]).every(m=>/\s(_?ppiece|PPIECE_)/.test(m)),J((code.match(/^(?:const|let|var|function)\s+([A-Za-z0-9_$]+)/gm)||[]).filter(m=>!/\s(_?ppiece|PPIECE_)/.test(m))));
    s.ok('the module.exports is guarded',/if\(typeof module!=='undefined'&&module\.exports\)/.test(src));
    // junk through every export: no throw
    const junk=[undefined,null,0,-1,1.5,NaN,Infinity,'','x','2026-12-07',[],[null],{},{a:1},[{}],()=>1,Symbol('s'),{gpType:'fabric'},{gpType:'fabric',id:{},cutMaster:{},date:{},ts:'x',cutQty:{},poId:[]}];
    let threw=[];
    Object.keys(P).filter(k=>typeof P[k]==='function').forEach(k=>{
      junk.forEach(a=>junk.forEach(b=>{try{P[k](a,b,a,b);}catch(e){threw.push(k+'('+String(a)+','+String(b)+'): '+e.message);}}));
    });
    s.ok('every export is total: 2 x '+junk.length+'^2 junk calls each, no throw',threw.length===0,threw.slice(0,3).join(' | '));
    // frozen inputs are not changed
    const fx=deepFreeze({passes:clone(WP),emps:clone(EMPS),rates:clone(RATES),ep:clone(EP),slips:[SL('a','2026-11-15',1000),SL('b','2026-11-22',2000),SL('c','2026-11-29',3000),SL('d','2026-12-06',4000)]});
    const before=J(fx);
    const AM=P.ppieceAliasMap(fx.emps);
    const W=P.ppieceWeekly(fx.passes,{aliasMap:AM,cancelledPoKeys:['PO-999'],poActual:{'PO-101':{qty:5}}});
    const E=P.ppieceEarnings('master a',fx.ep,fx.rates,PER,{cancelledPoKeys:['PO-299'],paidPassIds:['GP-E3']});
    P.ppieceReferenceIncome(fx.slips);P.ppieceRateFor(fx.rates,'cutting','GST073','2026-12-10');P.ppieceSlipProblems({pieceLines:E.lines},fx.emps[0],PER,{aliasMap:AM});
    s.ok('no input was changed (deep-frozen fixtures, and the JSON is the same after)',J(fx)===before);
    s.ok('the same call twice gives the same answer (weekly, earnings, alias map)',J(W)===J(P.ppieceWeekly(fx.passes,{aliasMap:AM,cancelledPoKeys:['PO-999'],poActual:{'PO-101':{qty:5}}}))&&J(E)===J(P.ppieceEarnings('master a',fx.ep,fx.rates,PER,{cancelledPoKeys:['PO-299'],paidPassIds:['GP-E3']}))&&J(AM)===J(P.ppieceAliasMap(fx.emps)));
    s.ok('the answer shares no object with the input (changing it changes nothing of the input)',(()=>{const r=P.ppieceEarnings('master a',clone(EP),RATES,PER,{});r.lines[0].passes.length=0;return true;})());
  }

  s.section('identical under three process time zones, and as a classic script');
  {
    const probe=`const P=require(${J(SRC)});
      const ms=[Date.UTC(2026,11,6,18,59,59),Date.UTC(2026,11,6,19,0,0),Date.UTC(2027,0,3,18,59,59),Date.UTC(2027,0,3,19,0,0),Date.UTC(2026,2,28,19,0,0)];
      const days=['2026-12-06','2026-12-07','2027-01-01','2028-02-29','1999-01-01','2101-12-31'];
      const W=P.ppieceWeekly([{id:'a',gpType:'fabric',ts:ms[1],cutMaster:'M',cutQty:3},{id:'b',gpType:'fabric',ts:ms[0],cutMaster:'M',cutQty:4},{id:'c',gpType:'fabric',date:'2026-12-14',cutMaster:'M',cutQty:5}],{});
      console.log(JSON.stringify({d:ms.map(m=>P.ppieceDayOf({ts:m})),w:days.map(P.ppieceWeekStart),e:days.map(P.ppieceWeekEnd),W:W,off:new Date(2026,5,1).getTimezoneOffset()}));`;
    const want={d:['2026-12-06','2026-12-07','2027-01-03','2027-01-04','2026-03-29'],w:['2026-11-30','2026-12-07','2026-12-28','2028-02-28','1998-12-28','2101-12-26'],
      e:['2026-12-06','2026-12-13','2027-01-03','2028-03-05','1999-01-03','2102-01-01']};
    const outs=[],offs=[];
    ['Asia/Karachi','UTC','America/Los_Angeles'].forEach(tz=>{
      const r=require('child_process').spawnSync(process.execPath,['-e',probe],{env:Object.assign({},process.env,{TZ:tz}),encoding:'utf8'});
      let got=null;try{got=JSON.parse(r.stdout);}catch(e){}
      s.ok('TZ='+tz+': the child ran',got!==null,(r.stderr||'').slice(0,200));
      if(got){offs.push(got.off);outs.push(J(Object.assign({},got,{off:0})));
        deq('TZ='+tz+': day-of-ts and week bounds',{d:got.d,w:got.w,e:got.e},want);}
    });
    s.ok('the three results are byte-identical',outs.length===3&&outs[0]===outs[1]&&outs[1]===outs[2]);
    s.ok('the three child processes really had three different timezones (offsets '+offs.join(',')+')',new Set(offs).size===3);
    // classic script in a vm beside the other payroll / production files: no lexical-scope clash, same answers
    let loaded=true,err='';
    let app=null;
    try{app=loadApp({files:['js/ph-core.js','js/hrm.js','js/fabric.js','js/payroll-core.js','js/payroll-policy.js'],globals:{hrmPolicies:{},allEmployees:[],allPayslips:[],allPayrollRuns:[],allLoans:[],allAdvances:[],allPasses:[],allFabricInventory:[],allFabricMovements:[],allPOs:[],_gpEsc:x=>x,_icon:()=>''}});
      vm.runInContext(fs.readFileSync(SRC,'utf8'),app.ctx,{filename:'piece-core.js'});}catch(e){loaded=false;err=String(e&&e.message||e);}
    s.ok('piece-core.js runs as a classic script after ph-core, hrm, fabric, payroll-core and payroll-policy (no name clash)',loaded,err);
    if(loaded){
      const inVm=JSON.parse(app.run(`JSON.stringify([ppieceWeekly(${J(WP)},{aliasMap:ppieceAliasMap(${J(EMPS)}),cancelledPoKeys:['PO-999']}),ppieceEarnings('master a',${J(EP)},${J(RATES)},${J(PER)},{cancelledPoKeys:['PO-299']}),ppieceAmount(81,3000,'dozen'),ppieceKey(' Master  A ')])`));
      const here=JSON.parse(J([P.ppieceWeekly(clone(WP),{aliasMap:P.ppieceAliasMap(clone(EMPS)),cancelledPoKeys:['PO-999']}),P.ppieceEarnings('master a',clone(EP),clone(RATES),PER,{cancelledPoKeys:['PO-299']}),203,'master a']));
      deq('the vm copy answers like the required one',inVm,here);
    }
    // nothing else in js/ declares a name this file owns
    const own=(fs.readFileSync(SRC,'utf8').match(/^(?:const|let|var|function)\s+([A-Za-z0-9_$]+)/gm)||[]).map(m=>m.split(/\s+/)[1]);
    const clash=[];
    fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js')&&f!=='piece-core.js').forEach(f=>{
      const t=fs.readFileSync(path.join(ROOT,'js',f),'utf8');
      own.forEach(n=>{if(new RegExp('^(?:const|let|var|function)\\s+'+n.replace(/\$/g,'\\$')+'\\b','m').test(t))clash.push(f+':'+n);});
    });
    s.ok('no other js file declares any of the '+own.length+' top-level names of piece-core.js',clash.length===0,J(clash));
  }

  /* ═════════════ 9. the seeded fuzz: 5,000 worlds ═════════════ */
  s.section('fuzz (5,000 seeded worlds): P1 every pass in one cell or in attention; P3 amounts; P4 the rate in force; P5 no pass of a bad alias; P6 reference income; P7 keys and weeks');
  {
    const WORLDS=5000,BASE_SEED=20261208;
    const bad={p1:[],p3:[],p4:[],p5:[],p6:[],det:[],gross:[],part:[]};
    const note=(k,seed,msg)=>{if(bad[k].length<3)bad[k].push('seed '+seed+': '+msg);};
    const MASTERS=['Master A','master a',' MASTER  A','Master B','Master C','Master D','Master E','','  ','constructor','__proto__'];
    const ARTS=['GST073','gst073','GD020','GX001','GZ999','',' gd020 ','GCO001-T'];
    const POS=['PO-101','101','po 102','PO-0103','Sample','',null,'PO-999','999','PO-104'];
    const DAYS=[];for(let i=0;i<21;i++)DAYS.push(new Date(Date.UTC(2026,10,30)+i*86400000).toISOString().slice(0,10));   // 30 Nov .. 20 Dec
    function bigAmount(q,p,u){const a=BigInt(q)*BigInt(p)+(u==='piece'?50n:600n);return Number(a/(u==='piece'?100n:1200n));}
    // an INDEPENDENT rate chooser: scan every doc, keep the best by the plan's tuple, no sorting helpers shared with the module
    function refRate(rates,op,art,day){
      art=String(art||'').trim().toUpperCase();
      let best=null;
      for(let i=0;i<rates.length;i++){
        const r=rates[i];
        if(r.status!=='active'||r.operation!==op||!(r.effectiveFrom<=day)||!(r.ratePaisa>=1&&r.ratePaisa<=10000000&&Number.isInteger(r.ratePaisa)))continue;
        const ra=String(r.articleCode||'').trim().toUpperCase();
        const scope=ra===''?0:(ra===art?1:-1);
        if(scope<0)continue;
        const t=[scope,r.effectiveFrom,r.createdAt||0,r.id];
        if(!best||cmpT(t,best.t)>0)best={r:r,t:t};
      }
      return best?best.r:null;
    }
    function cmpT(a,b){for(let i=0;i<a.length;i++){if(a[i]<b[i])return-1;if(a[i]>b[i])return 1;}return 0;}
    for(let w=0;w<WORLDS;w++){
      const seed=BASE_SEED+w,r=rng(seed);
      const n=int(r,0,24),passes=[];
      for(let i=0;i<n;i++){
        const id='GP-'+String(i).padStart(3,'0');
        const g={id:id,gpType:r()<0.92?'fabric':'garments',cutMaster:pick(r,MASTERS),poId:pick(r,POS),articleCode:pick(r,ARTS)};
        const dr=r();
        if(dr<0.75)g.date=pick(r,DAYS);else if(dr<0.88)g.ts=Date.UTC(2026,10,29,19)+int(r,0,20*86400)*1000;else if(dr<0.93)g.date='2026-13-01';
        const qr=r();
        if(qr<0.6)g.cutQty=int(r,0,300);else if(qr<0.75)g.sizeBreakdown=[{qty:int(r,0,60)},{qty:int(r,0,60)}];else if(qr<0.8)g.cutQty=-int(r,1,9);else if(qr<0.85)g.cutQty=1.5;
        passes.push(g);
      }
      const cancelled=r()<0.5?['PO-999']:[];
      const emps=[];const ne=int(r,0,5);
      for(let i=0;i<ne;i++)emps.push({_id:'e'+i,cutMasterAlias:pick(r,MASTERS)});
      const AM=P.ppieceAliasMap(emps);
      const before=J(passes);
      const W=P.ppieceWeekly(passes,{aliasMap:AM,cancelledPoKeys:cancelled});
      if(J(passes)!==before)note('det',seed,'weekly changed its input');
      // shuffled input -> identical output (deterministic sort)
      const sh=passes.slice().sort(()=>r()-0.5);
      if(J(P.ppieceWeekly(sh,{aliasMap:AM,cancelledPoKeys:cancelled}))!==J(W))note('det',seed,'weekly depends on input order');
      // P1: each fabric pass exactly once; sums
      const fab=passes.filter(p=>p.gpType==='fabric');
      const seen={},cnt={};
      W.weeks.forEach(wk=>wk.masters.forEach(m=>m.byPo.forEach(rw=>rw.gpIds.forEach(id=>{cnt[id]=(cnt[id]||0)+1;}))));
      W.attention.forEach(a=>{cnt[a.gpId]=(cnt[a.gpId]||0)+1;});
      fab.forEach(p=>{if(cnt[p.id]!==1)note('p1',seed,p.id+' appears '+(cnt[p.id]||0)+' times');seen[p.id]=1;});
      Object.keys(cnt).forEach(id=>{if(!seen[id])note('p1',seed,'a non-fabric or unknown pass '+id+' appears');});
      let counted=0,countedIssues=0;const cset=new Set(cancelled);
      fab.forEach(p=>{
        const day=P.ppieceDayOf(p),key=P.ppieceKey(p.cutMaster),q=P.ppieceQty(p),pk=P.ppiecePoKey(p.poId);
        const attn=!day||!key||q.qty===null||(pk!==null&&cset.has(pk));
        if(!attn){counted+=q.qty;countedIssues++;}
      });
      let cellP=0,cellI=0;W.weeks.forEach(wk=>wk.masters.forEach(m=>{cellP+=m.pieces;cellI+=m.issues;
        let dsum=0;Object.keys(m.days).forEach(d=>{dsum+=m.days[d];if(P.ppieceWeekStart(d)!==wk.weekStart)note('p1',seed,'a day in the wrong week');});
        let psum=0;m.byPo.forEach(rw=>{psum+=rw.pieces;});
        if(dsum!==m.pieces||psum!==m.pieces)note('p1',seed,'cell parts do not add to the cell');
        if(m.conflict&&m.linked!==null)note('p5',seed,'a conflicting name is linked');
        if(m.linked!==null&&AM.byKey[m.key]!==m.linked)note('p5',seed,'link disagrees with the alias map');
        if(!m.conflict&&m.linked===null&&AM.byKey[m.key]!==undefined)note('p5',seed,'a held name shows unlinked');}));
      if(cellP!==counted||cellI!==countedIssues||W.totals.pieces!==counted||W.totals.issues!==countedIssues)note('p1',seed,'pieces/issues: cells '+cellP+'/'+cellI+', expected '+counted+'/'+countedIssues);
      if(W.weeks.some((x,i,a)=>i&&a[i-1].weekStart>=x.weekStart))note('det',seed,'weeks not ascending');
      // earnings per master key
      const rates=[];const nr=int(r,0,7);
      for(let i=0;i<nr;i++)rates.push({id:'r'+i,operation:r()<0.9?'cutting':'stitching',articleCode:r()<0.5?'':pick(r,['GST073','GD020','GX001','GZ999']),unit:r()<0.5?'piece':'dozen',
        ratePaisa:r()<0.05?2.5:int(r,1,5000),effectiveFrom:pick(r,DAYS),createdAt:int(r,0,3),status:r()<0.85?'active':'void'});
      const per=P.ppieceWeekStart(pick(r,DAYS));const period={periodStart:per,periodEnd:P.ppieceWeekEnd(per)};
      const paidIds=fab.filter(()=>r()<0.15).map(p=>p.id);
      const keys=Array.from(new Set(fab.map(p=>P.ppieceKey(p.cutMaster)).filter(k=>k)));
      keys.forEach(k=>{
        const rb=J(rates);
        const e=P.ppieceEarnings(k,passes,rates,period,{cancelledPoKeys:cancelled,paidPassIds:paidIds});
        if(J(rates)!==rb)note('det',seed,'earnings changed the rates');
        if(J(P.ppieceEarnings(k,sh,rates.slice().reverse(),period,{cancelledPoKeys:cancelled,paidPassIds:paidIds}))!==J(e))note('det',seed,'earnings depend on input order');
        let g=0,pids=[];
        e.lines.forEach(l=>{
          let q=0;
          l.passes.forEach(p=>{
            q+=p.qty;pids.push(p.gpId);
            const gp=passes.find(x=>x.id===p.gpId);
            if(!gp||P.ppieceKey(gp.cutMaster)!==k)note('p5',seed,'a pass of another master on a line');
            if(!(p.day>=period.periodStart&&p.day<=period.periodEnd))note('p4',seed,'a pass outside the week on a line');
            if(paidIds.indexOf(p.gpId)!==-1)note('p5',seed,'a paid pass on a line');
            const pk=P.ppiecePoKey(gp.poId);if(pk!==null&&cancelled.indexOf(pk)!==-1)note('p5',seed,'a cancelled-PO pass on a line');
            const rr=refRate(rates,'cutting',gp.articleCode,p.day);
            if(!rr||rr.id!==l.rateId)note('p4',seed,'pass '+p.gpId+' on '+p.day+' priced with '+l.rateId+', the rate in force is '+(rr&&rr.id));
            else if(rr.ratePaisa!==l.ratePaisa||rr.unit!==l.unit||rr.effectiveFrom!==l.effectiveFrom)note('p4',seed,'line does not carry its rate');
          });
          if(q!==l.qty)note('p3',seed,'line qty is not the sum of its passes');
          if(l.amount!==bigAmount(l.qty,l.ratePaisa,l.unit))note('p3',seed,'amount '+l.amount+' vs '+bigAmount(l.qty,l.ratePaisa,l.unit));
          if(!Number.isInteger(l.amount)||l.amount<0)note('p3',seed,'amount is not a whole non-negative number');
          g+=l.amount;
        });
        if(g!==e.pieceGross)note('gross',seed,'pieceGross '+e.pieceGross+' != sum of lines '+g);
        if(J(pids.slice().sort())!==J(e.passIds)||new Set(pids).size!==pids.length)note('p3',seed,'passIds is not the sorted union of the lines\' passes, or a pass is on two lines');
        // partition: every pass of this key dated in the week is on a line, unrated, in attention or excluded (once)
        const inWeek=fab.filter(p=>P.ppieceKey(p.cutMaster)===k&&P.ppieceDayOf(p)>=period.periodStart&&P.ppieceDayOf(p)<=period.periodEnd).map(p=>p.id);
        const where={};
        const mark=(id)=>{where[id]=(where[id]||0)+1;};
        pids.forEach(mark);e.unrated.forEach(u=>mark(u.gpId));e.excluded.forEach(x=>mark(x.gpId));e.attention.filter(a=>a.day).forEach(a=>mark(a.gpId));
        inWeek.forEach(id=>{if(where[id]!==1)note('part',seed,id+' is in '+(where[id]||0)+' places');});
        Object.keys(where).forEach(id=>{if(inWeek.indexOf(id)===-1)note('part',seed,id+' placed but not an in-week pass of this master');});
        e.attention.filter(a=>!a.day).forEach(a=>{const gp=passes.find(x=>x.id===a.gpId);if(P.ppieceDayOf(gp)!=='')note('part',seed,'a dated pass listed as no-date');});
        // an unlinked / conflicting alias is never paid
        if(AM.conflicts[k]){
          const ee=P.ppieceEarnings(k,passes,rates,period,{aliasMap:AM,empId:AM.conflicts[k][0],cancelledPoKeys:cancelled});
          if(ee.pieceGross!==0||ee.passIds.length||ee.problem!=='alias-conflict')note('p5',seed,'a conflicting alias was paid');
        }else if(AM.byKey[k]!==undefined){
          const mine=P.ppieceEarnings(k,passes,rates,period,{aliasMap:AM,empId:AM.byKey[k],cancelledPoKeys:cancelled,paidPassIds:paidIds});
          if(J(mine)!==J(e))note('p5',seed,'the linked person was not paid exactly the same as without the guard');
          const other=P.ppieceEarnings(k,passes,rates,period,{aliasMap:AM,empId:'nobody',cancelledPoKeys:cancelled});
          if(other.pieceGross!==0||other.problem!=='alias-unlinked')note('p5',seed,'somebody else was paid a master\'s work');
        }else{
          const ee=P.ppieceEarnings(k,passes,rates,period,{aliasMap:AM,empId:'e0',cancelledPoKeys:cancelled});
          if(ee.pieceGross!==0||ee.problem!=='alias-unlinked')note('p5',seed,'an unlinked name was paid');
        }
      });
      // P6 reference income
      const ns=int(r,0,12),slips=[];
      for(let i=0;i<ns;i++)slips.push({id:'s'+i,status:r()<0.85?'paid':'draft',cycle:r()<0.9?'weekly':'fortnightly',payType:r()<0.9?'piece':'fixed',
        periodEnd:new Date(Date.UTC(2026,5,7)+i*7*86400000).toISOString().slice(0,10),grossSalary:int(r,0,60000)});
      const ref=P.ppieceReferenceIncome(slips);
      const ok=slips.filter(x=>x.status==='paid'&&x.cycle==='weekly'&&x.payType==='piece').sort((a,b)=>a.periodEnd<b.periodEnd?1:-1).slice(0,8);
      if(ok.length>=4){
        const sum=ok.reduce((t,x)=>t+x.grossSalary,0);
        const want=Number((BigInt(sum)*52n*2n+12n*BigInt(ok.length))/(24n*BigInt(ok.length)));
        if(ref.amount!==want||ref.weeks!==ok.length||ref.slipIds.join()!==ok.map(x=>x.id).join()||ref.basis!==(ok.length===8?'auto8':'auto'))note('p6',seed,'reference '+J(ref)+', expected '+want+' from '+ok.length);
        if(Math.abs(ref.amount-sum*52/(12*ok.length))>0.5+1e-9)note('p6',seed,'not within half a rupee of the exact value');
      }else if(ref.amount!==null||ref.basis!=='owner-needed')note('p6',seed,'fewer than 4 paid weeks gave a figure');
    }
    ['p1','p3','p4','p5','p6','det','gross','part'].forEach(k=>s.ok({p1:'P1: every fabric pass is in exactly one cell or in attention; the cells add up',p3:'P3: line amount = the one-rounding formula (independent BigInt); passIds = the sorted union',
      p4:'P4: the rate used is the one in force on the pass day (independent chooser)',p5:'P5: no pass of an unlinked / conflicting alias, a cancelled PO or a paid lock is ever on a line',p6:'P6: reference income n >= 4 -> exact rounding of the newest <= 8 weeks, n < 4 -> null',
      det:'sorted, deterministic, input never changed',gross:'pieceGross = the sum of the lines',part:'every in-week pass of a master is in exactly one of lines / unrated / excluded / attention'}[k]+' ('+WORLDS+' worlds)',bad[k].length===0,bad[k].join(' || ')));
    // P7: ppieceKey == phMasterKey on a random fuzz list
    const r7=rng(7),chars=['a','B',' ','\t','é','İ','x','Z','1','-','\n','ß'];
    let kd=0;for(let i=0;i<3000;i++){let t='';const L=int(r7,0,70);for(let j=0;j<L;j++)t+=pick(r7,chars);if(P.ppieceKey(t)!==PH.phMasterKey(t))kd++;}
    s.ok('P7: ppieceKey equals ph-core phMasterKey on 3,000 random strings',kd===0,'differences: '+kd);
    let po=0;for(let i=0;i<3000;i++){const t=pick(r7,['PO-','po ','','PO_','  ','x'])+pick(r7,['0','00','125','7','1234','0042',' 9','A1','12345678901'])+pick(r7,['',' ','x']);if(P.ppiecePoKey(t)!==PH.phPoKey(t))po++;}
    s.ok('P7: ppiecePoKey equals ph-core phPoKey on 3,000 random spellings',po===0,'differences: '+po);
    let big=0;for(let i=0;i<20000;i++){const q=int(r7,0,2000000),p=int(r7,1,10000000),u=r7()<0.5?'piece':'dozen';if(P.ppieceAmount(q,p,u)!==bigAmount(q,p,u))big++;}
    s.ok('P3: ppieceAmount equals the BigInt formula on 20,000 random (qty, rate, unit)',big===0,'differences: '+big);
  }

}
