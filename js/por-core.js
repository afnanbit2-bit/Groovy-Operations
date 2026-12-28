/* ─────────────────────────────────────────────────────────────────────────
   js/por-core.js — the PO Registry's PURE core (RG1, Oct 2026).

   No DOM, no Firestore, no session and no clock unless a caller passes `now`. A guarded module.exports at the foot
   lets node require it. Every decision the PO Registry screen (js/po-registry.js) draws lives here ONCE: which
   MILE a PO is in, since when and who said so, is it stuck, is it Live or Old (all in "the miles" below); why it needs
   attention, which saved view of the Old tab it belongs to, how a search matches, how the list sorts and groups.
   The screen arranges these answers and decides nothing.

   It REUSES ph-core when loaded (phPoKey, phStageOf, phMs, phDay, phSeasonOf, phDelayGap) through `typeof`, and
   carries a small copy of the id and stage rules so it still answers when ph-core is absent (node, a parse failure).
   The copies are held equal to ph-core by tests/por-core.test.js.

   Honest states (the Store lesson): a side collection that was NOT read is never "none". porIndex marks it
   (passesOk / marksOk / jobsOk / reconOk false) and every fact that depends on it says 'unread', never 0 or "no".

   Globals are por / _por / POR_ prefixed (classic scripts share one lexical scope).
   ───────────────────────────────────────────────────────────────────────── */

const POR_REAL_STAGES=Object.freeze(['cutting','bundling','stitching','printing','washing','qc']);
const POR_STAGE_LABELS=Object.freeze({reserved:'Reserved',cutting:'Cutting',bundling:'Bundling',stitching:'Stitching',printing:'Printing',
  washing:'Washing',qc:'Final QC',completed:'Completed',cancelled:'Cancelled',unknown:'Stage not recognised'});
const POR_VIEWS=Object.freeze([
  {id:'active',label:'Not finished'},
  {id:'attention',label:'Needs attention'},
  {id:'cutting',label:'Cutting floor'},
  {id:'finishing',label:'Finishing'},
  {id:'done',label:'Done'},
  {id:'cancelled',label:'Cancelled'},
  {id:'all',label:'All'}
]);
const POR_SORTS=Object.freeze([
  {id:'age',label:'Oldest at this stage'},
  {id:'newest',label:'Newest'},
  {id:'oldest',label:'Oldest created'},
  {id:'delay',label:'Most delayed'},
  {id:'qty',label:'Quantity'},
  {id:'number',label:'PO number'}
]);
const POR_GROUPS=Object.freeze([
  {id:'none',label:'No grouping'},
  {id:'stage',label:'Stage'},
  {id:'article',label:'Article code'},
  {id:'season',label:'Season'},
  {id:'month',label:'Month created'}
]);
// The owner's defaults (yes to the plan's defaults, Oct 2026): no fabric 7 days after release; stuck from ph_settings.stuckDays (7).
const POR_DEFAULTS=Object.freeze({noFabricDays:7,stuckDays:7,gateMin:0.7,gateMax:1.3});
// "Needs attention" reasons in order of severity, with their words.
const POR_NEEDS=Object.freeze([
  {id:'no_fabric',label:'fabric not issued'},
  {id:'entry_overdue',label:'data entry overdue'},
  {id:'stuck',label:'stuck'},
  {id:'hold',label:'on hold'},
  {id:'urgent',label:'urgent'},
  {id:'high',label:'high priority'},
  {id:'qty_mismatch',label:'qty ≠ sizes'},
  {id:'over_gate',label:'cut outside the gate'},
  {id:'no_photo',label:'no photo'}
]);
const POR_SIZES=Object.freeze(['XS','S','M','L','XL','2XL']);
const _POR_DAY_MS=86400000,_POR_PKT_MS=5*3600000;

/* ── small readers (ph-core when loaded, else an own copy) ─────────────── */
function _porObj(x){return x!==null&&typeof x==='object'&&!Array.isArray(x);}
function _porStr(x){return x==null?'':(typeof x==='symbol'?'':String(x));}
function _porWhole(x){
  if(typeof x==='number')return isFinite(x)&&Math.floor(x)===x?(x===0?0:x):null;
  if(typeof x==='string'&&/^\s*-?\d+\s*$/.test(x))return parseInt(x,10);
  return null;
}
function _porMsOwn(x){
  if(x==null||x==='')return null;
  if(typeof x==='number')return isFinite(x)&&x>=1e11&&x<=8.64e15?x:null;
  if(typeof x==='string'){
    const t=x.trim();
    if(/^\d{4}-\d{2}-\d{2}$/.test(t)){const v=Date.parse(t+'T00:00:00+05:00');return isFinite(v)?v:null;}
    if(!/^\d{4}-\d{2}-\d{2}T/.test(t))return null;
    const v=Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(t)?t:t+'+05:00');return isFinite(v)?v:null;
  }
  if(_porObj(x)){
    if(typeof x.toMillis==='function'){try{const t=x.toMillis();return typeof t==='number'&&isFinite(t)?t:null;}catch(e){return null;}}
    if(typeof x.seconds==='number'&&isFinite(x.seconds))return Math.round(x.seconds*1000+(typeof x.nanoseconds==='number'?x.nanoseconds/1e6:0));
  }
  return null;
}
function porMs(x){return typeof phMs==='function'?phMs(x):_porMsOwn(x);}
function _porDayOwn(x){
  if(typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x.trim()))return x.trim();
  const ms=_porMsOwn(x);
  return ms===null?null:new Date(ms+_POR_PKT_MS).toISOString().slice(0,10);
}
function porDay(x){return typeof phDay==='function'?phDay(x):_porDayOwn(x);}
function _porDayNum(d){return typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)?Math.round(Date.UTC(+d.slice(0,4),+d.slice(5,7)-1,+d.slice(8,10))/_POR_DAY_MS):null;}
function porDaysBetween(a,b){const x=_porDayNum(porDay(a)),y=_porDayNum(porDay(b));return x===null||y===null?null:y-x;}
// The one PO-id rule: ph-core's phPoKey (every spelling of a PO number -> 'PO-nnn'). The copy below is held equal by the tests.
function _porKeyOwn(x){
  if(x===null||x===undefined)return null;
  const s=(typeof x==='number'&&isFinite(x)&&Math.floor(x)===x?String(x):_porStr(x)).replace(/\s+/g,'').toUpperCase();
  const m=/^(?:PO[-_]?)?0*([0-9]{1,9})$/.exec(s);
  if(!m)return null;
  const n=parseInt(m[1],10);
  if(!(n>0))return null;
  const d=String(n);
  return'PO-'+(d.length<3?('000'+d).slice(-3):d);
}
function porKey(x){return typeof phPoKey==='function'?phPoKey(x):_porKeyOwn(x);}
function _porStageOwn(po){
  if(!_porObj(po))return null;
  const st=_porStr(po.poStatus).trim(),cs=_porStr(po.currentStage).trim();
  if(st==='cancelled')return'cancelled';
  if(st==='complete'||cs==='completed')return'completed';
  if(POR_REAL_STAGES.indexOf(cs)>=0)return cs;
  if(cs)return'unknown';
  if(st===''||st==='reserved')return'reserved';
  return'unknown';
}
function porStageOf(po){return typeof phStageOf==='function'?phStageOf(po):_porStageOwn(po);}
/* A PO of the New PO form says "Garment dye" where older POs say "Washing". Words only: the stage key stays 'washing'. */
function porDye(po,t){return po&&po.flow===2&&po.sheetVersion>0?String(t).replace('Washing','Garment dye'):t;}
/* The word for the washing stage of a group of POs: "Garment dye" when all of them are of the New PO form, both when mixed. */
function porWashWord(pos){const n=(pos||[]).filter(p=>porDye(p,'Washing')!=='Washing').length;return !n?'Washing':n===pos.length?'Garment dye':'Washing, garment dye';}
function porStageLabel(st,po){return porDye(po,POR_STAGE_LABELS[st]||POR_STAGE_LABELS.unknown);}
function _porSum(map){
  if(!_porObj(map))return null;
  let t=0,any=false;
  Object.keys(map).forEach(function(k){const n=_porWhole(map[k]);if(n!==null){t+=n;any=true;}});
  return any?t:null;
}
function _porIdOf(po){return _porStr(po&&po.id).trim()||_porStr(po&&po.fbKey).trim();}
function _porPassPo(g){return g.poId!=null?g.poId:(g.poRef!=null?g.poRef:g.poNumber);}
function _porPassMs(g){const d=porMs(g&&g.date);return d!==null?d:porMs(g&&g.ts);}

