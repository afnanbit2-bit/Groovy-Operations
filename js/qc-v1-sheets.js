/* QC flow v1: the PRINTED SHEETS for a checker who counts on paper first (Jan 2027). Names qcvs / _qcvs / QCVS_. Classic script, loaded after js/qc-v1-ui.js.
   Two A4 portrait sheets, drawn by js/print-engine.js (types 'qc-tally' and 'qc-daily', registered there in three small lists) in the style of the other worker sheets:
   the GROOVY header, grey boxes, Aptos, the footer the engine stamps. Nothing here reads or writes the database: a sheet is made from the PO the screen already holds.
   · Tally sheet (one per PO): PO number, article, sizes, the bundle numbers of the PO's tickets (else one line per size), and empty boxes for Received, Passed, Rework,
     Failed and a Fault type, then Checker name, Date and Signature.
   · Daily sheet (blank, one page, not tied to a PO): lines for every PO of the day. It may fill in the date and the name of the login; nothing else.
   URDU: jsPDF cannot draw it (docs/claude/print-engine.md, Fonts), so each word is drawn to a picture with the browser's own shaping by _washRasterUrdu (js/pos.js, the same
   path the washing job copy uses) and placed with addImage. No picture (font or canvas missing) = the same sheet in English only. EVERY Urdu word is in QCVS_UR below, each
   flagged unchecked:true; while any drawn word is flagged, the sheet says so in English in its foot. Clear the flag of a word a native reader has checked. */
'use strict';
const QCVS_UR=Object.freeze({
  received:Object.freeze({t:'موصول',unchecked:true}),
  passed:Object.freeze({t:'پاس',unchecked:true}),
  rework:Object.freeze({t:'ری ورک',unchecked:true}),
  failed:Object.freeze({t:'فیل',unchecked:true}),
  fault:Object.freeze({t:'نقص',unchecked:true}),
  date:Object.freeze({t:'تاریخ',unchecked:true}),
  name:Object.freeze({t:'نام',unchecked:true}),
  size:Object.freeze({t:'سائز',unchecked:true}),
  bundle:Object.freeze({t:'بنڈل',unchecked:true}),
  signature:Object.freeze({t:'دستخط',unchecked:true}),
  article:Object.freeze({t:'آرٹیکل',unchecked:true}),
  time:Object.freeze({t:'وقت',unchecked:true})
});
const QCVS_URDU_NOTE='Urdu text not yet checked by a native reader';
const QCVS_SIZE_ORDER=Object.freeze(['XS','S','M','L','XL','2XL','3XL']);
const QCVS_TALLY_CAP=Object.freeze({first:22,next:23,last:4});   // lines on page 1, on a later page, and the lines the closing block (total + signature) takes from the last one
const QCVS_DAILY_LINES=24;
const QCVS_MONTHS=Object.freeze(['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']);

