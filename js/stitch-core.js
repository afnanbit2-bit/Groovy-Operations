/* js/stitch-core.js: the counting rules of Stitching (Production Ops). Prefix: stc. Pure: no DOM, no Firestore. Loaded after js/vendor-pass.js and js/por-core.js, whose
   rules it uses (which outside job a PO has and what came back from it; what QC counted; the words of a person). The saves are in js/stitch-save.js, the screen in js/ph-mod-stitching.js.
   `pos/{id}.stitch` is a list that only grows: {id, what:'in'|'made'|'out'|'stop'|'go'|'undo', lot:'sew'|'labels', sizes:{S:n}, bad:{S:n}, why, extra, undo:<id>, day, at, by, byName}. No total is ever stored.
   in: received at the machines. made: stitched there, with the damaged ones (bad). out: handed over to QC, one batch for each entry, bad: the damaged ones in it. day: the day it is for, at: when it was written.
   Two lots: 'sew' is the sewing itself; 'labels' is the same PO again after the garment dye. docs/claude/po-flow.md, "Stitching". */
const STC_MAX=400;                                                                   // entries on one PO
const STC_WHY=Object.freeze(['trims','machine','power','bundles']);                  // the ready reasons of a stop; anything else is typed
const STC_BACK=14;                                                                   // days back that work can be written in late
const stcSum=m=>Object.values(m||{}).reduce((a,v)=>a+(Number(v)||0),0);
const stcLog=po=>(Array.isArray(po&&po.stitch)?po.stitch:[]).filter(e=>e&&e.id);
// The entries that stand: not taken back.
function stcStands(po){const l=stcLog(po),gone=new Set(l.map(e=>e.undo).filter(Boolean));return l.filter(e=>e.what!=='undo'&&!gone.has(e.id));}
const stcHasDye=po=>vgpJobs(po).some(j=>j.kind==='dye');

/* What came to the machines: {n, sizes, sure, ms, wait, lost, also}. n: pieces that can be received. sizes: for each size at most; sure: they are the real sizes (a vendor's return has a total, no sizes).
   wait: where the rest is, [{kind,vendor,left,n}], left null: not known, 0: the job has not begun, or n pieces that came before it did not go to it yet. also: jobs after the garment dye that are still to do (labels only; any order). */