/* ── the index of side collections, by PO key ────────────────────────── */
// inp: {passes, bundles, marks, jobs, recon} — each an array, or null/absent = NOT READ.
// -> {byKey:{key:{passes:[{gp,ms}] fabric, out:[gate pass] to a vendor, bundles:[], mark, job, recon}}, junkPasses:[gp], passesOk, bundlesOk, marksOk, jobsOk, reconOk}
function porIndex(inp){
  const I=_porObj(inp)?inp:{};
  const out={byKey:Object.create(null),junkPasses:[],passesOk:Array.isArray(I.passes),bundlesOk:Array.isArray(I.bundles),
    marksOk:Array.isArray(I.marks),jobsOk:Array.isArray(I.jobs),reconOk:Array.isArray(I.recon)};
  const slot=function(k){return out.byKey[k]||(out.byKey[k]={passes:[],out:[],bundles:[],mark:null,job:null,recon:null});};
  if(out.passesOk)I.passes.forEach(function(g){
    if(porJobOfPass(g)){const v=porKey(g.poId);if(v!==null)slot(v).out.push(g);return;}
    if(!_porObj(g)||_porStr(g.gpType)!=='fabric')return;
    const k=porKey(_porPassPo(g));
    if(k===null){out.junkPasses.push(g);return;}
    slot(k).passes.push({gp:g,ms:_porPassMs(g)});
  });
  Object.keys(out.byKey).forEach(function(k){out.byKey[k].passes.sort(function(a,b){return(a.ms===null?Infinity:a.ms)-(b.ms===null?Infinity:b.ms);});});
  if(out.bundlesOk)I.bundles.forEach(function(b){const k=_porObj(b)?porKey(b.poId):null;if(k!==null)slot(k).bundles.push(b);});
  if(out.marksOk)I.marks.forEach(function(r){const k=_porObj(r)?porKey(r.fbKey!=null?r.fbKey:r.poId):null;if(k!==null)slot(k).mark=r;});
  if(out.jobsOk)I.jobs.forEach(function(j){const k=_porObj(j)?porKey(j.fbKey!=null?j.fbKey:j.poId):null;if(k!==null)slot(k).job=j;});
  if(out.reconOk)I.recon.forEach(function(r){const k=_porObj(r)?porKey(r.fbKey!=null?r.fbKey:r.poId):null;if(k!==null)slot(k).recon=r;});
  return out;
}
// Cached on the identity of the arrays (a search keystroke must not rebuild it).
let _porIdxCache=null;
function porIndexCached(inp){
  const I=_porObj(inp)?inp:{};
  const c=_porIdxCache;
  if(c&&c.passes===I.passes&&c.bundles===I.bundles&&c.marks===I.marks&&c.jobs===I.jobs&&c.recon===I.recon)return c.idx;
  const idx=porIndex(I);
  _porIdxCache={passes:I.passes,bundles:I.bundles,marks:I.marks,jobs:I.jobs,recon:I.recon,idx:idx};
  return idx;
}


/* ── flow:2 (PO flow redesign, Phase 2): everything below runs ONLY for a PO that carries `flow: 2`. A PO without it is a
   legacy PO and none of this is reached, so its facts are the facts it always had (held by tests/po-legacy-golden.test.js).
   js/po-flow.js loads AFTER this file, so poFlowState / poFlowLabel are called at call time behind `typeof`; with it absent
   a small own derivation gives the state (no overdue, no stale: they need the clock rules that live in po-flow.js). ── */
function porIsV2(po){return _porObj(po)&&po.flow===2;}
function _porFlowFallback(P,passes,hold){
  const out={model:'flow2',state:'unknown',startMs:null,repair:null,overdue:false,due:null,calKnown:false,stale:false,onHold:!!hold};
  const st=_porStr(P.poStatus),cs=_porStr(P.currentStage);
  const cut=_porObj(P.stages)&&_porObj(P.stages.cutting)?P.stages.cutting:null;
  if(st==='cancelled')out.state='cancelled';
  else if((cut&&cut.done===true)||(P.cutAt!==undefined&&P.cutAt!==null&&P.cutAt!==''))out.state='live';
  else if(st==='in_production'&&cs==='cutting')out.state='in_progress';
  else if(st==='reserved'&&cs===''){out.state='draft';if(!Array.isArray(passes))out.repair='unread';}
  return out;
}
const _POR_FLOW_MAIN=Object.freeze({draft:'Draft',in_progress:'In progress',live:'Live',cancelled:'Cancelled'});
// -> null (legacy) | {state,main,label,chips,startMs,repair,overdue,due,stale,onHold}
function porFlowFacts(P,side,X,O,hold){
  if(!porIsV2(P))return null;
  const passes=X.passesOk?side.passes.map(function(x){return x.gp;}):null;
  let st=null;
  if(typeof poFlowState==='function'){try{st=poFlowState(P,{passes:passes,now:typeof O.now==='number'?O.now:null,settings:_porObj(O.flowSettings)?O.flowSettings:null,onHold:!!hold});}catch(e){st=null;}}
  if(!st||st.model!=='flow2')st=_porFlowFallback(P,passes,hold);
  let lab=null;
  if(typeof poFlowLabel==='function'){try{lab=poFlowLabel(st);}catch(e){lab=null;}}
  if(!lab){lab={main:_POR_FLOW_MAIN[st.state]||'Unknown',chips:[]};if(st.overdue&&st.state==='in_progress')lab.chips.push('Overdue');if(st.onHold&&st.state!=='cancelled')lab.chips.push('On hold');}
  return{state:st.state,main:lab.main,chips:lab.chips,startMs:st.startMs,repair:st.repair,overdue:!!st.overdue&&st.state==='in_progress',due:st.due,calKnown:!!st.calKnown,stale:!!st.stale,onHold:!!st.onHold};
}

