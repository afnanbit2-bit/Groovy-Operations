/* ─────────────────────────────────────────────────────────────────────────
   tests/po-entry-core.test.js — the pure half of js/po-entry.js (PO flow redesign, Phase 3): what a typed entry is allowed to be,
   what is still missing, the totals, the commit plan, and which PO documents may take data. No Firestore, no DOM, no clock.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const path=require('path');
const {suite,ROOT}=require('./harness');
const E=require(path.join(ROOT,'js/po-entry.js'));
const J=JSON.stringify;
const R=(c,k,w,u)=>({rollCode:c,invKey:k||'k1',weight:w,useWeight:u===undefined?w:u,unit:'kg'});

module.exports=async function(){
  const s=suite('po-entry-core');

  s.section('poeEntryClean: only valid values survive');
  {
    const c=E.poeEntryClean({sizes:{S:'50',M:' 30 ',L:'',XL:null},split:{S:[25,25],M:'30'},master:' Alam ',rolls:[R('A1',null,20.004,'12.5')]});
    s.eq('numbers are read from text, blanks are left out',J(c.entry.sizes),J({S:50,M:30}));
    s.eq('a split that is not a list is a problem',c.problems.filter(p=>/must be a list/.test(p)).length,1);
    s.eq('a good split is kept',J(c.entry.split),J({S:[25,25]}));
    s.eq('the master is trimmed',c.entry.master,'Alam');
    s.eq('weights round to 2 places',J(c.entry.rolls),J([{rollCode:'A1',invKey:null||'k1',weight:20,useWeight:12.5,unit:'kg'}]));
    s.eq('a blank used weight defaults to the full roll',E.poeEntryClean({rolls:[{rollCode:'A1',invKey:'k',weight:9}]}).entry.rolls[0].useWeight,9);
    s.ok('garbage input never throws',[null,undefined,5,'x',[],{sizes:5,split:5,rolls:5}].every(x=>{try{const r=E.poeEntryClean(x);return Array.isArray(r.problems)&&r.entry;}catch(e){return false;}}));
    s.ok('every size of the cutting screen is allowed, nothing else',E.POE_SIZES.join()==='XS,S,M,L,XL,2XL'&&E.poeEntryClean({sizes:{'30':'3'}}).problems.length===1);
    s.ok('a split for a size with 0 pieces is refused',E.poeEntryClean({sizes:{S:'0'},split:{S:[1]}}).problems.length===1);
    s.ok('use weight above the roll weight by more than half a gram is refused, equal and a rounding hair over are fine',E.poeEntryClean({rolls:[R('A',null,10,10.01)]}).problems.length===1&&E.poeEntryClean({rolls:[R('A',null,10,10.004)]}).problems.length===0);
    s.ok('at most 120 rolls',E.poeEntryClean({rolls:Array.from({length:121},(_,i)=>R('R'+i,null,1))}).problems.length>=1);
    s.ok('a metre roll keeps its unit and sets the entry unit',E.poeEntryClean({rolls:[{rollCode:'M1',invKey:'k',weight:5,unit:'meters'}]}).entry.unit==='m');
    s.ok('poeEntryEmpty: nothing typed is empty, a master alone is not',E.poeEntryEmpty(E.poeEntryClean({}).entry)&&!E.poeEntryEmpty(E.poeEntryClean({master:'A'}).entry));
  }

  s.section('poeCheck: what is missing and the totals');
  {
    const po={id:'PO-9',qty:100,sizes:{S:50,M:50}};
    const full=E.poeEntryClean({sizes:{S:'50',M:'50'},split:{S:[25,25],M:[50]},master:'A',rolls:[R('A1','k',20,18),R('A2','k',30)]}).entry;
    const c=E.poeCheck(po,full,{gate:{min:0.7,max:1.3}});
    s.ok('complete when all six are present',c.complete&&c.missing.length===0,J(c.missing));
    s.eq('totals: pieces, weight used, bundles, % of order, average g/piece',J([c.totals.pieces,c.totals.used,c.totals.bundles,c.totals.pct,c.totals.avgG]),J([100,48,3,100,480]));
    s.eq('the gate is 70..130 of 100',J([c.totals.gate.min,c.totals.gate.max,c.totals.gate.inside]),J([70,130,true]));
    const none=E.poeCheck(po,E.poeEntryClean({}).entry,{gate:{min:0.7,max:1.3}});
    s.eq('an empty entry misses all six',none.missing.join(),'fabric,weight,pieces,sizes,bundles,master');
    const noSplit=E.poeCheck(po,E.poeEntryClean({sizes:{S:'50',M:'50'},split:{S:[50]},master:'A',rolls:[R('A1','k',5)]}).entry,{});
    s.eq('a size with pieces but no bundles keeps "bundles" missing',noSplit.missing.join(),'bundles');
    const odd=(kg,pos)=>E.poeOddWeight({id:'PO-9',code:'GST1'},E.poeCheck(po,E.poeEntryClean({sizes:{S:'100'},rolls:[R('A1','k',kg)]}).entry,{}).totals,pos);
    const old=(o)=>Object.assign({id:'PO-1',code:'gst1',flow:2,cutQty:{S:50,M:50},cutEntry:{committedAt:1,unit:'kg'},fabricConsumed:{qty:30}},o);
    s.ok('weight for one piece, no earlier cut: 24 g and 1,501 g are asked about, 80 g to 1500 g are not',J(odd(2.4,[]))===J({g:24,avg:0})&&odd(150.1,[]).g===1501&&!odd(8,[])&&!odd(150,[]));
    s.ok('with an earlier cut of the article (300 g): below half and above double are asked, the edges are not',J(odd(14.9,[old()]))===J({g:149,avg:300})&&odd(60.1,[old()]).avg===300&&!odd(15,[old()])&&!odd(60,[old()]));
    s.ok('another article, a cancelled PO, metres, an unlikely earlier cut, and the PO itself do not count as earlier',[old({code:'X'}),old({poStatus:'cancelled'}),old({cutEntry:{committedAt:1,unit:'m'}}),old({fabricConsumed:{qty:2}}),old({id:'PO-9'})].every(p=>odd(60.1,[p])===null));
    s.ok('an old-style PO counts only when its weight says kg',odd(60.1,[old({flow:undefined,fabricConsumed:null,totalWeight:'30 KG'})]).avg===300&&odd(60.1,[old({flow:undefined,fabricConsumed:null,totalWeight:'30'})])===null);
    const oneSize=E.poeCheck(po,E.poeEntryClean({sizes:{S:'50'},split:{S:[50]},master:'A',rolls:[R('A1','k',5)]}).entry,{});
    s.ok('an ordered size with no figure (not even 0) keeps "sizes" missing and names it',oneSize.missing.join()==='sizes'&&J(oneSize.fields.sizes.missing)===J(['M']));
    const zero=E.poeCheck(po,E.poeEntryClean({sizes:{S:'50',M:'0'},split:{S:[50]},master:'A',rolls:[R('A1','k',5)]}).entry,{});
    s.ok('typing 0 for a size that was not cut counts as entered',zero.complete);
    const out=E.poeCheck(po,E.poeEntryClean({sizes:{S:'20',M:'20'},split:{S:[20],M:[20]},master:'A',rolls:[R('A1','k',5)]}).entry,{gate:{min:0.7,max:1.3}});
    s.ok('40 of 100 is outside the gate, 70 is inside, 130 inside, 131 outside',!out.totals.gate.inside&&E.poeCheck(po,{sizes:{S:70},split:{},rolls:[],master:''},{gate:{min:0.7,max:1.3}}).totals.gate.inside&&E.poeCheck(po,{sizes:{S:130},split:{},rolls:[],master:''},{gate:{min:0.7,max:1.3}}).totals.gate.inside&&!E.poeCheck(po,{sizes:{S:131},split:{},rolls:[],master:''},{gate:{min:0.7,max:1.3}}).totals.gate.inside);
    s.ok('an open (override) gate is always inside',E.poeCheck(po,{sizes:{S:5},split:{},rolls:[],master:''},{gate:{open:true}}).totals.gate.inside);
    s.ok('a metre entry has no grams-per-piece figure',E.poeCheck(po,E.poeEntryClean({sizes:{S:'50'},rolls:[{rollCode:'M1',invKey:'k',weight:5,unit:'m'}]}).entry,{}).totals.avgG===null);
    s.ok('a PO with an odd document never throws',[null,{},{sizes:5},{qty:'x'}].every(p=>{try{E.poeCheck(p,full,{});return true;}catch(e){return false;}}));
  }

  s.section('poeBuildCommitPlan: the gate pass and the cut, from the entry');
  {
    const bucket={_id:'k1',fabType:'Jersey',gsm:220,color:'Black',unit:'kg'};
    const entry=E.poeEntryClean({sizes:{S:'50',M:'50'},split:{S:[25,25],M:[30,20]},master:'A',rolls:[R('A1','k1',20),R('A2','k1',30,25.5)]}).entry;
    const p=E.poeBuildCommitPlan({id:'PO-9'},entry,{k1:bucket});
    s.eq('one group, rolls in order',J(p.groups.map(g=>[g.key,g.rolls.map(r=>r.rollCode)])),J([['k1',['A1','A2']]]));
    s.eq('the bundles are listed per size in size order',J(p.pend),J([{size:'S',units:25},{size:'S',units:25},{size:'M',units:30},{size:'M',units:20}]));
    s.eq('the cut by size is all six sizes (0 for the uncut)',J(p.actual),J({XS:0,S:50,M:50,L:0,XL:0,'2XL':0}));
    s.eq('cut, bundles, fabric used',J([p.cutQty,p.totalBundles,p.fabQty]),J([100,4,45.5]));
    s.eq('consumed record',J(p.consumed),J({fabType:'Jersey',gsm:220,color:'Black',rollCodes:['A1','A2'],qty:45.5}));
    s.ok('a fabric whose stock record is not loaded is an error, not a guess',!!E.poeBuildCommitPlan({id:'PO-9'},entry,{}).error);
    const two=E.poeBuildCommitPlan({id:'PO-9'},E.poeEntryClean({sizes:{S:'10'},split:{S:[10]},master:'A',rolls:[R('A1','k1',5),R('B1','k2',6)]}).entry,{k1:bucket,k2:Object.assign({},bucket,{_id:'k2',fabType:'Twill'})});
    s.ok('two fabrics make two groups and two entries in fabrics[]',two.groups.length===2&&two.fabrics.length===2&&two.fabrics[1].fabType==='Twill');
  }

  s.section('poeStageOf and poeWritable: which documents may take data');
  {
    const mk=o=>Object.assign({id:'PO-9',flow:2,poStatus:'reserved',currentStage:null,stages:{cutting:{done:false}}},o);
    s.eq('no flow key is legacy',E.poeStageOf({id:'PO-9',poStatus:'in_production',currentStage:'cutting'}),'legacy');
    s.eq('reserved with no stage is a draft',E.poeStageOf(mk()),'draft');
    s.eq('in_production at cutting is in progress',E.poeStageOf(mk({poStatus:'in_production',currentStage:'cutting'})),'in_progress');
    s.eq('cutting done is live',E.poeStageOf(mk({poStatus:'in_production',currentStage:'bundling',stages:{cutting:{done:true}}})),'live');
    s.eq('cutAt is live',E.poeStageOf(mk({cutAt:'2026-12-14T00:00:00Z'})),'live');
    s.eq('a committed entry is live',E.poeStageOf(mk({cutEntry:{committedAt:5}})),'live');
    s.eq('cancelled',E.poeStageOf(mk({poStatus:'cancelled'})),'cancelled');
    s.eq('anything else is other',E.poeStageOf(mk({poStatus:'in_production',currentStage:'qc'})),'other');
    s.ok('a draft with the right revision is writable',E.poeWritable(mk(),0).ok);
    s.ok('the revision is required',E.poeWritable(mk(),undefined).code==='invalid');
    s.ok('a wrong revision is stale',E.poeWritable(mk({cutEntry:{rev:3}}),2).code==='stale'&&E.poeWritable(mk({cutEntry:{rev:3}}),3).ok);
    s.ok('live, cancelled, legacy, other, missing are all refused with their own code',['live','cancelled','notflow2','wrongstate','missing'].join()===[E.poeWritable(mk({cutAt:'x'}),0),E.poeWritable(mk({poStatus:'cancelled'}),0),E.poeWritable({id:'P'},0),E.poeWritable(mk({poStatus:'in_production',currentStage:'qc'}),0),E.poeWritable(null,0)].map(x=>x.code).join());
    s.ok('the entry users: uzaib only; the managers are not entry users',E.poeCanEnter('uzaib')&&!E.poeCanEnter('afnan')&&!E.poeCanEnter('mustafa')&&!E.poeCanEnter('arfat')&&!E.poeCanEnter('')&&!E.poeCanEnter(null)&&E.poeIsManager('mustafa')&&!E.poeIsManager('arfat'));
  }
  return s;
};