function stcCome(po,lot,passes){
  const jobs=vgpJobs(po),sizesOf=m=>Object.fromEntries(Object.entries(m).map(([z,x])=>[z,x.units]));
  const plain=(m,ms)=>{const sizes=sizesOf(m);return{n:stcSum(sizes),sizes,sure:true,ms,wait:[],lost:0,also:[]};};
  const left=p=>Math.max(0,(Number(p.totalUnits)||0)-(Number(p.returnedQty)||0));
  // chain: the jobs up to the one whose return is counted
  const back=chain=>{
    const job=chain[chain.length-1],own=vgpPassesOf(po,job.kind,passes),sizes=sizesOf(_vgpSizes(own)),n=_vgpBack(own),wait=[];let had=lot==='sew'?_vgpCutSum(po):null;   // had: pieces that can go to this job, null: not known. The garment dye has one pass for the whole PO, nothing goes after it
    for(const j of chain){
      const was=vgpBefore(po,j.kind,passes),l=vgpPassesOf(po,j.kind,passes),at={kind:j.kind,vendor:j.vendor};
      if(was){if(was.was==='out'){wait.push(Object.assign(at,{left:null}));had=null;}continue;}
      if(!l.length){wait.push(Object.assign(at,{left:0}));break;}
      const open=l.filter(p=>p.expectReturn).reduce((a,p)=>a+left(p),0);if(open)wait.push(Object.assign(at,{vendor:l[l.length-1].dest||j.vendor,left:open}));
      const stay=had===null?0:had-_vgpSent(l);if(stay>0)wait.push({kind:j.kind,vendor:j.vendor,left:0,n:stay});      // still in the factory; what a vendor lost is not in had
      had=_vgpBack(l);
    }
    const one=Object.keys(sizes).length===1,out=vgpOutside(po,passes);
    return{n,sizes:one?{[Object.keys(sizes)[0]]:n}:sizes,sure:one||n===_vgpSent(own),ms:own.reduce((m,p)=>Math.max(m,Number(p.closedAt)||Number(p.ts)||0),0)||null,wait,lost:job.kind==='dye'?own.filter(p=>p.closedShort).reduce((a,p)=>a+left(p),0):out.lost,also:[]};
  };
  if(lot==='sew'){
    const chain=jobs.filter(j=>j.at==='cut');
    while(chain.length&&(vgpBefore(po,chain[chain.length-1].kind,passes)||{}).was==='back')chain.pop();   // a job done before the app made passes left no count: the step before it says how many
    return chain.length?back(chain):plain(_vgpCut(po),porMs(po.liveAt)||porMs(po.cutAt));
  }
  const dye=jobs.find(j=>j.kind==='dye'),was=vgpBefore(po,'dye',passes),c=was&&was.was==='back'?plain(_vgpQcGot(po),porMs(was.at)):back([dye]);
  // Damaged at the dyer: back on the pass, but QC keeps them, so they do not come for labels. QC counts them by size in qcLog (js/qc-steps.js 'dyeback'); an entry that was taken back does not count.
  const seen=typeof qcsEntries==='function'?qcsEntries(po,'dyeback').filter(e=>vgpPassesOf(po,'dye',passes).some(p=>p.id===e.passId)):[],by=k=>seen.reduce((o,e)=>{Object.entries(e[k]||{}).forEach(([z,n])=>{o[z]=(o[z]||0)+(Number(n)||0);});return o;},{}),good=by('good'),bad=by('bad');
  if(seen.length){
    const all=stcSum(good)+stcSum(bad)===c.n;                                         // QC counted every piece that is back: the real sizes
    c.n=Math.max(0,c.n-stcSum(bad));
    if(all){c.sizes=good;c.sure=true;}else Object.entries(bad).forEach(([z,n])=>{c.sizes[z]=Math.max(0,(c.sizes[z]||0)-n);});
  }
  jobs.filter(j=>j.at==='dye').forEach(j=>{
    const b=vgpBefore(po,j.kind,passes),l=vgpPassesOf(po,j.kind,passes),gone=_vgpSent(l)-_vgpBack(l);
    if(!b&&!l.length)c.also.push({kind:j.kind,vendor:j.vendor});
    if(b&&b.was==='out'){c.n=0;c.sizes={};c.wait.push({kind:j.kind,vendor:j.vendor,left:null});}
    else if(gone){
      if(l.every(p=>!Number(p.returnedQty)))Object.entries(_vgpSizes(l)).forEach(([z,x])=>{c.sizes[z]=Math.max(0,(c.sizes[z]||0)-x.units);});else c.sure=false;
      c.n=Math.max(0,c.n-gone);
      const open=l.filter(p=>p.expectReturn).reduce((a,p)=>a+left(p),0);if(open)c.wait.push({kind:j.kind,vendor:l[l.length-1].dest||j.vendor,left:open});
    }
  });
  return c;
}
/* The numbers of one lot: {come, in, made, bad, out, outBad (by size), rec, fin, dam, sent, sewing, wait, short, over, stop, started, sinceMs, start, first, last, list}.
   dam: the damaged ones of `made`. sent and wait hold them too, so rec = sewing + wait + sent. short is said once something was received.
   start: day of the first receipt; first, last: days of the first batch to QC and, once every received piece was handed over, of the last one ('' before).
   list: 'here' (work now), 'coming' (nothing is here yet), 'done', or '' (not a PO of this list). */