/* ── the facts of one PO ─────────────────────────────────────────────── */
// po: the pos document (fbKey). idx: porIndex(). o: {now}. -> plain facts, every "not recorded" is null, every "not read" is 'unread'.
function porFacts(po,idx,o){
  const P=_porObj(po)?po:{},X=_porObj(idx)?idx:porIndex({}),O=_porObj(o)?o:{};
  const id=_porIdOf(P),key=porKey(id),side=key!==null&&X.byKey[key]?X.byKey[key]:{passes:[],out:[],bundles:[],mark:null,job:null,recon:null};
  const stage=porStageOf(P);
  const ordered=_porWhole(P.qty),sizesSum=_porSum(P.sizes);
  const cutMs=porMs(P.cutAt);
  const cutSum=_porSum(P.cutQty);
  const cut=cutMs!==null&&cutSum!==null?cutSum:null;
  const rec=Array.isArray(P.packingReceipts)&&P.packingReceipts.length?P.packingReceipts.reduce(function(a,e){const n=_porWhole(e&&e.qty);return a+(n===null?0:n);},0):null;
  const releaseMs=porMs(P.releasedAt);
  const createdMs=porMs(P.ts)!==null?porMs(P.ts):porMs(P.createdAt);
  let fabric;
  if(!X.passesOk)fabric={state:'unread',passes:null,firstMs:null,day:null,master:'',weight:null};
  else{
    const l=side.passes;
    const first=l.filter(function(x){return x.ms!==null;})[0]||null;
    let w=0,anyW=false;
    l.forEach(function(x){const n=Number(x.gp.totalWeight!=null?x.gp.totalWeight:x.gp.fabricQty);if(isFinite(n)&&n>0){w+=n;anyW=true;}});
    fabric={state:l.length?'issued':'none',passes:l.map(function(x){return x.gp;}),firstMs:first?first.ms:null,day:first?porDay(first.ms):null,
      master:l.length?_porStr(l[0].gp.cutMaster).trim():'',weight:anyW?Math.round(w*10)/10:null};
  }
  let mark;
  if(!X.marksOk)mark={state:'unread',hold:null,priority:null,row:null};
  else{
    const r=side.mark,m=r&&_porObj(r.marks)?r.marks:{};
    mark={state:r?'marked':'none',hold:_porObj(m.hold)?{reason:_porStr(m.hold.reason)}:null,priority:m.priority==='urgent'||m.priority==='high'?m.priority:null,row:r};
  }
  const job=X.jobsOk?side.job:'unread';
  const recon=X.reconOk?side.recon:'unread';
  const qcDone=_porObj(P.stages)&&_porObj(P.stages.qc)?porMs(P.stages.qc.doneAt):null;
  // The moment the PO entered the stage it is at (for the age at that stage).
  const enteredMs=(function(){
    if(stage==='cutting')return fabric.firstMs!==null?fabric.firstMs:releaseMs;
    const i=POR_REAL_STAGES.indexOf(stage);
    if(i>0){
      for(let j=i-1;j>=0;j--){
        const s=POR_REAL_STAGES[j];
        const d=_porObj(P.stages)&&_porObj(P.stages[s])?porMs(P.stages[s].doneAt):null;
        if(d!==null)return d;
        if(s==='cutting'&&cutMs!==null)return cutMs;
      }
      return releaseMs;
    }
    return null;
  })();
  let season={key:null,label:'',guess:false};
  if(typeof phSeasonOf==='function'){
    try{
      const jp=_porObj(job)?_porStr(job.plannedCutDate):'';
      const s=phSeasonOf(Object.assign({},P,jp?{plannedCutDate:jp}:{}));
      if(s&&s.key)season={key:s.key,label:typeof phSeasonLabel==='function'?phSeasonLabel(s.key):s.key,guess:!!s.guess};
    }catch(e){}
  }
  const b=X.bundlesOk?{n:side.bundles.length,stitched:side.bundles.filter(function(x){return x&&x.stitchingDone===true;}).length}:null;
  const R={
    fb:_porStr(P.fbKey).trim()||id,id:id,key:key,stage:stage,stageLabel:porStageLabel(stage,P),
    code:_porStr(P.code).trim(),name:_porStr(P.name).trim(),fabricName:_porStr(P.fabric).trim(),creator:_porStr(P.createdBy).trim(),
    ordered:ordered,sizesSum:sizesSum,qtyMismatch:ordered!==null&&sizesSum!==null&&ordered!==sizesSum,
    cut:cut,cutMs:cutMs,received:rec,
    releaseMs:releaseMs,releasedType:P.releasedAt==null||P.releasedAt===''?null:typeof P.releasedAt,
    createdMs:createdMs,createdDay:porDay(P.createdAt)||(createdMs!==null?porDay(createdMs):null),
    enteredMs:enteredMs,completedMs:stage==='completed'?qcDone:null,
    cancelled:stage==='cancelled'?{at:porMs(P.cancelledAt),by:_porStr(P.cancelledBy),reason:_porStr(P.cancelledReason)}:null,
    fabric:fabric,mark:mark,job:job,recon:recon,bundles:b,season:season,
    hasPhoto:!!(_porStr(P.imgFront).trim()||_porStr(P.imgBack).trim()),
    damageFlagged:P.damageFlagged===true,cutOverride:_porObj(P.cutOverride),
    embRequired:!!(_porObj(P.embellishment)&&P.embellishment.required===true),
    printed:Array.isArray(P.printLog)?P.printLog.length:0,
    out:side.out,ts:porMs(P.ts),num:(function(){const m=/(\d+)$/.exec(key||'');return m?parseInt(m[1],10):null;})(),
    po:P
  };
  if(porIsV2(P)){
    // flow:2 only: the state, and the words that replace the stage words ("Draft", "In progress", "Live")
    const fl=porFlowFacts(P,side,X,O,!!(mark&&mark.hold));
    R.flow=fl;
    R.stageLabel=fl.state==='draft'?'Draft':fl.state==='in_progress'?'In progress':fl.state==='live'?'Live':R.stageLabel;   // where it is after the cut: porMile, never the stage
  }
  return R;
}

/* ── age, with honest words ──────────────────────────────────────────── */
function _porDaysWord(n){return n+(n===1?' day':' days');}
function porAge(f,now){
  const F=_porObj(f)?f:{},N=porMs(now);
  // A moment after `now` (a device clock behind the data) gives no age at all, never a negative one.
  const since=function(ms){if(ms===null||ms===undefined||N===null)return null;const d=porDaysBetween(ms,N);return d===null||d<0?null:d;};
  if(F.stage==='cancelled'){const d=F.cancelled&&F.cancelled.at!=null?porDay(F.cancelled.at):null;return{days:null,since:'cancelled',words:d?'cancelled '+d:'cancelled'};}
  if(F.stage==='completed'){const d=F.completedMs!=null?porDay(F.completedMs):null;return{days:since(F.completedMs),since:'completed',words:d?'completed '+d:'completed'};}
  if(F.stage==='reserved'){const n=since(F.createdMs);return{days:n,since:'created',words:F.flow?(n===null?'not started':'created '+_porDaysWord(n)+' ago · not started'):(n===null?'not released':'created '+_porDaysWord(n)+' ago · not released')};}
  if(F.flow&&F.flow.state==='in_progress'){const n=since(F.flow.startMs!=null?F.flow.startMs:F.releaseMs);return{days:n,since:'entry',words:n===null?'':_porDaysWord(n)+' since data entry started'};}
  if(F.stage==='cutting'){
    if(F.fabric&&F.fabric.firstMs!=null){const n=since(F.fabric.firstMs);return{days:n,since:'fabric',words:n===null?'':_porDaysWord(n)+' since fabric issue'};}
    if(F.releaseMs!=null){const n=since(F.releaseMs);return{days:n,since:'release',words:n===null?'':_porDaysWord(n)+' since release'};}
    const n=since(F.createdMs);return{days:n,since:'created',words:n===null?'':'created '+_porDaysWord(n)+' ago'};
  }
  if(F.enteredMs!=null){const n=since(F.enteredMs);return{days:n,since:'stage',words:n===null?'':_porDaysWord(n)+' at '+(F.stageLabel||'this stage').toLowerCase()};}
  if(F.releaseMs!=null){const n=since(F.releaseMs);return{days:n,since:'release',words:n===null?'':_porDaysWord(n)+' since release'};}
  const n=since(F.createdMs);return{days:n,since:'created',words:n===null?'':'created '+_porDaysWord(n)+' ago'};
}

