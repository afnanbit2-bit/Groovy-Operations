/* Phase E / E2 (Dec 2026): js/piece-weekly.js, the "Weekly by master" view in the Cutting / Issue Registry, run over the harness.
   The real renderer is driven: the registry hook in js/fabric.js, the entry button, the panel for a fixture world, week navigation, every
   honest state (gatepasses failed / not loaded, pos failed, no counting code, a throwing core, offline), the audience rules, the stored-XSS
   boundary and a seeded fuzz of 300 worlds against an independent tally.
   THE COUNTING CORE: js/piece-core.js is E1's file. When it exists the suite runs against it as well as against a faithful local stub of
   the plan (section 3) kept in this file; the stub is always run. It is injected into the vm, so it needs no file.
   NOT proved: a real browser or phone (tests/smoke-layout.js fragments do geometry), real Firestore, real cutting volumes. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite,ROOT,loadApp}=harness;
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/piece-weekly.js');
const FABRIC_SRC=read('js/fabric.js');
const CSS=read('css/main.css').replace(/\r/g,'');
const J=JSON.stringify;
const FIXED=Date.UTC(2026,11,9,7,0,0);       // Wed 9 Dec 2026 12:00 PKT; the current week is Mon 7 Dec .. Sun 13 Dec
const REAL_CORE=fs.existsSync(path.join(ROOT,'js/piece-core.js'));
const HOSTILE_NAME='<img src=x onerror=alert(1)>';
const HOSTILE_PO='<script>alert(2)</script>';
const HOSTILE_ART='\'"><b>x';
const HOSTILE_GP='GP-"><i>';

/* ── a faithful stub of the plan's section 3 signatures (used when js/piece-core.js is absent and ALWAYS as the baseline) ───────────── */
function stubCore(g){
  const pad=x=>String(x).padStart(2,'0');
  const realDay=s=>{if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const y=+s.slice(0,4),m=+s.slice(5,7),d=+s.slice(8,10);const t=new Date(Date.UTC(y,m-1,d));return t.getUTCFullYear()===y&&t.getUTCMonth()===m-1&&t.getUTCDate()===d;};
  const fmt=t=>{const d=new Date(t);return d.getUTCFullYear()+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate());};
  const num=day=>Math.round(Date.UTC(+day.slice(0,4),+day.slice(5,7)-1,+day.slice(8,10))/86400000);
  const whole=x=>typeof x==='number'&&isFinite(x)&&Math.floor(x)===x&&x>=0;
  g.ppieceKey=n=>String(n==null?'':n).replace(/\s+/g,' ').trim().slice(0,40).toLowerCase();
  g.ppieceDayOf=gp=>{if(realDay(gp.date))return gp.date;if(typeof gp.ts==='number'&&gp.ts>0&&isFinite(gp.ts))return fmt(gp.ts+5*3600000);return'';};
  g.ppieceWeekStart=day=>{if(!realDay(day))return null;const n=num(day);return fmt((n-((((n+3)%7)+7)%7))*86400000);};
  g.ppieceQty=gp=>{
    if(whole(gp.cutQty))return{qty:gp.cutQty,why:gp.cutQty===0?'zero-qty':''};
    if(Array.isArray(gp.sizeBreakdown)&&gp.sizeBreakdown.length&&gp.sizeBreakdown.every(s=>s&&whole(s.qty))){const t=gp.sizeBreakdown.reduce((a,s)=>a+s.qty,0);return{qty:t,why:t===0?'zero-qty':''};}
    return{qty:null,why:'bad-qty'};
  };
  // The plan has the map filter active piece employees; js/piece-core.js (E1, decision of the main session) leaves that to the caller
  // with ppieceAliasEligible. The stub follows the real file here, so the screen's own filtering is what the tests hold.
  g.ppieceAliasEligible=e=>!!e&&typeof e==='object'&&e.status!=='inactive'&&e.payType==='piece';
  g.ppieceAliasMap=emps=>{
    const by={},seen={};
    (emps||[]).forEach(e=>{if(!e)return;const k=g.ppieceKey(e.cutMasterAlias);if(!k)return;(seen[k]=seen[k]||[]).push(e._id||e.id);});
    const conflicts={};
    Object.keys(seen).forEach(k=>{if(seen[k].length>1)conflicts[k]=seen[k];else by[k]=seen[k][0];});
    return{byKey:by,conflicts};
  };
  const hasKey=(c,k)=>!c?false:(typeof c.has==='function'?c.has(k):(Array.isArray(c)?c.indexOf(k)>=0:!!c[k]));
  g.ppieceWeekly=(passes,opts)=>{
    opts=opts||{};
    const cells={},attention=[],order=passes.filter(p=>p&&p.gpType==='fabric').slice().sort((a,b)=>{const da=g.ppieceDayOf(a),db=g.ppieceDayOf(b);return da<db?-1:da>db?1:String(a.id)<String(b.id)?-1:1;});
    let tp=0,ti=0;
    order.forEach(p=>{
      const key=g.ppieceKey(p.cutMaster),day=g.ppieceDayOf(p),q=g.ppieceQty(p),pk=g.ppieceKey(p.poId);
      const att=why=>attention.push({gpId:p.id,why,day,master:String(p.cutMaster==null?'':p.cutMaster),poId:p.poId});
      if(!key){att('no-master');return;}
      if(!day){att('no-date');return;}
      if(q.qty===null){att('bad-qty');return;}
      const poKey=(/^(?:po[-_ ]?)?0*(\d{1,9})$/i.exec(String(p.poId||'').replace(/\s+/g,''))||[])[1];
      const canon=poKey?'PO-'+String(parseInt(poKey,10)).padStart(3,'0'):null;
      if(canon&&hasKey(opts.cancelledPoKeys,canon)){att('po-cancelled');return;}
      if(q.qty===0)att('zero-qty');
      const ws=g.ppieceWeekStart(day),ck=ws+'|'+key;
      const c=cells[ck]=cells[ck]||{weekStart:ws,key,name:String(p.cutMaster).replace(/\s+/g,' ').trim(),pieces:0,issues:0,days:{},byPo:{},linked:null,conflict:false};
      c.pieces+=q.qty;c.issues++;c.days[day]=(c.days[day]||0)+q.qty;
      const bk=String(p.poId==null?'':p.poId)+'|'+String(p.articleCode||'');
      const b=c.byPo[bk]=c.byPo[bk]||{poId:p.poId,articleCode:p.articleCode||'',pieces:0,gpIds:[]};
      b.pieces+=q.qty;b.gpIds.push(p.id);
      tp+=q.qty;ti++;
    });
    const am=opts.aliasMap||{byKey:{},conflicts:{}};
    const weeks={};
    Object.keys(cells).forEach(ck=>{
      const c=cells[ck];
      c.linked=Object.prototype.hasOwnProperty.call(am.byKey||{},c.key)?am.byKey[c.key]:null;
      c.conflict=Object.prototype.hasOwnProperty.call(am.conflicts||{},c.key);
      c.byPo=Object.keys(c.byPo).map(k=>c.byPo[k]);
      const w=weeks[c.weekStart]=weeks[c.weekStart]||{weekStart:c.weekStart,weekEnd:fmt((num(c.weekStart)+6)*86400000),masters:[]};
      w.masters.push(c);
    });
    return{weeks:Object.keys(weeks).sort().map(k=>weeks[k]),attention,totals:{pieces:tp,issues:ti}};
  };
}

