/* js/urgent-core.js: Urgent units, the rules. Prefix: urg. Pure: no screen, no Firestore, no list of this page. Needs js/por-core.js only (porDay, porStageOf). Saves and reads: js/urgent-save.js.
   Urgent units: pieces of an article somebody needs quickly from stitching. Used by Stitching (js/ph-mod-urgent.js), and made to be used the same way by the QC Department and the warehouse page.

   A LINE, one document of `urgent_units` (its id is the document's id):
     {id, code:'GST073', name, units:40, sizes:{S:10,M:30} (left out: any size; else they add up to units), poId:'PO-421' (left out: any PO of the article), due:'YYYY-MM-DD' (left out: no day),
      note:'', at:ms, by:'login', byName, open:true}
   and when it is over: open:false with done:{at,by,byName} (the units arrived) or back:{at,by,byName,why} (taken back). A line is never deleted and its units never change.

   HOW TO USE IT
     urgOpen(lines)             the open lines in the order to show them: the earliest due first, then the oldest.
     urgPlan(lines, pos, o)     how far each open line is -> [{line, pos, n, by, left, enough}] in that order. Give it ALL open lines at once: two lines of one article share the pieces in that
                                order too, and no piece is counted twice. A line leaves the sizes and the POs that another line names for that one, as long as there are others.
                                Lines that arrived keep what they got: js/urgent-save.js reads them along, you do nothing for it (or put them in `lines`). They are not in the answer.
                                pos: the PO documents you have (new-style ones). null: you have none; then n is {} and left is null, which means "not known", never 0.
         .pos                   the POs that can fill the line: the one on the line, else every open one of its code that has one of its sizes; and a closed one that gave pieces to it.
         .n                     {made, out, ...}: good pieces stitched and handed over to QC AFTER the line was written. Damaged ones do not count. .by.out: the same by size ({'*':n} without sizes).
         .left, .enough         units still to hand over to QC, and whether enough were. Enough does not close a line: a person says "Arrived".
         o.counts               your own counts: {qc: po => [{size:'S', n:5, at:ms}], ...}, one function for each. They come back in .n and .by under the same name, shared out by the same rules.
                                at: the moment it was written. Leave out what was taken back.
         o.lot                  'sew' or 'labels': only that round of stitching counts. Left out: for a garment dye PO the further one of the two, never their sum.
     urgByPo(plan)              {PO number: units still to hand over}, for a mark on a PO in any list.
     urgMarks(plan)             the same for the words of that mark: {PO number: [{n, of}]}, of: how many POs these n units can come from together. 40 units of any of 3 POs are 40, not 120.
     urgFind(articles, q)       the articles that fit what is typed, for picking. urgMake(draft, who, now) checks a typed form (js/urgent-save.js calls it). */
const URG_ROWS=30;                                                                   // articles in one save
const urgSum=m=>Object.values(m||{}).reduce((a,v)=>a+(Number(v)||0),0);
const _urgCode=c=>String(c||'').trim().toUpperCase();
const _urgOld=(a,b)=>a.at-b.at||(a.id<b.id?-1:1);
const urgOpen=lines=>(lines||[]).filter(l=>l&&l.open).sort((a,b)=>String(a.due||9).localeCompare(String(b.due||9))||_urgOld(a,b));