/* ── delay against a planned cut day (only when a plan exists) ───────── */
function porDelay(f,o){
  const F=_porObj(f)?f:{},O=_porObj(o)?o:{};
  if(F.job==='unread')return{state:'unread',days:null,words:''};
  const plan=_porObj(F.job)?_porStr(F.job.plannedCutDate).trim():'';
  if(!plan||typeof phDelayGap!=='function')return{state:'noplan',days:null,words:''};
  let g;try{g=phDelayGap(F.po||{},plan,{today:porDay(O.now)});}catch(e){return{state:'noplan',days:null,words:''};}
  const d=g&&g.days;
  const w=g.state==='overdue'?'planned '+plan+' · '+_porDaysWord(d)+' late':g.state==='late'?'cut '+_porDaysWord(d)+' after the plan':g.state==='on_time'?'cut on the planned day':g.state==='early'?'cut early':'planned '+plan;
  return{state:g.state,days:typeof d==='number'?d:null,words:w};
}

/* ── needs attention ─────────────────────────────────────────────────── */
// -> ids from POR_NEEDS, in that order. o: {now, noFabricDays, stuckDays}.
function porNeeds(f,o){
  const F=_porObj(f)?f:{},O=_porObj(o)?o:{};
  const nf=_porWhole(O.noFabricDays)!==null?_porWhole(O.noFabricDays):POR_DEFAULTS.noFabricDays;
  const sd=_porWhole(O.stuckDays)!==null?_porWhole(O.stuckDays):POR_DEFAULTS.stuckDays;
  const live=POR_REAL_STAGES.indexOf(F.stage)>=0||F.stage==='unknown';
  if(!live&&F.stage!=='reserved')return[];
  const out=new Set();
  const held=F.mark&&F.mark.hold;
  // flow:2 (draft / in progress): the fabric is entered on the PO itself and the gate pass is made only when it goes live,
  // so "fabric not issued" is not judged before then (and "stuck" cannot fire: its age is dated 'entry', which stuck ignores); the entry clock (entry_overdue) is.
  const flowPre=!!(F.flow&&(F.flow.state==='draft'||F.flow.state==='in_progress'));
  if(F.flow&&F.flow.state==='in_progress'&&F.flow.overdue)out.add('entry_overdue');   // NOT excluded by a hold: a hold does not pause the clock
  if(F.stage==='cutting'&&!flowPre&&F.fabric&&F.fabric.state==='none'){
    const start=F.releaseMs!=null?F.releaseMs:F.createdMs;
    const n=start==null||O.now==null?null:porDaysBetween(start,O.now);
    if(n!==null&&n>=nf)out.add('no_fabric');
  }
  if(live&&!held&&F.stage!=='unknown'){
    const age=porAge(F,O.now);
    // A PO at cutting whose fabric state was not read cannot be dated from its fabric: its age is from release, and is
    // only judged when the release is known (never from the creation time).
    if(age.days!==null&&age.days>=sd&&(age.since==='fabric'||age.since==='release'||age.since==='stage'))out.add('stuck');
  }
  if(held)out.add('hold');
  if(F.mark&&F.mark.priority==='urgent')out.add('urgent');
  if(F.mark&&F.mark.priority==='high')out.add('high');
  if(F.qtyMismatch)out.add('qty_mismatch');
  if(F.cut!=null&&F.ordered&&!F.cutOverride){const r=F.cut/F.ordered;if(r<POR_DEFAULTS.gateMin||r>POR_DEFAULTS.gateMax)out.add('over_gate');}
  if(F.hasPhoto===false)out.add('no_photo');
  return POR_NEEDS.map(function(n){return n.id;}).filter(function(id){return out.has(id);});
}
function porNeedLabel(id){const n=POR_NEEDS.filter(function(x){return x.id===id;})[0];return n?n.label:id;}

/* ── saved views ─────────────────────────────────────────────────────── */
function porViewOf(view,f){
  const st=f&&f.stage;
  const active=POR_REAL_STAGES.indexOf(st)>=0||st==='reserved'||st==='unknown';
  if(view==='active')return active;
  if(view==='attention')return active&&Array.isArray(f.needs)&&f.needs.length>0;
  if(view==='cutting')return st==='cutting';
  if(view==='finishing')return['stitching','printing','washing','qc'].indexOf(st)>=0;
  if(view==='done')return st==='completed';
  if(view==='cancelled')return st==='cancelled';
  if(view==='all')return true;
  return false;
}

/* ── search, sort, group ─────────────────────────────────────────────── */
function _porFold(s){return _porStr(s).toLowerCase().replace(/\s+/g,' ').trim();}
function porMatches(f,q){
  const words=_porFold(q).split(' ').filter(Boolean);
  if(!words.length)return true;
  const hay=[f.id,f.code,f.name,f.po&&f.po.colour,f.fabricName,f.creator].concat((f.out||[]).map(g=>g.dest)).map(_porFold).join(' \u0001 ');
  const k=f.key||'';
  return words.every(function(w){
    if(hay.indexOf(w)>=0||(/^[a-z]{4,}s$/.test(w)&&hay.indexOf(w.slice(0,-1))>=0))return true;   // "hoodies" finds a hoodie
    const wk=_porKeyOwn(w);                 // '125' and 'po125' find PO-125
    return wk!==null&&wk===k;
  });
}
// Stable; nulls (unknown values) always last.
function porSort(list,by){
  const arr=(Array.isArray(list)?list:[]).map(function(f,i){return{f:f,i:i};});
  const val={
    age:function(f){return f.age&&typeof f.age.days==='number'?f.age.days:null;},
    newest:function(f){return f.ts;},
    oldest:function(f){return f.ts;},
    delay:function(f){return f.delay&&typeof f.delay.days==='number'&&(f.delay.state==='overdue'||f.delay.state==='late')?f.delay.days:null;},
    qty:function(f){return f.ordered;},
    number:function(f){return f.num;}
  }[by]||function(f){return f.ts;};
  const asc=by==='oldest'||by==='number';
  arr.sort(function(a,b){
    const x=val(a.f),y=val(b.f);
    const xn=x===null||x===undefined,yn=y===null||y===undefined;
    if(xn&&yn)return a.i-b.i;
    if(xn)return 1;if(yn)return-1;
    if(x!==y)return asc?x-y:y-x;
    return a.i-b.i;
  });
  return arr.map(function(x){return x.f;});
}
const _POR_MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function porGroupKey(f,by){
  if(by==='stage')return{key:f.stage||'unknown',label:f.stage==='reserved'?'Reserved (legacy)':porStageLabel(f.stage)};
  if(by==='article')return f.code?{key:'a:'+f.code,label:f.code}:{key:'a:',label:'No article code'};
  if(by==='season')return f.season&&f.season.key?{key:'s:'+f.season.key,label:f.season.label||f.season.key}:{key:'s:',label:'No season'};
  if(by==='month'){const d=f.createdDay;return d?{key:'m:'+d.slice(0,7),label:_POR_MONTHS[+d.slice(5,7)-1]+' '+d.slice(0,4)}:{key:'m:',label:'No date'};}
  return{key:'',label:''};
}
// -> [{key,label,rows,ordered,collapsed}] in a stable, meaningful order.
function porGroup(rows,by){
  if(!by||by==='none')return[{key:'',label:'',rows:rows.slice(),ordered:_porTotal(rows),collapsed:false}];
  const m=new Map();
  rows.forEach(function(f){const g=porGroupKey(f,by);if(!m.has(g.key))m.set(g.key,{key:g.key,label:g.label,rows:[]});m.get(g.key).rows.push(f);});
  let groups=Array.from(m.values());
  const order=['cutting','bundling','stitching','printing','washing','qc','unknown','completed','reserved','cancelled'];
  groups.sort(function(a,b){
    if(by==='stage')return order.indexOf(a.key)-order.indexOf(b.key);
    const ae=/:$/.test(a.key),be=/:$/.test(b.key);
    if(ae!==be)return ae?1:-1;
    if(by==='month')return a.key<b.key?1:a.key>b.key?-1:0;   // newest month first
    return a.label<b.label?-1:a.label>b.label?1:0;
  });
  return groups.map(function(g){return Object.assign(g,{ordered:_porTotal(g.rows),collapsed:by==='stage'&&(g.key==='reserved'||g.key==='cancelled')});});
}
function _porTotal(rows){let t=0;rows.forEach(function(f){if(typeof f.ordered==='number')t+=f.ordered;});return t;}

