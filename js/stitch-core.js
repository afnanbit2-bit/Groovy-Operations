/* js/stitch-core.js: the counting rules of Stitching (Production Ops). Prefix: stc. Pure: no DOM, no Firestore. Loaded after js/vendor-pass.js and js/por-core.js, whose
   rules it uses (which outside job a PO has and what came back from it; what QC counted; the words of a person). The saves are in js/stitch-save.js, the screen in js/ph-mod-stitching.js.
   `pos/{id}.stitch` is a list that only grows: {id, what:'in'|'out'|'stop'|'go'|'undo', lot:'sew'|'labels', sizes:{S:n}, bad:{S:n}, why, extra, undo:<id>, day, at, by, byName}. No total is ever stored.
   Two lots: 'sew' is the sewing itself; 'labels' is the same PO again after the garment dye. docs/claude/po-flow.md, "Stitching". */
const STC_MAX=400;                                                                   // entries on one PO
const STC_WHY=Object.freeze(['trims','machine','power','bundles']);                  // the ready reasons of a stop; anything else is typed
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
/* The numbers of one lot: {come, in, out, bad (by size), rec, fin, dam, sewing, short, over, stop, started, sinceMs, list}. short is said once something was received.
   list: 'here' (work now), 'coming' (nothing is here yet), 'done', or '' (not a PO of this list). */
