/* ─────────────────────────────────────────────────────────────────────────
   tests/po-flow-core.test.js — js/po-flow.js, the PO flow redesign's pure core (Phase 1).

   What this holds: a PO with no `flow:2` is ALWAYS legacy (never draft), over every legacy
   shape; the six state rules in their order, with the unread / repair cases; the 48-hour
   entry clock (Sunday skipped hour for hour) against hand-derived examples, an independent
   minute-by-minute reference, and three time zones; the chip labels; who may create; the
   bundle split parser and even split; the fallback without ph-core; purity; and that NOTHING
   else in js/ references these functions yet (Phase 1 is inert).

   Hand derivations (PKT, Sunday never works; weeks of Dec 2026: Mon 14 ... Sun 20, Mon 21):
     Mon 10:00      14h left of Monday -> 34 to go; Tue 24 -> 10; Wed 10:00.
     Fri 15:00      9h of Friday -> 39; Sat 24 -> 15; Sun skipped; Mon 15 -> Mon 15:00.
     Sat 09:00      15h -> 33; Sun skipped; Mon 24 -> 9; Tue 09:00.
     Sun 14:00      Sunday skipped to Mon 00:00; Mon 24 -> 24; Tue 24 -> 0; Wed 00:00.
     Thu 18:00, Fri a skip day: 6h of Thu -> 42; Fri skipped; Sat 24 -> 18; Sun skipped;
                    Mon 18h -> Mon 18:00. (The brief's example is right as written.)
     Fri 15:00, Sat an off weekday: 9h -> 39; Sat, Sun skipped; Mon 24 -> 15; Tue 15:00.
   Fixtures are objects shaped like pos documents, not live POs.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const cp=require('child_process');
const {suite,ROOT}=require('./harness');
const FILE=process.env.POF_FILE||path.join(ROOT,'js/po-flow.js');
const F=require(FILE);
const PH=require('../js/ph-core.js');
const J=v=>JSON.stringify(v);
const pkt=(y,m,d,h,mi)=>Date.UTC(y,m-1,d,(h||0)-5,mi||0);
const fmt=ms=>{const d=new Date(ms+5*3600000);return d.toISOString().slice(0,16).replace('T',' ');};
const NAMES=['poFlowState','phEntryDue','poFlowLabel','poCanCreate','poCanCreateNow','poFlowIsPc','poEntrySplitParse'];

module.exports=async function(){
  const s=suite('po-flow-core');

  s.section('legacy: no flow:2 is ALWAYS legacy, never a draft');
  const legacy=[
    ['no status, no stage',{id:'PO-001',ts:1}],
    ['reserved',{id:'PO-004',poStatus:'reserved',currentStage:null}],
    ['reserved with rolls',{id:'PO-005',poStatus:'reserved',fabrics:[{rollCodes:['R1']}]}],
    ['in_production at cutting',{id:'PO-006',poStatus:'in_production',currentStage:'cutting',releasedAt:1791000000000}],
    ['in_production stitching',{id:'PO-009',poStatus:'in_production',currentStage:'stitching',stages:{cutting:{done:true}}}],
    ['cancelled',{id:'PO-010',poStatus:'cancelled'}],
    ['completed',{id:'PO-011',poStatus:'complete',currentStage:'completed',cutAt:'2026-10-01T00:00:00Z'}],
    ['bare-digit id',{id:'125',poStatus:'reserved'}],
    ['flow 1',{id:'PO-012',flow:1,poStatus:'reserved'}],
    ['flow "2" (a string)',{id:'PO-013',flow:'2',poStatus:'reserved'}],
    ['flow true',{id:'PO-014',flow:true,poStatus:'reserved'}],
    ['flow 2.0001',{id:'PO-015',flow:2.0001}],
    ['flow null',{id:'PO-016',flow:null}]
  ];
  const passes=[{gpType:'fabric',poId:'PO-004',ts:1}];
  legacy.forEach(r=>{
    s.eq(r[0]+': legacy',J(F.poFlowState(r[1],{passes,now:2e12})),J({model:'legacy'}));
    s.eq(r[0]+': legacy even with no options',J(F.poFlowState(r[1])),J({model:'legacy'}));
    s.eq(r[0]+': no flow label',F.poFlowLabel(F.poFlowState(r[1],{})),null);
  });
  ['x',null,undefined,5,[],'PO-1'].forEach(x=>s.eq('junk po '+J(x)+' is legacy, not a throw',J(F.poFlowState(x,{})),J({model:'legacy'})));

  s.section('flow:2 states, in the order the rules say');
  const NOW=pkt(2026,12,14,12);
  const f2=o=>Object.assign({id:'PO-200',flow:2,ts:NOW-86400000},o||{});
  const st=(po,o)=>F.poFlowState(po,Object.assign({passes:[],now:NOW,settings:null},o||{}));
  s.eq('cancelled',st(f2({poStatus:'cancelled'})).state,'cancelled');
  s.eq('cancelled beats a finished cut',st(f2({poStatus:'cancelled',cutAt:'2026-12-01'})).state,'cancelled');
  s.eq('live by stages.cutting.done',st(f2({poStatus:'in_production',currentStage:'bundling',stages:{cutting:{done:true}}})).state,'live');
  s.eq('live by cutAt',st(f2({poStatus:'in_production',currentStage:'cutting',cutAt:'2026-12-10T10:00:00Z'})).state,'live');
  s.eq('live beats in_progress',st(f2({poStatus:'in_production',currentStage:'cutting',stages:{cutting:{done:true}}})).state,'live');
  s.eq('done:false is not live',st(f2({poStatus:'in_production',currentStage:'cutting',entryStartedAt:NOW-3600000,stages:{cutting:{done:false}}})).state,'in_progress');
  {
    const a=st(f2({poStatus:'in_production',currentStage:'cutting',entryStartedAt:NOW-3600000,releasedAt:NOW-9e6}));
    s.eq('in progress',a.state,'in_progress');
    s.eq('start = entryStartedAt first',a.startMs,NOW-3600000);
    const b=st(f2({poStatus:'in_production',currentStage:'cutting',releasedAt:NOW-9e6}));
    s.eq('start falls back to releasedAt',b.startMs,NOW-9e6);
    s.eq('an ISO start is read',st(f2({poStatus:'in_production',currentStage:'cutting',entryStartedAt:new Date(NOW-7200000).toISOString()})).startMs,NOW-7200000);
    const c=st(f2({poStatus:'in_production',currentStage:'cutting'}));
    s.ok('no start at all: in progress, nothing overdue, no due',c.state==='in_progress'&&c.startMs===null&&c.overdue===false&&c.due===null);
  }
  s.eq('in_production at another stage with no cut is unknown',st(f2({poStatus:'in_production',currentStage:'stitching'})).state,'unknown');
  s.eq('a status nobody knows is unknown',st(f2({poStatus:'weird'})).state,'unknown');
  s.eq('reserved WITH a stage is unknown',st(f2({poStatus:'reserved',currentStage:'cutting'})).state,'unknown');
  s.eq('draft: reserved, no stage, no pass',st(f2({poStatus:'reserved'})).state,'draft');
  s.eq('draft with currentStage null',st(f2({poStatus:'reserved',currentStage:null})).state,'draft');
  s.section('flow:2 repair: reserved but a fabric pass exists, and the "not read" case');
  {
    const u=F.poFlowState(f2({poStatus:'reserved'}),{passes:null,now:NOW});
    s.ok('passes not read: draft, repair unread, never guessed in_progress',u.state==='draft'&&u.repair==='unread',J(u));
    const u2=F.poFlowState(f2({poStatus:'reserved'}),{now:NOW});
    s.ok('no passes option at all is the same: unread',u2.state==='draft'&&u2.repair==='unread');
    const mk=(over)=>Object.assign({gpType:'fabric',poId:'PO-200',ts:NOW-5e6},over||{});
    const r=st(f2({poStatus:'reserved'}),{passes:[mk()]});
    s.ok('a fabric pass names this PO: in progress, repair start',r.state==='in_progress'&&r.repair==='start',J(r));
    s.eq('start = that pass ts',r.startMs,NOW-5e6);
    const two=st(f2({poStatus:'reserved'}),{passes:[mk({ts:NOW-1e6}),mk({ts:NOW-8e6}),mk({ts:NOW-3e6})]});
    s.eq('start = the EARLIEST pass ts',two.startMs,NOW-8e6);
    s.eq('a bare-digit poId matches (200)',st(f2({poStatus:'reserved'}),{passes:[mk({poId:'200'})]}).state,'in_progress');
    s.eq('a padded poId matches (0200)',st(f2({poStatus:'reserved'}),{passes:[mk({poId:'PO-0200'})]}).state,'in_progress');
    s.eq('a voided pass does not count',st(f2({poStatus:'reserved'}),{passes:[mk({voided:{at:1,by:'x',reason:'y'}})]}).state,'draft');
    s.eq('an outward (non-fabric) pass does not count',st(f2({poStatus:'reserved'}),{passes:[mk({gpType:'garments'})]}).state,'draft');
    s.eq('another PO\'s pass does not count',st(f2({poStatus:'reserved'}),{passes:[mk({poId:'PO-201'})]}).state,'draft');
    s.eq('a pass with junk poId does not count',st(f2({poStatus:'reserved'}),{passes:[mk({poId:'Sample'}),mk({poId:null})]}).state,'draft');
    s.eq('junk entries in the list do not throw',st(f2({poStatus:'reserved'}),{passes:[null,'x',5,mk()]}).state,'in_progress');
    s.eq('a matching pass with no readable ts still proves a start',J([st(f2({poStatus:'reserved'}),{passes:[mk({ts:'junk'})]}).state,st(f2({poStatus:'reserved'}),{passes:[mk({ts:'junk'})]}).startMs]),J(['in_progress',null]));
    s.eq('a PO with an unusable id never matches a pass',st({flow:2,id:'Sample',poStatus:'reserved'},{passes:[mk({poId:'Sample'})]}).state,'draft');
  }
  s.section('flow:2 flags: overdue (clock), stale (information), onHold (independent)');
  {
    const start=pkt(2026,12,14,10);                  // Mon 10:00 -> due Wed 10:00
    const po=f2({poStatus:'in_production',currentStage:'cutting',entryStartedAt:start});
    const at=(h,d)=>st(po,{now:pkt(2026,12,d||16,h)});
    s.eq('due is Wed 10:00 PKT',fmt(at(9).due),'2026-12-16 10:00');
    s.ok('before due: not overdue',at(9).overdue===false);
    s.ok('exactly at due: not overdue',at(10).overdue===false);
    s.ok('a minute after due: overdue',st(po,{now:pkt(2026,12,16,10,1)}).overdue===true);
    s.ok('no clock passed: never overdue',F.poFlowState(po,{passes:[]}).overdue===false);
    s.ok('overdue only for in_progress (a live PO has none)',st(f2({poStatus:'in_production',stages:{cutting:{done:true}}}),{now:pkt(2027,1,1,0)}).overdue===false);
    s.eq('onHold is passed through',st(po,{onHold:true}).onHold,true);
    s.ok('hold does not pause the clock (due the same)',st(po,{onHold:true}).due===st(po,{}).due);
    s.eq('settings read = calKnown true',st(po,{settings:{}}).calKnown,true);
    s.eq('settings unread = calKnown false',st(po,{settings:null}).calKnown,false);
    const d0=f2({poStatus:'reserved',ts:NOW-7*86400000});
    s.ok('a draft exactly 7 days old is stale',st(d0).stale===true);
    s.ok('a draft 7 days less 1 ms is not',st(f2({poStatus:'reserved',ts:NOW-7*86400000+1})).stale===false);
    s.ok('stale is for drafts only',st(f2({poStatus:'in_production',currentStage:'cutting',ts:NOW-9*86400000,entryStartedAt:NOW-1000})).stale===false);
  }

  s.section('phEntryDue: the 48 hour clock, Sunday skipped hour for hour');
  const due=(start,settings)=>F.phEntryDue(start,settings).due;
  s.eq('Mon 10:00 -> Wed 10:00',fmt(due(pkt(2026,12,14,10),null)),'2026-12-16 10:00');
  s.eq('Fri 15:00 -> Mon 15:00',fmt(due(pkt(2026,12,18,15),null)),'2026-12-21 15:00');
  s.eq('Sat 09:00 -> Tue 09:00',fmt(due(pkt(2026,12,19,9),null)),'2026-12-22 09:00');
  s.eq('Sun 14:00 -> Wed 00:00',fmt(due(pkt(2026,12,20,14),null)),'2026-12-23 00:00');
  s.eq('Thu 18:00 with Friday a skip day -> Mon 18:00',fmt(due(pkt(2026,12,17,18),{skipDays:['2026-12-18']})),'2026-12-21 18:00');
  s.eq('Fri 15:00 with Saturday an off weekday -> Tue 15:00',fmt(due(pkt(2026,12,18,15),{offWeekdays:[6]})),'2026-12-22 15:00');
  s.eq('Sunday midnight edge: Sat 23:30 -> Tue 23:30? (30m Sat, Sun skipped, Mon 24h, Tue 23.5h)',fmt(due(pkt(2026,12,19,23,30),null)),'2026-12-22 23:30');
  s.eq('settings null = Sunday only, calKnown false',J(F.phEntryDue(pkt(2026,12,14,10),null)),J({due:pkt(2026,12,16,10),calKnown:false}));
  s.eq('settings {} = Sunday only, calKnown true',F.phEntryDue(pkt(2026,12,14,10),{}).calKnown,true);
  s.eq('a junk start gives no due',J(F.phEntryDue('x',null)),J({due:null,calKnown:false}));
  s.eq('NaN start gives no due',F.phEntryDue(NaN,{}).due,null);
  s.eq('a calendar of only off days and Sunday cannot loop forever',F.phEntryDue(pkt(2026,12,14,10),{offWeekdays:[1,2,3,4,5,6]}).due,null);
  // Independent reference: minute by minute, 2880 working minutes, no shared code with the module.
  {
    let seed=7;const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;};
    const refDue=(start,off,skip)=>{
      let left=48*60,t=start;
      while(left>0){
        const k=t+5*3600000,dayNum=Math.floor(k/86400000),wd=(((dayNum+4)%7)+7)%7;
        const ds=new Date(dayNum*86400000).toISOString().slice(0,10);
        const work=wd!==0&&off.indexOf(wd)<0&&skip.indexOf(ds)<0;
        if(work)left--;
        t+=60000;
      }
      return t;
    };
    let bad=0,n=0;
    for(let i=0;i<300;i++){
      const start=pkt(2026,12,1,0)+Math.floor(rnd()*40*24*60)*60000;
      const off=rnd()<0.3?[1+Math.floor(rnd()*6)]:[];
      const skip=[];for(let j=0;j<Math.floor(rnd()*4);j++)skip.push(new Date(pkt(2026,12,1,12)+Math.floor(rnd()*45)*86400000).toISOString().slice(0,10));
      const want=refDue(start,off,skip),got=due(start,{offWeekdays:off,skipDays:skip});
      n++;if(want!==got){bad++;if(bad<4)s.ok('reference mismatch '+fmt(start)+' off '+off+' skip '+skip,false,fmt(want)+' vs '+fmt(got));}
    }
    s.ok(n+' random starts/calendars equal a minute-by-minute reference',bad===0);
    // additivity: a start at the due of another continues the clock
    const a=pkt(2026,12,15,9),d1=due(a,null);
    s.ok('the clock is monotonic: a later start never gets an earlier due',due(a+3600000,null)>=d1);
  }
  s.section('phEntryDue: identical under every time zone (child processes)');
  {
    const probe="const F=require("+J(FILE)+");const p=(y,m,d,h)=>Date.UTC(y,m-1,d,h-5);"+
      "console.log(JSON.stringify([F.phEntryDue(p(2026,12,14,10),null).due,F.phEntryDue(p(2026,12,18,15),null).due,F.phEntryDue(p(2026,12,19,9),{}).due,F.phEntryDue(p(2026,12,20,14),{offWeekdays:[6]}).due,F.phEntryDue(p(2026,12,17,18),{skipDays:['2026-12-18']}).due,F.poFlowState({flow:2,id:'PO-1',ts:p(2026,12,1,0),poStatus:'in_production',currentStage:'cutting',entryStartedAt:p(2026,12,14,10)},{now:p(2026,12,16,11),settings:{}})]));";
    const outs={};
    ['Asia/Karachi','UTC','America/Los_Angeles','Pacific/Kiritimati'].forEach(tz=>{
      const r=cp.spawnSync(process.execPath,['-e',probe],{env:Object.assign({},process.env,{TZ:tz}),encoding:'utf8'});
      outs[tz]=(r.stdout||'').trim();
      s.ok('TZ='+tz+': the child ran',outs[tz].length>10,(r.stderr||'').slice(0,200));
    });
    const vals=Object.keys(outs).map(k=>outs[k]);
    s.ok('all four zones give the identical answer',vals.every(v=>v===vals[0]),J(outs));
    s.ok('and it is the hand-derived Wed 10:00',JSON.parse(vals[0])[0]===pkt(2026,12,16,10));
  }

  s.section('labels');
  {
    const lab=(o,fl)=>F.poFlowLabel(Object.assign({model:'flow2'},o),fl);
    s.eq('draft',J(lab({state:'draft'})),J({main:'Draft',chips:[]}));
    s.eq('in progress',J(lab({state:'in_progress'})),J({main:'In progress',chips:[]}));
    s.eq('live',J(lab({state:'live'})),J({main:'Live',chips:[]}));
    s.eq('in progress + overdue + hold: two separate chips',J(lab({state:'in_progress',overdue:true,onHold:true})),J({main:'In progress',chips:['Overdue','On hold']}));
    s.eq('flags can be passed separately',J(lab({state:'in_progress'},{overdue:true,onHold:false})),J({main:'In progress',chips:['Overdue']}));
    s.eq('overdue is only an in-progress chip',J(lab({state:'live',overdue:true})),J({main:'Live',chips:[]}));
    s.eq('a draft can be on hold',J(lab({state:'draft',onHold:true})),J({main:'Draft',chips:['On hold']}));
    s.eq('unknown',lab({state:'unknown'}).main,'Unknown');
    s.eq('legacy is null',F.poFlowLabel({model:'legacy'}),null);
    s.eq('junk is null',F.poFlowLabel(null),null);
  }

  s.section('who may create a PO');
  ['afnan','ammar','mustafa'].forEach(u=>s.eq(u+' may',F.poCanCreate(u),true));
  ['arfat','uzaib','raees','umair','abbas','haris','daniyal','sami','claude','','Afnan','AFNAN',' afnan',null,undefined,5,{u:'afnan'}].forEach(u=>s.eq(J(u)+' may not',F.poCanCreate(u),false));
  s.eq('the wrapper without a session is false',F.poCanCreateNow(),false);
  s.eq('and the PC check fails closed with no browser',F.poFlowIsPc(),false);
  {
    // the page's globals: a session and a browser
    const ctx={session:{u:'mustafa'},navigator:{userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120'},window:{innerWidth:1440},console};
    vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-core.js'),'utf8')+'\n'+fs.readFileSync(FILE,'utf8')+';this.__x={a:poCanCreateNow(),b:poFlowIsPc()};',ctx);
    s.eq('in a page: Mustafa may (session read)',ctx.__x.a,true);
    ctx.session={u:'arfat'};s.eq('in a page: Arfat may not',vm.runInContext('poCanCreateNow()',ctx),false);
    ctx.window.innerWidth=800;s.eq('a narrow window is not a PC',vm.runInContext('poFlowIsPc()',ctx),false);
    ctx.window.innerWidth=1440;ctx.navigator.userAgent='Mozilla/5.0 (iPhone; CPU iPhone OS 17) Mobile';s.eq('a phone user agent is not a PC',vm.runInContext('poFlowIsPc()',ctx),false);
    ctx.navigator.userAgent='Mozilla/5.0 (Windows NT 10.0) Chrome/120';s.eq('a desktop is a PC',vm.runInContext('poFlowIsPc()',ctx),true);
    Object.defineProperty(ctx.navigator,'userAgent',{get(){throw new Error('blocked');}});s.eq('a browser that throws on the user agent fails closed',vm.runInContext('poFlowIsPc()',ctx),false);
  }

  s.section('bundle split');
  const P=F.poEntrySplitParse;
  s.eq('9-8-6',J(P('9-8-6')),'[9,8,6]');
  s.eq('any non-digit run separates: "9, 8 / 6"',J(P('9, 8 / 6')),'[9,8,6]');
  s.eq('spaces: "20 20 20"',J(P('20 20 20')),'[20,20,20]');
  s.eq('a single number',J(P('25')),'[25]');
  s.eq('leading zeros read as the number: "09-08"',J(P('09-08')),'[9,8]');
  s.eq('empty -> []',J(P('')),'[]');
  s.eq('blank -> []',J(P('   ')),'[]');
  s.eq('null -> []',J(P(null)),'[]');
  s.ok('a 0 is an error',!!P('9-0-6').error);
  s.ok('"0" alone is an error',!!P('0').error);
  s.ok('junk with no digits is an error',!!P('abc').error);
  s.ok('only separators is an error',!!P('---').error);
  s.ok('an absurdly large number is an error',!!P('9'+'9'.repeat(25)).error);
  s.eq('a number in text is still read: "9 bundles"',J(P('9 bundles')),'[9]');
  s.eq('a number input (not a string) works',J(P(12)),'[12]');
  s.section('without ph-core (no globals, no require): a tested fallback');
  {
    const ctx={console};vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(FILE,'utf8')+';this.__F={poFlowState,phEntryDue,poFlowIsPc,poCanCreate};',ctx);
    const G=ctx.__F;
    const po={flow:2,id:'PO-200',poStatus:'reserved',ts:1};
    const r=G.poFlowState(po,{passes:[{gpType:'fabric',poId:'200',ts:1791000000000}],now:1791000000000});
    s.ok('the digit-spelling match still works',r.state==='in_progress'&&r.repair==='start',J(r));
    s.eq('Sunday still skipped (Fri 15:00 -> Mon 15:00)',fmt(G.phEntryDue(pkt(2026,12,18,15),null).due),'2026-12-21 15:00');
    s.eq('an off weekday still honoured without ph-core',fmt(G.phEntryDue(pkt(2026,12,18,15),{offWeekdays:[6]}).due),'2026-12-22 15:00');
    s.eq('the PC check fails closed',G.poFlowIsPc(),false);
  }

  s.section('inert and pure');
  {
    const src=fs.readFileSync(path.join(ROOT,'js/po-flow.js'),'utf8');
    s.ok('no clock, DOM, Firestore or session write in the core',!/Date\.now|new Date\(\)|document\.|getDoc|setDoc|updateDoc|runTransaction|localStorage|fetch\(/.test(src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'')));
    const fsAll=fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js')&&f!=='po-flow.js');
    const hits=[];
    fsAll.forEach(f=>{const t=fs.readFileSync(path.join(ROOT,'js',f),'utf8');NAMES.forEach(n=>{if(new RegExp('\\b'+n+'\\b').test(t))hits.push(f+':'+n);});});
    // PO flow redesign Phase 2 (14 Dec 2026), a deliberate change: Phase 1 was inert (no caller at all); Phase 2 wires the READERS. The assertion now holds the
    // wiring to what Phase 2 means: outside comments only js/por-core.js and js/pos.js name these functions, and every use is behind a `typeof NAME` ('function') guard
    // (por-core and pos.js load before po-flow.js, and a build without it must still work). Anything else referencing them fails here.
    const strip=t=>t.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:'"\\])\/\/.*$/gm,'$1');
    const code=[];
    fsAll.forEach(f=>{const t=strip(fs.readFileSync(path.join(ROOT,'js',f),'utf8'));NAMES.forEach(n=>{if(new RegExp('\\b'+n+'\\b').test(t))code.push(f+':'+n);});});
    const ALLOWED=['shared.js','po-work-core.js','po-new.js','po-suggest.js','por-core.js','pos.js','po-entry.js','po-flow-create.js','ph-mod-cutting.js','po-registry.js','po-track.js','por-screens.js','po-outside.js','ph-mod-stitching.js','po-trims.js'];   // 27 Dec 2026: "Where is it now?" (who may say it)   // WP11 (16 Dec 2026): the cutting floor's data-entry list (the typeof-guard test below holds each use)   // Phase 3 (15 Dec 2026): the data-entry screen; Phase 4: the creation writer (poCanCreate)
    s.ok('outside comments only the Phase 2 readers, the Phase 3 data-entry screen, the Phase 4 creation writer and the WP11 data-entry list (js/shared.js for the menu, js/por-core.js, js/pos.js, js/po-work-core.js, js/po-new.js, js/po-suggest.js, js/po-entry.js, js/po-flow-create.js, js/ph-mod-cutting.js, js/po-registry.js, js/po-track.js, js/por-screens.js, js/po-outside.js, js/ph-mod-stitching.js, js/po-trims.js) name its functions',code.every(h=>ALLOWED.indexOf(h.split(':')[0])>=0),J(code));
    s.ok('and every such use is behind a typeof guard in the same file (not js/po-work-core.js, js/po-new.js and js/po-suggest.js, 26 Dec 2026: they load last and are nothing without them; nor js/po-outside.js, the same; nor js/ph-mod-cutting.js  and js/ph-mod-stitching.js, which are loaded after js/po-flow.js and only draw its POs)',code.filter(h=>!/^(po-(work-core|new|suggest|outside)|ph-mod-(cutting|stitching))\.js:/.test(h)).every(h=>{const [f,n]=h.split(':');const t=strip(fs.readFileSync(path.join(ROOT,'js',f),'utf8'));return new RegExp("typeof\\s+"+n+"\\s*[!=]==\\s*'function'").test(t);}),J(code));
    s.ok('index.html loads it once, after ph-core',(()=>{const h=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');const a=h.indexOf('/js/ph-core.js'),b=h.indexOf('/js/po-flow.js');return a>0&&b>a&&h.indexOf('/js/po-flow.js',b+1)<0;})());
    s.ok('sw.js precaches it',/'\/js\/po-flow\.js'/.test(fs.readFileSync(path.join(ROOT,'sw.js'),'utf8')));
    const fr=Object.freeze({flow:2,id:'PO-9',poStatus:'in_production',currentStage:'cutting',stages:Object.freeze({cutting:Object.freeze({done:false})}),entryStartedAt:NOW});
    let threw=false;try{F.poFlowState(fr,{passes:Object.freeze([]),now:NOW,settings:Object.freeze({offWeekdays:Object.freeze([6]),skipDays:Object.freeze([])})});}catch(e){threw=true;}
    s.ok('frozen input is never mutated (and never throws)',!threw);
    ['poFlowState','phEntryDue','poFlowLabel','poCanCreate','poEntrySplitParse'].forEach(n=>{let t=false;[undefined,null,{},[],'x',NaN,-1].forEach(a=>{try{F[n](a,a);}catch(e){t=true;}});s.ok(n+' is total (junk in, never a throw)',!t);});
  }
  return s;
};