/* ── the miles: where a PO is ────────────────────────────────────────────
   Printing, embroidery, sublimation, stitching and garment dye write nothing on a PO by themselves, and making a PO live puts its currentStage
   straight to 'qc'. So currentStage says nothing about the place after the cut. The place is what a PERSON said last (po.moves, js/po-track.js).
   A gate pass to a vendor (printing, embroidery, sublimation; js/vendor-pass.js) is a record of the same weight: at that vendor since the pass day, until a
   later word or QC. Fully back = "Back from X, place not told", never the next place. QC's own counts are the third: a part batch moves nothing ("QC received 5 of 146"), the WHOLE cut counted moves the PO to QC.
   Nobody said and QC has not all of it = "Cut, place not told". Garment dye is ended by a person, or by its own gate pass coming back: then the pieces are at QC, and so they are after every job behind it. docs/claude/po-flow.md. */
const POR_MILES=Object.freeze([['draft','Draft'],['cutting','Cutting'],['cut','Cut, place not told'],['either','Next job not known'],['printing','Printing'],
  ['embroidery','Embroidery'],['sublimation','Sublimation'],['stitching','Stitching'],['dye','Garment dye'],['qc','QC'],['done','Finished']].map(m=>Object.freeze({id:m[0],label:m[1]})));   // in chain order. 'either' is never a place, only a step to come
const POR_MOVE_TO=Object.freeze(['printing','embroidery','sublimation','stitching','dye','qc','done']);
const POR_JOBS=Object.freeze(['printing','embroidery','sublimation']);   // the order after the cut (Afnan, 28 Dec 2026), then stitching. Sublimation is done by Aqib Sublimation
const POR_STUCK=Object.freeze({mile:4,dye:10,draft:7});   // days in one mile. A draft is "waiting", not stuck
const POR_OLD_FROM='2026-12-13';                         // an old-style PO with a fabric pass, a cut or a receipt since this day is Live. One fixed day: nothing drops out by itself
const _POR_STAGE_MILE=Object.freeze({stitching:'stitching',printing:'printing',washing:'dye'});   // old-style POs only
const _porAt=id=>POR_MILES.findIndex(m=>m.id===id);
function porMileLabel(id){const i=_porAt(id);return i>=0?POR_MILES[i].label:id==='cancelled'?'Cancelled':'Not clear';}
function _porMin0(n){return n===null?null:Math.max(0,n);}
const _porList=x=>(Array.isArray(x)?x:[]).filter(_porObj);
// The words that stand. An entry {undo:<at of a word>} takes that word back; both stay in the log.
function porWords(po){
  const l=_porList(po&&po.moves),gone=l.map(m=>m.undo).filter(x=>x!=null);
  return l.filter(m=>POR_MOVE_TO.indexOf(m.to)>=0&&gone.indexOf(m.at)<0);
}
// QC's own tolerance for a whole PO (js/ph-core.js, 2 %, none under 40 pieces). Held equal by the tests.
function porQcAllow(n){return n>=40?Math.floor((n*2+50)/100):0;}
/* What QC wrote on the PO, added up. cut = not come + to sort + in repair + ready to send + sent + B-stock. A cancelled receipt is a negative line, so it counts zero.
   "washing" here is a repair at QC, never garment dye. fullMs: when the whole cut was counted (null = it is not). */
