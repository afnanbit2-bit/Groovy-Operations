/* QC flow v1, Reports (manager, Operations Manager, owner): the page. All sums are in js/qc-v1-reports-core.js (qcrp*).
   The POs and receiving records are the ones the QC pages already hold, filtered in memory by the period. The claims and the hygiene week come from the loaders of their
   own modules (qclaimdLoad in js/qc-claims-data.js, qchygRead in js/qc-v1-hygiene.js), found with a typeof check at draw time: no Firestore call is made in this file.
   A source that is not in the running build gets one line saying so; a source that is there and empty gets words, never a zero that looks measured. */

let _qcrpvDays=QCRP_PERIOD_DEFAULT;
const QCRPV_TONE=Object.freeze({main:'var(--q-chart-2,#c2410c)',ink:'var(--q-chart-1,#1a1a1a)',alt:'var(--q-chart-4,#b45309)',rest:'var(--q-chart-3,#8a8a8a)',none:'var(--q-chart-5,#6b6b6b)'});
let _qcrpvTip=null;
const QCRPV_CLAIMS_MS=60000;
let _qcrpvC={user:'',state:'',rows:[],error:'',at:0,busy:false,turn:0},_qcrpvPollT=0,_qcrpvPolls=0;
// claims: one read of the claims record per minute at most, kept in memory; a change of period only filters it. state: none (no loader in this build) | loading | ok | error
function _qcrpvClaims(){
  const u=typeof _qcsUser==='function'?_qcsUser():'';
  if(_qcrpvC.user!==u)_qcrpvC={user:u,state:'',rows:[],error:'',at:0,busy:false,turn:0};
  const C=_qcrpvC;
  if(typeof qclaimdLoad!=='function')return{state:'none',rows:[],error:''};
  if(!C.busy&&(!C.state||Date.now()-C.at>=QCRPV_CLAIMS_MS)){
    const turn=++C.turn;C.busy=true;if(!C.state)C.state='loading';
    Promise.resolve().then(function(){return qclaimdLoad();}).then(function(rows){if(turn!==C.turn)return;C.rows=Array.isArray(rows)?rows:[];C.state='ok';C.error='';},
      function(e){if(turn!==C.turn)return;C.state='error';C.error='The claims could not be read'+(e&&e.message?' ('+e.message+')':'')+'.';}).then(function(){
      if(turn!==C.turn)return;C.busy=false;C.at=Date.now();   // an error is kept a minute too, so a repaint does not read again at once
      if(typeof qcsHere==='function'&&qcsHere('rep'))qcsRepaint();
    });
  }
  return{state:C.state,rows:C.rows,error:C.error};
}
// hygiene: qchygRead keeps its own minute and reads the policy and 7 days one document at a time. It repaints only its own screens, so this page polls while it loads.
function _qcrpvHygiene(now){
  if(typeof qchygRead!=='function'||typeof qchygWeekRows!=='function')return{state:'none',rows:[],error:'',holRead:true};
  const P=qchygRead();
  if(P.state==='loading'||P.busy||!P.state){
    if(!_qcrpvPollT&&_qcrpvPolls<25)_qcrpvPollT=setTimeout(function(){_qcrpvPollT=0;_qcrpvPolls++;if(typeof qcsHere==='function'&&qcsHere('rep'))qcsRepaint();},600);
    return{state:'loading',rows:[],error:'',holRead:true};
  }
  _qcrpvPolls=0;
  if(P.state!=='ok'||!P.policy)return{state:'error',rows:[],error:P.error||'The hygiene check could not be read.',holRead:true};
  return{state:'ok',rows:qchygWeekRows(P.today,P.recs,P.policy,now,P.hol),error:'',holRead:P.holRead!==false};
}
function _qcrpvRs(n){return'Rs '+String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g,',');}

function _qcrpvSvg(tag,at){
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
  Object.keys(at||{}).forEach(function(k){n.setAttribute(k,String(at[k]));});
  return n;
}
function _qcrpvPl(n,one,many){return n+' '+(n===1?one:many);}
function _qcrpvDaysText(d){return(Math.round(d*10)/10)+' '+(Math.round(d*10)/10===1?'day':'days');}

/* One horizontal bar chart: rows [{label, qty, tone}], unit 'pieces'. Bars have rounded ends, thin gridlines, the value at the bar's end, and a tooltip
   (title and value) on hover or tap. The drawing is hidden from a screen reader; a table with the same numbers is read instead. */