function stcState(po,lot,passes){
  const l=stcStands(po).filter(e=>e.lot===lot),by=(what,k)=>{const o={};l.filter(e=>e.what===what).forEach(e=>Object.entries(e[k]||{}).forEach(([z,n])=>{o[z]=(o[z]||0)+(Number(n)||0);}));return o;};
  const s={lot,come:stcCome(po,lot,passes),in:by('in','sizes'),made:by('made','sizes'),bad:by('made','bad'),out:by('out','sizes'),outBad:by('out','bad')},last=l.filter(e=>e.what==='stop'||e.what==='go').pop(),batches=_stcDaysOf(l,'out');
  Object.assign(s,{rec:stcSum(s.in),fin:stcSum(s.made),dam:stcSum(s.bad),sent:stcSum(s.out)+stcSum(s.outBad),start:_stcDaysOf(l,'in')[0]||'',stop:last&&last.what==='stop'?last:null});
  s.started=!!s.start;
  Object.assign(s,{sewing:s.rec-s.fin-s.dam,wait:s.fin+s.dam-s.sent,short:s.started?Math.max(0,s.come.n-s.rec):0,over:l.some(e=>e.extra)?Math.max(0,s.rec-s.come.n):0,
    sinceMs:s.started?porMs(s.start):s.come.ms,first:batches[0]||'',last:s.started&&s.rec===s.sent&&batches.pop()||''});
  s.list=_stcList(po,s);
  return s;
}
// The days that have an entry of this kind, the oldest first, each once.
const _stcDaysOf=(l,what)=>[...new Set(l.filter(e=>e.what===what&&e.day).map(e=>e.day))].sort();
/* The days of the week stitching works, 0 is Sunday: from the HR settings (hrm_public/shifts), once the shift timings are switched on there, else every day but Sunday. */
const STC_WEEK=Object.freeze([1,2,3,4,5,6]);
function stcWeek(p){const t=p&&p.shiftTemplatesActive===true&&p.shiftTemplates&&p.shiftTemplates.stitching,w=t&&t.workDays;return Array.isArray(w)&&w.length&&w.every(d=>Number.isInteger(d)&&d>=0&&d<=6)?w:STC_WEEK;}
/* Working days from a to b, both counted. A day off counts only when pieces were stitched or handed over on it. Left out too: the days the work stood still from morning to evening: stopped before, and
   neither going on nor any piece that day. */
function _stcDays(l,a,b,week){
  let n=0;
  for(let d=a;d<=b;d=porDay(Date.parse(d+'T12:00:00Z')+864e5)){
    if(!(week||STC_WEEK).includes(new Date(d+'T12:00:00Z').getUTCDay())&&!l.some(e=>e.day===d&&(e.what==='made'||e.what==='out')))continue;
    const was=l.filter(e=>(e.what==='stop'||e.what==='go')&&e.day<d).pop();
    if(d===a||!was||was.what==='go'||l.some(e=>e.day===d&&['go','made','out'].includes(e.what)))n++;
  }
  return n;
}
/* How fast: pieces a day. The one place for it: minutes for each piece need the working hours (not decided, 1 Jan 2027). */
const stcPace=(n,days)=>days>0?n/days:0;
/* The time one lot takes: {days, pace, more}. Handed over in full: from the start to the last batch. Still open: days until today; the pace counts from the first stitched day, today only once something was
   stitched in it, and is 0 before the second day with stitched pieces; more: days until all that can come is stitched. All of them are working days; week: stcWeek(). */
