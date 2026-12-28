/* The printing core (js/print-core.js). Sample rates are MADE UP (grid rubber tier 2 = 40, article ZZ001 = 48);
   no real rate appears here. Hand-worked example from the design: sent S20 M40 L40 XL20, back S20 M38 L40 XL18,
   good S20 M34 L36 XL16, rework M2 L2, rejected M2 L2 XL2, missing M2 XL2, rate 40 ->
   expected 4800, billable 4240 (106 x 40), claims 4 rejects x 300 = 1200 and 4 missing x 300 = 1200 after the grace,
   netIfAllAccepted (106+4) x 40 - 2400 = 2000. Then each rule is broken once in a copy of the source and a named
   assertion must fail. Logic only: no Firestore, no screen. */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite,ROOT}=require('./harness');
const SRC=fs.readFileSync(path.join(ROOT,'js/print-core.js'),'utf8');
const J=v=>JSON.stringify(v);

function loadCore(src){
  const ctx={console,Date,Math,JSON,Object,Array,String,Number,isFinite};
  vm.createContext(ctx);
  vm.runInContext(src.replace(/if\(typeof module[\s\S]*$/,''),ctx,{filename:'print-core.js'});
  return {run:code=>vm.runInContext(code,ctx),call(fn,...a){ctx.__a=JSON.parse(J(a));const r=vm.runInContext(fn+'.apply(null,__a)',ctx);return r===undefined?null:JSON.parse(J(r));}};
}

const CARD={version:3,validFrom:'2026-01-01',addPlacement:10,minJob:500,
  grid:{rubber:{1:30,2:40,3:55,4:70},puff:{1:45,2:60}},
  articles:{ZZ001:{rate:48},ZZ002:{rate:52,validFrom:'2026-03-01',validTo:'2026-06-30'}}};
// Garment-aware card and in-house cost inputs: all MADE UP.
const GCARD={version:5,addPlacement:10,garmentAdd:{hoodie:15},
  grid:{rubber:{tee:{1:30,2:40,3:55,4:70},hoodie:{1:34,2:44,3:60,4:76},default:{1:32,2:42,3:57,4:72}},
        puff:{tee:{1:45,2:60},default:{1:50,2:65}},foil:{tee:{1:20,2:25}}},
  articles:{ZZ001:{rate:48}}};
// Worked example: 2 colours x 1 placement, 100 sq in, ink Rs 1/g at 0.1 g/sq in/colour -> ink 2x1x100x0.1x1 = 20.0
// screens 2 x 600 / 300 = 4.0; labour 300 / 60 = 5.0; base 29.0; overhead 10% = 2.9; subtotal 31.9;
// spoilage 5%: 31.9 / 0.95 = 33.5789..., so spoilage part 1.7 and total rounds to 34.
const CIN={colours:2,placements:1,areaSqIn:100,inkRsPerGram:1,gramsPerSqInPerColour:0.1,screenRs:600,screenLifePieces:300,
  labourRsPerHour:300,piecesPerHour:60,overheadPct:10,spoilagePct:5};
const JOB={sent:{S:20,M:40,L:40,XL:20},back:{S:20,M:38,L:40,XL:18},good:{S:20,M:34,L:36,XL:16},
  rework:{M:2,L:2},rejected:{M:2,L:2,XL:2}};
const TERMS={rejectBasis:'garmentCost',graceDays:7,windowDays:7,reworkFree:true};
const COSTS={garmentCostPerPiece:300};
const SNAP={rate:40,source:'grid',version:3};
// Rework M2 L2 comes back: M 1 passed + 1 failed, L 2 passed. Made-up numbers like the rest.
const RET=[{size:'M',qty:1,result:'passed'},{size:'M',qty:1,result:'failed',photos:1},{size:'L',qty:2,result:'passed'}];
const JOBRF=Object.assign({},JOB,{reworkPassed:{M:1,L:2},reworkFailed:{M:1},closedShort:{M:'printer admitted the loss',XL:'printer admitted the loss'}});
const CHECK={lines:[
  {size:'M',qty:2,result:'rejected',fault:'printer',reason:'Cracked print',photos:2},
  {size:'L',qty:2,result:'rejected',fault:'printer',reason:'Cracked print',photos:2},
  {size:'XL',qty:2,result:'rejected',fault:'us',reason:'Cutting flaw',photos:2},
  {size:'M',qty:2,result:'rework',fault:'printer',reason:'Misaligned',photos:0},
  {size:'L',qty:2,result:'rework',fault:'garment',reason:'Fabric',photos:0}]};
// Price cap: all MADE UP (cap 125; two exception codes at 150, one article at 150 without an exception).
const PCARD={version:7,priceCap:125,addPlacement:10,garmentAdd:{hoodie:15},
  grid:{rubber:{1:30,2:120,3:130},puff:{default:{1:115,2:100}}},
  articles:{ZZ901:{rate:150},ZZ902:{rate:150},ZZ903:{rate:150},ZZ904:{rate:90}},capExceptions:{ZZ901:true,' zz902 ':true}};

// Job pricing: all numbers MADE UP. Rubber grid tee {20,40,60,90}, hoodie {30,50,70,100}, default {22,42,62,92}; add 5 for
// plastisol/puff/sublimation; extra placement 10; qty bands +10% (<50), 0 (50..299), -5% (300..999), -8% (1000+);
// small-logo band 15..25; round to 5; cap 125.
const TCARD={version:9,priceCap:125,addPlacement:10,roundTo:5,smallLogoMin:15,smallLogoMax:25,
  techniqueAdd:{plastisol:5,puff:5,sublimation:5},provisional:{sublimation:true},
  qtyBands:[{from:1000,pct:-8},{from:0,pct:10},{from:300,pct:-5},{from:50,pct:0}],
  grid:{rubber:{tee:{1:20,2:40,3:60,4:90},hoodie:{1:30,2:50,3:70,4:100},default:{1:22,2:42,3:62,4:92}}},
  articles:{ZZ001:{rate:48},ZZ901:{rate:150},ZZ903:{rate:150}},capExceptions:{ZZ901:true}};
const LOWCARD=Object.assign({},TCARD,{grid:{rubber:{tee:{1:10,2:40,3:60,4:90},hoodie:{1:30,2:50,3:70,4:100}}}});
const TQ={technique:'rubber',garment:'tee',printSize:'normal',colours:2,placements:1,pieces:150};
const OWN={isOwner:true,name:'ammar'};
function jobChecks(c){
  const f=c.call,P=q=>f('pjcPriceJob',TCARD,Object.assign({},TQ,q),'2026-05-01');
  const qty=n=>{const r=P({garment:'hoodie',colours:4,pieces:n});const st=r.steps.find(x=>/^Quantity/.test(x.label));return{rate:r.rate,amt:st?st.amount:0};};
  const b49=qty(49),b50=qty(50),b299=qty(299),b300=qty(300),b999=qty(999),b1000=qty(1000);
  const a=P({technique:'puff',placements:2}),ov=f('pjcOverrideRate',a,60,'customer contract',OWN,null);
  const spec={technique:'puff',placements:[{where:'chest',widthIn:3.9,heightIn:3}],colours:1};
  return{
    'tier is the larger of size tier and colour tier':P({printSize:'small',colours:6}).tier===4&&P({printSize:'allover',colours:1}).tier===4&&P({printSize:'small',colours:1}).tier===1,
    'quantity band edges 49/50/299/300/999/1000':b49.amt===7&&b50.amt===0&&b299.amt===0&&b300.amt===-3&&b999.amt===-3&&b1000.amt===-6,
    'small logo is clamped up to 15 and down to 25':f('pjcPriceJob',LOWCARD,Object.assign({},TQ,{printSize:'small',colours:1}),'2026-05-01').rate===15&&P({printSize:'small',colours:1,garment:'hoodie',technique:'plastisol'}).rate===25,
    'the price cap clamps a derived rate':(r=>r.rate===125&&r.capped===true)(P({printSize:'allover',colours:6,technique:'puff',placements:4,pieces:49})),
    'technique add is applied':a.rate===55&&a.steps.some(x=>x.label==='puff add'&&x.amount===5),
    'override needs an owner':ov.ok===true&&f('pjcOverrideRate',a,60,'customer contract',{isOwner:false,name:'x'}).ok===false&&f('pjcOverrideRate',a,60,'customer contract',OWN).ok===true,
    'override reason needs 8 characters':f('pjcOverrideRate',a,60,'short',OWN).ok===false&&f('pjcOverrideRate',a,60,'  rushed!!  ',OWN).ok===true,
    'spec width 4 inches is normal, 3.9 small':f('pjcSpecToPriceQuery',spec,10).printSize==='small'&&f('pjcSpecToPriceQuery',Object.assign({},spec,{placements:[{widthIn:4,heightIn:3}]}),10).printSize==='normal'
  };
}

// Guarded assertions, rerun on a mutated source by the revert section.
function checks(c){return Object.assign(checks0(c),jobChecks(c));}
function checks0(c){
  const f=c.call;
  const L=f('pjcLedger',JOB);
  const led=f('pjcLedger',Object.assign({},JOB,{reworkPassed:{M:2,L:2}}));
  const rejCheck=f('pjcClaimsFromCheck',CHECK,TERMS,COSTS);
  const miss=day=>f('pjcMissingClaim',L,TERMS,'2026-12-01',day,COSTS);
  const bill=(claims,w)=>f('pjcBill',JOB,SNAP,claims,w);
  const acc=[{id:'c1',kind:'reject',qty:4,amount:1200,status:'accepted'},{id:'c2',kind:'missing',qty:4,amount:1200,status:'disputed'}];
  const b=bill(acc,0);
  const lrf=f('pjcLedger',JOBRF);
  const rrc=f('pjcReworkReturnClaims',RET,TERMS,COSTS);
  const rrcUs=f('pjcReworkReturnClaims',[{size:'M',qty:1,result:'failed',fault:'us'},{size:'L',qty:1,result:'failed',fault:'garment'}],TERMS,COSTS);
  return{
    'a failed rework piece is answered, not open':lrf.ok===true&&lrf.sizes.M.reworkOpen===0&&lrf.sizes.M.rejectedAfterRework===1&&lrf.canCloseFinal===true,
    'failed rework counts inside the rejected total':lrf.totals.rejectedTotal===7&&lrf.totals.rejected===6&&lrf.totals.balance===0,
    'passed plus failed over rework is refused':f('pjcLedger',Object.assign({},JOB,{reworkPassed:{M:1},reworkFailed:{M:2}})).ok===false,
    'a fault override raises no claim':rrcUs.claims.length===0&&rrcUs.errors.length===0&&rrc.claims.length===1&&rrc.claims[0].amount===300,
    'article rate wins over the grid':f('pjcRateFor',CARD,{article:'zz001',technique:'rubber',tier:2,placements:1},'2026-05-01').source==='article'
      &&f('pjcRateFor',CARD,{article:'ZZ001',technique:'rubber',tier:2},'2026-05-01').rate===48,
    'grid adds a placement charge':f('pjcRateFor',CARD,{technique:'rubber',tier:2,placements:3},'2026-05-01').rate===60,
    'no rate is never 0':(r=>r.source==='none'&&r.rate===null&&r.reason.length>10)(f('pjcRateFor',CARD,{technique:'foil',tier:2},'2026-05-01')),
    'article dated out falls back to the grid':f('pjcRateFor',CARD,{article:'ZZ002',technique:'rubber',tier:2},'2026-07-01').source==='grid',
    'minimum job charge applies':f('pjcExpected',40,5,500)===500&&f('pjcExpected',40,120,500)===4800,
    'balance and totals add up':L.totals.missing===4&&L.totals.balance===0&&L.sizes.M.missing===2,
    'back over sent is refused':f('pjcLedger',{sent:{S:10},back:{S:11}}).ok===false,
    'checked over back is refused':f('pjcLedger',{sent:{S:10},back:{S:5},good:{S:6}}).ok===false,
    'open rework blocks closing':led.canCloseFinal===false&&L.sizes.M.state==='rework',
    'missing blocks closing until closed short with a reason':
      f('pjcLedger',{sent:{S:10},back:{S:8},good:{S:8}}).canCloseFinal===false
      &&f('pjcLedger',{sent:{S:10},back:{S:8},good:{S:8},closedShort:{S:'lost in transit, accepted'}}).canCloseFinal===true
      &&f('pjcLedger',{sent:{S:10},back:{S:8},good:{S:8},closedShort:{S:'  '}}).canCloseFinal===false,
    'late only with nothing back and a date':f('pjcJobStatus',{sent:{S:5},expectedBack:'2026-12-01'},'2026-12-02')==='late'
      &&f('pjcJobStatus',{sent:{S:5}},'2030-01-01')==='sent'
      &&f('pjcJobStatus',{sent:{S:5},back:{S:2},expectedBack:'2026-12-01'},'2026-12-09')==='received',
    'our faults and rework raise no claim':rejCheck.claims.length===1&&rejCheck.claims[0].qty===4&&rejCheck.claims[0].amount===1200,
    'unknown cost leaves the amount pending':(r=>r.claims[0].amount===null&&r.claims[0].amountPending===true)(f('pjcClaimsFromCheck',CHECK,TERMS,null)),
    'grace boundary day is still pending':miss('2026-12-08').pending===true&&miss('2026-12-08').graceEnds==='2026-12-08',
    'the day after the grace raises the claim':miss('2026-12-03').pending===true&&miss('2026-12-09').pending===false&&miss('2026-12-09').claim.amount===1200,
    'claim window is inclusive':f('pjcClaimWindowOpen','2026-12-01',TERMS,'2026-12-08')===true&&f('pjcClaimWindowOpen','2026-12-01',TERMS,'2026-12-09')===false,
    'disputed claims are shown but not netted':b.netNow===4240-1200&&b.netIfAllAccepted===2000&&b.claimsNet===1200,
    'a negative net is owed by the printer':f('pjcBill',{sent:{S:1},back:{S:1},good:{S:1}},SNAP,[{id:'x',amount:300,status:'accepted'}],0).owedByPrinter===true,
    'no rate blocks the bill':f('pjcBill',JOB,{rate:null,source:'none'},[],0).blockers.some(x=>x.code==='rate_missing'),
    'cost worked example':(r=>r.ok===true&&r.ink===20&&r.screen===4&&r.labour===5&&r.overhead===2.9&&r.spoilage===1.7&&r.total===34)(f('pjcCostPerPiece',CIN)),
    'cost refuses spoilage of 100 or more':f('pjcCostPerPiece',Object.assign({},CIN,{spoilagePct:100})).ok===false,
    'screens needed is colours x placements':f('pjcCostPerPiece',Object.assign({},CIN,{placements:2})).screen===8,
    'loss when rate is below cost':f('pjcMarginCheck',30,34).status==='loss',
    'thin when under the minimum margin':f('pjcMarginCheck',36,34).status==='thin'&&f('pjcMarginCheck',40,34).status==='ok',
    'garment row selects the rate':f('pjcRateForGarment',GCARD,{technique:'rubber',garment:'hoodie',tier:2},'2026-05-01').rate===44,
    'garment falls back to default row':f('pjcRateForGarment',GCARD,{technique:'rubber',garment:'trouser',tier:2},'2026-05-01').rate===42,
    'hoodie add-on on non-rubber only':f('pjcRateForGarment',GCARD,{technique:'puff',garment:'hoodie',tier:1},'2026-05-01').rate===65
      &&f('pjcRateForGarment',GCARD,{technique:'rubber',garment:'hoodie',tier:1},'2026-05-01').rate===34,
    'no garment row and no default is none':(r=>r.source==='none'&&r.rate===null)(f('pjcRateForGarment',GCARD,{technique:'foil',garment:'hoodie',tier:1},'2026-05-01')),
    'grid above the cap is clamped':(r=>r.rate===125&&r.capped===true&&r.source==='grid'&&/cap/i.test(r.reason))(f('pjcRateFor',PCARD,{technique:'rubber',tier:3},'2026-05-01')),
    'add-on pushing over the cap is clamped':(r=>r.rate===125&&r.capped===true)(f('pjcRateForGarment',PCARD,{technique:'puff',garment:'hoodie',tier:1},'2026-05-01')),
    'exception honoured for the exact article':(r=>r.rate===150&&r.source==='article'&&!r.capped)(f('pjcRateFor',PCARD,{article:' zz901 '},'2026-05-01'))
      &&f('pjcRateForGarment',PCARD,{article:'ZZ902'},'2026-05-01').rate===150&&f('pjcRateFor',PCARD,{article:'ZZ903'},'2026-05-01').rate===125,
    'exception ignored for a grid result':f('pjcRateFor',PCARD,{article:'ZZ901',technique:'rubber',tier:3,placements:1},'2026-05-01').rate===150
      &&f('pjcRateFor',{priceCap:125,grid:{rubber:{3:130}},articles:{ZZ901:{rate:90}},capExceptions:{ZZ901:true}},{article:'ZZ901',technique:'rubber',tier:3},'2026-05-01').rate===90
      &&f('pjcRateFor',{priceCap:125,grid:{rubber:{3:130}},capExceptions:{ZZ901:true}},{article:'ZZ901',technique:'rubber',tier:3},'2026-05-01').rate===125,
    'article over the cap without exception is clamped and flagged':(r=>r.rate===125&&r.capped===true&&r.overCapArticle===true&&r.source==='article')(f('pjcRateFor',PCARD,{article:'ZZ903'},'2026-05-01')),
    'snapshot refuses no rate':f('pjcSnapshotRate',{rate:null,source:'none'})===null&&f('pjcSnapshotRate',{rate:40,source:'none'})===null&&f('pjcSnapshotRate',null)===null,
    'snapshot never exceeds the cap':f('pjcSnapshotRate',f('pjcRateFor',PCARD,{article:'ZZ903'},'2026-05-01'),125)===125&&f('pjcSnapshotRate',{rate:150,source:'article'},125)===null,
    'a stale cap exception is flagged':(i=>i.filter(x=>x.rule==='capException.stale').length===2)(f('pjcRateCardIssues',{priceCap:125,articles:{ZZ904:{rate:90},ZZ901:{rate:150}},capExceptions:{ZZ904:true,ZZ901:true,ZZ999:true}})),
    'duplicate article codes are flagged':f('pjcRateCardIssues',{grid:{rubber:{1:5}},articles:{ZZ9:{rate:1},zz9:{rate:2}}}).some(x=>x.rule==='article.dup')
  };
}

module.exports=async function(){
  const s=suite('print-core');
  const c=loadCore(SRC),f=c.call;
  const frozen=J([CARD,JOB,TERMS,CHECK]);

  s.section('1. pjcRateFor');
  {
    const r=f('pjcRateFor',CARD,{article:'ZZ001',technique:'rubber',tier:2,placements:2},'2026-05-01');
    s.eq('article rate wins over the grid',r.rate,48);s.eq('source is article',r.source,'article');s.eq('version carried',r.version,3);
    s.eq('article code is trimmed and case-folded',f('pjcRateFor',CARD,{article:' zz001 '},'2026-05-01').rate,48);
    s.eq('grid fallback tier 2',f('pjcRateFor',CARD,{technique:'rubber',tier:2},'2026-05-01').rate,40);
    s.eq('grid with 3 placements = 40 + 2 x 10',f('pjcRateFor',CARD,{technique:'rubber',tier:2,placements:3},'2026-05-01').rate,60);
    s.ok('grid source says so on screen',/No article rate yet/.test(f('pjcRateFor',CARD,{technique:'rubber',tier:2},'2026-05-01').reason));
    s.eq('technique is case-insensitive',f('pjcRateFor',CARD,{technique:'RUBBER',tier:1},'2026-05-01').rate,30);
    s.eq('article not yet started falls back to grid',f('pjcRateFor',CARD,{article:'ZZ002',technique:'rubber',tier:2},'2026-02-01').source,'grid');
    s.eq('article inside its dates',f('pjcRateFor',CARD,{article:'ZZ002'},'2026-06-30').rate,52);
    s.eq('article validTo boundary day is out the day after',f('pjcRateFor',CARD,{article:'ZZ002'},'2026-07-01').source,'none');
    s.eq('before the card starts: none',f('pjcRateFor',CARD,{article:'ZZ001'},'2025-12-31').source,'none');
    for(const [label,q,d] of [
      ['unknown article, no technique',{article:'QQ999'},'2026-05-01'],
      ['unknown technique',{technique:'foil',tier:2},'2026-05-01'],
      ['tier missing from that technique',{technique:'puff',tier:4},'2026-05-01'],
      ['tier outside 1-4',{technique:'rubber',tier:5},'2026-05-01'],
      ['placements 0',{technique:'rubber',tier:2,placements:0},'2026-05-01'],
      ['placements 1.5',{technique:'rubber',tier:2,placements:1.5},'2026-05-01'],
      ['bad day string',{article:'ZZ001'},'01-05-2026']]){
      const r=f('pjcRateFor',CARD,q,d);
      s.ok('no rate: '+label+' => source none, rate null (never 0)',r.source==='none'&&r.rate===null&&r.reason.length>5,J(r));
    }
    s.eq('no card at all',f('pjcRateFor',null,{article:'ZZ001'},'2026-05-01').source,'none');
    s.eq('a zero article rate is not a rate',f('pjcRateFor',{articles:{A:{rate:0}}},{article:'A'},'2026-05-01').source,'none');
    s.eq('a fractional article rate is not a rate',f('pjcRateFor',{articles:{A:{rate:4.5}}},{article:'A'},'2026-05-01').source,'none');
    s.eq('no day given: dates are not applied',f('pjcRateFor',CARD,{article:'ZZ002'}).rate,52);
  }

  s.section('2. pjcExpected');
  s.eq('rate x pieces',f('pjcExpected',40,120,500),4800);
  s.eq('minimum job charge lifts a small job',f('pjcExpected',40,5,500),500);
  s.eq('no minimum',f('pjcExpected',40,5),200);
  s.eq('zero pieces cost nothing',f('pjcExpected',40,0,500),0);
  s.eq('a missing rate gives null, not 0',f('pjcExpected',null,5,500),null);
  s.eq('fractional pieces refused',f('pjcExpected',40,2.5,0),null);

  s.section('3. pjcLedger (the design\'s worked example)');
  {
    const L=f('pjcLedger',JOB);
    s.ok('ok',L.ok===true,J(L.errors));
    s.eq('sent total',L.totals.sent,120);s.eq('back total',L.totals.back,116);s.eq('good total',L.totals.good,106);
    s.eq('rework total',L.totals.rework,4);s.eq('rejected total',L.totals.rejected,6);s.eq('missing total',L.totals.missing,4);
    s.eq('every size balance is 0 (nothing unaccounted)',L.totals.balance,0);
    s.eq('S closed',L.sizes.S.state,'closed');
    s.eq('M has rework open',L.sizes.M.state,'rework');
    s.eq('XL has pieces missing',L.sizes.XL.state,'missing');
    s.eq('XL missing = sent - back',L.sizes.XL.missing,2);
    s.eq('cannot close final yet',L.canCloseFinal,false);
    const done=f('pjcLedger',Object.assign({},JOB,{reworkPassed:{M:2,L:2},closedShort:{M:'printer admitted the loss',XL:'printer admitted the loss'}}));
    s.eq('rework passed + shorts closed with reasons => can close',done.canCloseFinal,true);
    s.eq('rework still open until passed',f('pjcLedger',Object.assign({},JOB,{closedShort:{M:'r',XL:'r'}})).canCloseFinal,false);
    s.eq('unchecked pieces keep the size open',f('pjcLedger',{sent:{S:10},back:{S:10},good:{S:6}}).sizes.S.state,'unchecked');
    s.eq('unchecked balance is shown',f('pjcLedger',{sent:{S:10},back:{S:10},good:{S:6}}).sizes.S.balance,4);
    s.eq('nothing sent is not closable',f('pjcLedger',{}).canCloseFinal,false);
    const refuse=(label,job)=>{const r=f('pjcLedger',job);s.ok('refused: '+label,r.ok===false&&r.errors.length>0&&r.sizes===undefined,J(r.errors));};
    refuse('negative count',{sent:{S:10},good:{S:-1}});
    refuse('fractional count',{sent:{S:10},back:{S:2.5}});
    refuse('text count',{sent:{S:'10'}});
    refuse('back more than sent',{sent:{S:10},back:{S:11}});
    refuse('back with a size never sent',{sent:{S:10},back:{M:1}});
    refuse('checked more than back',{sent:{S:10},back:{S:5},good:{S:4},rejected:{S:2}});
    refuse('rework passed more than rework',{sent:{S:10},back:{S:10},good:{S:8},rework:{S:2},reworkPassed:{S:3}});
    refuse('a map that is not a map',{sent:5});
    s.eq('no job',f('pjcLedger',null).ok,false);
  }

  s.section('4. pjcJobStatus');
  {
    const st=(j,d)=>f('pjcJobStatus',j,d);
    s.eq('sent',st({sent:{S:5},expectedBack:'2026-12-10'},'2026-12-05'),'sent');
    s.eq('expected day itself is not late',st({sent:{S:5},expectedBack:'2026-12-10'},'2026-12-10'),'sent');
    s.eq('late the day after',st({sent:{S:5},expectedBack:'2026-12-10'},'2026-12-11'),'late');
    s.eq('no date: never late',st({sent:{S:5}},'2099-01-01'),'sent');
    s.eq('some back, past date: received, not late',st({sent:{S:5},back:{S:2},expectedBack:'2026-12-10'},'2026-12-20'),'received');
    s.eq('checked, nothing else to do, but a rejected piece closes it',st({sent:{S:5},back:{S:5},good:{S:3},rejected:{S:2}},'2026-12-20'),'closed');
    s.eq('checked but a piece is missing (open) is checked',st({sent:{S:5},back:{S:4},good:{S:4}},'2026-12-20'),'checked');
    s.eq('rework',st(JOB,'2026-12-20'),'rework');
    s.eq('closed',st({sent:{S:5},back:{S:5},good:{S:5}},'2026-12-20'),'closed');
    s.eq('partly checked is still received',st({sent:{S:5},back:{S:5},good:{S:2}},'2026-12-20'),'received');
    s.eq('an unreadable ledger has no status',st({sent:{S:5},back:{S:9}},'2026-12-20'),null);
  }

  s.section('5. pjcClaimsFromCheck');
  {
    const r=f('pjcClaimsFromCheck',CHECK,TERMS,COSTS);
    s.eq('one claim for the one printer reason',r.claims.length,1);
    s.eq('4 rejects',r.claims[0].qty,4);s.eq('at garment cost 300 = 1200',r.claims[0].amount,1200);
    s.eq('by size',J(r.claims[0].sizes),J({M:2,L:2}));
    s.eq('photos present: no needsPhotos',r.claims[0].needsPhotos,false);
    s.eq('amount known: not pending',r.claims[0].amountPending,false);
    const np=f('pjcClaimsFromCheck',CHECK,TERMS,null);
    s.ok('non-owner (cost null): amount null and pending',np.claims[0].amount===null&&np.claims[0].amountPending===true);
    s.eq('non-owner still sees qty',np.claims[0].qty,4);
    s.eq('cost unknown {} also pending',f('pjcClaimsFromCheck',CHECK,TERMS,{}).claims[0].amountPending,true);
    const ph=f('pjcClaimsFromCheck',{lines:[{size:'M',qty:3,result:'rejected',fault:'printer',reason:'Smudge',photos:1}]},TERMS,COSTS);
    s.eq('3 rejects with 1 photo need photos',ph.claims[0].needsPhotos,true);
    const two=f('pjcClaimsFromCheck',{lines:[
      {size:'M',qty:1,result:'rejected',fault:'printer',reason:'Smudge',photos:1},
      {size:'L',qty:2,result:'rejected',fault:'printer',reason:'Peeling',photos:2},
      {size:'S',qty:1,result:'rejected',fault:'printer',reason:'Smudge',photos:1}]},TERMS,COSTS);
    s.eq('grouped by reason',two.claims.length,2);s.eq('Smudge group qty',two.claims[0].qty,2);
    s.eq('only us / garment / rework: no claims',f('pjcClaimsFromCheck',{lines:[
      {size:'M',qty:2,result:'rejected',fault:'us',reason:'x',photos:2},
      {size:'M',qty:2,result:'rejected',fault:'garment',reason:'x',photos:2},
      {size:'M',qty:2,result:'rework',fault:'printer',reason:'x',photos:0}]},TERMS,COSTS).claims.length,0);
    s.ok('other basis than garment cost: pending, not guessed',f('pjcClaimsFromCheck',CHECK,{rejectBasis:'rate'},COSTS).claims[0].amountPending===true);
    const bad=f('pjcClaimsFromCheck',{lines:[{size:'M',qty:0,result:'rejected',fault:'printer',reason:'x'},
      {size:'M',qty:1,result:'rejected',fault:'printer',reason:''},{size:'M',qty:1,result:'maybe',fault:'printer',reason:'x'},
      {size:'M',qty:1,result:'rejected',fault:'nobody',reason:'x'}]},TERMS,COSTS);
    s.ok('bad lines are reported, none become claims',bad.errors.length===4&&bad.claims.length===0,J(bad.errors));
    s.ok('no lines',f('pjcClaimsFromCheck',{},TERMS,COSTS).errors.length===1);
  }

  s.section('5b. rework that fails a second time');
  {
    const L=f('pjcLedger',JOBRF);
    s.ok('ledger ok',L.ok===true,J(L.errors));
    s.eq('M: 1 failed',L.sizes.M.reworkFailed,1);s.eq('M: nothing open',L.sizes.M.reworkOpen,0);
    s.eq('L: nothing failed',L.sizes.L.reworkFailed,0);
    s.eq('M rejected after rework',L.sizes.M.rejectedAfterRework,1);
    s.eq('M rejectedTotal = 2 + 1',L.sizes.M.rejectedTotal,3);
    s.eq('totals reworkFailed',L.totals.reworkFailed,1);s.eq('totals rejectedTotal',L.totals.rejectedTotal,7);
    s.eq('totals rejected stays the input 6',L.totals.rejected,6);s.eq('still balanced',L.totals.balance,0);
    s.eq('open rework 0 so it can close (shorts closed with reasons)',L.canCloseFinal,true);
    s.eq('status closed',f('pjcJobStatus',JOBRF,'2026-12-20'),'closed');
    s.eq('failed with nothing open and a short still open is checked',f('pjcJobStatus',Object.assign({},JOBRF,{closedShort:{}}),'2026-12-20'),'checked');
    s.eq('one piece still out: M stays in rework',f('pjcLedger',Object.assign({},JOB,{reworkPassed:{M:1},reworkFailed:{}})).sizes.M.reworkOpen,1);
    s.eq('baseline job has reworkFailed 0 and rejectedTotal = rejected',J([f('pjcLedger',JOB).totals.reworkFailed,f('pjcLedger',JOB).totals.rejectedTotal]),J([0,6]));
    const refuse=(label,job)=>{const r=f('pjcLedger',job);s.ok('refused: '+label,r.ok===false&&r.errors.length>0,J(r.errors));};
    refuse('passed + failed over rework',Object.assign({},JOB,{reworkPassed:{M:1},reworkFailed:{M:2}}));
    refuse('failed over rework',Object.assign({},JOB,{reworkFailed:{M:3}}));
    refuse('negative failed',Object.assign({},JOB,{reworkFailed:{M:-1}}));
    refuse('fractional failed',Object.assign({},JOB,{reworkFailed:{M:0.5}}));
    s.eq('passed + failed exactly equal to rework is fine',f('pjcLedger',Object.assign({},JOB,{reworkPassed:{M:1},reworkFailed:{M:1}})).ok,true);
    const r=f('pjcReworkReturnClaims',RET,TERMS,COSTS);
    s.eq('1 failed piece raises one claim',r.claims.length,1);
    s.eq('of 1 piece',r.claims[0].qty,1);s.eq('1 x 300',r.claims[0].amount,300);
    s.eq('reason text',r.claims[0].reason,'Failed after rework');s.eq('kind reject',r.claims[0].kind,'reject');
    s.eq('by size',J(r.claims[0].sizes),J({M:1}));
    s.eq('1 photo for 1 piece: no needsPhotos',r.claims[0].needsPhotos,false);
    s.eq('no photo: needsPhotos',f('pjcReworkReturnClaims',[{size:'M',qty:2,result:'failed'}],TERMS,COSTS).claims[0].needsPhotos,true);
    s.eq('fault us: no claim',f('pjcReworkReturnClaims',[{size:'M',qty:1,result:'failed',fault:'us'}],TERMS,COSTS).claims.length,0);
    s.eq('fault garment: no claim',f('pjcReworkReturnClaims',[{size:'M',qty:1,result:'failed',fault:'garment'}],TERMS,COSTS).claims.length,0);
    s.eq('explicit printer fault: claim',f('pjcReworkReturnClaims',[{size:'M',qty:1,result:'failed',fault:'printer'}],TERMS,COSTS).claims.length,1);
    s.eq('passed only: no claim',f('pjcReworkReturnClaims',[{size:'M',qty:2,result:'passed'}],TERMS,COSTS).claims.length,0);
    s.eq('two failed lines group into one claim',J((x=>[x.claims.length,x.claims[0].qty,x.claims[0].amount])(f('pjcReworkReturnClaims',[{size:'M',qty:1,result:'failed',photos:1},{size:'L',qty:2,result:'failed',photos:2}],TERMS,COSTS))),J([1,3,900]));
    const np=f('pjcReworkReturnClaims',RET,TERMS,null);
    s.ok('non-owner: qty seen, amount pending',np.claims[0].qty===1&&np.claims[0].amount===null&&np.claims[0].amountPending===true);
    s.ok('other basis than garment cost: pending',f('pjcReworkReturnClaims',RET,{rejectBasis:'rate'},COSTS).claims[0].amountPending===true);
    s.eq('same reason merges with another reject check',f('pjcClaimsFromCheck',{lines:[{size:'M',qty:1,result:'rejected',fault:'printer',reason:'Failed after rework',photos:1}]},TERMS,COSTS).claims[0].qty,1);
    const bad=f('pjcReworkReturnClaims',[{size:'M',qty:0,result:'failed'},{size:'M',qty:1,result:'maybe'},{size:'M',qty:1,result:'failed',fault:'nobody'}],TERMS,COSTS);
    s.ok('bad lines are reported, no claims',bad.errors.length===3&&bad.claims.length===0,J(bad.errors));
    s.ok('not an array',f('pjcReworkReturnClaims',null,TERMS,COSTS).errors.length===1);
    const bl=f('pjcBill',JOBRF,SNAP,r.claims.map(c=>Object.assign({id:'rf',amount:c.amount,status:'accepted'},{reason:c.reason,qty:c.qty})),0);
    s.eq('billable: (106 good + 3 reworkPassed) x 40, failed piece earns nothing, less accepted 300',bl.netNow,4360-300);
    s.eq('gross excludes the failed piece',bl.gross,4360);
    s.ok('failed piece shown at 0, not pending',bl.lines.some(l=>l.kind==='rework_failed'&&l.qty===1&&l.amount===0&&l.pending===false));
    s.ok('no rework_open blocker once everything is answered',!bl.blockers.some(x=>x.code==='rework_open'),J(bl.blockers));
    s.eq('no blockers at all',bl.blockers.length,0);
    const still=f('pjcBill',Object.assign({},JOBRF,{reworkPassed:{M:0,L:2}}),SNAP,[],0);
    s.ok('one piece still out: rework_open for 1',still.blockers.some(x=>x.code==='rework_open'&&/^1 piece /.test(x.message)),J(still.blockers));
    s.eq('baseline bill has no rework_failed line',f('pjcBill',JOB,SNAP,[],0).lines.some(l=>l.kind==='rework_failed'),false);
  }

  s.section('6. pjcMissingClaim and 7. pjcClaimWindowOpen');
  {
    const L=f('pjcLedger',JOB),L0=f('pjcLedger',{sent:{S:5},back:{S:5},good:{S:5}});
    const m=d=>f('pjcMissingClaim',L,TERMS,'2026-12-01',d,COSTS);
    const early=m('2026-12-03');
    s.ok('during the grace: pending, with the date',early.pending===true&&early.graceEnds==='2026-12-08'&&early.qty===4&&early.claim===null,J(early));
    s.eq('the grace end day itself: still pending',m('2026-12-08').pending,true);
    const late=m('2026-12-09');
    s.ok('the day after: claim of 4 x 300',late.pending===false&&late.claim.qty===4&&late.claim.amount===1200,J(late));
    s.eq('by size',J(late.claim.sizes),J({M:2,XL:2}));
    s.ok('non-owner: claim without an amount',(r=>r.claim.amount===null&&r.claim.amountPending===true&&r.claim.qty===4)(f('pjcMissingClaim',L,TERMS,'2026-12-01','2026-12-20',null)));
    s.ok('nothing missing: no claim',(r=>r.pending===false&&r.claim===null)(f('pjcMissingClaim',L0,TERMS,'2026-12-01','2026-12-20',COSTS)));
    s.ok('grace 0: claim the next day',f('pjcMissingClaim',L,{graceDays:0,rejectBasis:'garmentCost'},'2026-12-01','2026-12-02',COSTS).pending===false);
    s.ok('grace crosses a month end',f('pjcMissingClaim',L,TERMS,'2026-12-28','2026-12-30',COSTS).graceEnds==='2027-01-04');
    s.ok('bad inputs report errors',f('pjcMissingClaim',L,TERMS,'soon','2026-12-02',COSTS).errors.length===1&&f('pjcMissingClaim',{ok:false},TERMS,'2026-12-01','2026-12-02',COSTS).errors.length===1);
    s.ok('no grace in the terms is an error, not a free claim',f('pjcMissingClaim',L,{},'2026-12-01','2026-12-30',COSTS).claim===null);
    const w=d=>f('pjcClaimWindowOpen','2026-12-01',TERMS,d);
    s.ok('window open on the received day',w('2026-12-01')===true);
    s.ok('window open on day 7',w('2026-12-08')===true);
    s.ok('window shut on day 8',w('2026-12-09')===false);
    s.ok('window never open on bad input',f('pjcClaimWindowOpen',null,TERMS,'2026-12-02')===false&&f('pjcClaimWindowOpen','2026-12-01',{},'2026-12-02')===false);
  }

  s.section('8. pjcBill (worked example)');
  {
    const exp=f('pjcExpected',40,120,500);
    s.eq('expected 4800',exp,4800);
    const none=f('pjcBill',JOB,SNAP,[],0);
    s.eq('billable now = 106 good x 40',none.netNow,4240);s.eq('gross',none.gross,4240);
    s.ok('rework shown as pending until passed',none.lines.some(l=>l.kind==='rework_pending'&&l.qty===4&&l.pending===true&&l.amount===160));
    s.eq('with no claims: 110 x 40 if rework passes',none.netIfAllAccepted,4400);
    const claims=[{id:'c1',kind:'reject',reason:'Cracked print',qty:4,amount:1200,status:'raised'},{id:'c2',kind:'missing',reason:'Missing pieces',qty:4,amount:1200,status:'sent'}];
    const b=f('pjcBill',JOB,SNAP,claims,0);
    s.eq('open claims are not netted now',b.netNow,4240);s.eq('netIfAllAccepted = 4400 - 2400',b.netIfAllAccepted,2000);
    s.ok('claims appear as negatives, pending',b.lines.filter(l=>l.kind==='claim').every(l=>l.amount===-1200&&l.pending===true));
    const mix=f('pjcBill',JOB,SNAP,[{id:'c1',amount:1200,status:'accepted'},{id:'c2',amount:1200,status:'disputed'}],0);
    s.eq('accepted netted, disputed shown not netted',mix.netNow,3040);s.eq('claimsNet',mix.claimsNet,1200);s.eq('if all accepted',mix.netIfAllAccepted,2000);
    s.eq('settled counts as netted',f('pjcBill',JOB,SNAP,[{amount:1200,status:'settled'}],0).netNow,3040);
    s.eq('withdrawn claims disappear',f('pjcBill',JOB,SNAP,[{amount:1200,status:'withdrawn'}],0).netIfAllAccepted,4400);
    s.eq('SLA withhold is deducted',f('pjcBill',JOB,SNAP,[],100).netNow,4140);
    s.eq('withhold in the all-accepted figure too',f('pjcBill',JOB,SNAP,[],100).netIfAllAccepted,4300);
    const codes=b.blockers.map(x=>x.code).sort();
    s.eq('blockers: sizes open, rework open, claims unanswered',J(codes),J(['claims_unanswered','rework_open','sizes_open']));
    s.ok('blocker names the open sizes',b.blockers.find(x=>x.code==='sizes_open').sizes.join()==='M,L,XL');
    const clean=f('pjcBill',{sent:{S:10},back:{S:10},good:{S:10}},SNAP,[],0);
    s.ok('clean closed job has no blockers and bills 400',clean.blockers.length===0&&clean.netNow===400);
    const owed=f('pjcBill',{sent:{S:1},back:{S:1},good:{S:1}},SNAP,[{id:'x',amount:300,status:'accepted'}],0);
    s.ok('negative net allowed and flagged owed by printer',owed.netNow===-260&&owed.owedByPrinter===true);
    s.ok('positive net not flagged',none.owedByPrinter===false);
    const nr=f('pjcBill',JOB,{rate:null,source:'none'},[],0);
    s.ok('rate not on card blocks, nothing priced as 0',nr.blockers.some(x=>x.code==='rate_missing')&&nr.netNow===null&&nr.gross===null);
    s.ok('a claim with no amount blocks',f('pjcBill',JOB,SNAP,[{id:'c',amount:null,status:'accepted'}],0).blockers.some(x=>x.code==='claim_amount_pending'));
    s.ok('bad withhold refused',f('pjcBill',JOB,SNAP,[],-5).errors.length===1&&f('pjcBill',JOB,SNAP,[],2.5).errors.length===1);
    s.ok('fractional claim amount refused',f('pjcBill',JOB,SNAP,[{amount:1.5,status:'accepted'}],0).errors.length===1);
    s.ok('unreadable ledger refused',f('pjcBill',{sent:{S:1},back:{S:2}},SNAP,[],0).errors.length>0);
  }

  s.section('9. pjcRateCardIssues');
  {
    const iss=card=>f('pjcRateCardIssues',card).map(x=>x.rule);
    s.eq('the sample card is clean',J(iss(CARD)),'[]');
    s.ok('negative rate',iss({grid:{rubber:{2:-1}}}).indexOf('grid.rate')>=0);
    s.ok('fractional rate',iss({grid:{rubber:{2:4.5}}}).indexOf('grid.rate')>=0);
    s.ok('tier 5',iss({grid:{rubber:{5:10}}}).indexOf('grid.tier')>=0);
    s.ok('tier 0',iss({grid:{rubber:{0:10}}}).indexOf('grid.tier')>=0);
    s.ok('technique without tiers',iss({grid:{rubber:{}}}).indexOf('grid.technique')>=0);
    s.ok('unnamed technique',iss({grid:{' ':{1:5}}}).indexOf('grid.technique')>=0);
    s.ok('article negative rate',iss({articles:{A:{rate:-3}}}).indexOf('article.rate')>=0);
    s.ok('duplicate article codes (case and spaces)',iss({articles:{'ab1':{rate:1},' AB1':{rate:2}}}).indexOf('article.dup')>=0);
    s.ok('validTo before validFrom',iss({articles:{A:{rate:1,validFrom:'2026-05-02',validTo:'2026-05-01'}}}).indexOf('article.range')>=0);
    s.ok('validTo equal to validFrom is fine',iss({articles:{A:{rate:1,validFrom:'2026-05-01',validTo:'2026-05-01'}}}).length===0);
    s.ok('impossible date',iss({articles:{A:{rate:1,validFrom:'2026-02-30'}}}).indexOf('article.from')>=0);
    s.ok('bad addPlacement and minJob',iss({addPlacement:-1,minJob:2.5}).length===2);
    s.ok('no card',iss(null).indexOf('card.missing')>=0);
  }

  s.section('10. pjcRateForGarment (a new function; pjcRateFor is unchanged)');
  {
    const g=(q,d)=>f('pjcRateForGarment',GCARD,q,d||'2026-05-01');
    s.eq('garment row hit: rubber hoodie tier 2',g({technique:'rubber',garment:'hoodie',tier:2}).rate,44);
    s.eq('garment row hit: rubber tee tier 3',g({technique:'rubber',garment:'tee',tier:3}).rate,55);
    s.eq('garment is case-insensitive',g({technique:'Rubber',garment:' TEE ',tier:1}).rate,30);
    s.eq('unknown garment falls back to default row',g({technique:'rubber',garment:'trouser',tier:2}).rate,42);
    s.ok('default row is named on screen',/default garment/.test(g({technique:'rubber',garment:'trouser',tier:2}).reason));
    s.eq('no garment given uses the default row',g({technique:'puff',tier:1}).rate,50);
    s.eq('hoodie add-on applies in a non-rubber technique',g({technique:'puff',garment:'hoodie',tier:1}).rate,65);
    s.eq('no add-on for a hoodie in rubber',g({technique:'rubber',garment:'hoodie',tier:1}).rate,34);
    s.eq('no add-on for a tee in puff',g({technique:'puff',garment:'tee',tier:2}).rate,60);
    s.eq('placements and add-on stack: default 50 + 2 x 10 + 15',g({technique:'puff',garment:'hoodie',tier:1,placements:3}).rate,85);
    s.eq('article rate still wins',g({article:'zz001',technique:'rubber',garment:'hoodie',tier:2}).source,'article');
    s.eq('article rate value',g({article:'ZZ001',technique:'rubber',garment:'hoodie',tier:2}).rate,48);
    s.eq('grid source version carried',g({technique:'rubber',garment:'tee',tier:1}).version,5);
    for(const [label,q,d] of [
      ['foil hoodie: no hoodie row, no default',{technique:'foil',garment:'hoodie',tier:1},'2026-05-01'],
      ['foil tee tier 4 missing',{technique:'foil',garment:'tee',tier:4},'2026-05-01'],
      ['unknown technique',{technique:'embroidery',garment:'tee',tier:1},'2026-05-01'],
      ['tier outside 1-4',{technique:'rubber',garment:'tee',tier:5},'2026-05-01'],
      ['placements 0',{technique:'rubber',garment:'tee',tier:1,placements:0},'2026-05-01'],
      ['bad day',{technique:'rubber',garment:'tee',tier:1},'01-05-2026'],
      ['no technique',{garment:'tee',tier:1},'2026-05-01']]){
      const r=f('pjcRateForGarment',GCARD,q,d);
      s.ok('none: '+label,r.source==='none'&&r.rate===null&&r.reason.length>5,J(r));
    }
    s.eq('no card',f('pjcRateForGarment',null,{technique:'rubber'},'2026-05-01').source,'none');
    s.eq('a default key is not a garment called "default"',g({technique:'foil',garment:'default',tier:1}).source,'none');
    s.eq('bad add-on on the card is refused',f('pjcRateForGarment',Object.assign({},GCARD,{garmentAdd:{hoodie:1.5}}),{technique:'puff',garment:'hoodie',tier:1},'2026-05-01').source,'none');
    s.eq('existing pjcRateFor is unchanged by garment rows',f('pjcRateFor',CARD,{technique:'rubber',tier:2},'2026-05-01').rate,40);
  }

  s.section('11. pjcCostPerPiece');
  {
    const c1=f('pjcCostPerPiece',CIN);
    s.ok('ok and no errors',c1.ok===true&&c1.errors.length===0,J(c1));
    s.eq('ink',c1.ink,20);s.eq('screen',c1.screen,4);s.eq('labour',c1.labour,5);s.eq('overhead',c1.overhead,2.9);
    s.eq('spoilage',c1.spoilage,1.7);s.eq('total rounds to whole rupees only at the end',c1.total,34);
    const c2=f('pjcCostPerPiece',Object.assign({},CIN,{colours:3,placements:2}));
    // ink 3x2x100x0.1 = 60; screens 6 x 600/300 = 12; labour 5; base 77; overhead 7.7; sub 84.7; /0.95 = 89.1578... -> 89
    s.ok('3 colours, 2 placements: ink 60, screen 12, total 89',c2.ink===60&&c2.screen===12&&c2.total===89,J(c2));
    const z=f('pjcCostPerPiece',Object.assign({},CIN,{inkRsPerGram:0,overheadPct:0,spoilagePct:0}));
    // base = 0 + 4 + 5 = 9, nothing added on
    s.ok('zero ink, overhead and spoilage are allowed (not "missing")',z.ok===true&&z.ink===0&&z.total===9,J(z));
    const refuse=(label,patch,field)=>{
      const r=f('pjcCostPerPiece',Object.assign({},CIN,patch));
      s.ok('refused: '+label,r.ok===false&&r.errors.indexOf(field)>=0&&r.total===undefined,J(r));
    };
    refuse('0 colours',{colours:0},'colours');refuse('1.5 colours',{colours:1.5},'colours');
    refuse('0 placements',{placements:0},'placements');refuse('area 0',{areaSqIn:0},'areaSqIn');
    refuse('negative ink price',{inkRsPerGram:-1},'inkRsPerGram');refuse('negative grams',{gramsPerSqInPerColour:-0.1},'gramsPerSqInPerColour');
    refuse('negative screen cost',{screenRs:-5},'screenRs');refuse('screen life 0',{screenLifePieces:0},'screenLifePieces');
    refuse('fractional screen life',{screenLifePieces:10.5},'screenLifePieces');
    refuse('negative labour',{labourRsPerHour:-1},'labourRsPerHour');refuse('pieces per hour 0',{piecesPerHour:0},'piecesPerHour');
    refuse('negative overhead',{overheadPct:-1},'overheadPct');refuse('spoilage 100',{spoilagePct:100},'spoilagePct');
    refuse('negative spoilage',{spoilagePct:-1},'spoilagePct');refuse('NaN ink price',{inkRsPerGram:NaN},'inkRsPerGram');
    refuse('a string number',{screenRs:'600'},'screenRs');refuse('null labour',{labourRsPerHour:null},'labourRsPerHour');
    const miss=Object.assign({},CIN);delete miss.screenRs;delete miss.overheadPct;
    const rm=f('pjcCostPerPiece',miss);
    s.ok('missing fields are named, never silently 0',rm.ok===false&&J(rm.errors)===J(['screenRs','overheadPct']),J(rm));
    s.ok('not an object',f('pjcCostPerPiece',null).ok===false&&f('pjcCostPerPiece',[]).errors.length===11);
  }

  s.section('12. pjcMarginCheck');
  {
    s.ok('loss: rate 30 against cost 34',(r=>r.ok&&r.status==='loss'&&r.margin===-4&&/lose Rs 4/.test(r.reason))(f('pjcMarginCheck',30,34)));
    s.ok('thin: rate 36 against cost 34 (5.6% < 15%)',(r=>r.status==='thin'&&r.margin===2&&r.marginPct===5.6)(f('pjcMarginCheck',36,34)));
    s.ok('ok: rate 40 against cost 34 (15% exactly is ok)',(r=>r.status==='ok'&&r.margin===6&&r.marginPct===15)(f('pjcMarginCheck',40,34)));
    s.eq('equal rate and cost is thin, not loss',f('pjcMarginCheck',34,34).status,'thin');
    s.eq('custom minimum 5% makes 36 ok',f('pjcMarginCheck',36,34,5).status,'ok');
    s.eq('custom minimum 30% makes 40 thin',f('pjcMarginCheck',40,34,30).status,'thin');
    s.eq('zero cost is ok',f('pjcMarginCheck',40,0).status,'ok');
    for(const [label,a] of [['rate 0',[0,34]],['negative rate',[-5,34]],['missing rate',[null,34]],['string rate',['40',34]],['negative cost',[40,-1]],
      ['missing cost',[40,null]],['NaN cost',[40,NaN]],['minimum 100',[40,34,100]],['negative minimum',[40,34,-1]],['string minimum',[40,34,'15']]]){
      const r=f('pjcMarginCheck',...a);
      s.ok('invalid: '+label,r.ok===false&&r.status===undefined,J(r));
    }
  }

  s.section('13. pjcMissingCostInputs');
  {
    const all=f('pjcMissingCostInputs',{});
    s.eq('empty object lists all 11 fields',all.length,11);
    s.ok('every entry has field, a plain label and a scope',all.every(x=>x.field&&x.label.length>5&&(x.scope==='shop'||x.scope==='design')),J(all));
    s.eq('nothing is missing when complete',f('pjcMissingCostInputs',CIN).length,0);
    s.eq('null input lists everything',f('pjcMissingCostInputs',null).length,11);
    const some=f('pjcMissingCostInputs',Object.assign({},CIN,{screenLifePieces:0,inkRsPerGram:undefined,spoilagePct:100}));
    s.eq('invalid values count as missing, in order',J(some.map(x=>x.field)),J(['inkRsPerGram','screenLifePieces','spoilagePct']));
    const lab=Object.fromEntries(all.map(x=>[x.field,x.label]));
    s.ok('plain-English labels for the shop settings',/ink price per gram/.test(lab.inkRsPerGram)&&/ink grams per sq inch per colour/.test(lab.gramsPerSqInPerColour)
      &&/screen cost/.test(lab.screenRs)&&/screen life in pieces/.test(lab.screenLifePieces)&&/labour cost per hour/.test(lab.labourRsPerHour)
      &&/pieces per hour/.test(lab.piecesPerHour)&&/overhead %/.test(lab.overheadPct)&&/spoilage %/.test(lab.spoilagePct),J(lab));
    s.eq('shop scope lists 8 fields',all.filter(x=>x.scope==='shop').length,8);
    s.eq('zero ink price is not missing',f('pjcMissingCostInputs',Object.assign({},CIN,{inkRsPerGram:0})).length,0);
  }

  s.section('14. price cap');
  {
    const R=(q,d)=>f('pjcRateFor',PCARD,q,d||'2026-05-01'),G=(q)=>f('pjcRateForGarment',PCARD,q,'2026-05-01');
    const g=R({technique:'rubber',tier:3});
    s.eq('grid 130 over cap 125 is clamped to 125',g.rate,125);
    s.ok('clamped grid result carries capped:true, a reason, no overCapArticle',g.capped===true&&/125/.test(g.reason)&&g.overCapArticle===undefined&&g.source==='grid');
    s.eq('grid within the cap is untouched',R({technique:'rubber',tier:2}).rate,120);
    s.ok('within-cap result has no capped flag',R({technique:'rubber',tier:2}).capped===undefined);
    s.eq('placement charge pushing 120+10 over the cap is clamped',R({technique:'rubber',tier:2,placements:2}).rate,125);
    s.eq('garment add-on 115+15 over the cap is clamped',G({technique:'puff',garment:'hoodie',tier:1}).rate,125);
    s.ok('garment clamp carries capped:true',G({technique:'puff',garment:'hoodie',tier:1}).capped===true);
    s.eq('garment add-on within the cap stands (100+15)',G({technique:'puff',garment:'hoodie',tier:2}).rate,115);
    s.eq('exception article ZZ901 stays at 150 (trimmed, any case)',R({article:' zz901 '}).rate,150);
    s.eq('exception ZZ902 (key with spaces/lower case) stays at 150',R({article:'ZZ902'}).rate,150);
    s.ok('exception result is not flagged capped',R({article:'ZZ901'}).capped===undefined&&R({article:'ZZ901'}).capException===true);
    s.eq('garment function honours the exception too',G({article:'ZZ901',technique:'puff',garment:'hoodie',tier:1}).rate,150);
    const o=R({article:'ZZ903'});
    s.ok('article 150 without exception: clamped to 125, capped and overCapArticle',o.rate===125&&o.capped===true&&o.overCapArticle===true&&o.source==='article');
    s.ok('garment function flags the same',(r=>r.rate===125&&r.overCapArticle===true)(G({article:'ZZ903'})));
    s.eq('article within the cap is untouched',R({article:'ZZ904'}).rate,90);
    s.eq('exception does not carry to another article code',R({article:'ZZ90'}).source,'none');
    s.eq('exception ignored for a grid result (article ZZ901 dated out, grid 130)',
      f('pjcRateFor',Object.assign({},PCARD,{articles:{ZZ901:{rate:150,validTo:'2026-01-31'}}}),{article:'ZZ901',technique:'rubber',tier:3},'2026-05-01').rate,125);
    s.eq('exception is true-only: a false entry does not excuse',
      f('pjcRateFor',Object.assign({},PCARD,{capExceptions:{ZZ901:false}}),{article:'ZZ901'},'2026-05-01').rate,125);
    s.eq('no cap: article 150 unchanged',f('pjcRateFor',{articles:{ZZ903:{rate:150}}},{article:'ZZ903'},'2026-05-01').rate,150);
    s.eq('no cap: grid 130 unchanged',f('pjcRateFor',{grid:{rubber:{3:130}}},{technique:'rubber',tier:3},'2026-05-01').rate,130);
    s.eq('an invalid cap (0) is ignored by the rate',f('pjcRateFor',{priceCap:0,grid:{rubber:{3:130}}},{technique:'rubber',tier:3},'2026-05-01').rate,130);
    s.eq('no rate stays null under a cap',R({technique:'foil',tier:1}).rate,null);
    s.eq('minJob is not capped: minimum 500 still applies',f('pjcExpected',125,2,500),500);
    s.eq('pjcExpected is unchanged by the cap: a 150 rate is 300 for 2 pieces',f('pjcExpected',150,2,0),300);
    s.eq('minJob on a capped card is untouched in the card issues',f('pjcRateCardIssues',{priceCap:125,minJob:500}).length,0);
    // snapshot and bill
    const snapRes=R({article:'ZZ903'});
    const sr=f('pjcSnapshotRate',snapRes,125);
    s.eq('snapshot of a capped result is 125',sr,125);
    s.eq('snapshot refuses a null rate',f('pjcSnapshotRate',{rate:null,source:'none',version:7}),null);
    s.eq('snapshot refuses source none even with a number',f('pjcSnapshotRate',{rate:40,source:'none'}),null);
    s.eq('snapshot refuses a non-result',f('pjcSnapshotRate',undefined),null);
    s.eq('snapshot refuses 0 and fractions',f('pjcSnapshotRate',{rate:0,source:'grid'})===null&&f('pjcSnapshotRate',{rate:12.5,source:'grid'})===null,true);
    s.eq('snapshot refuses an uncapped 150 under cap 125',f('pjcSnapshotRate',{rate:150,source:'article'},125),null);
    s.eq('snapshot allows an exception rate of 150',f('pjcSnapshotRate',R({article:'ZZ901'}),125),150);
    s.eq('snapshot without a cap passes the rate',f('pjcSnapshotRate',{rate:150,source:'article'}),150);
    const bill=f('pjcBill',JOB,{rate:sr,source:'article',version:7},[],0);
    s.eq('the bill uses the capped snapshot: 106 x 125',bill.gross,106*125);
    // card issues
    const I=card=>f('pjcRateCardIssues',card),has=(i,r)=>i.some(x=>x.rule===r);
    s.eq('a clean capped card has no issues',I({priceCap:125,grid:{rubber:{1:30,2:125}},articles:{ZZ904:{rate:90},ZZ901:{rate:150}},capExceptions:{ZZ901:true}}).length,0);
    s.ok('the made-up cap card flags its over-cap grid cell and over-cap article',has(I(PCARD),'grid.overCap')&&has(I(PCARD),'article.overCap'));
    s.ok('priceCap 0 is flagged',has(I({priceCap:0}),'card.priceCap'));
    s.ok('priceCap negative is flagged',has(I({priceCap:-5}),'card.priceCap'));
    s.ok('priceCap fractional is flagged',has(I({priceCap:12.5}),'card.priceCap'));
    s.ok('priceCap text is flagged',has(I({priceCap:'125'}),'card.priceCap'));
    s.ok('priceCap absent or null is not flagged',!has(I({}),'card.priceCap')&&!has(I({priceCap:null}),'card.priceCap'));
    const go=I({priceCap:125,grid:{rubber:{1:30,3:130}}}).filter(x=>x.rule==='grid.overCap');
    s.ok('grid cell above the cap is flagged with its path',go.length===1&&go[0].path==='grid.rubber.3');
    s.ok('a nested garment grid cell above the cap is flagged',I({priceCap:125,grid:{puff:{tee:{1:130},default:{1:60}}}}).some(x=>x.rule==='grid.overCap'&&x.path==='grid.puff.tee.1'));
    s.ok('grid at exactly the cap is fine',!has(I({priceCap:125,grid:{rubber:{1:125}}}),'grid.overCap'));
    s.ok('article above the cap with no exception is flagged',has(I({priceCap:125,articles:{ZZ903:{rate:150}}}),'article.overCap'));
    s.ok('article above the cap WITH an exception is not flagged',!has(I({priceCap:125,articles:{ZZ901:{rate:150}},capExceptions:{ZZ901:true}}),'article.overCap'));
    s.ok('exception for a code with no article is stale',has(I({priceCap:125,articles:{},capExceptions:{ZZ999:true}}),'capException.stale'));
    s.ok('exception with no articles at all is stale',has(I({priceCap:125,capExceptions:{ZZ999:true}}),'capException.stale'));
    s.ok('exception whose rate is within the cap is stale',has(I({priceCap:125,articles:{ZZ904:{rate:90}},capExceptions:{ZZ904:true}}),'capException.stale'));
    s.ok('exception for a code with a rate of 0 is stale',has(I({priceCap:125,articles:{ZZ904:{rate:0}},capExceptions:{ZZ904:true}}),'capException.stale'));
    s.ok('exception with no cap on the card is stale',has(I({articles:{ZZ904:{rate:150}},capExceptions:{ZZ904:true}}),'capException.stale'));
    s.ok('a false exception is ignored',!has(I({priceCap:125,capExceptions:{ZZ999:false}}),'capException.stale'));
    s.ok('capExceptions must be an object',has(I({priceCap:125,capExceptions:['ZZ1']}),'capExceptions.shape'));
    s.ok('the old checks still run under a cap (bad article rate)',has(I({priceCap:125,articles:{ZZ1:{rate:-4}}}),'article.rate'));
    s.ok('no cap, no cap issues',!I({grid:{rubber:{1:900}},articles:{ZZ1:{rate:900}}}).some(x=>/Cap|cap/.test(x.rule)));
  }

  s.section('15. pjcPriceJob (derived rate, working shown)');
  {
    const P=(q,card,day)=>f('pjcPriceJob',card||TCARD,Object.assign({},TQ,q),day||'2026-05-01');
    const labels=r=>r.steps.map(x=>x.label).join('|');
    // rubber tee normal 2 colours: tier max(2,2)=2, base 40, no adds, pieces 150 band 0% -> 40
    const r0=P({});
    s.ok('rubber: tier 2, base 40, one step, rate 40',r0.ok===true&&r0.source==='derived'&&r0.tier===2&&r0.rate===40&&r0.steps.length===1&&r0.steps[0].running===40&&r0.version===9&&r0.capped===false);
    // puff: 40 + 5 = 45; plus 1 extra placement 10 = 55
    const r1=P({technique:'puff',placements:2});
    s.ok('puff 2 placements: 40, +5, +10 = 55, running totals tracked',r1.rate===55&&J(r1.steps.map(x=>x.running))==='[40,45,55]'&&J(r1.steps.map(x=>x.amount))==='[40,5,10]');
    s.eq('steps sum to the rate',r1.steps.reduce((t,x,i)=>i===0?x.amount:t+x.amount,0),r1.rate);
    s.eq('technique name is case-insensitive',P({technique:' PLASTISOL '}).rate,45);
    s.eq('three placements = two extras (+20)',P({placements:3}).rate,60);
    // rounding: unknown garment -> default row tier 2 = 42 -> 40 (-2); puff 47 -> 45 (-2)
    const g=P({garment:'socks'});
    s.ok('unknown garment uses the default row, rounded 42 -> 40 with a step',g.rate===40&&/default/.test(g.steps[0].label)&&g.steps[g.steps.length-1].amount===-2&&/Rounded/.test(g.steps[g.steps.length-1].label));
    s.eq('47 rounds down to 45',P({garment:'socks',technique:'puff'}).rate,45);
    s.eq('hoodie row picks 50 at tier 2',P({garment:'Hoodie'}).rate,50);
    // tiers
    s.ok('small 1 colour tier 1; small 2 and 3 colours tier 2; small 4 colours tier 3',P({printSize:'small',colours:1}).tier===1&&P({printSize:'small',colours:2}).tier===2&&P({printSize:'small',colours:3}).tier===2&&P({printSize:'small',colours:4}).tier===3);
    s.ok('large tier 3 = 60; allover tier 4 = 90; 6 colours normal tier 4',P({printSize:'large',colours:1}).rate===60&&P({printSize:'allover',colours:1}).rate===90&&P({colours:6}).tier===4);
    s.ok('colour tiers 5 colours = 3, 4 = 3',P({colours:5}).tier===3&&P({colours:4}).tier===3);
    // quantity: hoodie 4 colours tier 3 base 70: 49 -> +10% = +7 = 77 -> 75; 300 -> -5% of 70 = -3.5 -> -3 = 67 -> 65; 1000 -> -8% = -5.6 -> -6 = 64 -> 65
    const H=n=>P({garment:'hoodie',colours:4,pieces:n}),qs=r=>r.steps.find(x=>/^Quantity/.test(x.label));
    s.ok('49 pieces: +10% = +7, rate 75',qs(H(49)).amount===7&&H(49).rate===75);
    s.ok('50 pieces: no quantity step, rate 70',qs(H(50))===undefined&&H(50).rate===70);
    s.ok('299 pieces: still no step',qs(H(299))===undefined&&H(299).rate===70);
    s.ok('300 pieces: -5% = -3 (rounded), rate 65',qs(H(300)).amount===-3&&H(300).rate===65);
    s.ok('999 pieces: same band as 300',qs(H(999)).amount===-3&&H(999).rate===65);
    s.ok('1000 pieces: -8% = -6, rate 65',qs(H(1000)).amount===-6&&H(1000).rate===65);
    s.ok('band order in the list does not matter (largest from <= pieces)',H(1).steps.some(x=>x.amount===7)&&qs(H(1000)).label.indexOf('-8%')>0);
    // small-logo band: tee tier 1 base 10 -> 15 (+5); hoodie tier 1 30 + 5 = 35 -> 25 (-10)
    const lo=P({printSize:'small',colours:1},LOWCARD),hi=P({printSize:'small',colours:1,garment:'hoodie',technique:'plastisol'});
    s.ok('small logo below 15 is lifted to 15 with a labelled step',lo.rate===15&&lo.steps[lo.steps.length-1].amount===5&&/Small-logo/.test(lo.steps[lo.steps.length-1].label));
    s.ok('small logo above 25 is cut to 25 with a labelled step',hi.rate===25&&hi.steps[hi.steps.length-1].amount===-10&&/Small-logo/.test(hi.steps[hi.steps.length-1].label));
    s.ok('every technique keeps tier 1 in 15..25',['rubber','plastisol','puff','sublimation'].every(t=>['tee','hoodie'].every(gm=>[1,49,150,1000].every(n=>{const r=P({technique:t,garment:gm,printSize:'small',colours:1,pieces:n},LOWCARD);return r.rate>=15&&r.rate<=25;}))));
    s.ok('tier 2 is not clamped into the small-logo band',P({printSize:'small',colours:2}).rate===40);
    // cap: allover 6 colours tee = 90, puff +5, 4 placements +30 = 125, 49 pieces +10% = 12.5 -> 13 = 138 -> 140 -> cap 125 (-15)
    const cp=P({printSize:'allover',colours:6,technique:'puff',placements:4,pieces:49});
    s.ok('cap clamps 140 to 125 with a step, capped:true',cp.rate===125&&cp.capped===true&&/cap/i.test(cp.steps[cp.steps.length-1].label)&&cp.steps[cp.steps.length-1].amount===-15);
    s.ok('exactly the cap is not flagged',P({printSize:'allover',colours:6,technique:'puff',placements:4}).rate===125&&P({printSize:'allover',colours:6,technique:'puff',placements:4}).capped===false);
    // no cap: 90 + 4 extra placements x 10 = 130, +10% = 13 -> 143 -> rounds to 145
    s.eq('no cap on the card = no clamp (145 stands)',f('pjcPriceJob',Object.assign({},TCARD,{priceCap:undefined}),Object.assign({},TQ,{printSize:'allover',colours:6,placements:5,pieces:49}),'2026-05-01').rate,145);
    // article wins
    const ar=P({article:'zz001',technique:'puff',printSize:'allover'});
    s.ok('article rate wins: 48, one step, source article',ar.rate===48&&ar.source==='article'&&ar.steps.length===1&&ar.steps[0].amount===48&&ar.ok===true);
    s.ok('article over the cap without exception is capped and flagged',(r=>r.rate===125&&r.capped===true&&r.overCapArticle===true&&r.source==='article')(P({article:'ZZ903'})));
    s.ok('exception article keeps 150',(r=>r.rate===150&&r.capException===true&&r.capped===false)(P({article:'ZZ901'})));
    s.ok('article not on the card falls to the derived price',P({article:'ZZ777'}).source==='derived');
    s.ok('article dated out falls to the derived price',f('pjcPriceJob',Object.assign({},TCARD,{articles:{ZZ002:{rate:52,validTo:'2026-03-01'}}}),Object.assign({},TQ,{article:'ZZ002'}),'2026-05-01').source==='derived');
    // refusals
    const none=r=>r.ok===false&&r.source==='none'&&r.rate===null&&r.errors.length>0&&r.reason.length>5;
    s.ok('unknown technique refused',none(P({technique:'foil'}))&&none(P({technique:''})));
    s.ok('unknown print size refused',none(P({printSize:'huge'}))&&none(P({printSize:undefined})));
    s.ok('colours must be positive whole',none(P({colours:0}))&&none(P({colours:1.5}))&&none(P({colours:'2'})));
    s.ok('placements must be positive whole',none(P({placements:0}))&&none(P({placements:-1}))&&none(P({placements:1.2})));
    s.ok('pieces must be positive whole',none(P({pieces:0}))&&none(P({pieces:-5}))&&none(P({pieces:10.5})));
    const noCell=f('pjcPriceJob',{grid:{rubber:{tee:{1:20,2:40}}}},Object.assign({},TQ,{printSize:'allover'}),'2026-05-01');
    s.ok('missing garment/tier cell: source none, rate null, tier reported',none(noCell)&&noCell.tier===4);
    s.ok('garment row without the tier and no default: none',none(f('pjcPriceJob',{grid:{rubber:{tee:{1:20}}}},Object.assign({},TQ,{garment:'hoodie'}),'2026-05-01')));
    s.ok('no grid, no card, no query: none',none(f('pjcPriceJob',{},TQ,'2026-05-01'))&&none(f('pjcPriceJob',null,TQ))&&none(f('pjcPriceJob',TCARD,null)));
    s.ok('bad day refused',none(P({},TCARD,'05/01/2026'))&&none(P({},TCARD,'2025-12-31')===null?null:f('pjcPriceJob',Object.assign({},TCARD,{validFrom:'2026-06-01'}),TQ,'2026-05-01')));
    s.ok('bad card numbers refused',none(P({},Object.assign({},TCARD,{roundTo:0})))&&none(P({},Object.assign({},TCARD,{smallLogoMin:30,smallLogoMax:20})))&&none(P({technique:'puff'},Object.assign({},TCARD,{techniqueAdd:{puff:'5'}}))));
    s.ok('a derived rate is never 0',['rubber','puff','plastisol'].every(t=>[1,2,3,4,5,6].every(n=>P({technique:t,colours:n,printSize:'small'}).rate>0)));
    // provisional
    const pv=P({technique:'sublimation'});
    s.ok('sublimation is provisional with a note; puff and rubber are not',pv.provisional===true&&/Provisional/.test(pv.note)&&pv.rate===45&&P({technique:'puff'}).provisional===undefined&&P({}).provisional===undefined);
    s.ok('a derived result carries a reason naming the tier',/tier 2/.test(r0.reason));
  }

  s.section('16. pjcOverrideRate');
  {
    const base=f('pjcPriceJob',TCARD,Object.assign({},TQ,{technique:'puff',placements:2}),'2026-05-01');   // 55
    const O=(n,why,who,card,res)=>f('pjcOverrideRate',res||base,n,why,who,card);
    const ok=O(60,'Repeat customer contract',OWN,TCARD);
    s.ok('owner override succeeds: rate 60, from 55, overridden',ok.ok===true&&ok.rate===60&&ok.from===55&&ok.overridden===true&&ok.by==='ammar'&&ok.reason==='Repeat customer contract'&&ok.errors.length===0);
    s.ok('the override is an added step; earlier steps kept',ok.steps.length===base.steps.length+1&&ok.steps[ok.steps.length-1].label==='Owner override'&&ok.steps[ok.steps.length-1].amount===5&&J(ok.steps.slice(0,-1))===J(base.steps));
    s.ok('override can lower the rate (-15)',O(40,'Matching quote from last month',OWN).steps.slice(-1)[0].amount===-15);
    s.ok('non-owner refused',O(60,'Repeat customer contract',{isOwner:false,name:'fz'}).ok===false&&O(60,'Repeat customer contract',{name:'fz'}).ok===false&&O(60,'Repeat customer contract',{isOwner:'true'}).ok===false&&O(60,'Repeat customer contract',null).ok===false);
    s.ok('refusal reports the old rate unchanged, overridden false',(r=>r.ok===false&&r.overridden===false&&r.rate===55&&r.errors.length===1)(O(60,'Repeat customer contract',{isOwner:false})));
    s.ok('reason under 8 characters refused (7 refused, 8 ok)',O(60,'1234567',OWN).ok===false&&O(60,'12345678',OWN).ok===true);
    s.ok('blank, spaces-only and non-string reasons refused',O(60,'',OWN).ok===false&&O(60,'          ',OWN).ok===false&&O(60,undefined,OWN).ok===false&&O(60,12345678,OWN).ok===false);
    s.ok('new rate must be a positive whole number',O(0,'Repeat customer contract',OWN).ok===false&&O(-5,'Repeat customer contract',OWN).ok===false&&O(60.5,'Repeat customer contract',OWN).ok===false&&O('60','Repeat customer contract',OWN).ok===false&&O(null,'Repeat customer contract',OWN).ok===false);
    s.ok('over the cap refused when a card with a cap is passed (125 ok, 126 refused)',O(125,'Repeat customer contract',OWN,TCARD).ok===true&&O(126,'Repeat customer contract',OWN,TCARD).ok===false&&/cap/i.test(O(126,'Repeat customer contract',OWN,TCARD).errors[0]));
    s.ok('no card = no cap known',O(300,'Repeat customer contract',OWN).ok===true);
    const exc=f('pjcPriceJob',TCARD,Object.assign({},TQ,{article:'ZZ901'}),'2026-05-01');
    s.ok('exception article may be overridden above the cap',exc.rate===150&&O(160,'Special contract rate',OWN,TCARD,exc).ok===true&&O(160,'Special contract rate',OWN,TCARD,exc).rate===160);
    const non=f('pjcPriceJob',TCARD,Object.assign({},TQ,{article:'ZZ903'}),'2026-05-01');
    s.ok('non-exception article stays capped',non.rate===125&&O(150,'Special contract rate',OWN,TCARD,non).ok===false);
    s.ok('a refused or empty result cannot be overridden',O(60,'Repeat customer contract',OWN,TCARD,{ok:false,rate:null,source:'none'}).ok===false&&O(60,'Repeat customer contract',OWN,TCARD,'nothing').ok===false);
    const before=J(base);O(70,'Repeat customer contract',OWN,TCARD);
    s.eq('the result passed in is not mutated',J(base),before);
  }

  s.section('17. pjcPrintSpecIssues and pjcSpecToPriceQuery');
  {
    const SPEC={technique:'puff',garment:'tee',placements:[{where:'chest',widthIn:3,heightIn:3}],colours:2,pantones:['185 C','Black 6 C']};
    const I=x=>f('pjcPrintSpecIssues',Object.assign({},SPEC,x));
    const rules=x=>I(x).map(i=>i.rule);
    s.eq('a good spec has no issues',I({}).length,0);
    s.ok('no spec',f('pjcPrintSpecIssues',null)[0].rule==='spec.missing');
    s.ok('missing technique',rules({technique:''}).includes('spec.technique')&&rules({technique:undefined}).includes('spec.technique'));
    s.ok('no placements',rules({placements:[]}).includes('spec.placements')&&rules({placements:undefined}).includes('spec.placements'));
    s.ok('colours below 1 or not whole',rules({colours:0}).includes('spec.colours')&&rules({colours:1.5}).includes('spec.colours')&&rules({colours:undefined}).includes('spec.colours'));
    s.ok('width and height must be positive numbers',rules({placements:[{widthIn:0,heightIn:3}]}).includes('spec.width')&&rules({placements:[{widthIn:3,heightIn:-1}]}).includes('spec.height')&&rules({placements:[{widthIn:'3',heightIn:3}]}).includes('spec.width')&&rules({placements:[{widthIn:3}]}).includes('spec.height')&&rules({placements:[null]}).length===2);
    s.ok('issue names the placement path',I({placements:[{widthIn:3,heightIn:3},{widthIn:0,heightIn:3}]})[0].path==='placements.1.widthIn');
    s.ok('more pantones than colours',rules({pantones:['a','b','c']}).includes('spec.pantones')&&!rules({pantones:['a','b']}).includes('spec.pantones')&&!rules({pantones:[]}).length);
    s.ok('unknown size flagged, known sizes and blank pass',rules({printSize:'huge'}).includes('spec.size')&&I({printSize:'Large'}).length===0&&I({printSize:''}).length===0);
    const W=w=>f('pjcSpecToPriceQuery',Object.assign({},SPEC,{placements:[{widthIn:w,heightIn:5}]}),150);
    s.ok('width 3.9 small, 4 normal',W(3.9).printSize==='small'&&W(4).printSize==='normal');
    s.ok('width 8.9 normal, 9 large',W(8.9).printSize==='normal'&&W(9).printSize==='large');
    s.ok('width 13.9 large, 14 allover',W(13.9).printSize==='large'&&W(14).printSize==='allover');
    s.ok('the largest placement decides; placements = count',(q=>q.printSize==='large'&&q.placements===2)(f('pjcSpecToPriceQuery',Object.assign({},SPEC,{placements:[{widthIn:3,heightIn:3},{widthIn:10,heightIn:4}]}),150)));
    s.ok('explicit printSize wins over the widths',f('pjcSpecToPriceQuery',Object.assign({},SPEC,{printSize:'allover'}),150).printSize==='allover');
    const q=f('pjcSpecToPriceQuery',SPEC,150);
    s.ok('query carries technique, garment, colours, pieces',q.technique==='puff'&&q.garment==='tee'&&q.colours===2&&q.pieces===150&&q.placements===1);
    s.ok('the query prices end to end (small, 2 colours, tier 2, puff 45)',f('pjcPriceJob',TCARD,q,'2026-05-01').rate===45);
    s.eq('no spec gives no query',f('pjcSpecToPriceQuery',null,10),null);
    const sc=J(SPEC);f('pjcSpecToPriceQuery',SPEC,5);f('pjcPrintSpecIssues',SPEC);
    s.eq('the spec is not mutated',J(SPEC),sc);
  }

  s.section('purity: inputs are never mutated');
  s.eq('card, job, terms and check unchanged after every call above',J([CARD,JOB,TERMS,CHECK]),frozen);
  {
    const gc=J(GCARD),ci=J(CIN);
    f('pjcRateForGarment',GCARD,{technique:'puff',garment:'hoodie',tier:1},'2026-05-01');f('pjcCostPerPiece',CIN);f('pjcMissingCostInputs',CIN);f('pjcMarginCheck',40,34);
    s.ok('garment card and cost inputs unchanged',J(GCARD)===gc&&J(CIN)===ci);
  }
  s.eq('card, job, terms and check unchanged after every call above',J([CARD,JOB,TERMS,CHECK]),frozen);
  {
    const jobCopy=J(JOB),cardCopy=J(CARD);
    f('pjcLedger',JOB);f('pjcBill',JOB,SNAP,[{amount:1,status:'accepted'}],0);f('pjcRateFor',CARD,{article:'ZZ001'},'2026-05-01');f('pjcRateCardIssues',CARD);
    s.ok('still equal',J(JOB)===jobCopy&&J(CARD)===cardCopy);
    const pc=J(PCARD);f('pjcRateFor',PCARD,{article:'ZZ903'},'2026-05-01');f('pjcRateForGarment',PCARD,{technique:'puff',garment:'hoodie',tier:1},'2026-05-01');f('pjcRateCardIssues',PCARD);f('pjcSnapshotRate',{rate:5,source:'grid'},125);
    s.eq('the cap card is unchanged by cap calls',J(PCARD),pc);
  }
  {
    const tc=J(TCARD),lc=J(LOWCARD),tq=J(TQ);
    f('pjcPriceJob',TCARD,TQ,'2026-05-01');f('pjcPriceJob',LOWCARD,Object.assign({},TQ,{printSize:'small',colours:1}),'2026-05-01');f('pjcOverrideRate',f('pjcPriceJob',TCARD,TQ),50,'Repeat customer',OWN,TCARD);
    s.ok('job-price cards and query unchanged',J(TCARD)===tc&&J(LOWCARD)===lc&&J(TQ)===tq);
  }

  s.section('deliberate reverts: each rule, broken once, fails by name');
  {
    const base=checks(c);
    for(const k of Object.keys(base))s.ok('baseline holds: '+k,base[k]===true);
    const REVERTS=[
      ['tier uses the smaller of size and colour','tier is the larger of size tier and colour tier',"const tier=Math.max(PJC_SIZES[size]","const tier=Math.min(PJC_SIZES[size]"],
      ['quantity band takes the smallest from','quantity band edges 49/50/299/300/999/1000',"(b===null||x.from>b.from)","(b===null||x.from<b.from)"],
      ['small-logo clamp dropped','small logo is clamped up to 15 and down to 25',"if(tier!==1||!hasBand)return;","return;"],
      ['cap dropped from derived rates','the price cap clamps a derived rate',"if(cap!==null&&run>cap){step(","if(false&&cap!==null&&run>cap){step("],
      ['technique add dropped','technique add is applied',"if(addKey.length&&add[addKey[0]]>0)step(","if(false&&addKey.length&&add[addKey[0]]>0)step("],
      ['override open to anyone','override needs an owner',"who.isOwner!==true)errors.push","false)errors.push"],
      ['override reason length 1','override reason needs 8 characters',"reason.trim().length<8","reason.trim().length<1"],
      ['spec width 4 is small','spec width 4 inches is normal, 3.9 small',"w<4?'small'","w<=4?'small'"],
      ['grid beats article','article rate wins over the grid',"if(code&&_pjcObj(card.articles)){","if(false&&code&&_pjcObj(card.articles)){"],
      ['placement charge dropped','grid adds a placement charge',"base+add*(place-1)","base"],
      ['no rate defaults to 0','no rate is never 0',"const none=function(reason){return{rate:null,","const none=function(reason){return{rate:0,"],
      ['article dates ignored','article dated out falls back to the grid',"if(early||late)articleNote=","if(false)articleNote="],
      ['minimum job charge dropped','minimum job charge applies',"return Math.max(rate*pieces,m);","return rate*pieces;"],
      ['missing not derived from sent - back','balance and totals add up',"const missing=Math.max(sent-back,0);","const missing=0;"],
      ['back over sent allowed','back over sent is refused',"if(back>sent)errors.push","if(false)errors.push"],
      ['checked over back allowed','checked over back is refused',"if(checked>back)errors.push","if(false)errors.push"],
      ['open rework does not block','open rework blocks closing',"else if(reworkOpen>0)state='rework';","else if(false)state='rework';"],
      ['short closes without a reason','missing blocks closing until closed short with a reason',"typeof reason==='string'&&reason.trim().length>0","!!reason"],
      ['late without a date','late only with nothing back and a date',"if(_pjcDayOk(job.expectedBack)&&_pjcDayOk(today)&&today>job.expectedBack)return'late';","if(today>job.expectedBack)return'late';",
        "if(t.back>0)return'received';","if(false)return'received';"],
      ['our fault raises a claim','our faults and rework raise no claim',"l.result==='rework'||l.fault!=='printer'","l.result==='rework'"],
      ['unknown cost priced as 0','unknown cost leaves the amount pending',"amount:known?g.qty*cost:null","amount:g.qty*(cost||0)"],
      ['grace off by one (claim on the boundary)','grace boundary day is still pending',"if(today<=graceEnds)return{pending:true","if(today<graceEnds)return{pending:true"],
      ['grace skipped','the day after the grace raises the claim',"if(today<=graceEnds)return{pending:true","if(false)return{pending:true"],
      ['claim window exclusive','claim window is inclusive',"return today<=_pjcDayAdd(receivedAt,terms.windowDays);","return today<_pjcDayAdd(receivedAt,terms.windowDays);"],
      ['disputed claims netted','disputed claims are shown but not netted',"const counts=PJC_NETTED.indexOf(c.status)>=0;","const counts=true;"],
      ['negative net not flagged','a negative net is owed by the printer',"owedByPrinter:netNow!==null&&netNow<0","owedByPrinter:false"],
      ['missing rate priced as 0','no rate blocks the bill',"if(rate===null)blockers.push","if(false)blockers.push"],
      ['failed rework still counted as open','a failed rework piece is answered, not open',"const reworkOpen=rework-rp-rf;","const reworkOpen=rework-rp;"],
      ['failed rework left out of the rejected total','failed rework counts inside the rejected total',"rejectedTotal:rejected+rf","rejectedTotal:rejected","tot.rejectedTotal+=rejected+rf;","tot.rejectedTotal+=rejected;"],
      ['passed plus failed over rework allowed','passed plus failed over rework is refused',"if(rp+rf>rework)errors.push","if(false)errors.push"],
      ['fault override ignored','a fault override raises no claim',"if(l.result==='passed'||fault!=='printer')return;","if(l.result==='passed')return;"],
      ['spoilage not divided out','cost worked example',"const total=sub/(1-i.spoilagePct/100);","const total=sub;"],
      ['screens ignore placements','screens needed is colours x placements',"i.colours*i.placements*i.screenRs/i.screenLifePieces","i.colours*i.screenRs/i.screenLifePieces"],
      ['loss not detected','loss when rate is below cost',"if(rate<cost){status='loss'","if(false){status='loss'"],
      ['thin never reported','thin when under the minimum margin',"else if(pct<mm){status='thin'","else if(false){status='thin'"],
      ['garment default row ignored','garment falls back to default row',"else if(_pjcObj(trow.default)){row=trow.default;viaDefault=true;}","else if(false){row=trow.default;viaDefault=true;}"],
      ['hoodie add-on on rubber too','hoodie add-on on non-rubber only',"_pjcKey(q.technique)!=='rubber'&&_pjcObj(card.garmentAdd)","_pjcObj(card.garmentAdd)"],
      ['clamp removed','grid above the cap is clamped',"out.rate=cap;out.capped=true;","out.capped=true;"],
      ['exception applied to grid results','exception ignored for a grid result',"if(res.source==='article'&&_pjcHasException","if(_pjcHasException"],
      ['exception matches any article','exception honoured for the exact article',"return _pjcCode(k)===code&&card.capExceptions[k]===true;","return card.capExceptions[k]===true;"],
      ['snapshot accepts source none','snapshot refuses no rate',"rateResult.source==='none'||!_pjcInt(rateResult.rate)","!_pjcInt(rateResult.rate)"],
      ['duplicate codes not flagged','duplicate article codes are flagged',"if(dup[c])add('article.dup'","if(false)add('article.dup'"]
    ];
    for(const r of REVERTS){
      let src=SRC,landed=true;
      for(let i=2;i<r.length;i+=2){if(src.indexOf(r[i])<0)landed=false;src=src.split(r[i]).join(r[i+1]);}
      if(!landed){s.ok('revert "'+r[0]+'" landed in the source',false);continue;}
      let ck;try{ck=checks(loadCore(src));}catch(e){ck={};}
      s.ok('revert "'+r[0]+'" fails "'+r[1]+'"',ck[r[1]]!==true);
    }
  }

  s.section('wiring');
  {
    const IX=fs.readFileSync(path.join(ROOT,'index.html'),'utf8'),SW=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
    s.ok('index.html loads js/print-core.js once',IX.split('/js/print-core.js?v=').length===2);
    s.ok('it loads after the other core files (ma-core, por-core)',IX.indexOf('/js/print-core.js?v=')>IX.indexOf('/js/ma-core.js?v=')&&IX.indexOf('/js/print-core.js?v=')>IX.indexOf('/js/por-core.js?v='));
    s.ok('sw.js precaches js/print-core.js once',SW.split("'/js/print-core.js'").length===2);
    const names=[];SRC.replace(/^(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/gm,(x,n)=>names.push(n));
    s.ok('every top-level name is pjc/_pjc/PJC_ prefixed ('+names.length+')',names.length>10&&names.every(n=>/^(pjc|_pjc|PJC_|_PJC_)/.test(n)),J(names.filter(n=>!/^(pjc|_pjc|PJC_|_PJC_)/.test(n))));
    const others=fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js')&&f!=='print-core.js').map(f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8')).join('\n');
    const clash=names.filter(n=>new RegExp('^(?:const|let|var|function)\\s+'+n.replace(/\$/g,'\\$')+'\\b','m').test(others));
    s.ok('no other js file declares the same top-level names',clash.length===0,J(clash));
    s.ok('pure: no document, window, db, Date.now, new Date() or session',!/\bdocument\.|\bwindow\.|\bdb\b|Date\.now\(|new Date\(\)|\bsession\b/.test(SRC.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'')));
    s.ok('no real rate list is referenced',SRC.indexOf('PRINTING_'+'RATE_MASTER')<0);
    const L=loadApp({files:['js/print-core.js']});
    s.ok('loads in the app sandbox',L.run('typeof pjcBill')==='function');
  }
  return s;
};
