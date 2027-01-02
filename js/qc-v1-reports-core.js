/* QC flow v1, Reports: the calculation only (no page, no store, no Firestore). The view is js/qc-v1-reports.js.
   Input is what the QC pages already hold: the POs (with qcDispositions and jobs) and the po_qc_recon documents. Nothing is read here.
   Every function is pure: same input, same answer. `now` is always passed in.
   Global names start with qcrp / QCRP (classic script, one shared scope). */

const QCRP_DAY=86400000;
const QCRP_PERIODS=Object.freeze([7,30,90]);
const QCRP_PERIOD_DEFAULT=30;
const QCRP_FEW=5;          // 1 to 5 records: counts and a short list, no ranking
const QCRP_RATE_MIN=30;    // a rate only when at least this many pieces were checked
const QCRP_TOP=8;          // ranked bars: this many, the rest together as "Other"
const QCRP_REPEAT=3;       // the same fault on one PO this many times is a repeat
const QCRP_DEFECT_KINDS=Object.freeze(['rafu','washing','alteration','bstock']);
const QCRP_CHECKED_KINDS=Object.freeze(['passed','rafu','washing','alteration','bstock']);
const QCRP_REWORK_OUT=Object.freeze(['rafu','washing','alteration']);
const QCRP_REWORK_IN=Object.freeze(['rework_to_barcode','rework_to_bstock']);

function qcrpPeriod(d){const n=Number(d);return QCRP_PERIODS.indexOf(n)>-1?n:QCRP_PERIOD_DEFAULT;}
function qcrpMs(t){
  if(typeof t==='number')return isFinite(t)?t:NaN;
  if(typeof t==='string'&&t.length>=10)return Date.parse(t);
  return NaN;
}
function qcrpFrom(now,days){return now-qcrpPeriod(days)*QCRP_DAY;}
function qcrpNew(pos){return(Array.isArray(pos)?pos:[]).filter(function(p){return p&&p.flow===2&&typeof p.id==='string';});}
function _qcrpQty(r){const n=Number(r&&r.qty);return isFinite(n)?n:NaN;}

/* Every sort row of every new-style PO, ready to add up. A row that undoes another (QCV-<id>, negative) takes the time and the fault of the row it undoes,
   so an undone row nets to zero inside the same period. Rows without a readable time or number are counted in `skipped`, never guessed. */
function qcrpRows(pos){
  const out=[];let skipped=0;
  qcrpNew(pos).forEach(function(p){
    const list=Array.isArray(p.qcDispositions)?p.qcDispositions:[],byId={};
    list.forEach(function(r){if(r&&typeof r.id==='string')byId[r.id]=r;});
    list.forEach(function(r){
      if(!r||typeof r!=='object')return;
      const q=_qcrpQty(r);
      let src=r;
      if(r.voidOf&&typeof r.id==='string'&&r.id.indexOf('QCV-')===0&&byId[r.id.slice(4)])src=byId[r.id.slice(4)];
      const ms=qcrpMs(src.ts);
      if(!isFinite(q)||!isFinite(ms)){skipped++;return;}
      out.push({poId:p.id,code:p.code||'',name:p.name||'',kind:String(r.kind||''),size:r.size||'',qty:q,ms:ms,dispId:String(r.dispId||r.id||''),id:String(r.id||''),
        voidOf:!!r.voidOf,fault:src.fault===undefined||src.fault===null?'':String(src.fault),faultText:typeof src.faultText==='string'?src.faultText.trim():'',src:r.src===undefined?'':String(r.src)});
    });
  });
  return{rows:out,skipped:skipped};
}
function qcrpInPeriod(rows,now,days){const from=qcrpFrom(now,days);return rows.filter(function(r){return r.ms>=from&&r.ms<=now+QCRP_DAY;});}

// how many records (sort rows that were not undone) stand behind a figure: drives 0 / a few / ranked
function qcrpRecords(rows){
  const net={};
  rows.forEach(function(r){net[r.poId+'|'+r.dispId+'|'+r.kind+'|'+r.size]=(net[r.poId+'|'+r.dispId+'|'+r.kind+'|'+r.size]||0)+r.qty;});
  return Object.keys(net).filter(function(k){return net[k]>0;}).length;
}
function qcrpShape(records){return records<=0?'empty':records<=QCRP_FEW?'few':'ranked';}