function stcState(po,lot,passes){
  const l=stcStands(po).filter(e=>e.lot===lot),by=(what,k)=>{const o={};l.filter(e=>e.what===what).forEach(e=>Object.entries(e[k]||{}).forEach(([z,n])=>{o[z]=(o[z]||0)+(Number(n)||0);}));return o;};
  const s={lot,come:stcCome(po,lot,passes),in:by('in','sizes'),out:by('out','sizes'),bad:by('out','bad')},first=l.find(e=>e.what==='in'),last=l.filter(e=>e.what==='stop'||e.what==='go').pop();
  Object.assign(s,{rec:stcSum(s.in),fin:stcSum(s.out),dam:stcSum(s.bad),started:!!first,stop:last&&last.what==='stop'?last:null,sinceMs:first?porMs(first.day):s.come.ms});
  Object.assign(s,{sewing:s.rec-s.fin-s.dam,short:s.started?Math.max(0,s.come.n-s.rec):0,over:l.some(e=>e.extra)?Math.max(0,s.rec-s.come.n):0});
  s.list=_stcList(po,s);
  return s;
}
function _stcList(po,s){
  if(stcWhyNot(po))return'';
  const Q=porQc(po),word=porWords(po).pop();
  if(!s.started){                                                                     // nothing written here, and the PO is past it already
    if(s.lot==='sew'&&(Q.counts.length||word&&['dye','qc','done'].includes(word.to)))return'';
    if(s.lot==='labels'&&(Q.sent>0||word&&['qc','done'].includes(word.to)&&word.at>=(s.come.ms||0)&&s.come.n))return'';
  }
  if(s.started&&!s.sewing&&!s.short&&!s.come.wait.length)return'done';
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
  return[...new Set([_vgpCut(po),s.come.sizes,s.in,s.out,s.bad].flatMap(Object.keys))].sort((a,b)=>at(a)-at(b)||a.localeCompare(b,'en',{numeric:true}));
}
// What the boxes of "Received" are filled with: what can still come, or {} when the sizes are not known.
function stcFill(s){const o={};if(s.come.sure)Object.entries(s.come.sizes).forEach(([z,n])=>{if(n>(s.in[z]||0))o[z]=n-(s.in[z]||0);});return o;}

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
    const x=stcStands(po).find(y=>y.id===e.undo&&(y.what==='in'||y.what==='out'));if(!x)return no('stc.no_undo');
    if(!e.why)return no('stc.no_why');
    const s=stcState(po,x.lot,passes),got=Math.max(0,porQc(po).rec),now=s.fin+s.dam,left=now-stcSum(x.sizes)-stcSum(x.bad);
    if(x.what==='in'){const z=Object.keys(x.sizes||{}).find(k=>(s.in[k]||0)-x.sizes[k]<(s.out[k]||0)+(s.bad[k]||0));return z?no('stc.no_undo_in',{size:z}):null;}
    if(typeof qcsEntries==='function'&&(qcsBatches(po).some(b=>b.id===x.id&&b.counted)||qcsEntries(po,'after').some(k=>(k.stitchIds||[]).includes(x.id))))return no('stc.no_undo_out',{n:stcSum(x.sizes)+stcSum(x.bad)});   // QC counted this very batch
    return x.lot==='sew'&&now>=got&&left<got?no('stc.no_undo_out',{n:got}):null;
  }
  if(!stcLots(po).includes(e.lot))return no('stc.no_labels',{po:po.id});
  if(e.what==='go')return null;
  if(e.what==='stop')return e.why?null:no('stc.no_why');
  const s=stcState(po,e.lot,passes),n=stcSum(e.sizes),b=stcSum(e.bad);
  if(!(n+b))return no('stc.no_pieces');
  if(e.what==='out'){
    const z=stcSizes(po,s).concat(Object.keys(e.sizes)).find(k=>(s.out[k]||0)+(s.bad[k]||0)+(e.sizes[k]||0)+(e.bad&&e.bad[k]||0)>(s.in[k]||0));
    return z?no('stc.no_more',{size:z,n:(s.in[z]||0)-(s.out[z]||0)-(s.bad[z]||0)}):null;
  }
  if(e.extra)return null;
  const over=Object.keys(e.sizes).find(k=>(s.in[k]||0)+e.sizes[k]>(s.come.sizes[k]||0));
  if(!s.come.n)return no('stc.ask_none',{n},'ask');
  return s.rec+n>s.come.n?no('stc.ask_more',{a:s.rec+n,b:s.come.n},'ask'):over?no('stc.ask_size',{size:over,a:(s.in[over]||0)+e.sizes[over],b:s.come.sizes[over]||0},'ask'):null;
}
/* An entry in words for the log: {key, p}. sz: the pieces by size, "S 10, M 20". */
function stcSay(e){
  const sz=m=>Object.keys(m||{}).map(z=>z+' '+m[z]).join(', ');
  if(e.what==='in')return{key:e.extra?'stc.log_extra':'stc.log_in',p:{n:stcSum(e.sizes),sz:sz(e.sizes)}};
  if(e.what==='out')return{key:!stcSum(e.bad)?'stc.log_out':stcSum(e.sizes)?'stc.log_out_bad':'stc.log_bad',p:{n:stcSum(e.sizes),sz:sz(e.sizes),b:stcSum(e.bad),bz:sz(e.bad)}};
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
/* The rows of To sew or Labels: {here, coming}. Urgent on top always, then started, high, the rest, each with the oldest first. o: {q, passes, mark(id) -> the marks of a PO} */
function stcRows(pos,lot,o){
  const out={here:[],coming:[]},rank=r=>r.urgent?0:r.s.started?1:r.high?2:3;
  (pos||[]).forEach(po=>{
    if(!po||po.flow!==2||lot==='labels'&&!stcHasDye(po)||!_stcFits(po,o.q))return;
    const s=stcState(po,lot,o.passes);if(!out[s.list])return;
    const m=o.mark(po.id)||{};
    out[s.list].push({po,s,urgent:po.priority==='urgent'||m.priority==='urgent',high:po.priority==='high'||m.priority==='high',hold:m.hold||null});
  });
  Object.values(out).forEach(l=>l.sort((a,b)=>rank(a)-rank(b)||(a.s.sinceMs||0)-(b.s.sinceMs||0)||(porMs(a.po.ts)||0)-(porMs(b.po.ts)||0)));
  return out;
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
/* Pieces received, finished and damaged between two days (both count): {days:[{day,lot,in,out,bad}], pos:[{po,lot,in,out,bad}], sum:{sew:{in,out,bad}, labels}}. The newest day first. */
function stcOutput(pos,from,to,q){
  const days={},per={},sum={};
  (pos||[]).forEach(po=>{
    if(!po||!po.stitch||!_stcFits(po,q))return;
    stcStands(po).filter(e=>(e.what==='in'||e.what==='out')&&e.day>=from&&e.day<=to).forEach(e=>{
      const n=stcSum(e.sizes),b=stcSum(e.bad),add=(o,k,x)=>{const r=o[k]=o[k]||Object.assign({in:0,out:0,bad:0},x);if(e.what==='in')r.in+=n;else{r.out+=n;r.bad+=b;}};
      add(days,e.day+e.lot,{day:e.day,lot:e.lot});add(per,po.id+e.lot,{po,lot:e.lot});add(sum,e.lot,{lot:e.lot});
    });
  });
  return{days:Object.values(days).sort((a,b)=>b.day.localeCompare(a.day)||b.lot.localeCompare(a.lot)),pos:Object.values(per).sort((a,b)=>b.out+b.bad-a.out-a.bad||b.in-a.in),sum};
}
if(typeof module!=='undefined'&&module.exports)module.exports={stcStands};