function stcTimes(po,s,now,week){
  const l=stcStands(po).filter(e=>e.lot===s.lot);if(!s.started)return{days:0,pace:0,more:0};
  if(s.last){const days=Math.max(1,_stcDays(l,s.start,s.last,week));return{days,pace:stcPace(s.fin,days),more:0};}
  const today=porDay(now),made=_stcDaysOf(l,'made'),end=made.includes(today)?today:porDay(now-864e5),pace=made.length>1?stcPace(s.fin,_stcDays(l,made[0],end,week)):0,left=Math.max(s.rec,s.come.n)-s.fin-s.dam;
  return{days:Math.max(1,_stcDays(l,s.start,today,week)),pace,more:pace&&left>0?Math.ceil(left/pace):0};
}
function _stcList(po,s){
  if(stcWhyNot(po))return'';
  const Q=porQc(po),word=porWords(po).pop();
  if(!s.started){                                                                     // nothing written here, and the PO is past it already
    if(s.lot==='sew'&&(Q.counts.length||word&&['dye','qc','done'].includes(word.to)))return'';
    if(s.lot==='labels'&&(Q.sent>0||word&&['qc','done'].includes(word.to)&&word.at>=(s.come.ms||0)&&s.come.n))return'';
  }
  if(s.last&&!s.short&&!s.come.wait.length)return'done';
  if(s.started||s.come.n)return'here';
  return s.lot==='sew'||s.come.wait.some(w=>w.left!==0)?'coming':'';
}
/* Why nothing can be written for this PO: a key of js/ph-i18n.js, or ''. */
function stcWhyNot(po){
  if(!po)return'stc.no_po';
  if(po.flow!==2)return'stc.no_old';
  const st=porStageOf(po);
  if(st==='cancelled')return'stc.no_cancelled';
  if(st==='completed')return'stc.no_closed';
  return porMs(po.cutAt)===null&&!(po.cutEntry&&po.cutEntry.committedAt)?'stc.no_cut':'';
}
/* The lots of a PO, and the one to open: the labels once the dyed pieces are here, unless the sewing is still going on. */
const stcLots=po=>stcHasDye(po)?['sew','labels']:['sew'];
function stcLotNow(po,passes){return stcHasDye(po)&&stcState(po,'labels',passes).list==='here'&&stcState(po,'sew',passes).list!=='here'?'labels':'sew';}
// Every size of the PO, in the order of the sizes.
function stcSizes(po,s){
  const at=z=>{const i=POR_SIZES.indexOf(z);return i<0?99:i;};
  return[...new Set([_vgpCut(po),s.come.sizes,s.in,s.made,s.bad,s.out,s.outBad].flatMap(Object.keys))].sort((a,b)=>at(a)-at(b)||a.localeCompare(b,'en',{numeric:true}));
}
// What the boxes of "Received" are filled with: what can still come, or {} when the sizes are not known.
const _stcLess=(a,b)=>Object.fromEntries(Object.keys(a).map(z=>[z,a[z]-(b[z]||0)]).filter(x=>x[1]>0));
const stcFill=s=>s.come.sure?_stcLess(s.come.sizes,s.in):{};
// And those of "Hand over": everything stitched and not handed over, {sizes, bad}.
const stcFillOut=s=>({sizes:_stcLess(s.made,s.out),bad:_stcLess(s.bad,s.outBad)});
/* The bundles by size, {S:[{no,n}]}, in the order of their numbers. rows: what poPrintReadBundles read ([{no,size,units}]); null: not read, then the pieces as typed at the cut, without numbers. */
function stcBundles(po,rows){
  const o={};
  if(rows)rows.forEach(b=>{(o[b.size]=o[b.size]||[]).push({no:b.no,n:Number(b.units)||0});});
  else Object.entries(po.cutEntry&&po.cutEntry.split||{}).forEach(([z,l])=>{if(Array.isArray(l)&&l.length)o[z]=l.map(n=>({no:null,n:Number(n)||0}));});
  return o;
}