/* ── fixtures: fake people only ─────────────────────────────────────────────────────────────────────────────────────────────────── */
const USERS={
  afnan:{u:'afnan',name:'Afnan',role:'owner'},mustafa:{u:'mustafa',name:'Mustafa',role:'manager'},
  arfat:{u:'arfat',name:'Arfat',role:'manager'},raees:{u:'raees',name:'Raees',role:'store'},
  uzaib:{u:'uzaib',name:'Uzaib',role:'viewer'},asghar:{u:'asghar',name:'Asghar',role:'worker'}
};
function P(o){return Object.assign({gpType:'fabric',articleCode:'ART-1',articleName:'Tee',ts:0},o);}
function passes(){
  return[
    P({id:'GP-101',date:'2026-12-07',cutMaster:'Master B',poId:'PO-201',cutQty:100,articleCode:'ART-1'}),
    P({id:'GP-102',date:'2026-12-08',cutMaster:'master  b',poId:'PO-202',cutQty:50,articleCode:'ART-2'}),
    P({id:'GP-103',date:'2026-12-09',cutMaster:'Master C',poId:'203',cutQty:70,articleCode:'ART-3'}),
    P({id:'GP-104',date:'2026-12-09',cutMaster:'Master D',poId:'PO-204',cutQty:30}),
    P({id:'GP-105',date:'2026-12-10',cutMaster:'Master X',poId:'PO-205',cutQty:40}),
    P({id:'GP-106',date:'2026-12-08',cutMaster:'',poId:'PO-206',cutQty:10}),                       // attention: no master
    P({id:'GP-107',date:'',ts:0,cutMaster:'Master B',poId:'PO-206',cutQty:11}),                    // attention: no date
    P({id:'GP-108',date:'2026-12-09',cutMaster:'Master B',poId:'PO-206',cutQty:'abc'}),            // attention: bad quantity
    P({id:'GP-109',date:'2026-12-09',cutMaster:'Master B',poId:'PO-207',cutQty:60}),               // attention: cancelled PO
    P({id:'GP-110',date:'2026-12-09',cutMaster:'Master B',poId:'PO-208',cutQty:0}),                // counted as 0, listed zero-qty
    P({id:'GP-111',date:'2026-12-10',cutMaster:'Master B',poId:'PO-209',cutQty:20}),
    P({id:'GP-112',date:'2026-12-10',cutMaster:'Master B',poId:'PO-209',cutQty:25}),               // PO-209 has TWO passes
    P({id:HOSTILE_GP,date:'2026-12-11',cutMaster:HOSTILE_NAME,poId:HOSTILE_PO,cutQty:15,articleCode:HOSTILE_ART}),
    P({id:'GP-113',date:'2026-12-12',cutMaster:'constructor',poId:'PO-213',cutQty:3}),             // a master named like an Object.prototype member
    P({id:'GP-114',date:'2026-12-12',cutMaster:'__proto__',poId:'PO-213',cutQty:2}),
    P({id:'GP-201',date:'2026-12-01',cutMaster:'Master B',poId:'PO-210',cutQty:80}),               // previous week
    P({id:'GP-202',date:'2026-12-02',cutMaster:'Master C',poId:'PO-210',cutQty:5}),
    P({id:'GP-301',date:'2026-12-21',cutMaster:'Master B',poId:'PO-211',cutQty:5}),               // dated in the future
    P({id:'GP-401',date:'2026-06-01',cutMaster:'Master B',poId:'PO-212',cutQty:9}),               // older than 12 weeks
    {id:'GP-501',gpType:'garments',date:'2026-12-08',cutMaster:'Master B',poId:'PO-299',cutQty:999}
  ];
}
function pos(){
  return[
    {id:'PO-201',cutAt:'2026-12-08T10:00:00',cutQty:{S:50,M:50,L:0},poStatus:'in_production',currentStage:'bundling'},   // actual 100 = issue 100
    {id:'PO-202',cutAt:'2026-12-08T10:00:00',cutQty:{M:48},poStatus:'in_production',currentStage:'stitching'},            // actual 48 vs issue 50
    {id:'PO-203',qty:100,poStatus:'in_production',currentStage:'cutting'},                                                  // no cut recorded
    {id:'PO-207',poStatus:'cancelled',currentStage:'cutting'},
    {id:'PO-209',cutAt:'2026-12-09T10:00:00',cutQty:{M:45},poStatus:'in_production',currentStage:'stitching'}              // two passes: not compared
  ];
}
function emps(){
  return[
    {_id:'emp-a',name:'Employee A',payType:'piece',status:'active',cutMasterAlias:'Master B'},
    {_id:'emp-c',name:'Employee C',payType:'piece',status:'active',cutMasterAlias:'Master C'},
    {_id:'emp-d1',name:'Employee D1',payType:'piece',status:'active',cutMasterAlias:'Master D'},
    {_id:'emp-d2',name:'Employee D2',payType:'piece',status:'active',cutMasterAlias:'master d'},
    {_id:'emp-f',name:'Employee F',payType:'fixed',status:'active',cutMasterAlias:'Master X'},                             // fixed pay: not piece, so Master X is unlinked
    {_id:'emp-g',name:'Employee G',payType:'piece',status:'inactive',cutMasterAlias:'Master C'}                            // inactive: must not make Master C a conflict
  ];
}