function qcrpvChart(title,rows,unit){
  const wrap=qcsEl('div','qcs-chart'),max=rows.reduce(function(a,r){return Math.max(a,r.qty);},0)||1;
  wrap.setAttribute('role','group');
  wrap.setAttribute('aria-label',title+': '+rows.map(function(r){return r.label+' '+r.qty;}).join(', '));
  const tip=qcsEl('div','qcs-ctip');tip.hidden=true;tip.setAttribute('role','status');
  const plot=qcsEl('div','qcs-cplot');plot.setAttribute('aria-hidden','true');
  const hide=function(){tip.hidden=true;};
  rows.forEach(function(r){
    const row=qcsEl('div','qcs-crow'),lab=qcsEl('div','qcs-clab',r.label);
    const svg=_qcrpvSvg('svg',{class:'qcs-cbar',width:'100%',height:24,focusable:'false'});
    [0,25,50,75,100].forEach(function(g){svg.appendChild(_qcrpvSvg('line',{class:'qcs-cgrid',x1:(g*0.82)+'%',x2:(g*0.82)+'%',y1:0,y2:24}));});
    const w=Math.max(1.5,r.qty*82/max);
    svg.appendChild(_qcrpvSvg('rect',{class:'qcs-cfill',x:0,y:4,width:w+'%',height:16,rx:5,ry:5,fill:QCRPV_TONE[r.tone||'main']}));
    const t=_qcrpvSvg('text',{class:'qcs-cval',x:(w+1)+'%',dx:4,y:16});
    t.textContent=String(r.qty);svg.appendChild(t);
    row.appendChild(lab);row.appendChild(svg);plot.appendChild(row);
    const show=function(){
      _qcsClear(tip);tip.appendChild(qcsEl('b','qcs-ctt',r.label));tip.appendChild(qcsEl('span','',r.qty+' '+unit));
      tip.style.top=(row.offsetTop||0)+'px';tip.hidden=false;
    };
    row.addEventListener('pointerenter',show);row.addEventListener('pointerleave',hide);
    row.addEventListener('click',function(e){if(!tip.hidden&&tip.firstChild&&tip.firstChild.textContent===r.label){hide();}else show();if(e&&e.stopPropagation)e.stopPropagation();});
  });
  wrap.appendChild(plot);wrap.appendChild(tip);
  const tb=qcsEl('table','qcs-sr',[qcsEl('caption','',title),qcsEl('thead','',qcsEl('tr','',[qcsEl('th','','Item'),qcsEl('th','',unit)])),
    qcsEl('tbody','',rows.map(function(r){return qcsEl('tr','',[qcsEl('td','',r.label),qcsEl('td','',String(r.qty))]);}))]);
  wrap.appendChild(tb);
  return wrap;
}
// groups [{label, qty}] -> chart rows: the top 8 and the rest as "Other"
function _qcrpvRank(groups,tone,noneKey){
  const t=qcrpTop(groups),rows=t.shown.map(function(g){return{label:g.label,qty:g.qty,tone:g.key&&g.key===noneKey?'none':tone};});
  if(t.rest)rows.push({label:'Other ('+_qcrpvPl(t.rest.count,'more','more')+')',qty:t.rest.qty,tone:'rest'});
  return rows;
}
// 0: words. 1 to 5: counts in a table, no bars. More: the chart.
function _qcrpvList(title,groups,records,days,tone,noneKey,unit,what){
  const sh=qcrpShape(records);
  if(sh==='empty')return qcsEmpty('Nothing recorded','No '+what+' in the last '+days+' days.');
  if(sh==='few')return qcsEl('div','',[qcsTable([{k:'l',label:title},{k:'q',label:unit,num:true}],groups.map(function(g){return{l:g.label,q:String(g.qty)};})),
    qcsEl('p','qcs-ro',_qcrpvPl(records,'record','records')+' so far. Too few to rank.')]);
  return qcrpvChart(title,_qcrpvRank(groups,tone,noneKey),unit);
}

