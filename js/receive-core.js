/* receive-core.js: the counting of Receive stock (js/receive-stock.js), without a screen. Prefix whr. Pure: nothing here reads the clock, the page or the database.
   A draft is what is counted and not saved yet: {v,id,lines:[{a,name,z,s,t,at}],hist,gone,n,who,note}. gone = what was taken off, for Undo. s = pieces scanned, t = pieces typed, at = its last touch.
   The id is made with the draft and is the receipt's own id, so sending the same draft twice can never make two receipts. */
const WHR_COUNTERS=['Umair','Fawad'];   // who may be named as the counter: the same two as firestore.rules whrOk
const WHR_MAX_LINES=200,WHR_MAX_QTY=9999,WHR_NOTE_MAX=299;
const WHR_ASK_OVER=100;     // more typed pieces than this for one size are asked about once
const WHR_DOUBLE_MS=300;    // the same code again within this is one pull of the trigger, not a second piece
const WHR_GONE_MAX=20;      // how many removals can be undone
const WHR_HIST_MAX=500;     // how far back "Undo last scan" goes
function whrNew(id){return{v:1,id,lines:[],hist:[],gone:[],n:0,who:'',note:''};}
/** A draft read back from the device. Anything that is not a whole draft gives null, never a half one. */
function whrRestore(raw){
  let d=null;try{d=JSON.parse(raw);}catch(e){return null;}
  const whole=n=>Number.isInteger(n)&&n>=0&&n<=WHR_MAX_QTY;
  if(!d||d.v!==1||typeof d.id!=='string'||!d.id||!Array.isArray(d.lines)||!Array.isArray(d.hist)||d.gone&&!Array.isArray(d.gone))return null;
  if(!d.lines.every(l=>l&&typeof l.a==='string'&&typeof l.z==='string'&&whole(l.s)&&whole(l.t)&&l.s+l.t>0))return null;
  return Object.assign(whrNew(d.id),d);
}
const whrLine=(d,a,z)=>d.lines.find(l=>l.a===a&&l.z===z)||null;
const whrQty=l=>l.s+l.t;
const whrTotal=d=>d.lines.reduce((n,l)=>n+l.s+l.t,0);
const whrTyped=d=>d.lines.reduce((n,l)=>n+l.t,0);
const whrFits=(a,z)=>/^[^|\n]{1,60}$/.test(a)&&/^[^|\n]{1,20}$/.test(z);   // as the rules want it
/** What a barcode means. bars is the Product Library's own table: code in capitals -> [{it,z}]. Same article and size twice is one answer. */
function whrFind(bars,raw){
  const code=String(raw==null?'':raw).trim().toUpperCase(),seen={};
  const hits=(bars&&Object.prototype.hasOwnProperty.call(bars,code)?bars[code]:[]).map(h=>({a:h.it.code,name:h.it.name,z:String(h.z)}))
    .filter(h=>{const k=h.a+'|'+h.z;if(!h.a||!whrFits(h.a,h.z)||seen[k])return false;return seen[k]=true;});
  return{code,hits};
}
function whrIsDouble(prev,code,at){return!!prev&&prev.code===code&&at-prev.at<WHR_DOUBLE_MS;}
/** The line of an article and size, made when it is not there. null when the receipt is full. */
function whrTouch(d,a,z,name){
  let l=whrLine(d,a,z);
  if(!l){if(d.lines.length>=WHR_MAX_LINES)return null;l={a,name:name||a,z,s:0,t:0,at:0};d.lines.push(l);}
  l.at=++d.n;return l;
}
/** One scanned piece. The line, or null when the receipt or this size is full. */
function whrScan(d,a,z,name){
  const l=whrTouch(d,a,z,name);if(!l||l.s>=WHR_MAX_QTY)return null;
  l.s++;d.hist.push([a,z]);if(d.hist.length>WHR_HIST_MAX)d.hist.shift();
  return l;
}
/** Takes back the newest scan that is still counted. The line it came from (maybe empty now), or null. */
function whrUndo(d){
  while(d.hist.length){
    const h=d.hist.pop(),l=whrLine(d,h[0],h[1]);
    if(l&&l.s){l.s--;_whrSweep(d);return l;}
  }
  return null;
}
function _whrSweep(d){d.lines=d.lines.filter(l=>l.s+l.t>0);}
/** How many typed pieces a line has when its total becomes n. Pieces already scanned stay scanned. */
const whrTypedFor=(l,n)=>Math.max(0,n-(l?l.s:0));
const whrMustAsk=(before,after)=>after>WHR_ASK_OVER&&after>before;
/** A whole number of pieces from a box, or null for anything else (empty, minus, a fraction, words). */
function whrNum(v){const s=String(v==null?'':v).trim();return/^\d{1,4}$/.test(s)?Number(s):null;}
/** The total of one size. Typed pieces go up first and come off first. */
function whrSetTotal(d,a,z,n,name){
  let l=whrLine(d,a,z);if(!l&&!n)return null;
  l=l||whrTouch(d,a,z,name);if(!l)return null;
  if(n>=l.s)l.t=n-l.s;else{l.t=0;l.s=n;}
  _whrSweep(d);return l;
}
/** Brings the total of a size down to n (0 = the whole size out). What went is kept in d.gone, newest last, so whrBack can undo each one. same: add it to the one before (one minus after another). */
function whrTake(d,a,z,n,same){
  const l=whrLine(d,a,z);if(!l||n>=l.s+l.t)return null;
  const s0=l.s,t0=l.t,top=d.gone[d.gone.length-1];whrSetTotal(d,a,z,n);
  const g={a,name:l.name,z,s:s0-l.s,t:t0-l.t};
  for(let k=g.s,i=d.hist.length-1;k>0&&i>=0;i--)if(d.hist[i][0]===a&&d.hist[i][1]===z){d.hist.splice(i,1);k--;}   // Undo last scan must not take these twice
  if(same&&top&&top.a===a&&top.z===z){top.s+=g.s;top.t+=g.t;return top;}
  d.gone.push(g);if(d.gone.length>WHR_GONE_MAX)d.gone.shift();
  return g;
}
/** Undo of the newest removal: its pieces come back on top of what was counted since. null: nothing to undo, or no room for it (it stays). */
function whrBack(d){
  const g=d.gone[d.gone.length-1];if(!g)return null;
  const l=whrTouch(d,g.a,g.z,g.name);if(!l)return null;
  l.s=Math.min(WHR_MAX_QTY,l.s+g.s);l.t=Math.min(WHR_MAX_QTY,l.t+g.t);
  for(let i=0;i<g.s;i++)d.hist.unshift([g.a,g.z]);
  if(d.hist.length>WHR_HIST_MAX)d.hist=d.hist.slice(-WHR_HIST_MAX);
  d.gone.pop();return l;
}
/** Articles for the page, last touched first, each with its sizes the same way round. */
function whrGroups(d){
  const by=new Map();
  [...d.lines].sort((x,y)=>y.at-x.at).forEach(l=>{if(!by.has(l.a))by.set(l.a,{a:l.a,name:l.name,n:0,lines:[]});const g=by.get(l.a);g.lines.push(l);g.n+=l.s+l.t;});
  return[...by.values()];
}
/** Why this draft cannot be saved, or ''. */
function whrProblem(d){
  if(!whrTotal(d))return'empty';
  if(d.lines.length>WHR_MAX_LINES||d.lines.some(l=>l.s>WHR_MAX_QTY||l.t>WHR_MAX_QTY||!whrFits(l.a,l.z)))return'lines';
  return WHR_COUNTERS.includes(d.who)?'':'who';
}
const whrTexts=lines=>[...lines].sort((x,y)=>x.a<y.a?-1:x.a>y.a?1:x.z<y.z?-1:1).map(l=>[l.a,l.z,l.s,l.t].join('|'));
/** A saved line text back to numbers. Bad texts are left out. */
function whrParse(texts){
  return(Array.isArray(texts)?texts:[]).map(x=>{const m=/^([^|\n]{1,60})\|([^|\n]{1,20})\|(\d{1,4})\|(\d{1,4})$/.exec(String(x));return m?{a:m[1],z:m[2],s:+m[3],t:+m[4]}:null;}).filter(Boolean);
}
function whrDoc(d,by){
  return{uid:by.uid,byName:String(by.name||'').slice(0,60),countedBy:d.who,lines:whrTexts(d.lines),total:whrTotal(d),note:String(d.note||'').trim().slice(0,WHR_NOTE_MAX),edits:[]};
}
/** An owner's correction: the new values and one more entry with the old ones. */
function whrEdit(was,d,by){
  const now=whrDoc(d,by);
  return{lines:now.lines,total:now.total,note:now.note,countedBy:now.countedBy,
    edits:(was.edits||[]).concat([{uid:by.uid,byName:now.byName,at:by.at,reason:String(by.reason).trim().slice(0,WHR_NOTE_MAX),lines:was.lines,total:was.total,note:was.note,countedBy:was.countedBy}])};
}
/** The receipt is there already: an earlier try did arrive. What was counted after it is still to be saved. less: it now has fewer of something, which only an owner can correct. */
function whrAfterEarlier(d,texts){
  const saved=whrParse(texts),rest=[];let less=saved.some(x=>!whrLine(d,x.a,x.z));
  d.lines.forEach(l=>{
    const w=saved.find(x=>x.a===l.a&&x.z===l.z)||{s:0,t:0},more=l.s+l.t-w.s-w.t;
    if(more<0)less=true;
    if(more>0){const s=Math.min(more,Math.max(0,l.s-w.s));rest.push(Object.assign({},l,{s,t:more-s}));}
  });
  return{rest,less};
}