/* ── an environment ──────────────────────────────────────────────────────────────────────────────────────────────────────────── */
function fakeClock(a,ms){a.ctx.Date=class extends Date{constructor(...x){if(x.length===0)super(ms);else super(...x);}static now(){return ms;}};}
function mkEnv(o){
  o=o||{};
  const files=[];
  if(!o.noPhCore)files.push('js/ph-core.js');
  const g=Object.assign({allPasses:passes(),allPOs:pos(),_posLoadFailed:[],hrmDataLoaded:true,allEmployees:emps()},o.globals||{});
  if(o.fabric){files.push('js/fabric.js');g._gpEsc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));g.allFabricInventory=[];g.allFabricMovements=[];g.XLSX={};}
  if(o.core==='real')files.push('js/piece-core.js');
  const a=loadApp({files,session:o.session===undefined?USERS.afnan:o.session,globals:g});
  if(o.core!=='real'&&o.core!=='none')vm.runInContext('('+stubCore.toString()+')(globalThis)',a.ctx);
  a.ctx._canViewPayroll=()=>!!(a.ctx.session&&['afnan','ammar','mustafa'].indexOf(a.ctx.session.u)>-1);
  if(o.session===null)a.ctx.session=null;
  vm.runInContext(o.src||SRC,a.ctx,{filename:'piece-weekly.js'});
  if(o.fabric&&o.noHook){/* the registry without piece-weekly loaded is covered by a separate env */}
  fakeClock(a,o.now||FIXED);
  a.ctx.window.fabRegEdit=function(id){a.edits.push(id);};
  a.edits=[];
  const E={a,R:c=>a.run(c)};
  E.open=()=>{E.R('pwkEntryHTML()');E.R('window.pwkToggle()');return E.html();};
  E.html=()=>a.el('pwk-host').innerHTML;
  return E;
}
const T=h=>String(h).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ');
const count=(h,s)=>h.split(s).length-1;
// the week actually shown: the label in the summary line (the picker's option text lists every week, so a text search proves nothing)
const WK=h=>(/pwk-weeksum"><b>([^<]*)<\/b>/.exec(h)||[])[1];

/* ── independent tally of what the screen should show for one week ────────────────────────────────────────────────────────────── */
function oracle(ps,cancelled,week){
  const pad=x=>String(x).padStart(2,'0');
  const fmt=t=>{const d=new Date(t);return d.getUTCFullYear()+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate());};
  const real=s=>{if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const y=+s.slice(0,4),m=+s.slice(5,7),d=+s.slice(8,10);const t=new Date(Date.UTC(y,m-1,d));return t.getUTCFullYear()===y&&t.getUTCMonth()===m-1&&t.getUTCDate()===d;};
  const wsOf=day=>{const n=Math.round(Date.UTC(+day.slice(0,4),+day.slice(5,7)-1,+day.slice(8,10))/86400000);return fmt((n-((((n+3)%7)+7)%7))*86400000);};
  const whole=x=>typeof x==='number'&&isFinite(x)&&Math.floor(x)===x&&x>=0;
  let pieces=0,issues=0;const att=[],masters=new Set();
  ps.filter(p=>p.gpType==='fabric').forEach(p=>{
    const key=String(p.cutMaster==null?'':p.cutMaster).replace(/\s+/g,' ').trim().slice(0,40).toLowerCase();
    const day=real(p.date)?p.date:(typeof p.ts==='number'&&p.ts>0?fmt(p.ts+5*3600000):'');
    let qty=null;
    if(whole(p.cutQty))qty=p.cutQty;
    else if(Array.isArray(p.sizeBreakdown)&&p.sizeBreakdown.length&&p.sizeBreakdown.every(s=>s&&whole(s.qty)))qty=p.sizeBreakdown.reduce((a,s)=>a+s.qty,0);
    const inWeek=day&&wsOf(day)===week;
    const m=/^(?:PO[-_]?)?0*([0-9]{1,9})$/i.exec(String(p.poId==null?'':p.poId).replace(/\s+/g,''));
    const canon=m&&parseInt(m[1],10)>0?'PO-'+String(parseInt(m[1],10)).padStart(3,'0'):null;
    if(!key||!day||qty===null||(canon&&cancelled.indexOf(canon)>=0)){if(!day||inWeek)att.push(p.id);return;}
    if(qty===0&&inWeek)att.push(p.id);
    if(inWeek){pieces+=qty;issues++;masters.add(key);}
  });
  return{pieces,issues,masters:masters.size,att:att.sort()};
}