function _qcrpvFault(host,B){
  const f=B.fault,c=qcsCard({title:'Defects by fault type',desc:'Pieces QC found in the last '+B.days+' days, before dispatch. An older row without a fault type is counted as "Not recorded".'});
  c.appendChild(_qcrpvList('Fault type',f.groups,f.records,B.days,'main','none','pieces','faults recorded'));
  if(f.otherTexts.length)c.appendChild(qcsEl('p','qcs-ro','Other, in the checker\'s words: '+f.otherTexts.map(function(x){return x.label+' ('+x.qty+')';}).join(', ')+'.'));
  host.appendChild(c);
}
function _qcrpvWho(host,B){
  const c=qcsCard({title:'Defects by article and by vendor',desc:'Pieces found in the last '+B.days+' days.'});
  const f=B.fault.records;
  c.appendChild(qcsEl('div','qcs-lbl','By article'));
  c.appendChild(_qcrpvList('Article',B.article,f,B.days,'ink',null,'pieces','defects recorded'));
  c.appendChild(qcsEl('div','qcs-lbl','By vendor'));
  const vg=B.vendor.groups.map(function(g){return{label:g.label+(g.rowQty>0&&g.poQty>0?' (part PO vendor)':g.poQty>0?' (PO vendor)':''),qty:g.qty};});
  c.appendChild(_qcrpvList('Vendor',vg,vg.length?f:0,B.days,'alt',null,'pieces','defects on a PO with a named vendor'));
  const v=B.vendor,named=v.groups.some(function(g){return g.rowQty>0;});
  c.appendChild(qcsEl('p','qcs-ro',(named?'A line with no mark is the vendor written when the fault was found. "PO vendor" is the PO\'s vendor, used where none was written. ':'The vendor is the PO\'s vendor, not the vendor of each fault. ')+(v.multiPos?_qcrpvPl(v.multiPos,'PO has','POs have')+' more than one vendor and count under each, so the lines add up to more than the total. ':'')+
    (v.noVendor?_qcrpvPl(v.noVendor,'piece is','pieces are')+' on POs with no outside vendor and not in this list.':'')));
  host.appendChild(c);
}
function _qcrpvRework(host,B){
  const r=B.rework,c=qcsCard({title:'Rework turnaround',desc:'Days from the sort that sent pieces to rework to the result recorded, in the last '+B.days+' days.'});
  c.appendChild(qcsTiles([{label:'Average',n:r.n?_qcrpvDaysText(r.avg):'-'},{label:'Slowest',n:r.slowest?_qcrpvDaysText(r.slowest.days):'-',kind:r.slowest&&r.slowest.days>=5?'warn':''},
    {label:'In rework now',n:r.inNow+(r.inNow===1?' piece':' pieces')}]));
  if(!r.n)c.appendChild(qcsEl('p','qcs-ro','No rework result was recorded in the last '+B.days+' days, so there is no average. "In rework now" counts pieces waiting, whatever the period.'));
  else{
    c.appendChild(qcsEl('p','qcs-ro','Based on '+_qcrpvPl(r.n,'result','results')+'.'+(r.slowest?' Slowest: '+(r.slowest.code||r.slowest.poId)+'.':'')+(r.unmatched?' '+_qcrpvPl(r.unmatched,'result is','results are')+' left out: the sort it came from was not found.':'')));
    if(r.n<=QCRP_FEW)c.appendChild(qcsTable([{k:'p',label:'PO'},{k:'a',label:'Average days',num:true}],r.perPo.map(function(x){return{p:x.code||x.poId,a:String(Math.round(x.avg*10)/10)};})));
    else c.appendChild(qcrpvChart('Average days by PO',r.perPo.slice(0,QCRP_TOP).map(function(x){return{label:x.code||x.poId,qty:Math.round(x.avg*10)/10,tone:'main'};}),'days'));
  }
  host.appendChild(c);
}
function _qcrpvShorts(host,B){
  const c=qcsCard({title:'Short counts closed',desc:'POs closed with a shortfall in the last '+B.days+' days. The reason is what the manager wrote.'}),s=B.shorts;
  c.appendChild(qcsTable([{k:'p',label:'PO'},{k:'s',label:'Short',num:true},{k:'c',label:'Cause'},{k:'r',label:'Reason written'}],s.slice(0,20).map(function(x){
    return{p:x.poId,s:x.short===null?'not recorded':String(x.short),c:x.cause||'not recorded',r:x.reason||'not recorded'};}),{empty:'No short count was closed in the last '+B.days+' days.'}));
  if(s.length>20)c.appendChild(qcsEl('p','qcs-ro','And '+(s.length-20)+' more, older ones.'));
  host.appendChild(c);
}
function _qcrpvScore(host,B,cs){
  const c=qcsCard({title:'Vendor scorecard',desc:'Checked is the pieces QC sorted in the last '+B.days+' days on POs naming the vendor. A rate needs at least '+QCRP_RATE_MIN+' checked pieces.'});
  const withC=!!B.claims;
  const cols=[{k:'v',label:'Vendor (PO)'},{k:'p',label:'POs',num:true},{k:'c',label:'Checked',num:true},{k:'d',label:'Defects',num:true},{k:'r',label:'Rate',num:true},{k:'s',label:'Short counts',num:true}];
  if(withC)cols.push({k:'o',label:'Claims open',num:true});
  c.appendChild(qcsTable(cols,B.scorecard.map(function(x){
    const r={v:x.vendor,p:String(x.pos),c:String(x.checked),d:String(x.defects),r:x.rate===null?'too few checked':(Math.round(x.rate*1000)/10)+'%',s:String(x.shorts)};
    if(withC)r.o=String(x.claimsOpen);
    return r;}),{empty:'No PO with a named vendor was sorted or closed short in the last '+B.days+' days.'}));
  if(!withC)c.appendChild(qcsEl('p','qcs-ro',cs.state==='none'?'Claims open is not shown: the claims record is not in this version of the app yet.':cs.state==='error'?'Claims open is not shown: the claims could not be read.':'Claims open is shown when the claims have been read.'));
  c.appendChild(qcsEl('p','qcs-ro','One PO with two vendors counts under each. Claims open counts every claim still standing against the vendor, whatever its date.'));
  host.appendChild(c);
}
function _qcrpvNote(host,title,text,retry){
  const c=qcsCard({title:title});
  c.appendChild(qcsEl('p','qcs-ro',text));
  if(retry)c.appendChild(qcsBtn('Try again',{kind:'outline',on:retry}));
  host.appendChild(c);
}
function _qcrpvClaimsCard(host,B,cs){
  const title='Claims against vendors';
  if(cs.state==='none')return _qcrpvNote(host,title,'The claims record is not in this version of the app yet, so no claim figure is shown.');
  if(cs.state==='loading'||!cs.state)return _qcrpvNote(host,title,'Reading the claims.');
  if(cs.state==='error')return _qcrpvNote(host,title,cs.error,function(){_qcrpvC.at=0;_qcrpvC.state='';qcsRepaint(true);});
  const X=B.claims,c=qcsCard({title:title,desc:'Claims sent to an owner in the last '+B.days+' days. Asked is what QC claimed, deducted is what was taken off the bills, open is still waiting.'});
  if(!X.records){
    c.appendChild(qcsEmpty('No claims','No claim was sent to an owner in the last '+B.days+' days.'));
  }else{
    const m=X.money,cols=[{k:'v',label:'Vendor'},{k:'n',label:'Claims',num:true},{k:'a',label:'Pieces asked',num:true},{k:'d',label:'Deducted',num:true},{k:'o',label:'Open',num:true}];
    if(m)cols.push({k:'ra',label:'Rs asked',num:true},{k:'rd',label:'Rs deducted',num:true},{k:'ro',label:'Rs open',num:true});
    const line=function(e,name){
      const r={v:name,n:String(e.claims),a:String(e.asked),d:String(e.deducted),o:String(e.open)};
      if(m){r.ra=_qcrpvRs(e.askedMoney);r.rd=_qcrpvRs(e.deductedMoney);r.ro=_qcrpvRs(e.openMoney);}
      return r;
    };
    c.appendChild(qcsTable(cols,X.vendors.map(function(e){return line(e,e.vendor);}).concat(X.vendors.length>1?[line(X.totals,'All vendors')]:[])));
    c.appendChild(qcsEl('p','qcs-ro','Pieces are the pieces on the claims. '+(X.totals.rejected?_qcrpvPl(X.totals.rejected,'piece was','pieces were')+' asked and rejected, and counted in none of deducted or open. ':'')+
      (m?(X.totals.unpriced?_qcrpvPl(X.totals.unpriced,'claim has','claims have')+' no rate yet and is not in the Rs figures. ':''):'Rupee amounts are shown to the owners only. ')));
  }
  if(X.drafts)c.appendChild(qcsEl('p','qcs-ro',_qcrpvPl(X.drafts,'draft claim is','draft claims are')+' not sent yet and not counted.'));
  host.appendChild(c);
}
function _qcrpvHygCard(host,B,hs){
  const title='Hygiene, this week';
  if(hs.state==='none')return _qcrpvNote(host,title,'The hygiene check is not in this version of the app yet, so no hygiene figure is shown.');
  if(hs.state==='loading')return _qcrpvNote(host,title,'Reading the hygiene check.');
  if(hs.state==='error')return _qcrpvNote(host,title,hs.error);
  const H=B.hygiene,c=qcsCard({title:title,desc:'The QC manager\'s daily room check, the last 7 days. Sundays and public holidays are not counted.'});
  if(!H.counted){
    c.appendChild(qcsEmpty(H.due?'Today\'s check is due':'No check was due','No working day in the last 7 days has a finished or missed check yet.'));
  }else{
    c.appendChild(qcsTiles([{label:'Days done',n:H.done+' of '+H.counted},{label:'Missed',n:String(H.missed),kind:H.missed?'warn':''},{label:'Late',n:String(H.late),kind:H.late?'warn':''},{label:'Items not ok',n:String(H.itemsNotOk),kind:H.itemsNotOk?'warn':''}]));
    c.appendChild(qcsEl('p','qcs-sum',H.text));
    if(H.due)c.appendChild(qcsEl('p','qcs-ro','Today\'s check is not due yet and is not counted.'));
  }
  if(!hs.holRead)c.appendChild(qcsEl('p','qcs-ro','Public holidays could not be read, so a holiday may show here as a missed day.'));
  host.appendChild(c);
}
function _qcrpvSummary(host,B){
  const c=qcsCard({title:'Weekly defect summary, preview',desc:'What the weekly note would say, from the last 7 days and real numbers only.'});
  c.appendChild(qcsEl('p','qcs-sum',B.summary));
  c.appendChild(qcsEl('p','qcs-ro','Preview only. Nothing is sent from this page.'));
  host.appendChild(c);
}