function porQc(po){
  const P=_porObj(po)?po:{},n=e=>_porWhole(e.qty)||0,rec=_porList(P.packingReceipts),sum=(l,k)=>l.reduce((t,e)=>t+(!k||k.indexOf(e.kind)>=0?n(e):0),0),D=k=>sum(_porList(P.qcDispositions),k),REP=['rafu','washing','alteration'];
  const cut=porMs(P.cutAt)!==null?_porSum(P.cutQty):null,need=cut!==null?cut:_porWhole(P.qty),sent=sum(_porList(P.stockTransfers)),boxed=_porSum(P.bsBoxed)||0,back=D(['rework_to_barcode','rework_to_bstock']);
  const Q={cut:cut,rec:sum(rec),sent:sent,boxed:boxed,repair:D(REP)-back,ready:D(['passed','rework_to_barcode'])-sent,box:D(['bstock','rework_to_bstock'])-boxed,fullMs:null,fullBy:'',lastMs:null,
    closed:P.flow===2&&porStageOf(P)==='completed',closedMs:porMs(P.qcReconClosedAt)};
  Q.sort=Q.rec-D(['passed','bstock'].concat(REP));
  if(Q.ready<0){Q.sort+=Q.ready;Q.ready=0;}                 // sent on with no sorting line: those pieces wait for nothing
  Q.odd=Q.sort<0||Q.repair<0||Q.box<0;                      // QC's lines do not add up: say so, never show a minus
  Q.open=Q.odd||Q.sort+Q.repair+Q.ready+Q.box>0;
  let t=0;
  rec.map(e=>({ms:porMs(e.ts)||0,e:e})).sort((a,b)=>a.ms-b.ms).forEach(x=>{
    t+=n(x.e);if(t>0&&need&&t>=need-porQcAllow(need)){if(Q.fullMs===null){Q.fullMs=x.ms;Q.fullBy=_porStr(x.e.by);}}else Q.fullMs=null;
    if(Q.rec>0)Q.lastMs=Math.max(Q.lastMs||0,x.ms);
  });
  Q.whole=Q.fullMs!==null||Q.closed;
  return Q;
}
// The job of a gate pass that took a PO's pieces to a vendor, or ''. The words are read as js/vendor-pass.js vgpKindOf reads them ("Sublimation print" is sublimation).
const _POR_PASS_JOB=[['sublimation',/subl/i],['printing',/print/i],['embroidery',/emb/i],['dye',/\bdy(e|ing)/i]];
function porJobOfPass(g){
  if(!_porObj(g)||!g.poId||g.gpType!=='garments'||g.gpReason!=='process')return'';
  const j=_POR_PASS_JOB.find(x=>x[1].test(_porStr(g.purpose)));return j?j[0]:'';
}
/* The new flow of a garment dye PO: stitching, QC counts, garment dye, QC again, then the jobs not marked after:'cut'. -> the kinds of those jobs, or null for any other PO. js/vendor-pass.js vgpJobs reads it the same way. */
function _porLate(P){return porIsV2(P)&&_porObj(P.work)&&P.work.dye&&(Array.isArray(P.jobs)||P.sheetVersion>0)?(_porPoJobs(P)||POR_JOBS.filter(j=>P.work[j]).map(kind=>({kind}))).filter(j=>j.after!=='cut').map(j=>j.kind):null;}
const _porPassOver=g=>g.expectReturn!==true&&!!(g.closedAt||g.closedShort||g.returnStatus==='Complete');   // all of it back, or closed short
/* The passes of one stay at a vendor, added up: {dest, ids, sent, back, over, short, why, due}. short: pieces somebody closed as not coming back (the pass has no field for damage). */
function porVendor(l){
  const n=x=>Number(x)||0,sum=f=>l.reduce((t,g)=>t+f(g),0),over=l.every(_porPassOver),cs=l.filter(g=>g.closedShort&&_porPassOver(g));
  return{dest:_porStr(l[l.length-1].dest),ids:l.map(g=>_porStr(g.id)),sent:sum(g=>n(g.totalUnits)),back:sum(g=>n(g.returnedQty)),over:over,short:cs.reduce((t,g)=>t+Math.max(0,n(g.totalUnits)-n(g.returnedQty)),0),
    why:cs.map(g=>_porStr(g.closeReason)).filter(Boolean).join(', '),due:over?'':l.filter(g=>!_porPassOver(g)).map(g=>_porStr(g.expectedBack)).filter(Boolean).sort()[0]||''};
}
// What was recorded about the place after the cut, in the order it was RECORDED (`at`); `sinceMs` is the day it is about.
function porEvents(po,qc,passes){
  const P=_porObj(po)?po:{},Q=qc||porQc(P),out=[],back=porMs(P.qcReopenedAt),late=_porLate(P);
  const ev=porWords(P).map(m=>({id:m.to,how:'move',at:porMs(m.at)||0,sinceMs:porMs(m.day)!==null?porMs(m.day):porMs(m.at),by:_porStr(m.byName||m.by)}));
  const add=(ms,by)=>ev.push({id:'qc',how:'qc',at:ms||0,sinceMs:ms||null,by:by||''});
  const gone=(passes||[]).filter(g=>!g.voided&&!g.cancelled&&!g.sale);           // a removed or cancelled pass counts nothing
  gone.forEach(g=>{
    const id=porJobOfPass(g),ts=porMs(g.ts)||_porPassMs(g)||0;
    ev.push({id:id,how:'pass',at:ts,sinceMs:_porPassMs(g),by:'',pass:g});
    const end=porMs(g.closedAt);
    if(_porPassOver(g)&&!gone.some(x=>x!==g&&porJobOfPass(x)===id&&!_porPassOver(x)))ev.push({id:late&&(id==='dye'||late.indexOf(id)>=0)?'qc':'cut',how:'back',of:id,at:Math.max(ts,end||0)+1,sinceMs:end,by:''});
  });
  if(Q.fullMs!==null)add(Q.fullMs,Q.fullBy);else if(Q.closed&&Q.open)add(Q.closedMs);
  if(back!==null&&!Q.closed)add(back,_porStr(P.qcReopenedBy));   // QC closed it and opened it again: the pieces are there
  if(porStageOf(P)==='completed'&&!(Q.closed&&Q.open)){           // closed by QC AND nothing open there: finished. A new-style PO with pieces open stays where it is
    const st=_porObj(P.stages)&&_porObj(P.stages.qc)?porMs(P.stages.qc.doneAt):null,ms=Q.closed?Math.max(Q.closedMs||0,st||0,_porLastOut(P))||null:st!==null?st:Q.closedMs;
    ev.push({id:'done',how:'closed',at:Q.closed&&ms?ms:Infinity,sinceMs:ms,by:''});
  }
  ev.sort((a,b)=>a.at-b.at).forEach(e=>{
    const l=out[out.length-1];
    if(l&&l.id==='dye'&&(e.how==='qc'||e.how==='pass'&&e.id!=='dye'))return;         // late pieces at QC and a pass to somebody else never end a garment dye lot. Its own pass coming back does
    if(e.how!=='back'||(l&&l.id===e.of))out.push(e);                                  // back from a vendor says nothing once the PO is known to be elsewhere
  });
  return out;
}
function _porLastOut(P){return _porList(P.stockTransfers).concat(_porList(P.qcDispositions)).reduce((t,e)=>Math.max(t,porMs(e.ts)||0),0);}
// Every place the PO has been, oldest first: [{id,sinceMs,by,how}]. The last one is where it is now.
function porVisits(f){
  const P=f.po,fl=f.flow?f.flow.state:null,i=POR_REAL_STAGES.indexOf(f.stage),ev=porEvents(P,f.qc,f.out);
  const cut=f.cutMs!==null||fl==='live'||i>0||f.stage==='completed',started=cut||fl==='in_progress'||(fl?!!P.entryStartedAt:i===0||f.releaseMs!==null);
  const out=[{id:'draft',sinceMs:f.createdMs,by:f.creator,how:'created'}];
  if(started){
    const given=f.fabric.passes?f.fabric.passes.filter(g=>!g.voided).map(_porPassMs).filter(ms=>ms!==null):null;
    const entry=porMs(P.entryStartedAt);
    out.push({id:'cutting',by:'',how:fl?'entry':given&&given.length?'fabric':'release',
      sinceMs:fl?(entry!==null?entry:f.flow.startMs!=null?f.flow.startMs:f.releaseMs):given===null?null:given.length?Math.max.apply(null,given):f.releaseMs});
  }
  if(cut)out.push({id:'cut',sinceMs:f.cutMs!==null?f.cutMs:f.enteredMs,by:_porStr(P.cutBy),how:'cut'});
  if(!fl&&_POR_STAGE_MILE[f.stage])out.push({id:_POR_STAGE_MILE[f.stage],sinceMs:f.enteredMs,by:'',how:'stage'});
  if(!ev.length&&(fl==='unknown'||f.stage==='unknown'))out.push({id:'unknown',sinceMs:null,by:'',how:''});
  if(f.stage==='cancelled')ev.push({id:'cancelled',how:'',sinceMs:f.cancelled.at,by:f.cancelled.by});
  ev.forEach(e=>{                                      // the same place again is the same visit and keeps its first day: "still there" is written down, the days go on
    const l=out[out.length-1];
    if(e.how==='back')out.push({id:e.id,sinceMs:e.sinceMs,by:'',how:'back',at:e.at,label:'Back from '+(l.out?porVendor(l.out).dest:porMileLabel(e.of)),out:l.out});
    else if(l.id!==e.id)out.push({id:e.id,sinceMs:e.sinceMs,by:e.by,how:e.how,at:e.at,out:e.pass?[e.pass]:undefined});
    else if(e.pass)l.out=(l.out||[]).concat(e.pass);
    else if(e.how==='move'){l.seen={ms:e.at,by:e.by};if(l.sinceMs===null)l.sinceMs=e.sinceMs;}
  });
  return out;
}
// '' | 'stuck' | 'waiting' (a draft). A PO on hold is neither.
function porStuck(mile,days,held){
  if(held||typeof days!=='number'||(_porAt(mile)<0)||mile==='done')return'';
  if(mile==='draft')return days>=POR_STUCK.draft?'waiting':'';
  return days>=(mile==='dye'?POR_STUCK.dye:POR_STUCK.mile)?'stuck':'';
}
// Live = in the chain now. Everything else is in the Old tab.
function porIsLive(f){
  if(f.mile.id==='done'||f.mile.id==='cancelled')return false;
  if(f.flow||f.visits.some(v=>v.how==='move'||v.how==='pass'))return true;
  return(f.fabric.passes||[]).filter(g=>!g.voided).map(_porPassMs).concat([f.cutMs,f.qc.lastMs]).some(ms=>ms!==null&&porDay(ms)>=POR_OLD_FROM);
}
/* ── the next job ────────────────────────────────────────────────────────
   Worked out, never saved, and it never changes the place, the days or Stuck. First match wins: the ticks of the New PO form; the product's approved extra work; its
   decoration tags; 2 or more other colours that all say the same; else not known. Only a tick is without "?". Never used: embellishment.required (the old form set it
   when it knew nothing) and the type of a print job. lib: {code: article} of the Product Library, only if it is in memory already. */