/* ── booked by Packing against received (js/receive-compare.js) ── */
const _whrKeyA=a=>String(a==null?'':a).replace(/\s+/g,'').toUpperCase(),_whrKeyZ=z=>{const s=String(z==null?'':z).trim().toUpperCase();return s==='XXL'?'2XL':s;};   // the PO and the barcode table spell these two ways
/** Open bookings, one per article and size. moves: the transfer documents. pos: the POs, for a transfer that is only written there. */
function whrBooked(moves,pos){
  const out=[],have=new Set(),add=(a,items,po,ts)=>(Array.isArray(items)?items:[]).forEach(e=>{const q=Number(e&&e.qty);if(_whrKeyA(a)&&q>0)out.push({a:_whrKeyA(a),z:_whrKeyZ(e.size),q,po:String(po||''),at:Date.parse(ts||e.ts)||0});});
  moves.forEach(m=>{have.add(m.id);if(m.status==='booked')add(m.productCode,m.items,m.poId,m.ts);});
  pos.forEach(p=>add(p.code,(Array.isArray(p.stockTransfers)?p.stockTransfers:[]).filter(e=>e&&!have.has(e.transferId)),p.id));
  return out;
}
/** One row per article and size that was booked or received. exp null = no booking, so nothing to compare with. po = the oldest open booking: a guess, never saved.
    k: short, over, none (not booked), same. Differences first, the largest first. */