function _qcrpvReports(host){
  const u=typeof qcsRole==='function'?qcsRole():null;
  host.appendChild(qcsHead('Reports','رپورٹس','For the QC manager, Operations Manager and Owner. Every number comes from what QC has already recorded, and nothing is shown as zero when it was never recorded.'));
  if(!(qcrpRoleOk(u)||u==='viewer')){host.appendChild(qcsEmpty('Not for your role','This page is for the QC manager, the Operations Manager and the Owners.'));return;}
  host.appendChild(qcsSeg({label:'Period',value:String(_qcrpvDays),options:QCRP_PERIODS.map(function(d){return{v:String(d),label:'Last '+d+' days'};}),
    on:function(v){_qcrpvDays=qcrpPeriod(v);qcsRepaint(true);}}));
  const d=typeof _qcsReadState==='function'?_qcsReadState():{state:'loading',error:''};
  if(!qcsDataGate(host,d))return;
  if(d.p.truncated||d.rc.truncated)host.appendChild(qcsAlert('warn','Not complete','The list of POs or receiving records was cut at its limit, so older figures may be missing.'));
  const now=_qcsNow(),cs=_qcrpvClaims(),hs=_qcrpvHygiene(now);
  const B=qcrpBuild(d.p.rows,d.rc.rows,now,_qcrpvDays,{labels:QCS_FAULT_LABELS,causes:typeof QCD_CLOSE_CAUSE_LABELS!=='undefined'?QCD_CLOSE_CAUSE_LABELS:{},
    claims:cs.state==='ok'?cs.rows:undefined,showMoney:u==='owner',hygieneRows:hs.state==='ok'?hs.rows:undefined});
  if(B.skipped)host.appendChild(qcsAlert('warn',_qcrpvPl(B.skipped,'row','rows')+' not counted','A sort row had no readable time or number and was left out, not guessed.'));
  const stack=qcsEl('div','qcs-rbox');
  _qcrpvFault(stack,B);_qcrpvWho(stack,B);_qcrpvRework(stack,B);_qcrpvShorts(stack,B);_qcrpvScore(stack,B,cs);_qcrpvClaimsCard(stack,B,cs);_qcrpvHygCard(stack,B,hs);
  _qcrpvSummary(stack,B);
  host.appendChild(stack);
}

qcsRegister({id:'rep',render:_qcrpvReports});