const _POR_TAG_JOB=Object.freeze({'Screen print':'printing','Puff print':'printing','DTF':'printing','Embroidery':'embroidery','Sublimation':'sublimation'});
const _porParts=s=>_porStr(s).toLowerCase().split('|').map(x=>x.trim()).filter(Boolean);
// The jobs one product's tags name, or null when they do not say (no tag, Patch, All-over print, Not known).
function _porTagJobs(a){
  const t=_porObj(a&&a.tags)?a.tags:{},m=Array.isArray(t.method)?t.method:[];
  if(!m.length||m.some(x=>x!=='Basic'&&!_POR_TAG_JOB[x]))return null;
  return{jobs:POR_JOBS.filter(j=>m.some(x=>_POR_TAG_JOB[x]===j)),dye:(Array.isArray(t.washed)?t.washed:[]).some(x=>x!=='Not known')};
}
function _porWorkJobs(w){return{jobs:POR_JOBS.filter(j=>w[j]),dye:!!w.dye};}
let _porDueLib=null,_porDueMemo=null;
// The jobs New PO saved, in the order the pieces travel: [{kind, vendor}]. Older ticks (work) have no order and no vendor.
function _porPoJobs(P){return Array.isArray(P.jobs)?P.jobs.filter((j,i,l)=>_porObj(j)&&POR_JOBS.indexOf(j.kind)>=0&&l.findIndex(x=>x&&x.kind===j.kind)===i):null;}
// -> {jobs, dye, how: tick | extra | tags | colours | unknown, why}
function porDue(po,lib){
  const P=_porObj(po)?po:{},code=_porStr(P.code).trim().toUpperCase(),name=_porStr(P.name).trim();
  const J=porIsV2(P)?_porPoJobs(P):null;
  const late=_porLate(P);                             // the jobs that wait for the garment dye
  if(J)return{jobs:J.map(j=>j.kind),dye:!!(_porObj(P.work)&&P.work.dye),late:late,how:'tick',why:'ticked on the PO',vendor:Object.fromEntries(J.map(j=>[j.kind,_porStr(j.vendor).trim()]))};
  if(P.sheetVersion>0&&_porObj(P.work))return Object.assign(_porWorkJobs(P.work),{late:late,how:'tick',why:'ticked on the PO'});
  if(!_porObj(lib))return{jobs:[],dye:false,how:'unknown',why:'the Product Library is not open on this device yet'};
  if(_porDueLib!==lib){_porDueLib=lib;_porDueMemo=new Map();}
  const key=code+'|'+name;if(_porDueMemo.has(key))return _porDueMemo.get(key);
  const a=code?lib[code]:null,own=a&&_porTagJobs(a),letters=code.replace(/\d+/,''),mine=_porParts(name);let d=null;
  if(a&&a.approved&&_porObj(a.work))d=Object.assign(_porWorkJobs(a.work),{how:'extra',why:"from the product's extra work"});
  else if(own)d=Object.assign(own,{how:'tags',why:"from the product's tags"});
  else if(code&&!(a&&_porObj(a.tags)&&Array.isArray(a.tags.method)&&a.tags.method.length)){
    const other=Object.keys(lib).filter(c=>c!==code&&c.replace(/\d+/,'')===letters&&_porObj(lib[c].tags)&&(lib[c].tags.method||[]).length)
      .filter(c=>{const p=_porParts(lib[c].name);return p.length>1&&p.some(x=>mine.indexOf(x)>=0&&/hood|zip|trous|sweat|henley|pants/.test(x));}).map(c=>_porTagJobs(lib[c]));
    if(other.length>1&&other[0]&&other.every(x=>x&&JSON.stringify(x)===JSON.stringify(other[0])))d=Object.assign(other[0],{how:'colours',why:'from '+other.length+' other colours'});
  }
  if(!d)d={jobs:[],dye:false,how:'unknown',why:'no ticks on the PO, no clear tags on the product'};
  else if(a&&a.name&&name&&!_porParts(a.name).every(x=>name.toLowerCase().indexOf(x.slice(0,-1))>=0))d.why+='. Check the name: the library calls it "'+a.name+'"';
  _porDueMemo.set(key,d);return d;
}
// Where the PO should go next, or null. -> {id ('' = not known), label, sure, why}
function porNext(f){
  const at=f.mile.id,D=f.due,been=f.visits.map(v=>v.id),k=_porAt(at);
  if(!f.live||k<0)return null;
  if(at==='dye')return{id:'qc',label:porMileLabel('qc'),sure:true,why:'to be counted again'};
  if(D.how==='unknown')return at==='qc'||at==='stitching'?null:{id:'',label:'not known',sure:true,why:D.why};
  const left=l=>l.find(j=>been.indexOf(j)<0),after=D.late?['dye'].concat(D.late):[];
  const id=D.late?at==='qc'?left(after)||'':at==='stitching'||after.indexOf(at)>=0?'qc':left(D.jobs.filter(j=>after.indexOf(j)<0))||'stitching':k<_porAt('stitching')?D.jobs.find(j=>been.indexOf(j)<0)||'stitching':D.dye&&been.indexOf('dye')<0?'dye':at==='qc'?'':'qc';
  return id?{id:id,label:porMileLabel(id),sure:D.how==='tick',why:D.vendor&&D.vendor[id]||D.why}:null;
}
// The PO's own track: where it was, where it is, what comes. state: done | now | missed (passed, nobody told) | todo. sure:false = only worked out. part: pieces QC has already.
function porSteps(f,now){
  const D=f.due,V=f.visits,been=V.map(v=>v.id),last=V[V.length-1],ended=last.id==='done'||last.id==='cancelled',out=[],guess=D.how!=='tick';
  const on={dye:D.dye,cut:false,either:f.live&&D.how==='unknown'&&!POR_JOBS.some(j=>been.indexOf(j)>=0)};
  POR_JOBS.forEach(j=>{on[j]=D.jobs.indexOf(j)>=0;});
  const jobs=D.jobs.concat(POR_JOBS.filter(j=>D.jobs.indexOf(j)<0)),all=POR_MILES.map(m=>m.id).filter(id=>POR_JOBS.indexOf(id)<0);
  all.splice(all.indexOf('stitching'),0,...jobs);                                     // the vendor jobs in the order this PO travels
  if(D.late)['dye'].concat(D.late).forEach(id=>{all.splice(all.indexOf(id),1);all.splice(all.indexOf('done'),0,id);});   // QC counts first, then the garment dye and the jobs after it
  const way=all.filter(id=>on[id]!==false),pos=id=>all.indexOf(id);
  const add=(id,state,v)=>out.push(Object.assign({id:id,label:porMileLabel(id),state:state,sure:!(guess&&(id==='dye'||POR_JOBS.indexOf(id)>=0)&&been.indexOf(id)<0)},v,state==='todo'&&id==='qc'&&f.at.qc>0?{part:f.at.qc}:null));
  let at=-1;
  V.forEach((v,i)=>{
    const k=pos(v.id),end=i<V.length-1?V[i+1].sinceMs:now;
    way.forEach(id=>{if(id!=='either'&&pos(id)>at&&pos(id)<k&&been.indexOf(id)<0)add(id,'missed');});
    add(v.id,v===last&&!ended?'now':'done',{label:v.label||porMileLabel(v.id),out:v.how==='back'?undefined:v.out,sinceMs:v.sinceMs,by:v.by,how:v.how,days:v===last?(ended?null:f.days):_porMin0(porDaysBetween(v.sinceMs,end))});
    at=Math.max(at,k);
  });
  if(!ended)way.forEach(id=>{if(pos(id)>(D.late||last.how==='back'?at:pos(last.id)))add(id,'todo');});
  return out;
}
// Stuck first, inside that Urgent, High, Normal, then the longest in its mile.
function porFirst(a,b){
  const u=f=>f.priority==='urgent'?0:f.priority==='high'?1:2,d=f=>f.days===null?-1:f.days;
  return(b.stuck?1:0)-(a.stuck?1:0)||u(a)-u(b)||d(b)-d(a)||(b.num||0)-(a.num||0);
}
/* Where the pieces are: {mile: n}. A PO counts once, at its main place; its pieces count where they are recorded. What was sent on or boxed as B-stock has left. */
function _porWhere(f){
  const Q=f.qc,id=f.mile.id,o={};
  if(id==='done'||id==='cancelled')return o;
  if(Q.cut===null){o[id]=f.ordered||0;return o;}
  const out=Q.sent+Q.boxed,left=Math.max(0,Q.cut-out);
  if(id==='qc'){o.qc=Q.whole?Math.max(0,Q.rec-out):left;return o;}                 // a person said QC: all of it is there, counted or not
  const w=f.mile.how==='pass'||f.mile.how==='back'?f.mile:porWords(f.po).slice(-1)[0],from=w&&(id==='dye'||(Q.fullMs!==null&&Q.fullMs<porMs(w.at)))?porMs(w.at):null;   // said after QC had all of it (or garment dye): all moved, only later receipts are at QC
  const n=l=>_porList(l).reduce((t,e)=>t+(from===null||porMs(e.ts)>from?_porWhole(e.qty)||0:0),0);
  const at=Math.min(left,Math.max(0,n(f.po.packingReceipts)-n(f.po.stockTransfers)-(from===null?Q.boxed:0)));
  if(at)o.qc=at;
  o[id]=left-at;return o;
}
function porPieces(f){return f.live?Object.keys(f.at).reduce((t,k)=>t+f.at[k],0):f.cut!==null?f.cut:f.ordered||0;}
// Which live POs a tile or a filter shows: '' = all, a mile (also one that has only some pieces there), or 'stuck' | 'waiting' | 'urgent' | 'hold'.
function porShows(f,show){return!show||f.mile.id===show||f.at[show]>0||f.stuck===show||(show==='urgent'&&f.priority==='urgent')||(show==='hold'&&f.held);}
// One line for each mile of the strip. 'Not clear' only when something is in it.
function porStrip(live){
  return POR_MILES.map(m=>m.id).filter(id=>id!=='either'&&id!=='done').concat('unknown').map(id=>{
    const r=live.filter(f=>f.mile.id===id);
    return{id:id,label:porMileLabel(id),n:r.length,pieces:live.reduce((t,f)=>t+(f.at[id]||0),0),stuck:r.filter(f=>f.stuck==='stuck').length,waiting:r.filter(f=>f.stuck==='waiting').length,longest:r.reduce((t,f)=>Math.max(t,f.days||0),0)};
  }).filter(m=>m.id!=='unknown'||m.n);
}

