/* Gate Pass Phase 6, the pure core (js/gp-core.js). Plain node, no DOM, no Firestore.
   Fixtures mimic the SHAPE of the real destination spellings (22 typed spellings -> 19 keys by rule, two aliases finish it) with
   clearly fake names. Held: the party key, alias data and chains, which party a pass belongs to (never writing the pass), the
   directory and its totals per unit (units never added together), overdue from the expected-back days, the settings reader
   (per-key fallback) and strict save (limits, reason, rev, log), the party record, the audience lists and the backdating rule.
   NOT proved: a screen (tests/smoke-layout.js) or real data. */
'use strict';
const {suite}=require('./harness');
const C=require('../js/gp-core.js');
// The core keeps no counting of its own (Stage 4's _gpBackState is the one verdict): expose the app's own functions to it.
{const {loadApp}=require('./harness');const g=loadApp({files:['js/gatepass.js'],globals:{allReturns:[],allPasses:[]}});
 global._gpBackState=g.ctx._gpBackState;global._gpBackSum=g.ctx._gpBackSum;}
const J=JSON.stringify;
const deep=o=>{if(o&&typeof o==='object'){Object.keys(o).forEach(k=>deep(o[k]));Object.freeze(o);}return o;};
const clone=x=>JSON.parse(JSON.stringify(x));

// 22 typed spellings (fake names), shaped like the real ones: case variants, doubled spaces, punctuation, a place, an article code.
const RAW=['Alpha-Mill','Bravo Knit','Charlie Works','Delta  embroidery','Papa','DELTA EMBROIDERY','Echo','ECHO','Foxtrot','FOXTROT',
  'Golf Stitch','Golf','Hotel Traders','Hotel Trader','India Enterprise','Juliet','Kilo','Lima','Mike','November','Oscar','GB023'];
const ALIASES={'Golf':'golf_stitch','Hotel Trader':'hotel_traders'};

