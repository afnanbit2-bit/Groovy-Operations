/* QC flow v1: the PRINTED SHEETS of the QC and Packing teams (Jan 2027). Names qcvs / _qcvs / QCVS_. Classic script, loaded after js/qc-v1-ui.js.
   They replace the three Google-Sheets papers the teams used (QC PO Clearance Report, Daily Stitching Receiving Report, Daily Final Packing Report). The app is the record;
   paper only helps the count, and nobody writes the same number twice. Drawn by js/print-engine.js (types 'qc-clear' and 'qc-day', registered there in a few small lists)
   in the style of the other worker sheets: the GROOVY header, grey boxes, Aptos, the footer the engine stamps. Nothing here reads or writes the database: a sheet is made
   from the PO (or the POs) the screen already holds.
   · Clearance sheet (A4 LANDSCAPE, one per PO), two modes from one layout:
       WORKING, the blank one beside the pieces: PO, article, code and only the sizes the PO has are filled in; a line for each bundle ticket (else each size) with Date, Checker,
         Received, Passed, Alteration, Washing, Rafu, Rejection, a Check box and Remarks; then a last page with the totals by size, the cleared block and the total.
       RECORD, the same sheet filled in from the PO's saved data: a line for each day and size. Any time; the clearance record once the PO is closed.
   · Daily report (A4 portrait, one per day and kind), filled by the app for a chosen day, PKT: 'receiving' = what QC received that day (po.packingReceipts), 'packing' = what the
     Packing Team booked in stock transfer notes that day (po.stockTransfers). Read-only, no new collection, no rule.
   HOW THE OLD COLUMNS MAP (from the three papers): Received = packingReceipts by size and day; Passed / Alter / Wash / Rafu = qcDispositions kinds passed / alteration / washing / rafu;
   Rejection = kind bstock (B-stock, straight from sorting); "Cleared pcs from Alter, Wash, Rafu" = resolution rows rework_to_barcode (fixed) and rework_to_bstock (failed) by their `from`;
   Check = Received - (Passed + Alteration + Washing + Rafu + Rejection), so 'OK' = 0, 'n to sort' = counted but not sorted yet, 'n over' = more sorted than counted.
   URDU: jsPDF cannot draw it (docs/claude/print-engine.md, Fonts), so each word is drawn to a picture with the browser's own shaping by _washRasterUrdu (js/pos.js, the same
   path the washing job copy uses) and placed with addImage. No picture (font or canvas missing) = the same sheet in English only. EVERY Urdu word is in QCVS_UR below, each
   flagged unchecked:true; while any drawn word is flagged, the sheet says so in English in its foot. Clear the flag of a word a native reader has checked. */
'use strict';
const QCVS_UR=Object.freeze({
  received:Object.freeze({t:'موصول',unchecked:true}),
  passed:Object.freeze({t:'پاس',unchecked:true}),
  alteration:Object.freeze({t:'آلٹر',unchecked:true}),
  washing:Object.freeze({t:'واشنگ',unchecked:true}),
  rafu:Object.freeze({t:'رفو',unchecked:true}),
  rejection:Object.freeze({t:'ریجیکٹ',unchecked:true}),
  remarks:Object.freeze({t:'ریمارکس',unchecked:true}),
  fixed:Object.freeze({t:'ٹھیک',unchecked:true}),
  failed:Object.freeze({t:'فیل',unchecked:true}),
  total:Object.freeze({t:'کل',unchecked:true}),
  date:Object.freeze({t:'تاریخ',unchecked:true}),
  name:Object.freeze({t:'نام',unchecked:true}),
  size:Object.freeze({t:'سائز',unchecked:true}),
  bundle:Object.freeze({t:'بنڈل',unchecked:true}),
  signature:Object.freeze({t:'دستخط',unchecked:true}),
  article:Object.freeze({t:'آرٹیکل',unchecked:true})
});
const QCVS_URDU_NOTE='Urdu text not yet checked by a native reader';
const QCVS_SIZE_ORDER=Object.freeze(['XS','S','M','L','XL','2XL','3XL']);
const QCVS_DAY_SIZES=Object.freeze(['XS','S','M','L','XL','2XL']);   // the columns of the daily reports, as on the old papers (they said XXL; the app says 2XL)
const QCVS_CLEAR_CAP=Object.freeze({first:12,next:12,last:0});   // lines on a page of the landscape clearance sheet
const QCVS_DAY_CAP=Object.freeze({first:27,next:35,last:0});   // lines on a page of a daily report (the total line counts as one)
const QCVS_MONTHS=Object.freeze(['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']);
const QCVS_KINDS=Object.freeze([{k:'alteration',en:'Alteration'},{k:'washing',en:'Washing'},{k:'rafu',en:'Rafu'}]);   // the three rework kinds (js/production.js QC_BUCKETS)
const QCVS_BUCKET=Object.freeze({passed:'passed',alteration:'alteration',washing:'washing',rafu:'rafu',bstock:'rejection'});   // qcDispositions.kind -> column
const QCVS_DAY_KINDS=Object.freeze({
  receiving:Object.freeze({field:'packingReceipts',title:'DAILY STITCHING RECEIVING REPORT',doc:'QC Daily Receiving Report',sub:'What QC received from stitching on this day',file:'receiving'}),
  packing:Object.freeze({field:'stockTransfers',title:'DAILY FINAL PACKING REPORT',doc:'Packing Daily Report',sub:'What the Packing Team booked in stock transfer notes on this day',file:'packing'})
});