/* ── the model ───────────────────────────────────────────────────────── */
// Everything the screen shows of one PO. o: {now, noFabricDays, stuckDays, flowSettings, lib}.
function porFull(po,idx,o){
  const O=_porObj(o)?o:{},f=porFacts(po,idx,O),fl=typeof poFlowFloor==='function'?poFlowFloor(f.po):{};   // what New PO wrote. A manager's own mark wins
  f.age=porAge(f,O.now);f.delay=porDelay(f,O);f.needs=porNeeds(f,O);
  f.held=!!f.mark.hold;f.priority=f.mark.priority||fl.priority||'';
  f.qc=porQc(f.po);f.visits=porVisits(f);
  const v=f.visits[f.visits.length-1],d=v.sinceMs===null||O.now==null?null:porDaysBetween(v.sinceMs,O.now);
  f.mile=Object.assign({label:porMileLabel(v.id)},v);
  f.days=d===null||d<0?null:d;                         // a day after today (a clock behind) gives no number, never a wrong one
  f.stuck=porStuck(v.id,f.days,f.held);
  f.live=porIsLive(f);
  f.at=_porWhere(f);f.due=porDue(f.po,O.lib);f.next=porNext(f);
  if(v.out)f.vendor=porVendor(v.out);
  f.place=v.how==='back'&&v.id==='cut'?v.label+', place not told':f.flow||f.live||v.how==='move'?f.mile.label:f.stageLabel;   // an old PO nobody follows keeps the words it always had
  return f;
}
// pos: the PO documents. idx: porIndex(). -> {rows, live (in order), old, counts (of old):{view:n}, total, junkPasses}
function porModel(pos,idx,o){
  _porDueLib=null;                                    // a product changed in the library is seen at the next draw
  const rows=(Array.isArray(pos)?pos:[]).filter(_porObj).map(po=>porFull(po,idx,o)),old=rows.filter(f=>!f.live),counts={};
  POR_VIEWS.forEach(v=>{counts[v.id]=old.filter(f=>porViewOf(v.id,f)).length;});
  return{rows:rows,live:rows.filter(f=>f.live).sort(porFirst),old:old,counts:counts,total:rows.length,junkPasses:_porObj(idx)&&Array.isArray(idx.junkPasses)?idx.junkPasses.length:0};
}
// The Old list: view, then search, then sort. -> rows (cancelled last in 'all').
function porSelect(model,s){
  const S=_porObj(s)?s:{};
  let rows=(model&&model.old||[]).filter(function(f){return porViewOf(S.view||'active',f)&&porMatches(f,S.q||'');});
  rows=porSort(rows,S.sort||'age');
  if((S.view||'active')==='all')rows=rows.filter(function(f){return f.stage!=='cancelled';}).concat(rows.filter(function(f){return f.stage==='cancelled';}));
  return rows;
}
// The per-size table of the detail page: ordered / cut / bundles / stitched / received, the six sizes (2XL always included)
// plus any other size the PO carries. Unrecorded rows are null.
function porSizeTable(po,bundles){
  const P=_porObj(po)?po:{};
  const extra=[];
  [P.sizes,P.cutQty].forEach(function(m){if(_porObj(m))Object.keys(m).forEach(function(k){if(POR_SIZES.indexOf(k)<0&&extra.indexOf(k)<0)extra.push(k);});});
  const sizes=POR_SIZES.concat(extra);
  const cutOk=porMs(P.cutAt)!==null&&_porObj(P.cutQty);
  const perSize=function(l){const r={};let any=false;(Array.isArray(l)?l:[]).forEach(function(e){if(e&&e.size){const n=_porWhole(e.qty);if(n!==null){r[e.size]=(r[e.size]||0)+n;any=true;}}});return any?r:null;};
  const recv=perSize(P.packingReceipts),sent=perSize(P.stockTransfers);
  const B=Array.isArray(bundles)?bundles:null;
  const row=function(fn){const r={};let t=0,any=false;sizes.forEach(function(sz){const v=fn(sz);r[sz]=v;if(typeof v==='number'){t+=v;any=true;}});r.total=any?t:null;return r;};
  return{
    sizes:sizes,
    ordered:row(function(sz){return _porObj(P.sizes)?_porWhole(P.sizes[sz]):null;}),
    cut:cutOk?row(function(sz){const n=_porWhole(P.cutQty[sz]);return n===null?0:n;}):null,
    bundles:B?row(function(sz){return B.filter(function(b){return b&&b.size===sz;}).length;}):null,
    stitched:B?row(function(sz){return B.filter(function(b){return b&&b.size===sz&&b.stitchingDone===true;}).reduce(function(a,b){const n=_porWhole(b.units);return a+(n===null?0:n);},0);}):null,
    received:recv?row(function(sz){return recv[sz]||0;}):null,
    sent:sent?row(function(sz){return sent[sz]||0;}):null
  };
}

if(typeof module!=='undefined'&&module.exports)module.exports={porIsV2,porFlowFacts,POR_REAL_STAGES,POR_VIEWS,POR_SORTS,POR_GROUPS,POR_DEFAULTS,POR_NEEDS,POR_SIZES,
  POR_MILES,POR_MOVE_TO,POR_JOBS,POR_STUCK,POR_OLD_FROM,porMileLabel,porWords,porQc,porQcAllow,porDue,porNext,porEvents,porJobOfPass,porVendor,porVisits,porStuck,porIsLive,porSteps,porFirst,porPieces,porShows,porStrip,porFull,
  porKey,porStageOf,porDye,porWashWord,porStageLabel,porMs,porDay,porDaysBetween,porIndex,porIndexCached,porFacts,porAge,porDelay,porNeeds,porNeedLabel,
  porViewOf,porMatches,porSort,porGroup,porGroupKey,porModel,porSelect,porSizeTable,_porKeyOwn,_porStageOwn,_porMsOwn,_porDayOwn};