function _qcrpSortDesc(list){return list.sort(function(a,b){return b.qty-a.qty||(a.label<b.label?-1:a.label>b.label?1:0);});}
function _qcrpDefectRows(rows){return rows.filter(function(r){return QCRP_DEFECT_KINDS.indexOf(r.kind)>-1;});}
function _qcrpCount(rows){   // {pieces, records}
  const d=_qcrpDefectRows(rows),t=d.reduce(function(a,r){return a+r.qty;},0);
  return{pieces:t,records:qcrpRecords(d)};
}

/* Card 1. Defects by fault type. rows: qcrpInPeriod(...). labels: {fault: text}. A row without a fault (written before fault types) is "Not recorded".
   'other' is one group; what was written is listed under it. */
function qcrpByFault(rows,labels){
  const L=labels||{},g={},texts={};
  _qcrpDefectRows(rows).forEach(function(r){
    const k=r.fault||'none';
    g[k]=(g[k]||0)+r.qty;
    if(k==='other'){const t=r.faultText||'no text';texts[t]=(texts[t]||0)+r.qty;}
  });
  const list=Object.keys(g).filter(function(k){return g[k]>0;}).map(function(k){
    return{key:k,label:k==='none'?'Not recorded':(L[k]||k),qty:g[k]};
  });
  const other=Object.keys(texts).filter(function(t){return texts[t]>0;}).map(function(t){return{label:t,qty:texts[t]};});
  return{groups:_qcrpSortDesc(list),otherTexts:_qcrpSortDesc(other),total:list.reduce(function(a,x){return a+x.qty;},0),records:_qcrpCount(rows).records};
}

// Ranked: the top n and the rest together. -> {shown:[{label,qty}], rest:{qty,count}|null}
function qcrpTop(groups,n){
  const m=n||QCRP_TOP,s=groups.slice();
  if(s.length<=m)return{shown:s,rest:null};
  const rest=s.slice(m);
  return{shown:s.slice(0,m),rest:{qty:rest.reduce(function(a,x){return a+x.qty;},0),count:rest.length}};
}

/* Card 2. Defect pieces by article (po.code and po.name) and by the vendors named on the PO (po.jobs[].vendor). Nothing ties a fault to a vendor:
   a PO with two vendors counts under each, so the vendor lines can add up to more than the total. */
function qcrpVendorsOf(po){
  const seen={},out=[];
  (po&&Array.isArray(po.jobs)?po.jobs:[]).forEach(function(j){
    const v=j&&typeof j.vendor==='string'?j.vendor.trim():'';
    if(v&&!seen[v.toLowerCase()]){seen[v.toLowerCase()]=1;out.push(v);}
  });
  return out;
}
function qcrpByArticle(rows){
  const g={};
  _qcrpDefectRows(rows).forEach(function(r){
    const k=r.code||r.poId,e=g[k]||(g[k]={label:(r.code?r.code+' ':'')+(r.name||r.poId),qty:0});
    e.qty+=r.qty;
  });
  return _qcrpSortDesc(Object.keys(g).map(function(k){return g[k];}).filter(function(x){return x.qty>0;}));
}
function qcrpByVendor(rows,pos){
  const po={};qcrpNew(pos).forEach(function(p){po[p.id]=p;});
  const g={};let none=0,multi=0;
  const perPo={};
  _qcrpDefectRows(rows).forEach(function(r){perPo[r.poId]=(perPo[r.poId]||0)+r.qty;});
  Object.keys(perPo).forEach(function(id){
    const q=perPo[id];if(q<=0)return;
    const v=qcrpVendorsOf(po[id]);
    if(!v.length){none+=q;return;}
    if(v.length>1)multi++;
    v.forEach(function(x){const e=g[x]||(g[x]={label:x,qty:0});e.qty+=q;});
  });
  return{groups:_qcrpSortDesc(Object.keys(g).map(function(k){return g[k];})),noVendor:none,multiPos:multi};
}

/* Card 3. Rework turnaround: days from the sort row that sent pieces to rework (`src` of the result row) to the result row. A result that was undone
   does not count. In rework now = pieces sent out and not yet given a result, per size never below zero, all time (not the period). */