// the footer line: the note when any word that was really drawn is still unchecked, else ''
function qcvsUrduFooter(keys,table){
  const t=table||QCVS_UR,on=(keys||[]).filter(function(k){return Object.prototype.hasOwnProperty.call(t,k);});
  return on.some(function(k){return t[k].unchecked===true;})?QCVS_URDU_NOTE:'';
}
function qcvsBundle(id){const s=String(id===undefined||id===null?'':id).trim();return/^\d/.test(s)?'B-'+s:s;}
function qcvsDate(ms){const d=new Date(typeof ms==='number'?ms:Date.now());return d.getDate()+' '+QCVS_MONTHS[d.getMonth()]+' '+d.getFullYear();}
// the PKT (UTC+5, no DST) calendar day 'YYYY-MM-DD' of a ms moment or an ISO text; '' when it is neither
function qcvsPktDay(ts){
  const ms=typeof ts==='number'?ts:Date.parse(String(ts===undefined||ts===null?'':ts));
  return isFinite(ms)?new Date(ms+5*3600000).toISOString().slice(0,10):'';
}
function qcvsDayText(day){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day||''));return m?(+m[3])+' '+QCVS_MONTHS[+m[2]-1]+' '+m[1]:'';}
function _qcvsWhole(v){const n=Number(v);return isFinite(n)&&n>0?Math.floor(n):0;}
function _qcvsInt(v){const n=Number(v);return isFinite(n)?Math.round(n):0;}   // a count that may be negative (a void row)
function _qcvsText(v,max){return String(v===undefined||v===null?'':v).replace(/[\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);}
function qcvsSizeList(cut,extra){
  const m=Object.assign({},cut),list=[];
  (extra||[]).forEach(function(z){if(z&&!(z in m))m[z]=0;});
  QCVS_SIZE_ORDER.forEach(function(z){if(z in m)list.push(z);});
  Object.keys(m).filter(function(z){return QCVS_SIZE_ORDER.indexOf(z)<0;}).sort().forEach(function(z){list.push(z);});
  return list;
}
function _qcvsSizeRank(z){const i=QCVS_SIZE_ORDER.indexOf(z);return i<0?99:i;}
function _qcvsNum(id){const m=/(\d+)\s*$/.exec(String(id||''));return m?Number(m[1]):Number.MAX_SAFE_INTEGER;}
function _qcvsNames(set){return Object.keys(set).sort().join(', ');}
/* How many lines go on each page of a sheet of n lines. The last page keeps room for `cap.last` lines of the closing block. Gives [n1, n2, ...]; n = 0 still gives one page. */
function qcvsPages(n,cap){
  const c=cap||QCVS_CLEAR_CAP,out=[];let left=Math.max(0,Math.floor(n)||0),room=c.first;
  while(left>room-c.last){const take=Math.min(left,room);out.push(take);left-=take;room=c.next;}
  out.push(left);
  return out;
}
function _qcvsCut(p){
  const src=p.cutBySize&&typeof p.cutBySize==='object'?p.cutBySize:p.cutQty&&typeof p.cutQty==='object'?p.cutQty:p.sizes&&typeof p.sizes==='object'?p.sizes:{},cut={};
  Object.keys(src).forEach(function(z){const n=_qcvsWhole(src[z]);if(n>0)cut[z]=n;});
  return cut;
}
function _qcvsZero(){return{rec:0,passed:0,alteration:0,washing:0,rafu:0,rejection:0};}
function _qcvsSorted(t){return t.passed+t.alteration+t.washing+t.rafu+t.rejection;}
// the Check of one line: 'OK' when Received = Passed + Alteration + Washing + Rafu + Rejection
function qcvsCheck(t){
  const n=t.rec-_qcvsSorted(t);
  return n===0?'OK':n>0?n+' to sort':(-n)+' over';
}
/* What the clearance sheet says. po = {id, name, code, cutBySize|cutQty|sizes, qcDispositions, packingReceipts}; tickets = [{id, size, exp}] (may be empty).
   o.filled = false (default): the WORKING sheet, a line for each bundle ticket (else each size) + 3 spare lines, every count box empty.
   o.filled = true: the RECORD, a line for each day and size that has a save, the totals by size, and the cleared block, all from the PO's own rows. */
function qcvsClearData(po,tickets,o){
  const p=po||{},x=o||{},filled=x.filled===true,cut=_qcvsCut(p);
  const tk=(Array.isArray(tickets)?tickets:[]).filter(function(t){return t&&t.id!==undefined&&t.id!==null&&String(t.id)!=='';});
  const rec=Array.isArray(p.packingReceipts)?p.packingReceipts:[],dsp=Array.isArray(p.qcDispositions)?p.qcDispositions:[];
  const tot={},seen=[];
  const at=function(m,z){if(!m[z])m[z]=_qcvsZero();return m[z];};
  const days={};   // 'day|size' -> one line of the record
  const line=function(day,z){const key=day+'|'+z;if(!days[key])days[key]=Object.assign(_qcvsZero(),{day:day,size:z,by:{},faults:{}});return days[key];};
  const cl={};QCVS_KINDS.concat([{k:'',en:'Kind not marked'}]).forEach(function(c){cl[c.k]={kind:c.k,en:c.en,sent:{},fixed:{},failed:{}};});
  if(filled){
    rec.forEach(function(e){
      if(!e||!e.size)return;
      const n=_qcvsInt(e.qty);if(!n)return;
      seen.push(e.size);at(tot,e.size).rec+=n;const l=line(qcvsPktDay(e.ts),e.size);l.rec+=n;if(e.by)l.by[_qcvsText(e.by,30)]=1;
    });
    dsp.forEach(function(e){
      if(!e||!e.size)return;
      const n=_qcvsInt(e.qty);if(!n)return;
      if(QCVS_BUCKET[e.kind]){
        const col=QCVS_BUCKET[e.kind];seen.push(e.size);at(tot,e.size)[col]+=n;
        const l=line(qcvsPktDay(e.ts),e.size);l[col]+=n;if(e.by)l.by[_qcvsText(e.by,30)]=1;if(e.fault&&col!=='passed')l.faults[_qcvsText(e.fault,24)]=1;
        if(col!=='passed'&&col!=='rejection')cl[e.kind].sent[e.size]=(cl[e.kind].sent[e.size]||0)+n;
      }else if(e.kind==='rework_to_barcode'||e.kind==='rework_to_bstock'){
        const c=cl[QCVS_KINDS.some(function(q){return q.k===e.from;})?e.from:''],dest=e.kind==='rework_to_barcode'?c.fixed:c.failed;
        seen.push(e.size);dest[e.size]=(dest[e.size]||0)+n;
      }
    });
  }
  const sizes=qcvsSizeList(cut,tk.map(function(t){return t.size;}).concat(seen));
  let lines;
  if(filled){
    lines=Object.keys(days).map(function(k){return days[k];}).filter(function(l){return l.rec||_qcvsSorted(l);})
      .sort(function(a,b){return a.day<b.day?-1:a.day>b.day?1:_qcvsSizeRank(a.size)-_qcvsSizeRank(b.size)||(a.size<b.size?-1:1);})
      .map(function(l){return{date:qcvsDayText(l.day),size:l.size,checker:_qcvsNames(l.by),rec:l.rec,passed:l.passed,alteration:l.alteration,washing:l.washing,rafu:l.rafu,rejection:l.rejection,remarks:_qcvsNames(l.faults)};});
  }else{
    lines=(tk.length?tk.map(function(t){return{bundle:qcvsBundle(t.id),size:_qcvsText(t.size,6),exp:_qcvsWhole(t.exp)};})
      :sizes.filter(function(z){return cut[z]>0;}).map(function(z){return{bundle:'',size:z,exp:cut[z]};}));
    for(let i=0;i<3;i++)lines.push({bundle:'',size:'',exp:null,spare:true});
  }
  const by=sizes.map(function(z){const t=filled?(tot[z]||_qcvsZero()):null;return{size:z,cut:cut[z]||0,t:t,check:t?qcvsCheck(t):''};});
  const all=_qcvsZero();by.forEach(function(r){if(r.t)Object.keys(all).forEach(function(c){all[c]+=r.t[c];});});
  const clear=Object.keys(cl).map(function(k){return cl[k];}).filter(function(c){
    const any=function(m){return Object.keys(m).some(function(z){return m[z]!==0;});};
    return c.kind!==''||any(c.fixed)||any(c.failed);
  }).map(function(c){
    const s=function(m){return sizes.map(function(z){return m[z]||0;});},sum=function(a){return a.reduce(function(q,n){return q+n;},0);};
    const sent=s(c.sent),fixed=s(c.fixed),failed=s(c.failed);
    return{kind:c.kind,en:c.en,sent:sum(sent),fixed:fixed,failed:failed,fixedTotal:sum(fixed),failedTotal:sum(failed),open:c.kind===''?null:sum(sent)-sum(fixed)-sum(failed)};
  });
  const names={};if(filled)lines.forEach(function(l){String(l.checker).split(', ').forEach(function(n){if(n)names[n]=1;});});
  return{filled:filled,poNo:_qcvsText(p.id||p.fbKey,24),article:_qcvsText(p.name,80),code:_qcvsText(p.code,24),sizes:sizes,cut:cut,cutTotal:Object.keys(cut).reduce(function(a,z){return a+cut[z];},0),
    byBundle:tk.length>0,lines:lines,bySize:by,total:all,totalCheck:filled?qcvsCheck(all):'',clear:clear,checker:filled?_qcvsText(_qcvsNames(names),60):_qcvsText(x.checker,40),
    pages:qcvsPages(lines.length,QCVS_CLEAR_CAP),printedOn:_qcvsText(x.printedOn||qcvsDate(x.now),24),printedBy:_qcvsText(x.by,40),
    urduKeys:['article','size','bundle','date','name','received','passed','alteration','washing','rafu','rejection','remarks','fixed','failed','total','signature']};
}
/* What a daily report says: kind 'receiving' | 'packing', pos = the POs the screen holds, day = 'YYYY-MM-DD' (PKT). A line for each PO that has a save that day, sizes summed,
   the names of those who saved, and the total of every size. */
function qcvsDayData(kind,pos,day,o){
  const def=QCVS_DAY_KINDS[kind]||QCVS_DAY_KINDS.receiving,x=o||{},found=[],extra=[];
  (Array.isArray(pos)?pos:[]).forEach(function(p){
    if(!p)return;
    const by={},sz={};let any=false;
    (Array.isArray(p[def.field])?p[def.field]:[]).forEach(function(e){
      if(!e||!e.size||qcvsPktDay(e.ts)!==day)return;
      const n=_qcvsInt(e.qty);if(!n)return;
      sz[e.size]=(sz[e.size]||0)+n;any=true;if(e.by)by[_qcvsText(e.by,30)]=1;
    });
    if(!any||!Object.keys(sz).some(function(z){return sz[z]!==0;}))return;
    Object.keys(sz).forEach(function(z){if(QCVS_DAY_SIZES.indexOf(z)<0)extra.push(z);});
    found.push({poNo:_qcvsText(p.id||p.fbKey,24),article:_qcvsText(p.name,80),code:_qcvsText(p.code,24),sz:sz,by:_qcvsNames(by)});
  });
  found.sort(function(a,b){return _qcvsNum(a.poNo)-_qcvsNum(b.poNo)||(a.poNo<b.poNo?-1:a.poNo>b.poNo?1:0);});
  const base={};QCVS_DAY_SIZES.forEach(function(z){base[z]=0;});
  const sizes=qcvsSizeList(base,extra),grand={};let grandTotal=0;
  const rows=found.map(function(r){
    let t=0;sizes.forEach(function(z){const n=r.sz[z]||0;t+=n;grand[z]=(grand[z]||0)+n;});
    grandTotal+=t;
    return{poNo:r.poNo,article:r.article,code:r.code,cells:sizes.map(function(z){return r.sz[z]||0;}),total:t,by:r.by};
  });
  return{kind:kind,def:{title:def.title,doc:def.doc,sub:def.sub,file:def.file},day:day,dayText:qcvsDayText(day),sizes:sizes,rows:rows,grand:sizes.map(function(z){return grand[z]||0;}),grandTotal:grandTotal,
    pages:qcvsPages(rows.length+1,QCVS_DAY_CAP),printedOn:_qcvsText(x.printedOn||qcvsDate(x.now),24),printedBy:_qcvsText(x.by,40),urduKeys:['date','article','total']};
}

/* ── drawing (js/print-engine.js helpers, shared scope) ─────────────────────────────────────────────────────────────────────────────────────────────────────── */
const _QCVS_INK='#1A1A1A',_QCVS_GREY='#555555',_QCVS_LINE='#262626';
function _qcvsKit(doc){
  const P=_pageBox(doc),k={P:P,L:P.marginLeft,W:P.contentWidth,shade:_pc('#E6E6E6'),shadeL:_pc(PRINT_COLORS.greyShade),line:_pc(_QCVS_LINE),grey:_pc(PRINT_COLORS.greyLine)};
  k.R=k.L+k.W;
  k.stroke=function(w){doc.setDrawColor(k.line[0],k.line[1],k.line[2]);doc.setLineWidth(w);};
  k.fill=function(c){doc.setFillColor(c[0],c[1],c[2]);};
  k.font=function(style,size,color){_setFont(doc,PRINT_FONTS.bodyRegular,style,size,color||_QCVS_INK);};
  return k;
}
// an Urdu picture centred on cx (align 'c'), with its right edge on cx ('r') or its left edge on cx ('l'); false when there is none
function _qcvsUr(doc,data,key,cx,cy,maxW,maxH,fontPt,align){
  const im=data.urduImages&&data.urduImages[key];
  if(!im||typeof im.dataUrl!=='string'||im.dataUrl.indexOf('data:image/png')!==0)return false;
  const iw=Number(im.w),ih=Number(im.h);
  if(!(iw>0&&ih>0))return false;
  const sc=fontPt/(Number(im.fontPx)>0?Number(im.fontPx):72);
  let dw=iw*sc,dh=ih*sc;
  if(dw>maxW){dh*=maxW/dw;dw=maxW;}
  if(dh>maxH){dw*=maxH/dh;dh=maxH;}
  try{doc.addImage(im.dataUrl,'PNG',align==='r'?cx-dw:align==='l'?cx:cx-dw/2,cy-dh/2,dw,dh);return true;}catch(e){return false;}
}
// text cut to fit a width (plain dots, the font has no ellipsis sign)
function _qcvsFit(doc,text,w){
  let t=String(text);
  if(doc.getTextWidth(t)<=w)return t;
  while(t.length>1&&doc.getTextWidth(t+'..')>w)t=t.slice(0,-1);
  return t+'..';
}
// a column heading: the English word and, under it, the Urdu picture when there is one
function _qcvsHead(doc,k,data,x,y,w,h,en,key){
  k.font('bold',8.5);
  const has=key&&data.urduImages&&data.urduImages[key];
  doc.text(_qcvsFit(doc,en,w-3),x+w/2,has?y+h*0.36:y+h/2+3,{align:'center'});
  if(key)_qcvsUr(doc,data,key,x+w/2,y+h-h*0.3,w-4,h*0.42,12,'c');
}
// a labelled box to write in: the English label, the Urdu word beside it, a line to write on
function _qcvsWriteBox(doc,k,data,x,y,w,en,key,typed){
  k.font('bold',8,_QCVS_GREY);doc.text(en.toUpperCase(),x,y+8);
  if(key)_qcvsUr(doc,data,key,x+doc.getTextWidth(en.toUpperCase())+6,y+5,w*0.5,15,12,'l');
  k.stroke(0.6);doc.line(x,y+30,x+w,y+30);
  if(typed){k.font('bold',11);doc.text(_qcvsFit(doc,_qcvsText(typed,60),w-4),x+2,y+26);}
}
function _qcvsFootNote(doc,data){
  const note=qcvsUrduFooter(Object.keys(data.urduImages||{}));
  if(!note)return;
  const P=_pageBox(doc);
  _setFont(doc,PRINT_FONTS.bodyRegular,'normal',7.5,PRINT_COLORS.greyAccent);
  doc.text(note,P.marginLeft,P.pageHeight-50);
}
function _qcvsTop(doc,k,data,docType,number,title,sub,bandH){
  const h=bandH||40;
  _renderHeader(doc,{documentType:docType,documentNumber:number,numberSize:number?22:0,boldMark:true,issuedDate:data.printedOn||'',issuedBy:data.printedBy||'GROOVY Ops',logo:data.logo});
  let y=doc.__groovyY+8;
  k.fill(k.shadeL);k.stroke(0.8);doc.rect(k.L,y,k.W,h,'FD');
  _setFont(doc,PRINT_FONTS.display,'bold',h<36?17:20,PRINT_COLORS.text);doc.text(title,k.L+10,y+h/2+(h<36?6:7));
  if(sub){k.font('normal',9,_QCVS_GREY);doc.text(sub,k.R-10,y+h/2+3,{align:'right'});}
  return y+h+10;
}
/* the table heading row and the lines under it; cols [{w, en, key, left}]; cell(i,ci) gives the text; o.bold(i) shades a line (a total line); returns the y below the last line */
function _qcvsTable(doc,k,data,y,cols,nLines,lineH,cell,o){
  const hh=(o&&o.head)||36,x0=k.L,tw=cols.reduce(function(a,c){return a+c.w;},0);let x=x0;
  k.fill(k.shade);k.stroke(0.8);doc.rect(x0,y,tw,hh,'FD');
  cols.forEach(function(c){k.stroke(0.6);doc.rect(x,y,c.w,hh,'S');_qcvsHead(doc,k,data,x,y,c.w,hh,c.en,c.key);x+=c.w;});
  y+=hh;
  for(let i=0;i<nLines;i++){
    x=x0;const bold=o&&o.bold&&o.bold(i);
    cols.forEach(function(c,ci){
      if(bold){k.fill(k.shadeL);k.stroke(0.6);doc.rect(x,y,c.w,lineH,'FD');}else{k.stroke(0.6);doc.rect(x,y,c.w,lineH,'S');}
      const t=cell?cell(i,ci):'';
      if(t!==''&&t!==undefined&&t!==null){k.font('bold',c.small?8.5:10);doc.text(_qcvsFit(doc,String(t),c.w-6),c.left?x+4:x+c.w/2,y+lineH/2+3.5,c.left?undefined:{align:'center'});}
      x+=c.w;
    });
    y+=lineH;
  }
  return y;
}
/* ── the clearance sheet ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */
function _qcvsWorkCols(){
  return[{w:54,en:'Bundle',key:'bundle',left:1},{w:34,en:'Size',key:'size'},{w:34,en:'Exp.'},{w:64,en:'Date',key:'date'},{w:92,en:'Checker',key:'name'},
    {w:56,en:'Received',key:'received'},{w:56,en:'Passed',key:'passed'},{w:56,en:'Alteration',key:'alteration'},{w:56,en:'Washing',key:'washing'},{w:56,en:'Rafu',key:'rafu'},{w:56,en:'Rejection',key:'rejection'},
    {w:40,en:'Check'},{w:116,en:'Remarks',key:'remarks',left:1}];
}
function _qcvsFilledCols(){
  return[{w:64,en:'Date',key:'date'},{w:120,en:'Checker',key:'name',left:1,small:1},{w:44,en:'Size',key:'size'},
    {w:62,en:'Received',key:'received'},{w:62,en:'Passed',key:'passed'},{w:62,en:'Alteration',key:'alteration'},{w:62,en:'Washing',key:'washing'},{w:62,en:'Rafu',key:'rafu'},{w:62,en:'Rejection',key:'rejection'},
    {w:170,en:'Remarks',key:'remarks',left:1,small:1}];
}
function _qcvsFilledCell(l,ci){return[l.date,l.checker,l.size,l.rec,l.passed,l.alteration,l.washing,l.rafu,l.rejection,l.remarks][ci];}
// the PO block: article (+ Urdu), code and the cut, and the checker's name box
function _qcvsPoBlock(doc,k,data,y){
  k.font('bold',8,_QCVS_GREY);doc.text('ARTICLE',k.L,y+8);_qcvsUr(doc,data,'article',k.L+doc.getTextWidth('ARTICLE')+6,y+5,80,15,12,'l');
  k.font('bold',13);doc.text(_qcvsFit(doc,data.article||'-',440),k.L,y+24);
  k.font('normal',10,_QCVS_GREY);
  const cutTxt=data.sizes.filter(function(z){return data.cut[z]>0;}).map(function(z){return z+' '+data.cut[z];}).join('   ');
  doc.text(_qcvsFit(doc,(data.code?'Code '+data.code+'     ':'')+(cutTxt?'Cut: '+cutTxt+'   (total '+data.cutTotal+')':''),440),k.L,y+40);
  _qcvsWriteBox(doc,k,data,k.R-250,y-2,250,data.filled?'Checkers':'Checker name','name',data.checker);
  return y+52;
}
function _qcvsRenderClear(doc,data){
  const k=_qcvsKit(doc),cols=data.filled?_qcvsFilledCols():_qcvsWorkCols(),docType=data.filled?'QC Clearance Record':'QC Clearance Sheet';
  const title=data.filled?'QC PO CLEARANCE RECORD':'QC PO CLEARANCE SHEET',sub=data.filled?'Filled in by the app from what was saved for this PO':'Count here first, then type it in the app. Write each number once.';
  let at=0;
  data.pages.forEach(function(n,pi){
    if(pi>0){doc.addPage();doc.__groovyY=k.P.marginTop;}
    let y=_qcvsTop(doc,k,data,docType,data.poNo,title,sub,34);
    y=_qcvsPoBlock(doc,k,data,y);
    k.font('normal',8.5,_QCVS_GREY);doc.text('Check: Received = Passed + Alteration + Washing + Rafu + Rejection. Lines: '+(data.filled?'one for each day and size (the check is on the last page, for the whole PO).':data.byBundle?'one for each bundle ticket of this PO.':'one for each size (this PO has no bundle tickets).'),k.L,y+2);
    y+=8;
    const rows=data.lines.slice(at,at+n);
    const LH=Math.max(22,Math.min(34,Math.floor((k.P.pageHeight-74-y-36)/(rows.length||1))));
    y=_qcvsTable(doc,k,data,y,cols,rows.length,LH,function(i,ci){
      const l=rows[i];if(!l)return'';
      if(data.filled)return _qcvsFilledCell(l,ci);
      return ci===0?l.bundle:ci===1?l.size:ci===2?(l.exp===null?'':l.exp):'';
    },{head:34});
    if(data.filled&&!data.lines.length){k.font('normal',10,_QCVS_GREY);doc.text('Nothing has been saved on this PO yet.',k.L+4,y+16);}
    at+=n;
    _qcvsFootNote(doc,data);
  });
  doc.addPage();doc.__groovyY=k.P.marginTop;
  _qcvsRenderSummary(doc,k,data,docType,title);
  doc.__groovyY=k.P.pageHeight-60;
}
// the last page: A totals by size with the check, B the cleared block, then Remarks, the total and the signature
function _qcvsRenderSummary(doc,k,data,docType,title){
  let y=_qcvsTop(doc,k,data,docType,data.poNo,title,'Totals, cleared pieces and the check',34);
  y=_qcvsPoBlock(doc,k,data,y);
  const n=data.bySize.length,RH=n>6?16:19,fmt=function(v){return data.filled?v:'';};
  // A: totals by size
  k.font('bold',9);doc.text('A. TOTALS BY SIZE',k.L,y+2);y+=6;
  const aw=[70,70,72,72,72,72,72,72,198],aCols=[{w:aw[0],en:'Size',key:'size'},{w:aw[1],en:'Cut'},{w:aw[2],en:'Received',key:'received'},{w:aw[3],en:'Passed',key:'passed'},{w:aw[4],en:'Alteration',key:'alteration'},
    {w:aw[5],en:'Washing',key:'washing'},{w:aw[6],en:'Rafu',key:'rafu'},{w:aw[7],en:'Rejection',key:'rejection'},{w:aw[8],en:'Check'}];
  const tr=function(i){
    if(i===n)return[{en:'TOTAL'},data.cutTotal||'',fmt(data.total.rec),fmt(data.total.passed),fmt(data.total.alteration),fmt(data.total.washing),fmt(data.total.rafu),fmt(data.total.rejection),data.totalCheck];
    const r=data.bySize[i],t=r.t;
    return[r.size,r.cut||'',t?t.rec:'',t?t.passed:'',t?t.alteration:'',t?t.washing:'',t?t.rafu:'',t?t.rejection:'',r.check];
  };
  y=_qcvsTable(doc,k,data,y,aCols,n+1,RH,function(i,ci){const v=tr(i)[ci];return v&&typeof v==='object'?v.en:v;},{head:30,bold:function(i){return i===n;}})+14;
  // B: cleared block
  k.font('bold',9);doc.text('B. CLEARED PIECES FROM ALTERATION, WASHING AND RAFU',k.L,y+2);
  k.font('normal',8.5,_QCVS_GREY);doc.text('Fixed = passed after rework. Failed = went to B-stock. Still open = sent, not yet fixed or failed.',k.L+270,y+2);y+=6;
  const ns=data.sizes.length,kw=96,sw=46,tw=50,pw=Math.min(46,Math.floor((k.W-kw-sw-3*tw)/(2*ns))),rest=k.W-kw-sw-2*ns*pw;
  const cw=[kw,sw].concat([].concat.apply([],data.sizes.map(function(){return[pw,pw];}))).concat([rest/3,rest/3,rest/3]);
  const hh=32,nr=data.filled?data.clear.length:QCVS_KINDS.length,BH=n>6?16:19;
  let x=k.L;
  k.fill(k.shade);k.stroke(0.8);doc.rect(k.L,y,k.W,hh,'FD');
  const lab=function(t,cx,cy,sz){k.font('bold',sz||8.5);doc.text(t,cx,cy,{align:'center'});};
  k.stroke(0.6);
  [kw,sw].forEach(function(w){doc.rect(x,y,w,hh,'S');x+=w;});
  lab('Kind',k.L+kw/2,y+hh/2+3);lab('Sent',k.L+kw+sw/2,y+hh/2+3);
  data.sizes.forEach(function(z){doc.rect(x,y,2*pw,16,'S');doc.rect(x,y+16,pw,hh-16,'S');doc.rect(x+pw,y+16,pw,hh-16,'S');lab(z,x+pw,y+11);lab('Fixed',x+pw/2,y+27,6.5);lab('Failed',x+pw*1.5,y+27,6.5);x+=2*pw;});
  for(let i=0;i<3;i++){doc.rect(x,y,rest/3,hh,'S');x+=rest/3;}
  x=k.L+kw+sw+2*ns*pw;
  [['Fixed','fixed'],['Failed','failed'],['Still open','']].forEach(function(c,i){
    const cx=x+rest/3*(i+0.5),im=c[1]&&data.urduImages&&data.urduImages[c[1]];
    lab(c[0],cx,im?y+12:y+hh/2+3);if(c[1])_qcvsUr(doc,data,c[1],cx,y+hh-9,rest/3-4,13,10,'c');
  });
  y+=hh;
  for(let r=0;r<nr;r++){
    const c=data.filled?data.clear[r]:null;x=k.L;
    const cells=c?[c.en,c.sent].concat([].concat.apply([],data.sizes.map(function(z,i){return[c.fixed[i],c.failed[i]];}))).concat([c.fixedTotal,c.failedTotal,c.open===null?'':c.open]):[QCVS_KINDS[r]?QCVS_KINDS[r].en:''];
    cw.forEach(function(w,ci){k.stroke(0.6);doc.rect(x,y,w,BH,'S');const t=cells[ci];if(t!==undefined&&t!==''){k.font('bold',ci===0?9:9.5);doc.text(_qcvsFit(doc,String(t),w-4),ci===0?x+4:x+w/2,y+BH/2+3.5,ci===0?undefined:{align:'center'});}x+=w;});
    y+=BH;
  }
  y+=14;
  // the closing row: Remarks, the total and the signature
  const bw=k.W-270-230;
  _qcvsWriteBox(doc,k,data,k.L,y,bw-14,'Remarks','remarks');
  _qcvsWriteBox(doc,k,data,k.L+bw,y,190,'Total pcs','total',data.filled?String(data.total.rec):'');
  _qcvsWriteBox(doc,k,data,k.R-190,y,190,'Signature','signature');
  _qcvsFootNote(doc,data);
}
/* ── the daily reports ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */
function _qcvsRenderDay(doc,data){
  const k=_qcvsKit(doc),n=data.sizes.length,sw=n>6?26:30,rest=k.W-(46+110+50+n*sw+38),cols=[{w:46,en:'PO no.',left:1},{w:110,en:'Article',key:'article',left:1,small:1},{w:50,en:'Code',left:1,small:1}]
    .concat(data.sizes.map(function(z){return{w:sw,en:z};})).concat([{w:38,en:'Total',key:'total'},{w:rest,en:'Saved by',left:1,small:1}]);
  let at=0;
  data.pages.forEach(function(cnt,pi){
    if(pi>0){doc.addPage();doc.__groovyY=k.P.marginTop;}
    let y=_qcvsTop(doc,k,data,data.def.doc,'',data.def.title,'',40);
    k.font('bold',8,_QCVS_GREY);doc.text('DATE',k.L,y+12);_qcvsUr(doc,data,'date',k.L+doc.getTextWidth('DATE')+6,y+9,60,15,12,'l');
    k.font('bold',15);doc.text(data.dayText||'-',k.L+50,y+14);
    k.font('normal',8.5,_QCVS_GREY);doc.text(data.def.sub+'. Pakistan time.',k.R,y+8,{align:'right'});doc.text('Made by the app from what was saved. Nothing to write here.',k.R,y+20,{align:'right'});
    y+=30;
    const total=pi===data.pages.length-1,rows=data.rows.slice(at,at+cnt-(total?1:0));
    const LH=Math.max(18,Math.min(22,Math.floor((k.P.pageHeight-80-y-30)/(cnt||1))));
    y=_qcvsTable(doc,k,data,y,cols,cnt,LH,function(i,ci){
      if(total&&i===cnt-1)return ci===0?'TOTAL':ci>=3&&ci<3+n?data.grand[ci-3]||'':ci===3+n?data.grandTotal:'';
      const r=rows[i];if(!r)return'';
      return ci===0?r.poNo:ci===1?r.article:ci===2?r.code:ci<3+n?r.cells[ci-3]||'':ci===3+n?r.total:r.by;
    },{head:30,bold:function(i){return total&&i===cnt-1;}});
    if(total&&!data.rows.length){k.font('normal',10,_QCVS_GREY);doc.text('Nothing was saved on this date.',k.L+4,y+16);}
    at+=cnt;
    _qcvsFootNote(doc,data);
  });
  doc.__groovyY=k.P.pageHeight-60;
}
// the engine calls this for the two sheet types (js/print-engine.js _VARIANTS)
function qcvsDraw(doc,data,kind){return kind==='day'?_qcvsRenderDay(doc,data):_qcvsRenderClear(doc,data);}

/* ── from the screen to the printer ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */
// the brand wordmark for the sheet header; null (offline, slow) = the text word
async function _qcvsLogo(){
  if(typeof _loadImgDataURL!=='function')return null;
  try{return await _loadImgDataURL('/assets/groovy-operations-wordmark.png.png',true);}catch(e){return null;}
}
async function _qcvsPictures(keys){
  const out={};
  if(typeof _washRasterUrdu!=='function')return out;
  for(let i=0;i<keys.length;i++){
    const im=await _washRasterUrdu(QCVS_UR[keys[i]].t);
    if(im)out[keys[i]]=im;
  }
  return out;
}
function _qcvsWho(){
  const s=typeof session!=='undefined'&&session?session:null,n=s&&typeof s.name==='string'?s.name.trim():'';
  return n;
}
function _qcvsStation(){return typeof QCF_STATION_LABELS!=='undefined'&&typeof session!=='undefined'&&session&&!!QCF_STATION_LABELS[String(session.u||'').toLowerCase()];}
function _qcvsHasPrinter(){return typeof window!=='undefined'&&typeof window.printDocument==='function';}
/* The clearance sheet of a PO. opts.filled = the RECORD; else the working sheet (tickets = the screen's ticket rows, only when they were read). opts.deliver 'blob' returns the PDF. */
async function qcvsPrintClear(po,tickets,opts){
  if(!_qcvsHasPrinter())return false;
  const filled=!!(opts&&opts.filled),data=qcvsClearData(po,tickets,{filled:filled,by:_qcvsWho(),checker:_qcvsStation()?'':_qcvsWho()});
  data.urduImages=await _qcvsPictures(data.urduKeys);
  data.logo=await _qcvsLogo();
  return window.printDocument({type:'qc-clear',filename:(data.poNo||'PO')+(filled?'-clearance-record.pdf':'-clearance-sheet.pdf'),data:data,deliver:opts&&opts.deliver});
}
// a daily report of the POs the screen holds, for one PKT day
async function qcvsPrintDay(kind,pos,day,opts){
  if(!_qcvsHasPrinter())return false;
  const data=qcvsDayData(kind,pos,day,{by:_qcvsWho()});
  data.urduImages=await _qcvsPictures(data.urduKeys);
  data.logo=await _qcvsLogo();
  return window.printDocument({type:'qc-day',filename:'qc-'+data.def.file+'-report-'+day+'.pdf',data:data,deliver:opts&&opts.deliver});
}
function _qcvsButton(label,run){
  if(typeof qcsBtn!=='function')return null;
  const b=qcsBtn(label,{icon:'printer',big:true,kind:'outline',on:function(){
    if(b.disabled)return;
    b.disabled=true;
    Promise.resolve().then(run).catch(function(e){if(typeof showToast==='function')showToast('The sheet could not be made: '+(e&&e.message||e),true);}).then(function(){b.disabled=false;});
  }});
  return b;
}
function qcvsClearButton(po,tickets){return _qcvsButton('Print clearance sheet',function(){return qcvsPrintClear(po,tickets);});}
function qcvsRecordButton(po){return _qcvsButton('Print clearance record',function(){return qcvsPrintClear(po,[],{filled:true});});}
/* A day picker and the print button of one daily report ('receiving' on the checker's home, 'packing' on the packing home). The day starts as today (PKT). */
const _QCVS_PICKED={};   // the day each report was last set to: a repaint of the home screen keeps it
function qcvsDayControl(kind){
  if(typeof qcsEl!=='function'||typeof qcsField!=='function'||!QCVS_DAY_KINDS[kind])return null;
  const inp=qcsEl('input','qcs-input');const day0=_QCVS_PICKED[kind]||qcvsPktDay(Date.now());inp.type='date';inp.setAttribute('value',day0);inp.value=day0;   // the attribute too: qc-dept _qcdDirty treats a value that differs from defaultValue as typing and then never repaints the home screeninp.setAttribute('aria-label','Day of the report');
  const keep=function(){inp.setAttribute('value',inp.value);_QCVS_PICKED[kind]=inp.value;};inp.addEventListener('input',keep);inp.addEventListener('change',keep);   // a picked day is not typing: defaultValue follows it
  const b=_qcvsButton(kind==='packing'?'Print daily packing report':'Print daily receiving report',function(){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(inp.value)){if(typeof showToast==='function')showToast('Choose the day first.',true);return null;}
    return qcvsPrintDay(kind,typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[],inp.value);
  });
  return qcsEl('div','qcs-act',[qcsField('Day of the report',inp,{hint:QCVS_DAY_KINDS[kind].sub+'. The app fills it in; nothing to write.'}),b]);
}