// the footer line: the note when any word that was really drawn is still unchecked, else ''
function qcvsUrduFooter(keys,table){
  const t=table||QCVS_UR,on=(keys||[]).filter(function(k){return Object.prototype.hasOwnProperty.call(t,k);});
  return on.some(function(k){return t[k].unchecked===true;})?QCVS_URDU_NOTE:'';
}
function qcvsBundle(id){const s=String(id===undefined||id===null?'':id).trim();return/^\d/.test(s)?'B-'+s:s;}
function qcvsDate(ms){const d=new Date(typeof ms==='number'?ms:Date.now());return d.getDate()+' '+QCVS_MONTHS[d.getMonth()]+' '+d.getFullYear();}
function _qcvsWhole(v){const n=Number(v);return isFinite(n)&&n>0?Math.floor(n):0;}
function _qcvsText(v,max){return String(v===undefined||v===null?'':v).replace(/[\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);}
function qcvsSizeList(cut,extra){
  const m=Object.assign({},cut),list=[];
  (extra||[]).forEach(function(z){if(z&&!(z in m))m[z]=0;});
  QCVS_SIZE_ORDER.forEach(function(z){if(z in m)list.push(z);});
  Object.keys(m).filter(function(z){return QCVS_SIZE_ORDER.indexOf(z)<0;}).sort().forEach(function(z){list.push(z);});
  return list;
}
/* How many lines go on each page of a tally sheet of n lines. The last page keeps room for the closing block. Gives [n1, n2, ...]; n = 0 still gives one page. */
function qcvsPages(n,cap){
  const c=cap||QCVS_TALLY_CAP,out=[];let left=Math.max(0,Math.floor(n)||0),room=c.first;
  while(left>room-c.last){const take=Math.min(left,room);out.push(take);left-=take;room=c.next;}
  out.push(left);
  return out;
}
/* What the tally sheet says, from the PO and its bundle tickets. po = {id, name, code, cutQty|sizes}; tickets = [{id, size, exp}] (may be empty: a PO without tickets, or not read).
   One line per bundle ticket; with no tickets one line per size; 3 spare lines (no bundle number) always follow, for a bundle that is on no ticket. */
function qcvsTallyData(po,tickets,o){
  const p=po||{},cut={},tk=(Array.isArray(tickets)?tickets:[]).filter(function(t){return t&&t.id!==undefined&&t.id!==null&&String(t.id)!=='';});
  const src=p.cutQty&&typeof p.cutQty==='object'?p.cutQty:p.sizes&&typeof p.sizes==='object'?p.sizes:{};
  Object.keys(src).forEach(function(z){const n=_qcvsWhole(src[z]);if(n>0)cut[z]=n;});
  const sizes=qcvsSizeList(cut,tk.map(function(t){return t.size;}));
  const lines=tk.length?tk.map(function(t){return{bundle:qcvsBundle(t.id),size:_qcvsText(t.size,6),exp:_qcvsWhole(t.exp)};})
    :sizes.filter(function(z){return cut[z]>0;}).map(function(z){return{bundle:'',size:z,exp:cut[z]};});
  for(let i=0;i<3;i++)lines.push({bundle:'',size:'',exp:null,spare:true});
  const x=o||{},expTotal=lines.reduce(function(a,l){return a+(l.exp||0);},0),cutTotal=Object.keys(cut).reduce(function(a,z){return a+cut[z];},0);
  return{poNo:_qcvsText(p.id||p.fbKey,24),article:_qcvsText(p.name,80),code:_qcvsText(p.code,24),sizes:sizes,cut:cut,cutTotal:cutTotal,byBundle:tk.length>0,lines:lines,expTotal:expTotal,
    pages:qcvsPages(lines.length),printedOn:_qcvsText(x.printedOn||qcvsDate(x.now),24),printedBy:_qcvsText(x.by,40),
    urduKeys:['article','size','bundle','received','passed','rework','failed','fault','name','date','signature']};
}
/* The blank daily sheet. It may carry the date and the name of the login, nothing else. */
function qcvsDailyData(o){
  const x=o||{};
  return{date:_qcvsText(x.printedOn||qcvsDate(x.now),24),checker:_qcvsText(x.checker,40),lines:QCVS_DAILY_LINES,
    urduKeys:['article','size','bundle','received','passed','rework','failed','fault','time','name','date','signature']};
}

/* ── drawing (js/print-engine.js helpers, shared scope) ─────────────────────────────────────────────────────────────────────────────────────────────────────── */
const _QCVS_INK='#1A1A1A',_QCVS_GREY='#555555',_QCVS_LINE='#262626';
function _qcvsKit(doc){
  const k={L:PRINT_LAYOUT.marginLeft,W:PRINT_LAYOUT.contentWidth,shade:_pc('#E6E6E6'),shadeL:_pc(PRINT_COLORS.greyShade),line:_pc(_QCVS_LINE),grey:_pc(PRINT_COLORS.greyLine)};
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
// a column heading: the English word and, under it, the Urdu picture when there is one
function _qcvsHead(doc,k,data,x,y,w,h,en,key){
  k.font('bold',8.5);
  const has=key&&data.urduImages&&data.urduImages[key];
  doc.text(en,x+w/2,has?y+11:y+h/2+3,{align:'center'});
  if(key)_qcvsUr(doc,data,key,x+w/2,y+h-11,w-4,17,13,'c');
}
// a labelled box to write in: the English label, the Urdu word beside it, a line to write on
function _qcvsWriteBox(doc,k,data,x,y,w,en,key,typed){
  k.font('bold',8,_QCVS_GREY);doc.text(en.toUpperCase(),x,y+8);
  if(key)_qcvsUr(doc,data,key,x+doc.getTextWidth(en.toUpperCase())+6,y+5,w*0.5,15,12,'l');
  k.stroke(0.6);doc.line(x,y+30,x+w,y+30);
  if(typed){k.font('bold',11);doc.text(_qcvsText(typed,40),x+2,y+26);}
}
function _qcvsFootNote(doc,data){
  const note=qcvsUrduFooter(Object.keys(data.urduImages||{}));
  if(!note)return;
  const P=_pageBox(doc);
  _setFont(doc,PRINT_FONTS.bodyRegular,'normal',7.5,PRINT_COLORS.greyAccent);
  doc.text(note,P.marginLeft,P.pageHeight-50);
}
function _qcvsTop(doc,k,data,docType,number,title,sub){
  _renderHeader(doc,{documentType:docType,documentNumber:number,numberSize:number?22:0,boldMark:true,issuedDate:data.printedOn||data.date||'',issuedBy:data.printedBy||'GROOVY Ops'});
  let y=doc.__groovyY+8;
  k.fill(k.shadeL);k.stroke(0.8);doc.rect(k.L,y,k.W,40,'FD');
  _setFont(doc,PRINT_FONTS.display,'bold',20,PRINT_COLORS.text);doc.text(title,k.L+10,y+26);
  if(sub){k.font('normal',9,_QCVS_GREY);doc.text(sub,k.R-10,y+24,{align:'right'});}
  return y+40+10;
}
// the table heading row and the lines under it; cols [{w, en, key, head}]; returns the y below the last line
function _qcvsTable(doc,k,data,y,cols,nLines,lineH,cell){
  const hh=36;let x=k.L;
  k.fill(k.shade);k.stroke(0.8);doc.rect(k.L,y,k.W,hh,'FD');
  cols.forEach(function(c){k.stroke(0.6);doc.rect(x,y,c.w,hh,'S');_qcvsHead(doc,k,data,x,y,c.w,hh,c.en,c.key);x+=c.w;});
  y+=hh;
  for(let i=0;i<nLines;i++){
    x=k.L;
    cols.forEach(function(c,ci){
      k.stroke(0.6);doc.rect(x,y,c.w,lineH,'S');
      const t=cell?cell(i,ci):'';
      if(t){k.font('bold',10);doc.text(String(t),c.left?x+4:x+c.w/2,y+lineH/2+3.5,c.left?undefined:{align:'center'});}
      x+=c.w;
    });
    y+=lineH;
  }
  return y;
}
function _qcvsTallyCols(){
  return[{w:56,en:'Bundle',key:'bundle',left:1},{w:38,en:'Size',key:'size'},{w:40,en:'Exp.'},{w:56,en:'Received',key:'received'},{w:56,en:'Passed',key:'passed'},{w:56,en:'Rework',key:'rework'},{w:56,en:'Failed',key:'failed'},{w:165,en:'Fault type',key:'fault'}];
}
function _qcvsRenderTally(doc,data){
  const k=_qcvsKit(doc),cols=_qcvsTallyCols();
  let at=0;
  data.pages.forEach(function(n,pi){
    if(pi>0){doc.addPage();doc.__groovyY=PRINT_LAYOUT.marginTop;}
    let y=_qcvsTop(doc,k,data,'QC Tally Sheet',data.poNo,'TALLY SHEET',data.byBundle?'One line for each bundle ticket of this PO':'This PO has no bundle tickets: one line for each size');
    // the PO: article (+ Urdu), code, cut by size; then the checker's own boxes
    k.font('bold',8,_QCVS_GREY);doc.text('ARTICLE',k.L,y+8);_qcvsUr(doc,data,'article',k.L+doc.getTextWidth('ARTICLE')+6,y+5,80,15,12,'l');
    k.font('bold',13);doc.text(_qcvsText(data.article,60)||'-',k.L,y+24);
    k.font('normal',10,_QCVS_GREY);
    const cutTxt=data.sizes.filter(function(z){return data.cut[z]>0;}).map(function(z){return z+' '+data.cut[z];}).join('   ');
    doc.text(_qcvsText((data.code?'Code '+data.code+'     ':'')+(cutTxt?'Cut: '+cutTxt+'   (total '+data.cutTotal+')':''),110),k.L,y+40);
    const bw=(k.W-300)/2;
    _qcvsWriteBox(doc,k,data,k.R-2*bw-10,y-2,bw,'Checker name','name');
    _qcvsWriteBox(doc,k,data,k.R-bw,y-2,bw,'Date','date');
    y+=52;
    const rows=data.lines.slice(at,at+n),last=pi===data.pages.length-1;
    // a short list gets taller lines to write in, 24 to 34 pt; the closing block keeps its room on the last page
    const LH=Math.max(24,Math.min(34,Math.floor((PRINT_LAYOUT.pageHeight-70-y-36-(last?26+44:0))/(rows.length+(last?1:0))||24)));
    y=_qcvsTable(doc,k,data,y,cols,rows.length,LH,function(i,ci){const l=rows[i];return!l?'':ci===0?l.bundle:ci===1?l.size:ci===2?(l.exp===null?'':l.exp):'';});
    at+=n;
    if(last){
      // total line and the signature
      let x=k.L;k.fill(k.shadeL);k.stroke(0.8);doc.rect(k.L,y,k.W,LH,'FD');
      cols.forEach(function(c){k.stroke(0.6);doc.rect(x,y,c.w,LH,'S');x+=c.w;});
      k.font('bold',9.5);doc.text('TOTAL',k.L+4,y+LH/2+3.5);doc.text(String(data.expTotal||''),k.L+cols[0].w+cols[1].w+cols[2].w/2,y+LH/2+3.5,{align:'center'});
      y+=LH+26;
      _qcvsWriteBox(doc,k,data,k.L,y,250,'Signature','signature');
      k.font('normal',8.5,_QCVS_GREY);doc.text('Write the counts on this sheet first, then type them in the app.',k.R,y+30,{align:'right'});
    }
    _qcvsFootNote(doc,data);
  });
  doc.__groovyY=PRINT_LAYOUT.pageHeight-60;
}
function _qcvsDailyCols(){
  return[{w:52,en:'PO no.',left:1},{w:96,en:'Article',key:'article',left:1},{w:62,en:'Size / bundle',key:'size'},{w:48,en:'Received',key:'received'},{w:48,en:'Passed',key:'passed'},{w:48,en:'Rework',key:'rework'},{w:48,en:'Failed',key:'failed'},{w:83,en:'Fault type',key:'fault'},{w:38,en:'Time',key:'time'}];
}
function _qcvsRenderDaily(doc,data){
  const k=_qcvsKit(doc);
  let y=_qcvsTop(doc,k,data,'QC Daily Sheet','','DAILY SHEET','One line for each PO and size or bundle you count today');
  const bw=(k.W-20)/3;
  _qcvsWriteBox(doc,k,data,k.L,y-2,bw*1.4,'Checker name','name',data.checker);
  _qcvsWriteBox(doc,k,data,k.L+bw*1.4+10,y-2,bw*0.8,'Date','date',data.date);
  _qcvsWriteBox(doc,k,data,k.R-bw*0.8,y-2,bw*0.8,'Signature','signature');
  y+=44;
  const end=PRINT_LAYOUT.pageHeight-64,LH=Math.min(24,Math.floor((end-y-36)/data.lines));
  _qcvsTable(doc,k,data,y,_qcvsDailyCols(),data.lines,LH,null);
  _qcvsFootNote(doc,data);
  doc.__groovyY=end;
}
// the engine calls this for the two sheet types (js/print-engine.js _VARIANTS)
function qcvsDraw(doc,data,kind){return kind==='daily'?_qcvsRenderDaily(doc,data):_qcvsRenderTally(doc,data);}

/* ── from the screen to the printer ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */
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
/* Make the tally sheet of a PO. tickets = the screen's ticket rows (only when they were read). opts.deliver 'blob' returns the PDF to a caller instead of opening it. */
async function qcvsPrintTally(po,tickets,opts){
  if(typeof window==='undefined'||typeof window.printDocument!=='function')return false;
  const data=qcvsTallyData(po,tickets,{by:_qcvsWho()});
  data.urduImages=await _qcvsPictures(data.urduKeys);
  return window.printDocument({type:'qc-tally',filename:(data.poNo||'PO')+'-tally-sheet.pdf',data:data,deliver:opts&&opts.deliver});
}
// the name of a shared station login is not a person: that box stays empty for the checker to write in
async function qcvsPrintDaily(opts){
  if(typeof window==='undefined'||typeof window.printDocument!=='function')return false;
  const data=qcvsDailyData({checker:_qcvsStation()?'':_qcvsWho()});
  data.urduImages=await _qcvsPictures(data.urduKeys);
  return window.printDocument({type:'qc-daily',filename:'qc-daily-sheet-'+data.date.replace(/\s+/g,'-')+'.pdf',data:data,deliver:opts&&opts.deliver});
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
function qcvsTallyButton(po,tickets){return _qcvsButton('Print tally sheet',function(){return qcvsPrintTally(po,tickets);});}
function qcvsDailyButton(){return _qcvsButton('Print daily sheet',function(){return qcvsPrintDaily();});}