function qcrpRework(pos,now,days){
  const from=qcrpFrom(now,days),res=[];let unmatched=0;
  const per={};
  let nowPieces=0,nowPos=0;
  qcrpNew(pos).forEach(function(p){
    const list=Array.isArray(p.qcDispositions)?p.qcDispositions:[],byId={},voided={};
    list.forEach(function(r){if(r&&typeof r.id==='string'){byId[r.id]=r;if(r.voidOf&&r.id.indexOf('QCV-')===0)voided[r.id.slice(4)]=1;}});
    list.forEach(function(r){
      if(!r||r.voidOf||QCRP_REWORK_IN.indexOf(r.kind)<0||voided[r.id])return;
      const ms=qcrpMs(r.ts);if(!isFinite(ms)||ms<from||ms>now+QCRP_DAY)return;
      const s=r.src!==undefined?byId[r.src]:null,sm=s?qcrpMs(s.ts):NaN;
      if(!isFinite(sm)||ms<sm){unmatched++;return;}
      const d=(ms-sm)/QCRP_DAY;
      res.push({poId:p.id,code:p.code||'',days:d});
      const e=per[p.id]||(per[p.id]={poId:p.id,code:p.code||'',n:0,sum:0,slowest:0});
      e.n++;e.sum+=d;if(d>e.slowest)e.slowest=d;
    });
    const out={},back={};
    list.forEach(function(r){
      if(!r)return;const q=_qcrpQty(r);if(!isFinite(q))return;const z=r.size||'';
      if(QCRP_REWORK_OUT.indexOf(r.kind)>-1)out[z]=(out[z]||0)+q;
      else if(QCRP_REWORK_IN.indexOf(r.kind)>-1)back[z]=(back[z]||0)+q;
    });
    let here=0;Object.keys(out).forEach(function(z){here+=Math.max(0,out[z]-(back[z]||0));});
    if(here>0){nowPieces+=here;nowPos++;}
  });
  const n=res.length,sum=res.reduce(function(a,x){return a+x.days;},0);
  let slow=null;res.forEach(function(x){if(!slow||x.days>slow.days)slow=x;});
  return{n:n,avg:n?sum/n:null,slowest:slow?{days:slow.days,poId:slow.poId,code:slow.code}:null,unmatched:unmatched,inNow:nowPieces,inNowPos:nowPos,
    perPo:Object.keys(per).map(function(k){const e=per[k];return{poId:e.poId,code:e.code,n:e.n,avg:e.sum/e.n,slowest:e.slowest};}).sort(function(a,b){return b.avg-a.avg||(a.poId<b.poId?-1:1);})};
}

/* Card 4. Short counts closed: closed receiving records with a close_short override, or a close that ended short, closed inside the period.
   causeLabels: {cause: text}. Newest first. */
function qcrpShorts(recons,now,days,causeLabels){
  const from=qcrpFrom(now,days),C=causeLabels||{},out=[];
  (Array.isArray(recons)?recons:[]).forEach(function(r){
    if(!r||r.status!=='closed'||typeof r.closedAt!=='number'||r.closedAt<from||r.closedAt>now+QCRP_DAY)return;
    const t=r.closeVerdict&&r.closeVerdict.total,want=t?(t.lost?t.expected:t.cut):null,short=t&&typeof want==='number'&&typeof t.recv==='number'?Math.max(0,want-t.recv):null;
    const ov=(Array.isArray(r.overrides)?r.overrides:[]).filter(function(x){return x&&x.kind==='close_short'&&x.at===r.closedAt;}).slice(-1)[0]||null;
    if(!ov&&!(short>0))return;
    out.push({poId:String(r.poId||r.fbKey||''),short:short,cause:ov&&ov.cause?(C[ov.cause]||ov.cause):'',reason:ov&&ov.reason?String(ov.reason):(r.closeVerdict&&r.closeVerdict.dropReason?String(r.closeVerdict.dropReason):''),at:r.closedAt});
  });
  return out.sort(function(a,b){return b.at-a.at;});
}

/* Card 5. Vendor scorecard: only what the data holds. checked = pieces QC sorted (passed and not) in the period; defects = pieces found; rate only when
   checked >= QCRP_RATE_MIN; shorts = short counts closed in the period on POs that name the vendor. One PO with two vendors counts under each. */