/* Typed boxes {size:text} -> {S:n} without the empty ones, or null when something is no whole number. */
function stcRead(q){
  const o={};
  for(const[z,v]of Object.entries(q||{})){const t=String(v==null?'':v).trim();if(!/^\d{0,5}$/.test(t))return null;if(Number(t))o[z]=Number(t);}
  return o;
}
/* Is entry e right on top of this PO? null, or {code, key, p}: the words are in js/ph-i18n.js. code 'ask': it is possible, but somebody has to say yes first (extra:true). */
function stcJudge(po,e,passes){
  const no=(key,p,code)=>({code:code||'refused',key,p}),why=stcWhyNot(po);if(why)return no(why,{po:po&&po.id});
  if(stcLog(po).length>=STC_MAX)return no('stc.no_full',{n:STC_MAX});
  if(e.what==='undo'){
    const x=stcStands(po).find(y=>y.id===e.undo&&['in','made','out'].includes(y.what));if(!x)return no('stc.no_undo');
    if(!e.why)return no('stc.no_why');
    const s=stcState(po,x.lot,passes),got=Math.max(0,porQc(po).rec),left=s.sent-stcSum(x.sizes)-stcSum(x.bad),under=(have,less,used)=>Object.keys(less||{}).find(z=>(have[z]||0)-less[z]<used(z));
    if(x.what==='in'){const z=under(s.in,x.sizes,k=>(s.made[k]||0)+(s.bad[k]||0));return z?no('stc.no_undo_in',{size:z}):null;}
    if(x.what==='made'){const z=under(s.made,x.sizes,k=>s.out[k]||0)||under(s.bad,x.bad,k=>s.outBad[k]||0);return z?no('stc.no_undo_made',{size:z}):null;}
    if(typeof qcsEntries==='function'&&(qcsBatches(po).some(b=>b.id===x.id&&b.counted)||qcsEntries(po,'after').some(k=>(k.stitchIds||[]).includes(x.id))))return no('stc.no_undo_out',{n:stcSum(x.sizes)+stcSum(x.bad)});   // QC counted this very batch
    return x.lot==='sew'&&s.sent>=got&&left<got?no('stc.no_undo_out',{n:got}):null;
  }
  if(!stcLots(po).includes(e.lot))return no('stc.no_labels',{po:po.id});
  if(e.what==='go')return null;
  if(e.what==='stop')return e.why?null:no('stc.no_why');
  const s=stcState(po,e.lot,passes),n=stcSum(e.sizes),b=stcSum(e.bad);
  if(!(n+b))return no('stc.no_pieces');
  const bad=e.bad||{},all=[...new Set(Object.keys(e.sizes).concat(Object.keys(bad)))],room=(a,b)=>z=>(a[z]||0)-(b[z]||0);
  if(e.what==='made'){const free=z=>room(s.in,s.made)(z)-(s.bad[z]||0),z=all.find(k=>(e.sizes[k]||0)+(bad[k]||0)>free(k));if(z)return no('stc.no_more',{size:z,n:free(z)});}
  if(e.what==='out'){
    const good=room(s.made,s.out),dam=room(s.bad,s.outBad),z=all.find(k=>(e.sizes[k]||0)>good(k)),y=all.find(k=>(bad[k]||0)>dam(k));
    if(z)return no('stc.no_more_out',{size:z,n:good(z)});
    if(y)return no('stc.no_more_bad',{size:y,n:dam(y)});
  }
  const late=_stcDayWhy(po,e);if(late)return no(late.key,late.p);
  if(e.what!=='in')return null;
  if(e.extra)return null;
  const over=Object.keys(e.sizes).find(k=>(s.in[k]||0)+e.sizes[k]>(s.come.sizes[k]||0));
  if(!s.come.n)return no('stc.ask_none',{n},'ask');
  return s.rec+n>s.come.n?no('stc.ask_more',{a:s.rec+n,b:s.come.n},'ask'):over?no('stc.ask_size',{size:over,a:(s.in[over]||0)+e.sizes[over],b:s.come.sizes[over]||0},'ask'):null;
}
/* Is the day of entry e possible? {key,p} or null. Judged by the day it was written (at), so waiting for the internet spoils nothing. */
function _stcDayWhy(po,e){
  const back=porDaysBetween(e.day,porDay(e.at)),l=stcStands(po).filter(x=>x.lot===e.lot),no=(key,day)=>({key,p:{day:_porDayShort(day)}});
  if(back<0)return{key:'stc.day_future',p:{}};
  if(back>STC_BACK)return{key:'stc.day_old',p:{n:STC_BACK}};
  const from=e.what==='in'?stcCutDay(po):_stcDaysOf(l,e.what==='made'?'in':'made')[0];
  return from&&e.day<from?no('stc.day_before_'+e.what,from):null;
}
// The day of the cut: the one written for it, or the day it was entered when that is earlier.
const stcCutDay=po=>[po.cutDate,porDay(po.cutAt||po.cutEntry&&po.cutEntry.committedAt||null)].filter(d=>/^\d{4}-\d\d-\d\d$/.test(d||'')).sort()[0]||'';
/* An entry in words for the log: {key, p}. sz: the pieces by size, "S 10, M 20". */
function stcSay(e){
  const sz=m=>Object.keys(m||{}).map(z=>z+' '+m[z]).join(', ');
  if(e.what==='in')return{key:e.extra?'stc.log_extra':'stc.log_in',p:{n:stcSum(e.sizes),sz:sz(e.sizes)}};
  if(e.what==='made'||e.what==='out')return{key:'stc.log_'+e.what+(!stcSum(e.bad)?'':stcSum(e.sizes)?'_both':'_bad'),p:{n:stcSum(e.sizes),sz:sz(e.sizes),b:stcSum(e.bad),bz:sz(e.bad)}};
  if(e.what==='go')return{key:'stc.log_go',p:{}};
  return{key:e.what==='stop'?'stc.log_stop':'stc.log_undo',p:{why:stcWhyText(e.why)}};
}
const stcWhyText=w=>STC_WHY.includes(w)?phI18nD('stc.why_'+w):String(w||'');