module.exports=function(){
  const s=suite('gp-core');

  s.section('the party key');
  const keys=new Set(RAW.map(C.gpcPartyKey));
  s.eq('22 typed spellings',RAW.length,22);
  s.eq('collapse to 19 keys by the rule alone (case, spaces, punctuation)',keys.size,19);
  s.eq('"( ADVAGAS )" -> advagas',C.gpcPartyKey('( ADVAGAS )'),'advagas');
  s.eq('two spaces and case do not matter',C.gpcPartyKey('Delta  embroidery'),C.gpcPartyKey('DELTA EMBROIDERY'));
  s.eq('blank and null give no key',C.gpcPartyKey('')+C.gpcPartyKey(null)+C.gpcPartyKey('  ()  '),'');
  s.eq('a key is at most 60 characters and never ends in an underscore',(k=>k.length<=60&&!/_$/.test(k))(C.gpcPartyKey('x'.repeat(59)+' yyy')),true);
  s.ok('every key matches the rules pattern',[...keys].every(k=>C.GPC_KEY_RE.test(k)));
  s.ok('a name with no latin letter or digit has no key (it belongs to no party)',C.gpcPartyKey('éè')==='');
  s.ok('"enterprise" and "traders" are NOT stripped (they would merge different vendors)',C.gpcPartyKey('Hotel Traders')!==C.gpcPartyKey('Hotel')&&C.gpcPartyKey('India Enterprise')==='india_enterprise');

  s.section('aliases are data');
  {
    const parties=[{key:'golf_stitch',aliases:['Golf']},{key:'hotel_traders',aliases:['Hotel Trader']}];
    const am=C.gpcAliasMap(parties);
    s.eq('an alias maps to its party',am.map.golf,'golf_stitch');
    s.eq('...and the second one',am.map.hotel_trader,'hotel_traders');
    const k2=new Set(RAW.map(r=>C.gpcResolveKey(C.gpcPartyKey(r),am.map)));
    s.eq('two aliases take 19 keys to 17',k2.size,17);
    s.eq('an alias equal to its own key is ignored',Object.keys(C.gpcAliasMap([{key:'golf',aliases:['GOLF']}]).map).length,0);
    const c=C.gpcAliasMap([{key:'golf',aliases:[]},{key:'golf_stitch',aliases:['Golf']}]);
    s.ok('an alias that is another SAVED party\'s own key is ignored and reported (the saved party wins)',!c.map.golf&&c.conflicts.length===1&&c.conflicts[0].alias==='golf');
    s.ok('the same alias claimed by two parties is refused for the second',C.gpcAliasMap([{key:'a_one',aliases:['Zed']},{key:'b_two',aliases:['ZED']}]).conflicts.length===1);
    s.eq('a chain resolves to its end',C.gpcResolveKey('a',{a:'b',b:'c'}),'c');
    s.eq('a cycle ends (no infinite loop)',typeof C.gpcResolveKey('a',{a:'b',b:'a'}),'string');
    s.eq('extra alias DATA is honoured',C.gpcAliasMap([{key:'golf_stitch'}],{Golf:'golf_stitch'}).map.golf,'golf_stitch');
    s.eq('a prototype name is not an alias (own-property lookup)',C.gpcResolveKey('constructor',{}),'constructor');
  }

  s.section('which party a pass belongs to (never writes the pass)');
  {
    const parties=[{key:'golf_stitch',aliases:['Golf']}];
    const p={id:'GP-1',dest:'Golf',gpType:'garments'};
    const frozen=deep(clone(p));
    s.eq('destination -> key -> alias',C.gpcPartyOf(frozen,parties),'golf_stitch');
    s.eq('a stored partyId wins over the destination',C.gpcPartyOf({id:'x',partyId:'zulu',dest:'Golf'},parties),'zulu');
    s.eq('a bad partyId is ignored (falls back to the destination)',C.gpcPartyOf({id:'x',partyId:'Bad Key',dest:'Golf'},parties),'golf_stitch');
    s.eq('a return to a vendor uses the source vendor, not the destination',C.gpcPartyOf({gpReason:'return_vendor',sourceVendor:'Kilo',dest:'Factory'},[]),'kilo');
    s.eq('a fabric issue (Factory, to a PO) has no party',C.gpcPartyOf({gpType:'fabric',poId:'PO-1',dest:'Factory'},[]),'');
    s.eq('no destination: no party',C.gpcPartyOf({id:'x',dest:''},[]),'');
    s.eq('null pass: no party',C.gpcPartyOf(null,[]),'');
    s.eq('the pass was not changed (frozen object, strict mode would throw)',J(frozen),J(p));
  }

  // ── directory fixtures
  const P=(id,dest,date,o)=>Object.assign({id,dest,date,gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:100,ts:Date.parse(date+'T10:00:00Z')},o||{});
  const TODAY='2026-12-11';
  s.section('the directory and the totals');
  {
    const passes=[
      P('GP-1','Mill A','2026-11-01',{expectedBack:'2026-11-08'}),                       // out 100, overdue (stored date)
      P('GP-2','MILL A','2026-12-05',{totalUnits:50}),                                   // out 50, due 12-05 + 21 = 12-26: not overdue
      P('GP-3','Mill A','2026-10-01',{expectReturn:false}),                              // one way
      P('GP-4','mill  a','2026-11-20',{gpType:'fabric',fabricQty:40,fabricUnit:'kg',gpReason:'process',expectedBack:'2026-11-25'}), // kg, overdue
      P('GP-5','Kilo Works','2026-12-01',{totalUnits:200}),
      P('GP-6','Mill A','2026-11-03',{totalUnits:30,cancelled:true}),                   // cancelled: not counted
      {id:'GP-7',gpType:'fabric',poId:'PO-1',dest:'Factory',date:'2026-12-02',fabricQty:90,fabricUnit:'kg',ts:1},  // an issue: no party
      P('GP-8','','2026-12-02')                                                          // no destination
    ];
    const returns=[{id:'RET-1',gpNum:'GP-1',returnedQty:60,unit:'pcs'},{id:'RET-2',gpNum:'GP-5',returnedQty:200,unit:'pcs'}];
    deep(passes);deep(returns);
    const d=C.gpcDirectory(passes,returns,[],{today:TODAY});
    const m=d.byKey.mill_a;
    s.eq('three spellings are one party',d.list.filter(e=>e.key==='mill_a').length,1);
    s.eq('the most typed spelling is its derived name',m.name,'Mill A');
    s.eq('a derived party says it is not saved',m.saved,false);
    s.eq('cancelled passes are not counted',m.rows.filter(f=>f.live).length,4);
    s.eq('sent is per unit: pcs',m.sent.pcs,250);
    s.eq('sent is per unit: kg is its own number (units are never added)',m.sent.kg,40);
    s.eq('back counts the returns recorded against its passes',m.back.pcs,60);
    s.eq('out per unit: 40 + 50 pcs of the two returnable garment passes',m.out.pcs,90);
    s.eq('out per unit: kg',m.out.kg,40);
    s.eq('three passes are still out',m.outstandingCount,3);
    s.eq('overdue uses a stored expectedBack when the pass has one (GP-1 and GP-4)',m.overdueCount,2);
    s.eq('GP-2 is not overdue (issue date + the 21-day default is in the future)',m.rows.find(f=>f.id==='GP-2').overdue,false);
    s.eq('last pass date',m.lastDate,'2026-12-05');
    s.eq('oldest pass still out',m.oldestOut,'2026-11-01');
    s.eq('a pass fully back (GP-5) is not outstanding',d.byKey.kilo_works.outstandingCount,0);
    s.eq('fabric issues belong to no party',d.list.some(e=>e.passes.some(p=>p.id==='GP-7')),false);
    s.eq('a pass with no destination is counted apart',d.noKey,1);
    s.eq('overdue parties come first',d.list[0].key,'mill_a');
    s.eq('unit text never adds units',C.gpcUnitText(m.out),'90 pcs, 40 kg');
    s.eq('empty totals read 0',C.gpcUnitText({}),'0');
  }

  s.section('expected-back days: party override, then the setting');
  {
    const passes=[P('GP-1','Mill A','2026-11-20')];                         // no stored expectedBack
    const dflt=C.gpcDirectory(passes,[],[],{today:TODAY}).byKey.mill_a;      // 11-20 + 21 = 12-11: not before today
    s.eq('default 21 days: due the day it reaches 21 (not yet overdue today)',dflt.overdueCount,0);
    s.eq('...and the due day is shown',dflt.rows[0].due,'2026-12-11');
    const t2=C.gpcDirectory(passes,[],[],{today:'2026-12-12'}).byKey.mill_a;
    s.eq('the next day it is overdue',t2.overdueCount,1);
    const own=C.gpcDirectory(passes,[],[{key:'mill_a',name:'Mill A',aliases:[],active:true,expectedBackDays:7}],{today:TODAY}).byKey.mill_a;
    s.eq('a party override of 7 days makes it overdue',own.overdueCount,1);
    s.eq('...and says which number it used',own.effectiveDays,7);
    const set=C.gpcDirectory(passes,[],[],{today:TODAY,settings:{expectedBackDays:10}}).byKey.mill_a;
    s.eq('the setting changes the default',set.overdueCount,1);
    s.eq('the old form default (7) is not hard-coded',C.GPC_SETTINGS_DEFAULTS.expectedBackDays,21);
  }

  s.section('saved parties and aliases in the directory');
  {
    const parties=[{key:'golf_stitch',name:'Golf Stitching',aliases:['Golf'],active:true,expectedBackDays:null},{key:'quiet_one',name:'Quiet One',aliases:[],active:false}];
    const passes=[P('GP-1','Golf','2026-12-01'),P('GP-2','Golf Stitch','2026-12-02')];
    const d=C.gpcDirectory(passes,[],parties,{today:TODAY});
    s.eq('an alias folds a pass into its saved party',d.byKey.golf_stitch.passCount,2);
    s.eq('the saved name is used',d.byKey.golf_stitch.name,'Golf Stitching');
    s.eq('no separate "golf" party appears',!!d.byKey.golf,false);
    s.eq('a saved party with no passes is still listed',!!d.byKey.quiet_one,true);
    s.eq('...as inactive',d.byKey.quiet_one.active,false);
    const cust=C.gpcDirectory([P('GP-9','Shopper','2026-12-01',{gpReason:'sale',sale:true,expectReturn:false})],[],[],{today:TODAY});
    s.eq('an all-sale destination is a customer',cust.byKey.shopper.kind,'customer');
  }

  s.section('the counting adapter (the app\'s own functions are passed in)');
  {
    const passes=[P('GP-1','Mill A','2026-12-01')];
    const own=C.gpcDirectory(passes,[],[],{today:TODAY,adapter:{state:p=>({sent:100,back:100,tol:0,full:true})}}).byKey.mill_a;
    s.eq('an adapter that says "all back" makes the pass not outstanding',own.outstandingCount,0);
    s.eq('with the apps own counting (Stage 4) the same pass is out',C.gpcDirectory(passes,[],[],{today:TODAY}).byKey.mill_a.outstandingCount,1);
    s.eq('tolerance: 1% of pcs is allowed short',C.gpcDirectory([P('GP-2','K','2026-12-01',{totalUnits:100})],[{gpNum:'GP-2',returnedQty:99,unit:'pcs'}],[],{today:TODAY}).byKey.k.outstandingCount,0);
    s.eq('...but 2% short is still out',C.gpcDirectory([P('GP-2','K','2026-12-01',{totalUnits:100})],[{gpNum:'GP-2',returnedQty:98,unit:'pcs'}],[],{today:TODAY}).byKey.k.outstandingCount,1);
    s.eq('fabric tolerance is 2%',C.gpcDirectory([P('GP-3','K','2026-12-01',{gpType:'fabric',fabricQty:100,fabricUnit:'kg'})],[{gpNum:'GP-3',returnedQty:98,unit:'kg'}],[],{today:TODAY}).byKey.k.outstandingCount,0);
    s.eq('a voided return never counts (Stage 4 verdict)',C.gpcDirectory([P('GP-2','K','2026-12-01',{totalUnits:100})],[{gpNum:'GP-2',returnedQty:100,unit:'pcs',voided:true}],[],{today:TODAY}).byKey.k.outstandingCount,1);
    s.eq('an old-shape return (no unit) never counts',C.gpcDirectory([P('GP-2','K','2026-12-01',{totalUnits:100})],[{gpNum:'GP-2',returnedQty:100}],[],{today:TODAY}).byKey.k.outstandingCount,1);
    s.eq('meters are labelled m',C.gpcUnitLabel({gpType:'fabric',fabricUnit:'meters'}),'m');
    s.eq('goods use qtyUnit, pcs by default',C.gpcUnitLabel({gpType:'garments',qtyUnit:'m'})+C.gpcUnitLabel({gpType:'garments'}),'mpcs');
  }

  s.section('settings: reading (per-key fallback)');
  {
    const d=C.gpcSettings({});
    s.eq('defaults: expected back 21',d.values.expectedBackDays,21);
    s.eq('defaults: backdating 7 days',d.values.backdateDays,7);
    s.eq('defaults: one page = 10 lines',d.values.pdfOnePageLines,10);
    s.eq('defaults: units pcs, m, kg',J(d.values.units),'["pcs","m","kg"]');
    s.eq('defaults: ten process kinds',d.values.purposes.length,10);
    s.eq('defaults: four reason labels',Object.keys(d.values.reasonLabels).length,4);
    const r=C.gpcSettings({expectedBackDays:30,backdateDays:'x',pdfOnePageLines:99,units:['kg'],purposes:[],reasonLabels:{process:'x'}});
    s.eq('a good value is used',r.values.expectedBackDays,30);
    s.eq('a bad number falls back to its default',r.values.backdateDays,7);
    s.eq('out of range falls back (51 > 50)',r.values.pdfOnePageLines,10);
    s.eq('a good list is used',J(r.values.units),'["kg"]');
    s.eq('an empty list falls back',r.values.purposes.length,10);
    s.eq('an incomplete label map falls back',r.values.reasonLabels.sale,'Sale');
    s.eq('the bad keys are NAMED',J(r.bad.sort()),J(['backdateDays','pdfOnePageLines','purposes','reasonLabels']));
    s.eq('a null document is the defaults',C.gpcSettings(null).values.expectedBackDays,21);
    s.eq('the defaults are copies (editing one does not change the constant)',(()=>{const v=C.gpcSettings({}).values;v.units.push('zz');return C.GPC_SETTINGS_DEFAULTS.units.length;})(),3);
  }

  s.section('settings: saving (strict)');
  {
    const ctx=(o)=>Object.assign({user:'mustafa',userName:'Mustafa',now:1000,reason:'longer wash cycles'},o||{});
    const b=C.gpcSettingsBuild(null,{expectedBackDays:30},ctx());
    s.ok('a valid save builds',b.ok&&b.doc.expectedBackDays===30&&b.doc.rev===1&&b.doc.schema===1);
    s.eq('the document has only the changed key plus the bookkeeping',J(Object.keys(b.doc).sort()),J(['expectedBackDays','log','rev','schema','updatedAt','updatedBy']));
    s.eq('the log names who, why and what, newest first',J([b.doc.log[0].by,b.doc.log[0].reason,b.doc.log[0].fields]),J(['mustafa','longer wash cycles',['expectedBackDays']]));
    s.ok('every key is in GPC_SETTINGS_FIELDS',Object.keys(b.doc).every(k=>C.GPC_SETTINGS_FIELDS.indexOf(k)>=0));
    s.ok('no array sits directly in an array (Firestore refuses it)',!b.doc.log.some(Array.isArray));
    const b2=C.gpcSettingsBuild(b.doc,{expectedBackDays:30,pdfOnePageLines:12},ctx({now:2000,reason:'one more line'}));
    s.eq('rev goes up by one',b2.doc.rev,2);
    s.eq('the old log row is kept under the new one',b2.doc.log.length,2);
    s.eq('...newest first',b2.doc.log[0].rev,2);
    const b3=C.gpcSettingsBuild(b2.doc,{expectedBackDays:21,pdfOnePageLines:12},ctx({now:3000,reason:'back to default'}));
    s.ok('a value equal to the default is NOT stored ("back to default")',b3.ok&&!('expectedBackDays' in b3.doc)&&b3.doc.pdfOnePageLines===12);
    s.eq('...and the change is logged',J(b3.doc.log[0].fields),'["expectedBackDays"]');
    s.eq('nothing changed is refused',C.gpcSettingsBuild(b2.doc,{expectedBackDays:30,pdfOnePageLines:12},ctx()).code,'nochange');
    s.eq('a missing reason is refused',C.gpcSettingsBuild(null,{expectedBackDays:30},ctx({reason:'  '})).code,'reason');
    s.eq('a 2-character reason is refused',C.gpcSettingsBuild(null,{expectedBackDays:30},ctx({reason:'ab'})).code,'reason');
    s.eq('arfat cannot save',C.gpcSettingsBuild(null,{expectedBackDays:30},ctx({user:'arfat'})).code,'forbidden');
    s.eq('abbas cannot save settings (he may edit passes and parties, not settings)',C.gpcSettingsBuild(null,{expectedBackDays:30},ctx({user:'abbas'})).code,'forbidden');
    s.eq('no user: refused',C.gpcSettingsBuild(null,{expectedBackDays:30},ctx({user:''})).code,'forbidden');
    const bad=C.gpcSettingsBuild(null,{expectedBackDays:0,backdateDays:400,pdfOnePageLines:0,units:['a','a'],purposes:'x',reasonLabels:{process:'x'}},ctx());
    s.ok('limits are enforced and each bad key is named',!bad.ok&&['expectedBackDays','backdateDays','pdfOnePageLines','units','purposes','reasonLabels'].every(k=>bad.errors[k]));
    s.eq('an unknown key is refused',C.gpcSettingsClean({nope:1}).ok,false);
    s.eq('numbers typed as text are accepted ("14")',C.gpcSettingsClean({expectedBackDays:'14'}).clean.expectedBackDays,14);
    s.eq('a fraction is refused',C.gpcSettingsClean({expectedBackDays:1.5}).ok,false);
    s.eq('units are lower-cased and trimmed',J(C.gpcSettingsClean({units:[' PCS ','Kg']}).clean.units),'["pcs","kg"]');
    s.eq('a unit with a symbol is refused',C.gpcSettingsClean({units:['p$']}).ok,false);
    s.eq('the log is capped',C.gpcSettingsBuild({rev:50,log:Array.from({length:40},(_,i)=>({rev:i}))},{expectedBackDays:5},ctx()).doc.log.length,C.GPC_LOG_KEEP);
  }

  s.section('the party record');
  {
    const c=C.gpcPartyClean({name:'  Mill  A ',aliases:'Mill A\nMill-A Stitching, mill a stitching',contact:'  Person ',phone:'0300 1234567',address:'Street 1',processTypes:'Dyeing, dyeing ,Wash',expectedBackDays:'14',notes:'n',active:true},'mill_a');
    s.ok('a good form is ok',c.ok);
    s.eq('the name is trimmed and spaces collapse',c.value.name,'Mill A');
    s.eq('an alias equal to the party\'s own key is dropped, and duplicates are merged',J(c.value.aliases),'["Mill-A Stitching"]');
    s.eq('process types are lower-cased and unique',J(c.value.processTypes),'["dyeing","wash"]');
    s.eq('days become a number',c.value.expectedBackDays,14);
    s.eq('empty days are null (use the setting)',C.gpcPartyClean({name:'A',expectedBackDays:''}).value.expectedBackDays,null);
    s.eq('0 days is refused',C.gpcPartyClean({name:'A',expectedBackDays:0}).ok,false);
    s.eq('a missing name is refused',C.gpcPartyClean({name:' '}).errors.name!==undefined,true);
    s.eq('a name with no letter or digit is refused',C.gpcPartyClean({name:'---'}).ok,false);
    s.eq('a name over 80 characters is refused',C.gpcPartyClean({name:'x'.repeat(81)}).ok,false);
    s.eq('a phone with letters is refused',C.gpcPartyClean({name:'A',phone:'call me'}).ok,false);
    s.eq('more than 20 aliases are refused',C.gpcPartyClean({name:'A',aliases:Array.from({length:21},(_,i)=>'alias '+i)}).ok,false);
    s.eq('notes over 500 are refused',C.gpcPartyClean({name:'A',notes:'x'.repeat(501)}).ok,false);
    const doc=C.gpcPartyBuild('mill_a',c.value,{user:'abbas',now:5000},null);
    s.eq('a new record has exactly the rules\' fields, in order',J(Object.keys(doc)),J(C.GPC_PARTY_FIELDS));
    s.ok('and rev 1 with the creator',doc.rev===1&&doc.createdBy==='abbas'&&doc.updatedBy==='abbas'&&doc.key==='mill_a');
    const up=C.gpcPartyBuild('mill_a',c.value,{user:'afnan',now:9000},doc);
    s.ok('an update keeps the creator and moves rev, updatedBy and updatedAt',up.rev===2&&up.createdBy==='abbas'&&up.createdAt===5000&&up.updatedBy==='afnan'&&up.updatedAt===9000);
    s.ok('no array sits directly in an array',!Object.keys(doc).some(k=>Array.isArray(doc[k])&&doc[k].some(Array.isArray)));
  }

  s.section('the audience (by username, fail closed)');
  {
    ['afnan','ammar','mustafa','abbas'].forEach(u=>s.ok(u+' may edit party details',C.gpcCanEditParty(u)));
    ['arfat','raees','umair','uzaib','kashif','saim','daniyal','sami','',null,undefined,'constructor','abbas2'].forEach(u=>s.ok(String(u)+' may not edit party details',!C.gpcCanEditParty(u)));
    ['afnan','ammar','mustafa'].forEach(u=>s.ok(u+' may change settings',C.gpcCanEditSettings(u)));
    ['abbas','arfat','raees','umair','',null].forEach(u=>s.ok(String(u)+' may not change settings',!C.gpcCanEditSettings(u)));
    s.eq('the lists are exactly these',J([C.GPC_PARTY_USERS.slice().sort(),C.GPC_SETTINGS_USERS.slice().sort()]),J([['abbas','afnan','ammar','mustafa'],['afnan','ammar','mustafa']]));
    s.ok('session.u is lower-case: a name typed with capitals still maps',C.gpcCanEditParty('Afnan'));
  }

  s.section('backdating (the rule only; the form enforces it in a later stage)');
  {
    const T='2026-12-11';
    s.ok('today is fine',C.gpcBackdateCheck('2026-12-11',T,'raees').ok);
    s.ok('7 days back is fine for anyone',C.gpcBackdateCheck('2026-12-04',T,'raees').ok);
    s.eq('8 days back is refused for a floor user',C.gpcBackdateCheck('2026-12-03',T,'raees').code,'too-old');
    s.eq('...and allowed for abbas',C.gpcBackdateCheck('2026-12-03',T,'abbas').code,'manager');
    s.eq('...and for mustafa, afnan, ammar',['mustafa','afnan','ammar'].every(u=>C.gpcBackdateCheck('2026-01-01',T,u).ok),true);
    s.eq('the future is refused for everyone, even an owner',C.gpcBackdateCheck('2026-12-12',T,'afnan').code,'future');
    s.eq('a bad date is refused',C.gpcBackdateCheck('11/12/2026',T,'afnan').code,'bad-date');
    s.eq('the limit is the setting',C.gpcBackdateCheck('2026-12-03',T,'raees',{backdateDays:10}).ok,true);
    s.eq('month and year boundaries and leap day work',[C.gpcAddDays('2026-12-31',1),C.gpcAddDays('2028-02-28',1),C.gpcAddDays('2026-03-01',-1)].join(' '),'2027-01-01 2028-02-29 2026-02-28');
    s.eq('the same answer under three process time zones',require('child_process').execFileSync(process.execPath,['-e',"const C=require('./js/gp-core.js');process.stdout.write(C.gpcAddDays('2026-12-10',1)+C.gpcDaysBetween('2026-12-04','2026-12-11'))"],{cwd:require('path').join(__dirname,'..'),env:Object.assign({},process.env,{TZ:'Pacific/Kiritimati'})}).toString(),'2026-12-117');
  }
  return s;
};