function qcrpScorecard(rows,pos,shorts){
  const po={};qcrpNew(pos).forEach(function(p){po[p.id]=p;});
  const g={},chk={},def={};
  rows.forEach(function(r){
    if(QCRP_CHECKED_KINDS.indexOf(r.kind)>-1)chk[r.poId]=(chk[r.poId]||0)+r.qty;
    if(QCRP_DEFECT_KINDS.indexOf(r.kind)>-1)def[r.poId]=(def[r.poId]||0)+r.qty;
  });
  const put=function(id,f){qcrpVendorsOf(po[id]).forEach(function(v){const e=g[v]||(g[v]={vendor:v,checked:0,defects:0,shorts:0,pos:{}});e.pos[id]=1;f(e);});};
  Object.keys(chk).forEach(function(id){put(id,function(e){e.checked+=chk[id];});});
  Object.keys(def).forEach(function(id){put(id,function(e){e.defects+=def[id];});});
  (shorts||[]).forEach(function(s){put(s.poId,function(e){e.shorts++;});});
  return Object.keys(g).map(function(k){
    const e=g[k];
    return{vendor:e.vendor,pos:Object.keys(e.pos).length,checked:e.checked,defects:e.defects,shorts:e.shorts,rate:e.checked>=QCRP_RATE_MIN?e.defects/e.checked:null};
  }).sort(function(a,b){return b.defects-a.defects||(a.vendor<b.vendor?-1:1);});
}

/* Card 9. The same fault on one PO QCRP_REPEAT times or more (sort entries that stand, not pieces). -> [{poId, fault, times}] */
function qcrpRepeats(rows){
  const net={};
  _qcrpDefectRows(rows).forEach(function(r){const k=r.poId+'|'+(r.fault||'none')+'|'+r.dispId+'|'+r.kind;net[k]=(net[k]||0)+r.qty;});
  const cnt={};
  Object.keys(net).forEach(function(k){if(net[k]<=0)return;const a=k.split('|'),key=a[0]+'|'+a[1];cnt[key]=(cnt[key]||0)+1;});
  return Object.keys(cnt).filter(function(k){return cnt[k]>=QCRP_REPEAT;}).map(function(k){const a=k.split('|');return{poId:a[0],fault:a[1],times:cnt[k]};}).sort(function(a,b){return b.times-a.times||(a.poId<b.poId?-1:1);});
}

/* The weekly summary as text, from the last 7 days and real numbers only. No send. */
function qcrpSummary(pos,now,labels){
  const all=qcrpRows(pos).rows,w=qcrpInPeriod(all,now,7),f=qcrpByFault(w,labels),sh=qcrpShape(f.records);
  if(sh==='empty')return'No defects were recorded in the last 7 days.';
  const lines=[f.total+' piece'+(f.total===1?'':'s')+' found in '+f.records+' sort record'+(f.records===1?'':'s')+' in the last 7 days.'];
  if(sh==='few')return lines.join(' ')+' Too few records to rank faults or vendors.';
  const top=f.groups.filter(function(g){return g.key!=='none';})[0];   // "Not recorded" is never named the top fault
  if(top)lines.push('Top fault: '+top.label+', '+top.qty+' pieces.');
  const v=qcrpByVendor(w,pos).groups[0];
  if(v)lines.push('Most pieces on a PO of: '+v.label+', '+v.qty+' pieces (the vendor of the PO, not of the fault).');
  const rp=qcrpRepeats(w).filter(function(x){return x.fault!=='none';})[0];
  if(rp)lines.push('Repeat: '+((labels&&labels[rp.fault])||rp.fault)+' '+rp.times+' times on '+rp.poId+'.');
  return lines.join(' ');
}

// One call for the page: everything above for one period.
function qcrpBuild(pos,recons,now,days,o){
  const x=o||{},d=qcrpPeriod(days),all=qcrpRows(pos),rows=qcrpInPeriod(all.rows,now,d);
  const shorts=qcrpShorts(recons,now,d,x.causes);
  const fault=qcrpByFault(rows,x.labels);
  return{days:d,skipped:all.skipped,records:qcrpRecords(_qcrpDefectRows(rows)),shape:qcrpShape(qcrpRecords(_qcrpDefectRows(rows))),
    sorted:rows.filter(function(r){return QCRP_CHECKED_KINDS.indexOf(r.kind)>-1;}).reduce(function(a,r){return a+r.qty;},0),
    fault:fault,article:qcrpByArticle(rows),vendor:qcrpByVendor(rows,pos),rework:qcrpRework(pos,now,d),shorts:shorts,
    scorecard:qcrpScorecard(rows,pos,shorts),repeats:qcrpRepeats(rows),summary:qcrpSummary(pos,now,x.labels)};
}

// who may open the page: by role word (qcsRole), never by name
function qcrpRoleOk(role){return role==='manager'||role==='opsmgr'||role==='owner';}