/* For QC at receiving, in English like the page it is on: what stitching sent, or ''. It never blocks anything. */
function stcSentWords(po){
  const l=stcStands(po).filter(e=>e.what==='out'),one=lot=>{const o=l.filter(e=>e.lot===lot),b=o.reduce((a,e)=>a+stcSum(e.bad),0),n=o.reduce((a,e)=>a+stcSum(e.sizes),0)+b;return n?n+(n===1?' piece':' pieces')+(b?', '+b+' of them damaged':''):'';};
  const sew=one('sew'),labels=one('labels');
  return[sew&&'sent '+sew,labels&&'after the labels '+labels].filter(Boolean).join('; ');
}

/* ── the lists ── */
/* The days of a choice, both counted, in Pakistan time: [from, to], or null for all. r: {p:'today'|'week' (7 days)|'wk' (this week from Monday)|'month'|'all'|'dates', from, to} */
function stcSpan(r,now){
  const d=porDay(now);
  return r.p==='all'?null:r.p==='wk'?[ppieceWeekStart(d),ppieceWeekEnd(d)]:r.p==='week'?[porDay(now-6*864e5),d]:r.p==='month'?[d.slice(0,8)+'01',d]:r.p==='dates'?[r.from||d,r.to||d]:[d,d];
}
const _stcIn=(day,span)=>!span||day>=span[0]&&day<=span[1];
/* The rows of To sew or Labels: {here, coming, hidden}. Urgent on top always, then started, high, the rest, each with the oldest first. o: {q, passes, mark(id) -> the marks of a PO, units: {PO number: its urgent units still to hand over} (urgMarks, js/urgent-core.js), span}
   With a span only those whose start date is in it; hidden: how many have no start date yet. */