/* ── the checks: one object of named booleans, run against a source string and a core ───────────────────────────────────────────── */
async function checks(src,core){
  const o={};
  const Z={src,core};
  // days and weeks
  {const E=mkEnv(Z);
    const wsRef=day=>{const n=Math.round(Date.UTC(+day.slice(0,4),+day.slice(5,7)-1,+day.slice(8,10))/86400000);return new Date((n-((((n+3)%7)+7)%7))*86400000).toISOString().slice(0,10);};
    o['week: starts Monday (checked against a first-principles Monday and ph-core phWeekStart for every day 1999-2101)']=(()=>{
      const days=[];for(let t=Date.UTC(1999,0,1);t<=Date.UTC(2101,11,31);t+=86400000)days.push(new Date(t).toISOString().slice(0,10));
      const got=E.R('('+J(days)+').map(d=>[_pwkWeekStart(d),phWeekStart(d)])');
      return got.every((r,i)=>r[0]===wsRef(days[i])&&r[0]===r[1]);})();
    o['week: Sat and Sun belong to the week that started on the Monday before']=E.R('[_pwkWeekStart("2026-12-12"),_pwkWeekStart("2026-12-13"),_pwkWeekStart("2026-12-14"),_pwkWeekStart("2026-12-07")]').join()==='2026-12-07,2026-12-07,2026-12-14,2026-12-07';
    o['week: a day that is not a real day is refused']=E.R('[_pwkWeekStart("2026-02-30"),_pwkWeekStart("2026-13-01"),_pwkWeekStart(""),_pwkWeekStart(null),_pwkWeekStart("12/05/2026")]').every(x=>x===null);
    const clk=ms=>{fakeClock(E.a,ms);return E.R('_pwkTodayPkt()');};
    o['today: is the PKT day, UTC+5 (23:59 UTC the day before is already tomorrow in PKT)']=clk(Date.UTC(2026,11,7,18,59,59))==='2026-12-07'&&clk(Date.UTC(2026,11,7,19,0,0))==='2026-12-08'&&clk(Date.UTC(2026,11,31,19,30,0))==='2027-01-01';
  }
  // the entry (audience, reset)
  {const E=mkEnv(Z);
    const h=E.R('pwkEntryHTML()');
    o['entry: a signed-in user gets the button and an empty host']=/id="pwk-open-btn"/.test(h)&&/id="pwk-host"/.test(h)&&/Weekly by master/.test(h)&&/aria-expanded="false"/.test(h);
    o['entry: every handler in the markup is a bare index call (no stored string inside an onclick)']=(h.match(/\son(?:click|change)="[^"]*"/g)||[]).every(x=>/^ onclick="window\.pwk\w+\(\)"$/.test(x));
    const E2=mkEnv(Z);E2.a.ctx.session=null;
    o['entry: no session gives no button (fails closed)']=E2.R('pwkEntryHTML()')===''&&E2.R('window.pwkToggle()')===undefined;
    const E3=mkEnv(Z);E3.R('pwkEntryHTML()');E3.R('window.pwkToggle()');
    o['entry: opening paints, closing empties the host']=E3.html().length>100&&(E3.R('window.pwkToggle()'),E3.html()==='');
    const E4=mkEnv(Z);E4.R('pwkEntryHTML()');E4.R('window.pwkToggle()');E4.R('window.pwkStep(1)');E4.R('pwkEntryHTML()');
    o['entry: each render of the registry starts closed on the current week']=E4.R('_pwk.open')===false&&E4.R('_pwk.week')==='';
  }
  // the panel for the fixture
  {const E=mkEnv(Z);const h=E.open();const t=T(h);
    o['basis: the loud line says issue quantity is a plan typed on the fabric issue and the pay basis, and that the actual cut is for comparison']=/FABRIC ISSUE/.test(h)&&/a plan made when the fabric was issued/.test(t)&&/piece pay would be based/.test(t)&&/actual cut/.test(t)&&/comparison only/.test(t);
    o['basis: no money anywhere on the screen']=!/\bRs\b|\bPKR\b|\brates?\b|salary|payslip/i.test(t);
    o['week: the current week is selected, labelled, and totalled from the cells']=WK(h)==='7 Dec to 13 Dec 2026'&&/7 Dec to 13 Dec 2026 \(this week\)/.test(t);
    const want=oracle(passes(),['PO-207'],'2026-12-07');
    const wsum=/<b>7 Dec to 13 Dec 2026<\/b> · ([\d,]+) pieces · ([\d,]+) issues? · ([\d,]+) masters?/.exec(h);
    o['week: pieces, issues and masters equal an independent tally of the counted passes ('+want.pieces+' / '+want.issues+' / '+want.masters+')']=!!wsum&&+wsum[1].replace(/,/g,'')===want.pieces&&+wsum[2].replace(/,/g,'')===want.issues&&+wsum[3].replace(/,/g,'')===want.masters;
    o['week: hand-checked, Master B is 195 pieces from 5 issues (100 + 50 + 0 + 20 + 25), and the other fabric type and the cancelled PO are not counted']=/Master B<\/span>[\s\S]*?<b>195<\/b> pieces<\/span><span><b>5<\/b> issues/.test(h);
    o['week: the name shows the first spelling seen, and "master  b" is the same master']=count(h,'class="pwk-mname"')===E.R('_pwk.view.masters.length')&&!/master b<\/span>/.test(h);
    o['masters: sorted by pieces, largest first']=(()=>{const n=E.R('_pwk.view.masters.map(m=>m.pieces)');return n.every((x,i)=>i===0||n[i-1]>=x);})();
    o['strip: seven day cells Mon..Sun per master; Master B Monday 100, Tuesday 50, Wednesday 0, Thursday 45']=(()=>{
      const card=h.split('class="pwk-master"').slice(1).find(c=>/>Master B</.test(c));
      if(!card)return false;
      const cells=card.match(/class="pwk-day[^"]*"[^>]*><span class="pwk-day-l">(\w+)<\/span><span class="pwk-day-d">(\d+)<\/span><span class="pwk-day-n">([^<]*)<\/span>/g)||[];
      const v=cells.map(c=>/pwk-day-l">(\w+)<[\s\S]*?pwk-day-n">([^<]*)</.exec(c)).map(m=>m[1]+':'+m[2]);
      return v.slice(0,7).join()==='Mon:100,Tue:50,Wed:-,Thu:45,Fri:-,Sat:-,Sun:-'.replace('Wed:-','Wed:-')&&cells.length===7;})();
    o['strip: a day with 0 pieces reads "-", never "0"']=!/pwk-day-n">0</.test(h);
    o['xss: hostile master, PO, article and pass id are escaped; no tag from data reaches the page']=h.indexOf('<img')===-1&&h.indexOf('<script')===-1&&h.indexOf('GP-"><i>')===-1&&h.indexOf("'\"><b>x")===-1;
    o['xss: the hostile master name is on the screen as text']=h.indexOf('&lt;img src=x onerror=alert(1)&gt;')>-1;
    o['xss: every handler is a bare number call or this.value on the select (nothing stored inside an onclick)']=(h.match(/\son(?:click|change)="[^"]*"/g)||[]).every(x=>/^ onclick="window\.pwk\w+\((-?\d*)\)"$/.test(x)||/^ onchange="window\.pwkWeek\(this\.value\)"$/.test(x));
    o['detail: hidden until a master is tapped']=!/class="pwk-po"/.test(h);
    o['link: an inactive employee with the same alias does not turn Master C into a conflict']=/Linked to Employee C/.test(h);
    // detail
    const iB=E.R('_pwk.view.masters.findIndex(m=>m.key==="master b")');
    E.R('window.pwkMaster('+iB+')');const hd=E.html();const td=T(hd);
    o['detail: tapping a master lists its POs and articles with the gate-pass ids, and flips aria-expanded']=/PO-201/.test(hd)&&/ART-1/.test(hd)&&/<span class="pwk-gp">GP-101<\/span>/.test(hd)&&/aria-expanded="true"/.test(hd);
    o['detail: tapping again hides it']=(E.R('window.pwkMaster('+iB+')'),!/class="pwk-po"/.test(E.html()));
    o['actual cut: one fabric pass and a recorded cut shows it with the difference (PO-202: 48 against 50)']=/PO-202<\/b>[\s\S]*?Actual cut recorded on the PO: <b>48<\/b> <span class="pwk-sub">\(2 fewer than the issue quantity\)/.test(hd);
    o['actual cut: equal to the issue quantity says so (PO-201)']=/PO-201<\/b>[\s\S]*?Actual cut recorded on the PO: <b>100<\/b> <span class="pwk-sub">\(same as the issue quantity\)/.test(hd);
    o['actual cut: a PO with two fabric issues is NOT compared, and says why (PO-209)']=/PO-209<\/b>[\s\S]*?Actual cut: not compared \(this PO has 2 fabric issues\)/.test(hd)&&!/recorded on the PO: <b>45</.test(hd);
    o['actual cut: a PO with no recorded cut (or not in the PO list) says "not recorded", never 0 (PO-208)']=/PO-208<\/b>[\s\S]*?Actual cut: not recorded/.test(hd);
    o['actual cut: the issue quantity is labelled as the count above']=/Issue quantity \(the count above\): <b>100<\/b>/.test(hd);
    const iK=E.R('_pwk.view.masters.findIndex(m=>m.key==="constructor")'),iQ=E.R('_pwk.view.masters.findIndex(m=>m.key==="__proto__")');
    E.R('window.pwkMaster('+iK+')');const hk=E.html();
    o['masters named like Object.prototype members ("constructor", "__proto__") are closed at first and tapping opens exactly that one']=iK>=0&&iQ>=0&&count(hk,'aria-expanded="true"')===1&&/PO-213/.test(hk)&&(E.R('window.pwkMaster('+iQ+')'),count(E.html(),'aria-expanded="true"')===2)&&(E.R('window.pwkMaster('+iK+')'),E.R('window.pwkMaster('+iQ+')'),count(E.html(),'aria-expanded="true"')===0);
    const iC=E.R('_pwk.view.masters.findIndex(m=>m.key==="master c")');
    E.R('window.pwkMaster('+iC+')');
    o['actual cut: bare-digit PO spelling "203" is matched to PO-203 and has no recorded cut: "not recorded"']=/203<\/b>[\s\S]*?Actual cut: not recorded/.test(E.html());
    o['actual cut: PO-203 is shown (as typed, or as the core\'s canonical key)']=/<b>(?:PO-)?203<\/b>/.test(E.html());
    // linking
    o['link: a payroll viewer sees the employee name, others only "Linked"']=/Linked to Employee A/.test(h)&&/Linked to Employee C/.test(h);
    o['link: two people with one alias: "Two people share this name", nobody linked']=/Two people share this name - nobody is linked/.test(h);
    o['link: a name no piece employee has is "Unlinked" (a fixed-pay employee does not link)']=/Unlinked - no employee has this name/.test(h)&&!/Linked to Employee F/.test(h);
    const E2=mkEnv(Z,{});E2.a.ctx.session=USERS.arfat;const h2=E2.open();
    o['link: a non-payroll viewer sees only "Linked", no employee name anywhere']=/pwk-badge-ok">Linked</.test(h2)&&!/Employee [A-Z]/.test(h2);
    const E3=mkEnv({src,core,globals:{hrmDataLoaded:false}});const h3=E3.open();
    o['link: employee list not loaded: no badges, and the screen says linking was not checked']=!/pwk-badge/.test(h3)&&/Linking to employees was not checked/.test(T(h3));
    // attention
    o['attention: no master, no date, bad quantity, cancelled PO and a zero quantity are all listed with the pass id']=['GP-106','GP-107','GP-108','GP-109','GP-110'].every(id=>h.indexOf('<span class="pwk-gp">'+id+'</span>')>-1);
    o['attention: each reason is said in words']=/No cutting master named/.test(t)&&/No date on the issue/.test(t)&&/Quantity missing or not a whole number/.test(t)&&/PO is cancelled - not counted/.test(t)&&/Quantity is 0 \(counted as 0 pieces\)/.test(t);
    o['attention: a cancelled PO\'s pass is not in any master\'s count (Master B is 195, not 255)']=!/<b>255<\/b>/.test(h);
    o['attention: the count in the heading matches the rows']=(()=>{const m=/Needs attention \((\d+)\)/.exec(h);return !!m&&+m[1]===count(h,'class="pwk-att"');})();
    o['attention: owner / manager gets an Edit button per row, and it opens the registry edit for that pass id']=(()=>{
      const ids=E.R('_pwk.view.attention.map(a=>a.gpId)');const i=ids.indexOf('GP-108');
      if(count(h,'class="btn-outline pwk-edit"')!==ids.length)return false;
      E.R('window.pwkEditPass('+i+')');return E.a.edits.join()==='GP-108';})();
    const EV=mkEnv(Z);EV.a.ctx.session=USERS.uzaib;const hv=EV.open();
    o['attention: a viewer sees the list but no Edit button, and the handler refuses']=/GP-108/.test(hv)&&!/pwk-edit/.test(hv)&&(EV.R('window.pwkEditPass(0)'),EV.a.edits.length===0&&EV.a.state.toasts.length===1);
    // navigation
    const En=mkEnv(Z);En.open();
    const opts=En.html().match(/<option value="[^"]+"/g)||[];
    o['picker: the last 12 Monday weeks, newest first, plus the one future-dated week on top (13 options)']=opts.length===13&&opts[0]==='<option value="2026-12-21"'&&opts[1]==='<option value="2026-12-07"'&&opts[12]==='<option value="2026-09-21"';
    o['picker: the future week is labelled as dated in the future']=/21 Dec to 27 Dec 2026 \(dated in the future\)/.test(T(En.html()));
    o['picker: every option is a Monday (a stored string never becomes a value)']=opts.every(x=>{const v=/"([^"]+)"/.exec(x)[1];return En.R('_pwkWeekStart('+J(v)+')')===v;});
    o['picker: older issues than the 12 weeks are counted in a line, not dropped (GP-401: 1 issue, 9 pieces)']=/1 issue \(9 pieces\) are dated before 21 Sep/.test(T(En.html()));
    En.R('window.pwkStep(1)');let hh=En.html();
    o['nav: Older goes to the previous week and shows its masters']=WK(hh)==='30 Nov to 6 Dec 2026'&&/>Master B</.test(hh)&&/<b>80<\/b> pieces/.test(hh)&&!/<b>195<\/b>/.test(hh);
    En.R('window.pwkStep(-1)');
    o['nav: Newer comes back to the current week']=WK(En.html())==='7 Dec to 13 Dec 2026'&&/<b>195<\/b>/.test(En.html());
    En.R('window.pwkStep(-1)');
    o['nav: Newer reaches the future-dated week; at the end the Newer button is disabled']=WK(En.html())==='21 Dec to 27 Dec 2026'&&/aria-label="Newer week"[^>]*disabled/.test(En.html())&&/aria-label="Older week" onclick="window.pwkStep\(1\)">/.test(En.html());
    En.R('window.pwkStep(-1)');
    o['nav: stepping past the end changes nothing']=WK(En.html())==='21 Dec to 27 Dec 2026';
    En.R('window.pwkWeek("2026-09-21")');
    o['nav: the oldest listed week is selectable, and Older is then disabled']=/aria-label="Older week"[^>]*disabled/.test(En.html())&&WK(En.html())==='21 Sep to 27 Sep 2026';
    En.R('window.pwkWeek("2026-12-08")');
    o['nav: a value that is not a Monday is ignored']=WK(En.html())==='21 Sep to 27 Sep 2026';
    En.R('window.pwkWeek("<script>")');
    o['nav: junk is ignored, never trusted']=WK(En.html())==='21 Sep to 27 Sep 2026'&&En.html().indexOf('<script')===-1;
    En.R('window.pwkWeek("2026-12-07")');
    o['empty: a week with no counted issues says so (not an error)']=(En.R('window.pwkWeek("2026-10-05")'),/No fabric issues counted for this week\./.test(En.html())&&!/pwk-msg/.test(En.html()));
    En.R('window.pwkWeek("2026-12-07")');
    // attention visibility across weeks
    En.R('window.pwkWeek("2026-11-30")');const prevAtt=En.html();
    o['attention: an entry with no date is listed in every week; one dated in another week is only counted']=/GP-107/.test(prevAtt)&&!/GP-108/.test(prevAtt)&&/more items need attention in other weeks/.test(T(prevAtt));
  }
  // honest states
  {const E=mkEnv({src,core,globals:{_posLoadFailed:['gatepasses']}});const h=E.open();
    o['failed gatepasses: an error card naming gatepasses, and no week table, no "no issues" line']=/could not be read \(gatepasses\)/.test(h)&&!/pwk-masters|pwk-weekbar|No fabric issues counted/.test(h);}
  {const E=mkEnv({src,core,globals:{_posLoadFailed:null,allPasses:[]}});const h=E.open();
    o['not loaded: "not finished loading", never an empty week']=/not finished loading/.test(h)&&!/pwk-weekbar|No fabric issues counted/.test(h);}
  {const E=mkEnv({src,core,globals:{_posLoadFailed:null}});const h=E.open();
    o['unknown load status with data present is trusted (pass list non-empty)']=/pwk-weekbar/.test(h);}
  {const E=mkEnv({src,core,globals:{allPasses:[],_posLoadFailed:[]}});const h=E.open();
    o['loaded and truly empty: the week table says no issues (it is not an error)']=/No fabric issues counted for this week\./.test(h)&&!/pwk-msg-bad/.test(h);}
  {const E=mkEnv({src,core,globals:{_posLoadFailed:['pos']}});const h=E.open();const t=T(h);
    o['failed pos: named, the weekly table still draws, and no actual cut or cancellation flag is shown']=/could not be read \(pos\)/.test(h)&&/pwk-weekbar/.test(h)&&(()=>{const i=E.R('_pwk.view.masters.findIndex(m=>m.key==="master b")');E.R('window.pwkMaster('+i+')');return !/Actual cut recorded on the PO/.test(E.html());})();
    o['failed pos: the cancelled PO is not known, so its pass IS counted (and the screen warned)']=/Cancelled POs are not flagged/.test(t)&&/<b>255<\/b>/.test(E.html());}
  {const E=mkEnv({src,core,globals:{_posLoadFailed:null,allPOs:[]}});const h=E.open();
    o['pos not loaded: the same warning, never silently no cancellations']=/Purchase orders have not loaded/.test(h);}
  {const E=mkEnv({src,core:'none'});const h=E.open();
    o['no counting code: says js/piece-core.js did not load, shows no number']=/js\/piece-core\.js/.test(h)&&!/pwk-weekbar|pwk-master/.test(h);}
  {const E=mkEnv({src,core});E.a.ctx.ppieceWeekly=()=>{throw new Error('boom');};const h=E.open();
    o['a throwing core: "counting failed", never a half table']=/counting failed/.test(h)&&!/pwk-weekbar|pwk-master/.test(h)&&E.R('typeof _pwk')==='object';}
  {const E=mkEnv({src,core});E.a.ctx.ppieceWeekly=()=>({weeks:'x'});const h=E.open();
    o['a malformed core answer is refused, not drawn']=/counting failed/.test(h);}
  {const E=mkEnv({src,core});E.a.ctx.navigator.onLine=false;const h=E.open();
    o['offline: the figures are called a last copy that may be out of date']=/You are offline/.test(h)&&/pwk-weekbar/.test(h);}
  // without ph-core the screen still counts and still matches PO spellings (local fallbacks)
  {const E=mkEnv({src,core,noPhCore:true});const h=E.open();
    const i=E.R('_pwk.view.masters.findIndex(m=>m.key==="master c")');E.R('window.pwkMaster('+i+')');
    o['without ph-core: still draws, and the digits spelling of a PO still gets the "not recorded" line (local PO key)']=/pwk-weekbar/.test(h)&&/203<\/b>[\s\S]*?Actual cut: not recorded/.test(E.html());
    const i2=E.R('_pwk.view.masters.findIndex(m=>m.key==="master b")');E.R('window.pwkMaster('+i2+')');
    o['without ph-core: the local actual-cut rule agrees (PO-202 48, PO-201 100)']=/Actual cut recorded on the PO: <b>48</.test(E.html())&&/Actual cut recorded on the PO: <b>100</.test(E.html());}
  // the hook in fabric.js
  {const E=mkEnv({src,core,fabric:true});
    const h=E.R('renderFabricIssueRegistry()');
    o['hook: the registry carries the entry when piece-weekly is loaded']=/id="pwk-open-btn"/.test(h)&&/id="pwk-host"/.test(h);
    const a2=loadApp({files:['js/ph-core.js','js/fabric.js'],globals:{currentPage:'',allPasses:passes(),allFabricInventory:[],allFabricMovements:[],allPOs:[],_gpEsc:s=>String(s),XLSX:{}}});
    const h2=a2.run('renderFabricIssueRegistry()');
    o['hook: without piece-weekly the registry renders exactly as before (typeof guard, no entry)']=!/pwk-/.test(h2)&&/Fabric Issue Registry/.test(h2);
    o['hook: fabric.js has exactly ONE reference to the weekly view, typeof-guarded']=count(FABRIC_SRC,'pwkEntryHTML')===2&&/typeof pwkEntryHTML==='function'\?pwkEntryHTML\(\):''/.test(FABRIC_SRC);
  }
  // fuzz: the screen never changes what the core returned
  {const E=mkEnv(Z);
    let seed=20261208;const rnd=()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
    const pick=a=>a[Math.floor(rnd()*a.length)];
    const masters=['Master B','master b','  MASTER   B ','Master C','Master D','Master X','','   ','Müller K','Master "Q"'];
    const days=['2026-12-07','2026-12-09','2026-12-13','2026-12-14','2026-12-01','2026-11-29','2026-10-12','2026-09-21','2026-09-20','2027-01-04','','2026-02-30','12/05/2026',null];
    const pois=['PO-201','201','po-0201','PO-202','PO-207','207','Sample','',null,'PO-209'];
    let bad=0,firstBad='';
    for(let w=0;w<300;w++){
      const n=Math.floor(rnd()*30),ps=[];
      for(let i=0;i<n;i++){
        const qk=rnd();
        const p={id:'GP-'+w+'-'+i,gpType:rnd()<0.1?'garments':'fabric',cutMaster:pick(masters),date:pick(days),poId:pick(pois),ts:rnd()<0.3?Date.UTC(2026,11,8,20,0,0):0};
        if(qk<0.6)p.cutQty=Math.floor(rnd()*200);else if(qk<0.7)p.cutQty=-3;else if(qk<0.8)p.cutQty=2.5;else if(qk<0.9)p.sizeBreakdown=[{size:'S',qty:Math.floor(rnd()*30)},{size:'M',qty:Math.floor(rnd()*30)}];else p.cutQty='x';
        ps.push(p);
      }
      E.a.ctx.allPasses=ps;E.a.ctx.allPOs=pos();
      E.R('pwkEntryHTML()');E.R('window.pwkToggle()');
      const ids=E.R('_pwkBuildModel().list.map(o=>o.ws)');
      for(const ws of ids){
        E.R('window.pwkWeek('+J(ws)+')');
        const m=E.R('(()=>{const m=_pwkBuildModel();return{p:m.wPieces,i:m.wIssues,n:m.masters.length,a:m.attention.map(x=>x.gpId).sort()};})()');
        const want=oracle(ps,['PO-207'],ws);
        const wantAttIds=want.att.filter((x,k,arr)=>arr.indexOf(x)===k);
        const html=E.html();
        const attOk=m.a.length===wantAttIds.length&&m.a.every((x,k)=>x===wantAttIds[k])&&wantAttIds.every(id=>html.indexOf('<span class="pwk-gp">'+id+'</span>')>-1);
        if(m.p!==want.pieces||m.i!==want.issues||m.n!==want.masters||!attOk){bad++;if(!firstBad)firstBad='seed world '+w+' week '+ws+' got '+J(m)+' want '+J(want);}
      }
    }
    o['fuzz (300 seeded worlds x every listed week): screen pieces, issues, masters and attention ids equal an independent tally'+(bad?' - FIRST FAILURE '+firstBad:'')]=bad===0;
  }
  return o;
}

/* ── the TZ probe: run in a child process under each timezone ────────────────────────────────────────────────────────────────── */
async function probe(core){
  const E=mkEnv({core});
  const out={};
  const clk=ms=>{fakeClock(E.a,ms);return E.R('_pwkTodayPkt()');};
  out.today=[clk(Date.UTC(2026,11,7,18,59,59)),clk(Date.UTC(2026,11,7,19,0,0)),clk(Date.UTC(2026,11,9,7,0,0)),clk(Date.UTC(2026,11,31,19,30,0))];
  out.weeks=E.R('["2026-12-07","2026-12-13","2026-12-14","2026-01-01","2027-01-03"].map(_pwkWeekStart)');
  fakeClock(E.a,FIXED);
  out.html=E.open().replace(/\s+/g,' ');
  E.R('window.pwkStep(1)');out.prev=E.html().replace(/\s+/g,' ');
  out.off=new Date(2026,11,9,12).getTimezoneOffset();
  return out;
}

module.exports=async function(){
  const s=suite('piece-weekly');
  const cores=['stub'].concat(REAL_CORE?['real']:[]);
  let baseline=null;
  for(const core of cores){
    s.section('core='+core+(core==='real'?' (js/piece-core.js, E1)':' (the plan section 3 signatures, local stub)'));
    const r=await checks(SRC,core);
    Object.keys(r).forEach(k=>s.ok(k,r[k]===true));
    if(core==='stub')baseline=r;
  }

  s.section('timezone: the same screen, the same weeks and the same "today" under three process timezones');
  {
    const code=`const t=require(${J(__filename)});t.__probe('stub').then(r=>console.log(JSON.stringify(r)));`;
    const res={},offs=[];
    ['Asia/Karachi','UTC','America/Los_Angeles'].forEach(tz=>{
      const r=require('child_process').spawnSync(process.execPath,['-e',code],{env:Object.assign({},process.env,{TZ:tz}),encoding:'utf8',maxBuffer:1<<26});
      let got=null;try{got=JSON.parse(r.stdout);}catch(e){}
      s.ok('TZ='+tz+': the child ran',got!==null,(r.stderr||'').slice(0,200));
      if(got){offs.push(got.off);res[tz]=got;}
    });
    s.ok('the three children really had three different timezones (offsets '+offs.join(',')+')',new Set(offs).size===3);
    const z=Object.keys(res);
    z.forEach(tz=>{
      s.ok('TZ='+tz+': today is the PKT day at 4 instants',J(res[tz].today)===J(['2026-12-07','2026-12-08','2026-12-09','2027-01-01']),J(res[tz].today));
      s.ok('TZ='+tz+': week starts are Mondays',J(res[tz].weeks)===J(['2026-12-07','2026-12-07','2026-12-14','2025-12-29','2026-12-28']),J(res[tz].weeks));
    });
    s.ok('the whole panel for the fixture is byte-identical in all three zones',z.length===3&&res[z[0]].html===res[z[1]].html&&res[z[1]].html===res[z[2]].html);
    s.ok('the previous week\'s panel is byte-identical in all three zones',z.length===3&&res[z[0]].prev===res[z[1]].prev&&res[z[1]].prev===res[z[2]].prev);
  }

  s.section('guard reverts: each guard undone in a copy of the source, and the named check must fail (and the break must have landed)');
  const REV=[
    ['escaping removed',"function _pwkEsc(s){return String(s==null?'':s).replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));}","function _pwkEsc(s){return String(s==null?'':s);}",'xss: hostile master, PO, article and pass id are escaped; no tag from data reaches the page'],
    ['failed gatepasses read draws an empty week',"if(src.passState==='failed')return{state:'failed',offline};","",'failed gatepasses: an error card naming gatepasses, and no week table, no "no issues" line'],
    ['unread list treated as empty',"else if(failed===null&&!passes.length)passState='notloaded';","",'not loaded: "not finished loading", never an empty week'],
    ['actual cut compared whatever the PO pass count',"if(passCount[k]===1){const a=_pwkActualCut(po);","if(true){const a=_pwkActualCut(po);",'actual cut: a PO with two fabric issues is NOT compared, and says why (PO-209)'],
    ['cancelled POs not handed to the core',"cancelledPoKeys:_pwkKeySet(cancelled)","cancelledPoKeys:_pwkKeySet([])",'attention: a cancelled PO\'s pass is not in any master\'s count (Master B is 195, not 255)'],
    ['pos failure not said',"if(m.posNote==='pos')notes+=","if(false)notes+=",'failed pos: the cancelled PO is not known, so its pass IS counted (and the screen warned)'],
    ['no-date entries only in their own week',"return w===null||w===sel;","return w===sel;",'attention: an entry with no date is listed in every week; one dated in another week is only counted'],
    ['Sunday week start',"return _pwkDayFromNum(n-((((n+3)%7)+7)%7));","return _pwkDayFromNum(n-((((n+4)%7)+7)%7));",'week: starts Monday (checked against a first-principles Monday and ph-core phWeekStart for every day 1999-2101)'],
    ['no PKT offset',"const PWK_PKT_OFFSET_MS=5*3600000;","const PWK_PKT_OFFSET_MS=0;",'today: is the PKT day, UTC+5 (23:59 UTC the day before is already tomorrow in PKT)'],
    ['employee names shown to everyone',"const nm=model.canNames?_pwkEmpName(m.linked,model.emps):'';","const nm=_pwkEmpName(m.linked,model.emps);",'link: a non-payroll viewer sees only "Linked", no employee name anywhere'],
    ['Edit shown to viewers',"model.canEdit&&a.gpId?","a.gpId?",'attention: a viewer sees the list but no Edit button, and the handler refuses'],
    ['conflict badge dropped',"if(m.conflict)return'<span class=\"pwk-badge pwk-badge-bad\">","if(false)return'<span class=\"pwk-badge pwk-badge-bad\">",'link: two people with one alias: "Two people share this name", nobody linked'],
    ['future-dated weeks not offered',"Object.keys(byWs).filter(ws=>ws>curWs).sort().reverse().forEach(ws=>list.push({ws,future:true}));","",'picker: the last 12 Monday weeks, newest first, plus the one future-dated week on top (13 options)'],
    ['no session still gets the entry',"if(!_pwkCanView())return'';","",'entry: no session gives no button (fails closed)'],
    ['a stored value trusted as a week',"if(typeof v==='string'&&_pwkDayNum(v)!==null&&_pwkWeekStart(v)===v)_pwk.week=v;","if(typeof v==='string')_pwk.week=v;",'nav: a value that is not a Monday is ignored'],
    ['"0" shown for an empty day',"(v?_pwkDayN(v):'-')","_pwkDayN(v)",'strip: a day with 0 pieces reads "-", never "0"'],
    ['missing counting code ignored',"if(typeof ppieceWeekly!=='function')return{state:'nocore',offline};","",'no counting code: says js/piece-core.js did not load, shows no number'],
    ['employee list not filtered to active piece staff',"aliasMap=ppieceAliasMap(src.emps.filter(_pwkAliasEligible));","aliasMap=ppieceAliasMap(src.emps);",'link: a name no piece employee has is "Unlinked" (a fixed-pay employee does not link)'],
    ['master state kept in a plain object',"openMasters:Object.create(null)","openMasters:{}",'detail: hidden until a master is tapped'],
    ['a counted zero quantity in `marked` is not listed',"if(rs.indexOf('zero-qty')<0)return;","return;",'attention: no master, no date, bad quantity, cancelled PO and a zero quantity are all listed with the pass id','real'],
    ['a throwing core crashes the screen',"try{res=ppieceWeekly(fabric,{aliasMap:aliasMap||undefined,cancelledPoKeys:_pwkKeySet(cancelled),poActual});}catch(e){res=null;}","res=ppieceWeekly(fabric,{aliasMap:aliasMap||undefined,cancelledPoKeys:_pwkKeySet(cancelled),poActual});",'a throwing core: "counting failed", never a half table']
  ];
  for(const [label,from,to,expect,core] of REV){
    if(SRC.indexOf(from)<0){s.ok('revert target exists: '+label,false);continue;}
    const mutated=SRC.split(from).join(to);
    s.ok('the break landed in the copy: '+label,mutated!==SRC&&(to===''||mutated.indexOf(to)>-1)&&mutated.split(from).length-1===0);
    const useCore=core||'stub';
    if(useCore==='real'&&!REAL_CORE){s.ok('revert "'+label+'": skipped (needs js/piece-core.js, absent)',true);continue;}
    let r;
    try{r=await checks(mutated,useCore);}catch(e){r={'__threw':false};}
    const failed=Object.keys(r).filter(k=>r[k]!==true);
    s.ok('revert "'+label+'" fails "'+expect.slice(0,90)+(expect.length>90?'...':'')+'"',failed.indexOf(expect)>-1,failed.length+' check(s) failed, the named one among them: '+(failed.indexOf(expect)>-1));
  }

  s.section('the stylesheet block');
  {
    const b=/\/\* payroll-phase-e START \*\/([\s\S]*?)\/\* payroll-phase-e END \*\//.exec(CSS);
    s.ok('one delimited payroll-phase-e block exists',!!b);
    const body=b?b[1]:'';
    s.ok('it sits after payroll-phase-d END and before ph-mod-monitor START',CSS.indexOf('/* payroll-phase-d END */')<CSS.indexOf('/* payroll-phase-e START */')&&CSS.indexOf('/* payroll-phase-e END */')<CSS.indexOf('/* ph-mod-monitor START */'));
    const code=body.replace(/\/\*[\s\S]*?\*\//g,'');
    s.ok('no literal colour (tokens only)',!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(code));
    const sels=code.split('}').map(x=>x.split('{')[0].trim()).filter(Boolean);
    // Section 3 of the block (the integrator's, Phase E): the piece payslip classes named by E3. Only these first classes are allowed besides .pwk- / .prate-; their descendants are existing .pslip- classes.
    const selOk=x=>x.split(',').every(y=>/^\.(pwk|prate)-/.test(y.trim())||/^\.(pslip-time-piece|pslip-piece-[a-z-]+|pind-ref)(?![a-z-])/.test(y.trim()));
    s.ok('every selector is .pwk- / .prate- prefixed, or one of the piece payslip classes (.pslip-time-piece, .pslip-piece-*, .pind-ref)',sels.length>20&&sels.every(selOk),sels.filter(x=>!selOk(x)).join(' | '));
    s.ok('no font-size under 12px',(code.match(/font-size:\s*(\d+(?:\.\d+)?)px/g)||[]).every(x=>parseFloat(/(\d+(?:\.\d+)?)/.exec(x)[1])>=12));
    s.ok('buttons are at least 36px tall',/\.pwk-open\{[^}]*min-height:36px/.test(code)&&/\.pwk-step\{[^}]*min-height:36px/.test(code)&&/\.pwk-more\{[^}]*min-height:36px/.test(code)&&/\.pwk-edit\{[^}]*min-height:36px/.test(code));
  }

  s.section('wiring and naming');
  {
    s.ok('the file writes nothing: no Firestore write API, no confirm/prompt/alert',!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction|confirm\(|prompt\(|alert\()/.test(SRC.replace(/\/\*[\s\S]*?\*\//g,'')));
    s.ok('no innerHTML string is built from a stored value outside _pwkEsc (the only innerHTML writes are the host paint)',(SRC.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'').match(/innerHTML/g)||[]).length===1);
    const tops=(SRC.match(/^(?:const|let|function)\s+([A-Za-z_$][\w$]*)/gm)||[]).map(x=>/\s([\w$]+)$/.exec(x)[1]);
    s.ok('every top-level name is pwk / _pwk / PWK_ prefixed',tops.length>20&&tops.every(n=>/^(_pwk|pwk|PWK_)/.test(n)),tops.filter(n=>!/^(_pwk|pwk|PWK_)/.test(n)).join());
    const wins=(SRC.match(/window\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)||[]).map(x=>/\.([\w$]+)\s*=/.exec(x)[1]);
    s.ok('no window handler shares a name with a top-level function',wins.length===5&&wins.every(w=>tops.indexOf(w)===-1),wins.join());
    const others=fs.readdirSync(path.join(ROOT,'js')).filter(f=>/\.js$/.test(f)&&f!=='piece-weekly.js').map(f=>read('js/'+f));
    s.ok('no top-level name here is declared in another js file',tops.every(n=>!others.some(src=>new RegExp('^(?:const|let|var|function|class)\\s+'+n.replace(/\$/g,'\\$')+'\\b','m').test(src))));
    s.ok('it is not an ES module',!/^\s*(import|export)\s/m.test(SRC));
    s.ok('piece-core is called only behind typeof',/typeof ppieceWeekly!=='function'/.test(SRC)&&/typeof ppieceAliasMap==='function'/.test(SRC));
  }
  return s;
};
module.exports.__probe=probe;