function whrCompare(booked,receipts){
  const by=new Map(),row=(a,z)=>{const k=a+'|'+z;if(!by.has(k))by.set(k,{a,z,exp:null,got:0,po:'',at:Infinity});return by.get(k);};
  booked.forEach(b=>{const r=row(b.a,b.z);r.exp=(r.exp||0)+b.q;if(b.at<r.at){r.at=b.at;r.po=b.po;}});
  receipts.forEach(x=>whrParse(x.lines).forEach(l=>{row(_whrKeyA(l.a),_whrKeyZ(l.z)).got+=l.s+l.t;}));
  const rank={short:0,over:1,none:2,same:3},text=(x,y)=>x<y?-1:x>y?1:0;
  return[...by.values()].map(r=>{const d=r.exp===null?0:r.got-r.exp;return{a:r.a,z:r.z,exp:r.exp,got:r.got,d,k:r.exp===null?'none':d<0?'short':d>0?'over':'same',po:r.po};})
    .sort((x,y)=>rank[x.k]-rank[y.k]||Math.abs(y.d)-Math.abs(x.d)||text(x.a,y.a)||text(x.z,y.z));
}
if(typeof module!=='undefined'&&module.exports)module.exports={whrBooked,whrCompare,WHR_COUNTERS,WHR_MAX_LINES,WHR_MAX_QTY,WHR_ASK_OVER,WHR_DOUBLE_MS,whrNew,whrRestore,whrLine,whrQty,whrTotal,whrTyped,whrFind,whrIsDouble,whrTouch,whrScan,whrUndo,whrTypedFor,whrMustAsk,whrNum,whrSetTotal,whrTake,whrBack,whrGroups,whrProblem,whrTexts,whrParse,whrDoc,whrEdit,whrAfterEarlier};