function stcRows(pos,lot,o){
  const out={here:[],coming:[]},rank=r=>r.urgent||r.units?0:r.s.started?1:r.high?2:3;let hidden=0;
  (pos||[]).forEach(po=>{
    if(!po||po.flow!==2||lot==='labels'&&!stcHasDye(po)||!_stcFits(po,o.q))return;
    const s=stcState(po,lot,o.passes);if(!out[s.list])return;
    if(o.span&&!s.start){hidden++;return;}
    if(!_stcIn(s.start,o.span))return;
    out[s.list].push(Object.assign({po,s,units:o.units&&o.units[po.id]||null},stcMarks(po,o.mark(po.id))));
  });
  Object.values(out).forEach(l=>l.sort((a,b)=>rank(a)-rank(b)||(a.s.sinceMs||0)-(b.s.sinceMs||0)||(porMs(a.po.ts)||0)-(porMs(b.po.ts)||0)));
  return Object.assign(out,{hidden});
}
// Urgent, high, on hold: what is on the PO, or what a manager said later. m: its marks
const stcMarks=(po,m)=>({urgent:po.priority==='urgent'||!!m&&m.priority==='urgent',high:po.priority==='high'||!!m&&m.priority==='high',hold:m&&m.hold||null});
/* At QC: the lots handed over in full, [{po, s}], by the day of the last batch, the newest first. A PO that was closed since stays. o: {q, passes, span} */
function stcAtQc(pos,o){
  const l=[];
  (pos||[]).forEach(po=>{
    if(!po||po.flow!==2||!po.stitch||!_stcFits(po,o.q))return;
    stcLots(po).forEach(lot=>{const s=stcState(po,lot,o.passes);if(s.last&&(s.list==='done'||porStageOf(po)==='completed')&&_stcIn(s.last,o.span))l.push({po,s});});
  });
  return l.sort((a,b)=>b.s.last.localeCompare(a.s.last)||b.po.id.localeCompare(a.po.id,'en',{numeric:true}));
}
function _stcFits(po,q){const t=[po.id,po.code,po.name,po.colour].join(' ').toLowerCase();return String(q||'').toLowerCase().split(/\s+/).every(w=>t.includes(w));}
/* The pieces QC marked for repair (rafu, alteration) that did not come back: [{po, kind, sizes, n, ms}], the oldest first. QC writes both ends; washing is cleaned at QC itself. */
function stcRepairs(pos,q){
  const out=[];
  (pos||[]).forEach(po=>{
    if(!po||po.flow!==2||porStageOf(po)==='cancelled'||!Array.isArray(po.qcDispositions)||!_stcFits(po,q))return;
    ['rafu','alteration'].forEach(kind=>{
      const r={po,kind,sizes:{},n:0,ms:null};
      qcsRepairs(po).filter(g=>g.kind===kind&&g.open>g.mended).forEach(g=>{          // js/qc-steps.js: what is open, less what was repaired before the garment dye and went with the lot
        const n=g.open-g.mended;r.sizes[g.size]=(r.sizes[g.size]||0)+n;r.n+=n;if(g.at&&(!r.ms||g.at<r.ms))r.ms=g.at;
      });
      if(r.n)out.push(r);
    });
  });
  return out.sort((a,b)=>(a.ms||0)-(b.ms||0));
}
/* What was written for the days of span: {days:[{day,lot,in,made,bad,out}], pos:[{po,lot,in,made,bad,out}], sum:{sew:{in,made,bad,out}, labels}}. The newest day first. out holds the damaged ones of the batch too. */
function stcOutput(pos,span,q){
  const days={},per={},sum={};
  (pos||[]).forEach(po=>{
    if(!po||!po.stitch||!_stcFits(po,q))return;
    stcStands(po).filter(e=>['in','made','out'].includes(e.what)&&_stcIn(e.day,span)).forEach(e=>{
      const n=stcSum(e.sizes),b=stcSum(e.bad),add=(o,k,x)=>{const r=o[k]=o[k]||Object.assign({in:0,made:0,bad:0,out:0},x);r[e.what]+=e.what==='out'?n+b:n;if(e.what==='made')r.bad+=b;};
      add(days,e.day+e.lot,{day:e.day,lot:e.lot});add(per,po.id+e.lot,{po,lot:e.lot});add(sum,e.lot,{lot:e.lot});
    });
  });
  return{days:Object.values(days).sort((a,b)=>b.day.localeCompare(a.day)||b.lot.localeCompare(a.lot)),pos:Object.values(per).sort((a,b)=>b.made+b.bad-a.made-a.bad||b.in-a.in),sum};
}
if(typeof module!=='undefined'&&module.exports)module.exports={stcStands};