/* ── which PO, and how many pieces ── */
const _urgIsOpen=po=>!['cancelled','completed'].includes(porStageOf(po));
function _urgFits(l,po){
  if(l.poId)return po.id===l.poId;
  const has=Object.entries(po.cutQty||po.sizes||{}).filter(x=>Number(x[1])>0).map(x=>x[0]);
  return !l.sizes||!has.length||has.some(z=>l.sizes[z]);
}
// What stitching wrote of one kind, without what was taken back: [{size, n, at, lot}]
const _urgStitch=what=>po=>{
  const l=(Array.isArray(po.stitch)?po.stitch:[]).filter(Boolean),gone=new Set(l.map(e=>e.undo).filter(Boolean));
  return l.filter(e=>e.what===what&&!gone.has(e.id)).flatMap(e=>Object.keys(e.sizes||{}).map(size=>({size,n:Number(e.sizes[size])||0,at:Number(e.at)||0,lot:e.lot})));
};
let _urgCame=[];                                                                     // the lines that arrived since the oldest open one was written (js/urgent-save.js fills it)
/* Takes up to `need` pieces out of a list of entries, for line l: written after it, and before it arrived. size '*': any. ok(size): may this one be taken now? */
function _urgTake(list,l,size,need,ok){
  let got=0;
  list.forEach(e=>{if(e.at>l.at&&!(l.done&&e.at>l.done.at)&&(size==='*'||e.size===size)&&ok(e.size)){const k=Math.min(e.n,need-got);e.n-=k;got+=k;}});
  return got;
}
// Does line l ask for this size or this PO by name?
const _urgNames=(l,po,size)=>!!(l.poId||l.sizes)&&(!l.poId||l.poId===po.id)&&(!l.sizes||!!l.sizes[size]);
function urgPlan(lines,pos,o){
  const open=urgOpen(lines),lot=o&&o.lot,kinds=Object.assign({made:_urgStitch('made'),out:_urgStitch('out')},o&&o.counts),all={},rows=new Map(open.map(l=>[l,{line:l,pos:[],n:{},by:{},left:null,enough:false}]));
  if(!pos)return[...rows.values()];
  pos.forEach(po=>{const c=po&&_urgCode(po.code);if(c&&porStageOf(po)!=='cancelled')(all[c]=all[c]||[]).push(po);});
  const came=[...new Map((lines||[]).concat(_urgCame).filter(l=>l&&!l.open&&l.done).map(l=>[l.id,l])).values()].sort((a,b)=>a.done.at-b.done.at),order=came.concat(open);
  const can=new Map(order.map(l=>[l,(all[_urgCode(l.code)]||[]).filter(po=>_urgFits(l,po))])),gave=new Set();
  Object.keys(kinds).forEach(k=>{
    const left=new Map();                                                            // what of each PO is still free, for each round
    const free=po=>{if(!left.has(po)){const r={};kinds[k](po).forEach(e=>{if(!lot||!e.lot||e.lot===lot)(r[e.lot||'']=r[e.lot||'']||[]).push(Object.assign({},e));});left.set(po,Object.values(r));}return left.get(po);};
    order.forEach((l,i)=>{
      const by={},later=order.slice(i+1).filter(x=>_urgCode(x.code)===_urgCode(l.code)),named=(po,size)=>later.some(x=>_urgNames(x,po,size));if(rows.has(l))rows.get(l).by[k]=by;
      Object.entries(l.sizes||{'*':l.units}).forEach(([z,want])=>{
        by[z]=0;
        // the same pieces come twice at a garment dye PO (sewing, then labels): the line takes them out of both rounds and counts the further one
        [false,true].forEach(any=>can.get(l).forEach(po=>{const got=Math.max(0,...free(po).map(list=>_urgTake(list,l,z,want-by[z],size=>any||!named(po,size))));by[z]+=got;if(got)gave.add(l.id+'|'+po.id);}));
      });
    });
  });
  rows.forEach((r,l)=>{
    Object.keys(r.by.out).forEach(z=>{r.by.made[z]=Math.max(r.by.made[z],r.by.out[z]);});   // stitched before the line and handed over after it: it is stitched
    Object.keys(r.by).forEach(k=>{r.n[k]=urgSum(r.by[k]);});
    r.left=Math.max(0,l.units-r.n.out);r.enough=!r.left;
    r.pos=can.get(l).filter(po=>_urgIsOpen(po)||gave.has(l.id+'|'+po.id));
  });
  return[...rows.values()];
}
function urgByPo(plan){const o={};plan.forEach(r=>{if(r.left)r.pos.filter(_urgIsOpen).forEach(po=>{o[po.id]=(o[po.id]||0)+r.left;});});return o;}
function urgMarks(plan){
  const o={};
  plan.filter(r=>r.left).forEach(r=>{const ids=r.pos.filter(_urgIsOpen).map(po=>po.id);ids.forEach(id=>{const l=o[id]=o[id]||[],x=l.find(y=>y.key===ids.join());if(x)x.n+=r.left;else l.push({n:r.left,of:ids.length,key:ids.join()});});});
  Object.values(o).flat().forEach(x=>{delete x.key;});return o;
}

/* ── picking and typing ── */
/* articles: the records of the Product Library ({id or code, name, colour, sizes, active}). Every typed word has to fit; a code that is typed in full comes first. Retired ones are left out. */
function urgFind(articles,q,max){
  const w=String(q||'').toLowerCase().split(/\s+/).filter(Boolean),out=[];if(!w.length)return out;
  (articles||[]).forEach(a=>{
    const code=_urgCode(a.code||a.id),t=[code,a.name,a.colour].join(' ').toLowerCase();
    if(code&&a.active!==false&&w.every(x=>t.includes(x)))out.push({code,name:String(a.name||''),colour:String(a.colour||''),sizes:Array.isArray(a.sizes)?a.sizes:[]});
  });
  const at=a=>a.code.toLowerCase()===w[0]?0:a.code.toLowerCase().startsWith(w[0])?1:2;
  return out.sort((a,b)=>at(a)-at(b)||a.code.localeCompare(b.code,'en',{numeric:true})).slice(0,max||8);
}
/* A typed row: {id, code, name, units:'40', sizes:{S:'10'} (only when it is by size), poId}. Its pieces -> {units, sizes}, or null when something is no whole number. */
function urgRead(row){
  const num=v=>{const t=String(v==null?'':v).trim();return/^\d{0,5}$/.test(t)?Number(t):null;};
  if(!row.sizes){const n=num(row.units);return n===null?null:{units:n};}
  const sizes={};for(const[z,v]of Object.entries(row.sizes)){const n=num(v);if(n===null)return null;if(n)sizes[z]=n;}
  return{units:urgSum(sizes),sizes};
}
/* The lines of a form {rows, due, note}: {lines:[{id, data}]}, or {key, p}: what is wrong, a key of js/ph-i18n.js. who: {u, name} */
function urgMake(d,who,now){
  const no=(key,p)=>({key,p:p||{}}),lines=[];
  if(!d.rows.length)return no('urg.no_rows');
  if(d.rows.length>URG_ROWS)return no('urg.no_many',{n:URG_ROWS});
  if(d.due&&!(/^\d{4}-\d\d-\d\d$/.test(d.due)&&d.due>=porDay(now)))return no('urg.no_due');
  for(const r of d.rows){
    const x=urgRead(r);if(!x||!x.units)return no(x?'urg.no_units':'urg.no_number',{code:r.code});
    lines.push({id:r.id,data:Object.assign({code:r.code,name:r.name.slice(0,120),note:String(d.note||'').trim().slice(0,300),at:now,by:who.u,byName:who.name,open:true},x,r.poId?{poId:r.poId}:{},d.due?{due:d.due}:{})});
  }
  return{lines};
}
