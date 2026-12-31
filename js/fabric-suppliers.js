/* fabric-suppliers.js: Accounts > Fabric suppliers, the screen and its reads and saves. Prefix fsp. For Afnan and Ammar only; Afnan enters, Ammar looks and records payments.
   The test login opens the page and is told it cannot see fabric costs: nothing is read for it. Mustafa and everybody else have no menu line, no page and no figure (and the rule of fabric_book refuses them).
   Every sum and check is js/fabric-suppliers-core.js (fsc). The frame (mount, bar, Back, dates, dialogs, clicks, one save at a time) is the one of js/vendor-accounts.js, whose tables get this page's lines at the end of this file.
   Reads: the book, the returns (movements "return_out", gate passes "return_vendor"), and the receipts and fabric stock the app holds already. All of them again when they are 12 hours old, or with Refresh: only the server's answer counts, and only when every part came.
   Only this page is drawn again, so typed text, focus and scroll stay. docs/claude/fabric-suppliers.md */
const FSP_PAGE='fabric-suppliers',_FSP_OLD=12*3600000;
const _fsp={book:null,moves:[],passes:[],at:0,stockAt:0,recs:null,stocks:null,recAt:0,back:false,load:'',fail:'',view:'over',supplier:'',tab:'ledger',all:false,filt:'all',open:{},row:{},mine:[],C:null,timer:0};
const _fspOwner=()=>['afnan','ammar'].includes(session&&session.u);
const fspCanSee=()=>_fspOwner()||_vnaQa();
const _fspMay=kind=>fscMay(kind,session&&session.u);

/* ── reading and saving ── */
const _fspJobs=()=>_POS_LOADS.filter(j=>['fabricin','fabric_inventory'].includes(j.name));
/* When the server gave the receipts and rolls the app holds. 0: it did not, or the device answered in its place. */
const _fspStockAt=()=>_fspJobs().some(j=>j.cached)?0:Math.max(_fsp.stockAt,_posLoadAt&&!(_posLoadFailed||[]).includes('fabricin')&&!(_posOptFailed||[]).some(f=>f.name==='fabric_inventory')?_posLoadAt:0);
const _fspAt=()=>Math.min(_fsp.at,_fsp.recAt);
const _fspDue=()=>!_fspStockAt()||Date.now()-_fspAt()>=_FSP_OLD;
const _fspDocs=async q=>_vadServer(await getDocs(q)).docs;
/* All or nothing: no part is put in place before every part has arrived. */
async function _fspRead(stock){
  const at=Date.now(),jobs=stock?_fspJobs():[],id=d=>Object.assign({_id:d.id},d.data());
  const [b,m,p,...got]=await Promise.all([_fspDocs(collection(db,'fabric_book')),_fspDocs(query(collection(db,'fabric_movements'),where('subtype','==','return_out'))),_fspDocs(query(collection(db,'gatepasses'),where('gpReason','==','return_vendor')))].concat(jobs.map(async j=>_vadServer(await j.run()))));
  const book=b.map(d=>d.data());
  _fsp.mine.forEach(d=>{const x=book.find(r=>r.no===d.no);if(!x||x.rev<d.rev||x.rev===d.rev&&d.status==='void')vadPut(book,d);});   // saved here while it was read
  jobs.forEach((j,i)=>{j.apply(got[i]);j.cached=false;});if(stock)_fsp.stockAt=at;
  Object.assign(_fsp,{book,moves:m.map(id),passes:p.map(id),at});
}
/* again: Refresh. Otherwise only what was never read, or is 12 hours old. */
async function _fspOpen(again){
  if(!_fspOwner()||_fsp.load||_vna.busy||_posLoadAt===null)return;   // the app itself is still reading: renderPage comes back here after it
  if(!again&&_fsp.book&&!_fspDue()){_fspCalc();_vnaPaint();_fspDraft();return _fspClock();}
  _fsp.load='on';_fsp.fail='';_vnaPaint();
  try{await _fspRead(again||Date.now()-_fspStockAt()>=_FSP_OLD);}catch(e){_fsp.fail=_vnaWhy(e,'read');}
  _fsp.load='';_fspCalc();
  if(_vnaPg===_FSP_PG){_vnaPaint();_fspDraft();}
  _fspClock();
}
/* A page left open reads again by itself after 12 hours; a hidden one waits until somebody looks. */
const _fspLive=()=>currentPage===FSP_PAGE&&!!_vnaEl('vna')&&!document.hidden;
function _fspClock(){clearTimeout(_fsp.timer);if(_fsp.book)_fsp.timer=setTimeout(()=>{if(_fspLive())_fspOpen();},Math.max(60000,_fspAt()+_FSP_OLD-Date.now()));}
document.addEventListener('visibilitychange',()=>{if(_fspLive()&&_fsp.book&&_fspDue())_fspOpen();});
window.addEventListener('beforeunload',e=>{const D=_vna.dlg;if(Object.values(_fsp.row).some(r=>r.typed)||_vnaPg===_FSP_PG&&D&&JSON.stringify(D.d)!==D.start){e.preventDefault();e.returnValue='';}});

async function _fspSave(w){
  if(w.error)throw new Error(w.error);
  if(!_fspMay(w.data.kind))throw new Error(_fspOwner()?'Only Afnan enters this.':'Only Afnan and Ammar record here.');
  _fspKeep();
  try{await vadCommit([{col:'fabric_book',id:w.id,data:w.data,was:w.was}]);}catch(e){if(e.stale)await _fspRead().catch(x=>{_fsp.fail=_vnaWhy(x,'read');});throw e;}
  vadPut(_fsp.book,w.data);_fsp.mine.push(w.data);return w.data;
}
/* All the figures, worked out from what the server gave. Receipts and rolls the device gave in its place are left alone: the last good ones stay. */
function _fspCalc(){
  const at=_fspStockAt();if(at)Object.assign(_fsp,{recs:allFabricIn,stocks:allFabricInventory,recAt:at});
  if(!_fsp.book||!_fsp.recs)return;
  const o={book:_fsp.book,receipts:_fsp.recs.map(fscReceipt),stocks:_fsp.stocks,moves:_fsp.moves,passes:_fsp.passes,today:vacToday()},returns=fscReturns(o);
  _fsp.C={o,returns,wait:returns.filter(r=>!r.row&&!r.before),price:fscToPrice(o),flags:fscFlags(o,returns),worth:fscWorth(o),loose:fscLoose(_fsp.book,o.receipts.concat(returns.map(r=>({supplier:r.text}))))};
}

/* ── typed and not saved: kept for this tab under the user's name, so a reload loses nothing. A save, closing the dialog and signing out clear it. Never localStorage ── */
const _FSP_KEPT='gv-fsp-',_fspSent=r=>[r.ts,(r.edits[r.edits.length-1]||{}).at||0].join();
try{if(!sessionStorage.getItem('u'))Object.keys(sessionStorage).filter(k=>k.startsWith(_FSP_KEPT)).forEach(k=>sessionStorage.removeItem(k));}catch(_){}   // every way out of the app takes 'u' away and loads it again
function _fspKeep(){
  if(!_fsp.back||!session)return;   // not before the old text was put back
  const D=_vna.dlg,rows={},w=D&&D.w&&!D.w.error&&D.w;
  Object.keys(_fsp.row).forEach(k=>{const S=_fsp.row[k];if(S.typed&&S.d.rate)rows[k]=S.d.rate;});
  const dlg=D&&JSON.stringify(D.d)!==D.start?{type:D.type,id:D.id,d:D.d,start:D.start,up:D.up||null,rev:(_vnaRowOf(D.id)||{}).rev||0,sent:w?[w.id,_fspSent(w.data)]:null,view:_fsp.view,supplier:_fsp.supplier}:null;
  try{if(dlg||Object.keys(rows).length)sessionStorage.setItem(_FSP_KEPT+session.u,JSON.stringify({rows,dlg}));else sessionStorage.removeItem(_FSP_KEPT+session.u);}catch(_){}
}
function _fspDraft(){
  if(_fsp.back||!_fsp.C)return;
  let x=null;try{x=JSON.parse(sessionStorage.getItem(_FSP_KEPT+session.u));}catch(_){}
  _fsp.back=true;if(!x)return;
  Object.keys(x.rows).forEach(k=>{if(_fsp.C.price.some(r=>r.id===k))_fsp.row[k]={d:{rate:x.rows[k]},typed:true,err:''};});
  const k=x.dlg,sent=k&&k.sent&&_fsp.book.find(d=>d.no===k.sent[0]);
  if(sent&&_fspSent(sent)===k.sent[1])showToast('What you were saving before is saved.');   // only its answer was lost
  else if(k&&!_vna.dlg){
    const old=_vnaRowOf(k.id),was=[_fsp.view,_fsp.supplier],D={type:k.type,id:k.id,d:k.d,start:k.start,up:k.up,err:old&&old.rev!==k.rev?'Somebody else changed this. Look at it again, then save.':'',field:''};
    Object.assign(_fsp,{view:k.view,supplier:k.supplier});
    try{if(!_FSP_PG.still(D))throw 0;_vna.dlg=D;_VNA_DLG[D.type](D);}catch(_){_vna.dlg=null;[_fsp.view,_fsp.supplier]=was;showToast('What you were typing was entered or removed by somebody else, so it is not open any more.','warn');}
  }
  _vnaPaint();const box=_vnaEl('vna-dlg');if(_vna.dlg&&box&&!box.open)box.showModal();
}

/* ── words ── */
const _fspU=u=>u==='m'?'metre':u;
const _fspN=n=>fscQty(n).toLocaleString('en-US',{maximumFractionDigits:2});
const _fspQ=(n,u)=>_fspN(n)+' '+u;
const _fspS=no=>_fsp.book.find(d=>d.no===no&&d.kind==='supplier');
const _fspHow=m=>VAC_METHODS.find(x=>x[0]===m)[2];
const _fspWhat=r=>({purchase:()=>`${r.fab}, ${r.fabric}`,back:()=>`Went back, ${r.fabric}`,payment:()=>_fspHow(r.method),adjust:()=>'Adjustment',supplier:()=>'Owed at the start',rate:()=>'Price of '+r.fabric})[r.kind]();
const _fspRate=r=>`${_fspQ(r.qty,r.unit)} at ${_vnaRate(r.rate)} a ${_fspU(r.unit)}`;
const _fspBack=r=>r.src.startsWith('GP')?'Gate pass '+r.src:'Returns tab';
const _fspLeft=n=>n<0?`${_vnaRs(-n)}<span class="vna-sub">paid ahead</span>`:_vnaRs(n);
const _fspSay='Fabric by the day it came in or went back, payments by their own day.';
const _fspState=f=>({moving:`<span class="vna-chip paid">${_vnaI('ok')}Moving</span>`,dead:`<span class="vna-chip fsp-dead">${_vnaI('warn')}Dead</span>`,unknown:`<span class="vna-chip need">${_vnaI('clock')}Date not known</span>`})[f.state];
const _fspDays=n=>n===null?'Not known':n?_vnaMany(n,'day')+' ago':'Today';

/* ── the page ── */
const _FSP_VIEW={over:'Overview',price:'Prices to enter',worth:'Fabric worth'};
const _fspName=()=>_fsp.view==='supplier'&&_fsp.book?(_fspS(_fsp.supplier)||{}).name||'':_FSP_VIEW[_fsp.view]||'';
const _fspBar=()=>_vnaBarOf(_fsp.view==='over'?['<b aria-current="page">Fabric suppliers</b>']:[_vnaB('fgo','over','Fabric suppliers','vna-link'),`<b aria-current="page">${_vnaEsc(_fspName())}</b>`],_fsp.view==='over'?'':(_vnaHist()||{}).up||_FSP_VIEW.over);
function _fspHead(){
  const t=_fspAt(),d=t?new Date(t):null,time=d?(vacToday(t)===vacToday()?'':_vnaDay(vacToday(t))+', ')+d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Karachi'}):'';
  const right=`<span class="vna-small vna-mute vna-read"><span role="status">${_fsp.load?'Reading':time?'Updated '+time:''}</span>${_vnaB('fagain','','Refresh','vna-btn',_fsp.load?' disabled':'')}</span>`;
  const s=_fsp.view==='supplier'&&_fsp.book&&_fspS(_fsp.supplier),C=_fsp.C;
  const err=_fsp.fail?`<div class="vna-note" role="alert" data-k="fail">${_vnaI('warn',18)}<p>${C?'Could not refresh. ':''}${_vnaEsc(_fsp.fail)}${C?` These are the figures of ${time}.`:''}</p>${_vnaB('fagain','','Try again')}</div>`:'';
  if(s){
    // on a phone all but the payment stand in "More" (css)
    const more=[['fexcel','Export to Excel','']].concat(_fspMay('supplier')?[['fsup','Edit supplier',s.no],['fadj','Adjust','']]:[]);
    return _fspBar()+_vnaHead(_vnaEsc(s.name),`From ${_vnaDay(s.date)}.${s.names.length?' Also written '+s.names.map(_vnaEsc).join(', ')+'.':''}`,!C?'':`<div class="vna-acts2 vna-vacts">${more.map(([k,t,id])=>_vnaB(k,id,t,'vna-btn vna-wide',k==='fexcel'&&_vna.busy==='excel'?' disabled':'')).join('')}${_vnaB('fpay','','Record payment','vna-btn vna-main')}<span class="vna-narrow">${_vnaMenu('acts',s.name,more)}</span></div>`)+err+`<div class="vna-line">${C?_vnaDates(_fspSay):''}<span class="vna-grow"></span>${right}</div>`;
  }
  const n=C?C.price.filter(r=>r.need).length+C.wait.length:0;
  return _fspBar()+_vnaHead('Fabric suppliers','Only Afnan and Ammar see this.',right)+err+(C?`<div class="vna-togs" role="group" aria-label="Show">${Object.entries(_FSP_VIEW).map(([k,t])=>_vnaTog('fgo',k,t+(k==='price'&&n?` (${n})`:''),_fsp.view===k)).join('')}</div>`:'');
}
function _fspHTML(){
  if(!_fspOwner())return _fspBar()+_vnaHead('Fabric suppliers','')+'<div class="vna-card vna-pad vna-stop"><p>This login can\'t see fabric costs.</p></div>';
  if(!_fsp.C)return _fspHead()+(_fsp.fail?'':'<div class="vna-card vna-pad vna-wait" aria-hidden="true"><i></i><i></i><i></i><i></i></div>');
  return _fspHead()+({price:_fspPriceHTML,worth:_fspWorthHTML}[_fsp.view]||(_fsp.view==='supplier'&&_fspS(_fsp.supplier)?_fspSupplierHTML:_fspOverHTML))();
}
const _fspNote=(k,text,btns)=>`<div class="vna-note" data-k="${_vnaEsc(k)}">${_vnaI('warn',18)}<p>${text}</p>${btns||''}</div>`;
/* What a saved price or credit no longer agrees with. vendor '' = all. */
const _fspFlagHTML=vendor=>_fsp.C.flags.filter(f=>!vendor||f.row.vendor===vendor).map(f=>_fspNote('g'+f.row.no,`<b>${_vnaEsc(_fspWhat(f.row))}: ${_vnaRs(f.row.amount)} was entered.</b> ${f.why.map(_vnaEsc).join('. ')}.`,!_fspMay('purchase')?'':f.gone?_vnaB('ffix',f.row.no,f.row.kind==='back'?'Take the credit off':'Void this price')
  :f.row.kind==='purchase'&&!f.now.sup?_vnaB('fsup',f.now.supplier,'Set its supplier'):_vnaB('ffix',f.row.no,'Use the new details')+(f.row.kind==='back'||f.now.sup.no===f.row.vendor?_vnaB('fkeep',f.row.no,f.row.kind==='back'?'Keep the credit':'Keep the bill'):''))).join('');
const _fspTile=(name,val,sub,go,cls)=>`<${go?`button type="button" data-a="ffilt" data-id="${go}"`:'div'} class="fsp-tile ${cls||''}"><span>${name}</span><b>${val}</b>${sub?`<small>${sub}</small>`:''}</${go?'button':'div'}>`;
function _fspTiles(){
  const s=_fsp.C.worth.sum,n=s.none,by=k=>_fsp.C.worth.fabrics.filter(f=>f.state===k).length;
  return`<div class="vna-card fsp-tiles">${_fspTile('Fabric worth, today',_vnaRs(s.worth),s.estimate?`${_vnaRs(s.estimate)} of it is an estimate`:'','all','lead')}${_fspTile('Moving',_vnaRs(s.moving),_vnaMany(by('moving'),'fabric'),'moving')}${_fspTile('Dead',_vnaRs(s.dead),`${_vnaMany(by('dead'),'fabric')}, 60 days still`,'dead')}
    ${s.unknown||by('unknown')?_fspTile('Date not known',_vnaRs(s.unknown),_vnaMany(by('unknown'),'fabric'),'unknown'):''}${_fspTile('Rolls with no price',maGroup(n.rolls),[n.kg?_fspQ(n.kg,'kg'):'',n.m?_fspQ(n.m,'m'):''].filter(Boolean).join(' and ')+(n.rolls?', not in the worth':'All rolls have one'),'none')}</div>`;
}
function _fspOverHTML(){
  const C=_fsp.C,L=fscSuppliers(_fsp.book),r=_vnaRange(),need=C.price.filter(x=>x.need),may=_fspMay('supplier'),add=may?_vnaB('fsup','','Add supplier','vna-btn'+(L.length?'':' vna-main')):'';
  const end=r.to&&r.to<vacToday()?_vnaDay(r.to):'today',A=L.map(s=>({s,g:fscLedger(_fsp.book,s.no,r),owed:fscBalance(_fsp.book,s.no),n:need.filter(x=>x.supplier===s).length+C.wait.filter(x=>x.supplier===s).length})),sum=f=>A.reduce((n,a)=>n+f(a),0),ahead=sum(a=>Math.max(0,-a.owed)),adj=A.some(a=>a.g.adjust),names=C.loose.slice(0,4).map(x=>_vnaEsc(x.name)).join(', ')+(C.loose.length>4?` and ${C.loose.length-4} more`:'');
  const notes=(C.loose.length?_fspNote('loose',`<b>${_vnaMany(C.loose.length,'name')} on receipts ${C.loose.length===1?'has':'have'} no supplier here yet:</b> ${names}.${may?'':' Afnan sets them up.'}`,may?_vnaB('fsup',C.loose[0].name,'Set up'):''):'')
    +(need.length&&L.length?_fspNote('price',`<b>${_vnaMany(need.length,'receipt')} ${need.length===1?'waits':'wait'} for a price.</b>`,_vnaB('fgo','price','Open')):'')+(C.wait.length&&L.length?_fspNote('back',`<b>${_vnaMany(C.wait.length,'return')} to a supplier ${C.wait.length===1?'waits':'wait'} for a price.</b> Until then nothing is taken off what we owe.`,_vnaB('fgo','price','Open')):'')+_fspFlagHTML('');
  if(!L.length)return`<div class="vna-card vna-pad vna-stop"><h2>Set up the fabric suppliers</h2><p>For each supplier: its name, the other ways it is written on receipts, and what was owed on the day you start.</p>${may?'':'<p>Afnan does this first.</p>'}${add}</div>`+_fspTiles();
  return _vnaDates(_fspSay)+`<div class="vna-card fsp-tiles">${_fspTile('We owe, today',_vnaRs(sum(a=>Math.max(0,a.owed))),ahead?`${_vnaRs(ahead)} is paid ahead to others`:'','','lead')}${_fspTile('Bought',_vnaRs(sum(a=>a.g.bought)))}${_fspTile('Went back',_vnaRs(sum(a=>a.g.back)))}${_fspTile('Paid',_vnaRs(sum(a=>a.g.paid)))}</div>`+_fspTiles()+(notes?`<div class="vna-card fsp-do">${notes}</div>`:'')
    +`<div class="vna-card"><div class="vna-top"><h2>Suppliers</h2><span class="vna-grow"></span>${add}</div><table class="vna-t"><thead><tr><th>Supplier</th><th class="n">Needs price</th><th class="n">Owed before</th><th class="n">Bought</th><th class="n">Went back</th>${adj?'<th class="n">Adjusted</th>':''}<th class="n">Paid</th><th class="n">Left to pay, ${end}</th></tr></thead><tbody>${A.map(({s,g,n})=>`<tr class="go" data-k="${s.no}" data-a="fopen" data-id="${s.no}">
      <td class="s4 first">${_vnaB('fopen',s.no,_vnaEsc(s.name),'vna-open')}</td><td class="n s2 second" data-l="Needs price">${n?`<span class="vna-chip need">${_vnaI('clock')}${n} to price</span>`:'0'}</td><td class="n s2" data-l="Owed before">${_vnaRs(g.forward+g.open)}</td><td class="n s2" data-l="Bought">${_vnaRs(g.bought)}</td><td class="n s2" data-l="Went back">${_vnaRs(g.back)}</td>${adj?`<td class="n s2" data-l="Adjusted">${_vnaRs(g.adjust)}</td>`:''}<td class="n s2" data-l="Paid">${_vnaRs(g.paid)}</td><td class="n s2 left" data-l="Left to pay, ${end}">${_fspLeft(g.closing)}</td></tr>`).join('')}</tbody></table></div>`;
}

/* ── prices to enter ── */
function _fspRow(r){const S=_fsp.row[r.id]=_fsp.row[r.id]||{d:{},typed:false,err:''};if(!S.typed)S.d.rate=r.last&&r.last.unit===r.unit?String(r.last.rate):'';return S;}   // the last price, until something is typed
function _fspPriceHTML(){
  const C=_fsp.C,may=_fspMay('purchase'),need=C.price.filter(r=>r.need),L=(_fsp.all?C.price:need).filter(r=>!_vna.q.trim()||maNorm([r.id,r.text,r.fabric].join(' ')).includes(maNorm(_vna.q)));
  const row=r=>{
    const S=_fspRow(r),busy=_vna.busy===r.id,rate=vacRate(S.d.rate),odd=r.last&&r.last.unit!==r.unit,sub=[r.before?'In the opening balance already. The price is for the fabric worth only.':'',r.left?_vnaMany(r.left,'roll')+' still here':'No roll left'].filter(Boolean).join(' ');
    const cell=!r.supplier?`<span class="vna-sub">${_vnaEsc(r.text||'No name')} is no supplier here yet.</span>${may?_vnaB('fsup',r.text,'Set up','vna-link'):''}`:!may?'<span class="vna-mute">Afnan enters it</span>'
      :odd?_vnaB('fbuy',r.id,`Enter price per ${_fspU(r.last.unit)}`)
      :`<div class="vna-enter"><input type="text" inputmode="decimal" id="fsp-p-${r.id}" data-f="fp.${r.id}" data-go="fprice" data-id="${r.id}" value="${_vnaEsc(S.d.rate)}" autocomplete="off" placeholder="Rs a ${_fspU(r.unit)}" aria-label="Price of one ${_fspU(r.unit)}, ${r.id}, ${_vnaEsc(r.fabric)}"${S.err?` aria-invalid="true" aria-describedby="fsp-e-${r.id}"`:''}${busy?' disabled':''}>${_vnaB('fprice',r.id,busy?'Saving':'Save','vna-btn vna-main',busy?' disabled':'')}</div>${S.err?`<p class="vna-err" id="fsp-e-${r.id}" role="alert">${_vnaEsc(S.err)}</p>`:`<span class="vna-sub">${r.last&&!S.typed?'The last price. ':''}${_vnaB('fbuy',r.id,'Billed in another way','fsp-in')}</span>`}`;
    return`<tr data-k="${r.id}"><td class="s3 first"><b>${r.id}</b><span class="vna-sub">${_vnaDay(r.date)}</span></td><td class="s3" data-l="Supplier">${_vnaEsc(r.supplier?r.supplier.name:r.text)}</td><td data-l="Fabric">${_vnaEsc(r.fabric)}<span class="vna-sub">${sub}</span></td><td class="n s3" data-l="Received">${_fspQ(r.qty,r.unit)}</td><td class="n vna-paycell" data-l="Price">${cell}</td><td class="n s3 left" data-l="Bill">${r.supplier&&rate&&!odd?_vnaRs(vacAmount(r.qty,rate)):''}</td></tr>`;
  };
  return`<div class="vna-card"><div class="vna-top"><h2>Fabric that came in</h2><div class="vna-togs" role="group" aria-label="Show">${_vnaTog('fall','','Needed ('+need.length+')',!_fsp.all)}${_vnaTog('fall','1','All without a price ('+C.price.length+')',_fsp.all)}</div><span class="vna-grow"></span>${_fspFind('Receipt, supplier or fabric')}</div>
    ${_vnaCount(_fsp.all?'The older ones change nothing: they are in the opening balance and no roll of them is left without a price.':'The total is what came in, times the price.')}${_vnaTable(['Receipt','Supplier','Fabric','>Received','>Price','>Bill'],L.slice(0,_vna.n).map(row).join(''),_vna.q?'Nothing found.':'Every receipt that needs a price has one.','fsp-pay')}${_vnaRest(L.length,'receipt')}</div>
    <div class="vna-card"><div class="vna-top"><h2>Fabric that went back</h2></div>${_vnaCount('From the Returns tab of Fabric Inventory and from gate passes to a vendor. Fabric sold to other customers stays in Gate Pass and Store Accounts.')}${_vnaTable(['Date','Supplier','Fabric','>Quantity',''],C.wait.map(r=>`<tr data-k="${_vnaEsc(r.id)}"><td class="s3 first"><b>${_vnaDay(r.date)}</b><span class="vna-sub">${_fspBack(r)}</span></td><td class="s3" data-l="Supplier">${_vnaEsc(r.supplier?r.supplier.name:r.text||'Not known')}</td><td data-l="Fabric">${_vnaEsc(r.fabric)}<span class="vna-sub">${r.fab?'From '+r.fab:'No receipt known'}, ${_vnaMany(r.codes.length,'roll')}</span></td><td class="n s3" data-l="Quantity">${_fspQ(r.qty,r.unit)}</td><td class="n s3">${may?_vnaB('fback',r.id,'Enter credit'):'<span class="vna-mute">Afnan enters it</span>'}</td></tr>`).join(''),'No return waits for a price.')}</div>`;
}
const _fspFind=what=>`<div class="vna-find" data-k="find"><input type="text" id="vna-q" data-f="q" value="${_vnaEsc(_vna.q)}" autocomplete="off" placeholder="${what}" aria-label="Search: ${what}">${_vna.q?_vnaB('clear','','Clear'):''}</div>`;

/* ── fabric worth ── */
const _FSP_FILT=[['all','All'],['moving','Moving'],['dead','Dead'],['unknown','Date not known'],['none','No price']];
const _FSP_COST={receipt:'',typed:'Typed price',estimate:'Estimate',none:'No price'};
function _fspWorthHTML(){
  const W=_fsp.C.worth,hit=(f,k)=>k==='all'||(k==='none'?f.none>0:f.state===k),L=W.fabrics.filter(f=>hit(f,_fsp.filt)&&(!_vna.q.trim()||maNorm(f.name+' '+f.rolls.map(r=>r.code).join(' ')).includes(maNorm(_vna.q)))),may=_fspMay('rate'),money=(x,none)=>none?'<span class="vna-mute">No price</span>':_vnaRs(x);
  const row=f=>{
    const on=!!_fsp.open[f.key],bare=f.none===f.rolls.length;
    return`<tr data-k="${_vnaEsc(f.key)}" class="go" data-a="froll" data-id="${_vnaEsc(f.key)}"><td class="s4 first">${_vnaB('froll',f.key,_vnaEsc(f.name),'vna-open',` aria-expanded="${on}"`)}${f.state==='moving'&&f.still.n?`<span class="vna-sub">${_vnaMany(f.still.n,'roll')} of it lay still 60 days or more, ${_vnaRs(f.still.worth)}</span>`:''}</td><td class="s2 second">${_fspState(f)}</td><td class="n s2" data-l="In stock">${f.qty.map(([n,u])=>_fspQ(n,u)).join('<br>')}<span class="vna-sub">${_vnaMany(f.rolls.length,'roll')}</span></td><td class="s2" data-l="Last moved">${_fspDays(f.days)}</td><td class="n s2 left" data-l="Worth">${money(f.worth,bare)}${f.none&&!bare?`<span class="vna-sub">${_vnaMany(f.none,'roll')} with no price</span>`:''}${f.estimate?`<span class="vna-sub">${f.rolls.every(r=>r.how==='estimate')?'An estimate':'Partly an estimate'}</span>`:''}</td></tr>`
      +(on?`<tr data-k="r${_vnaEsc(f.key)}" class="fsp-rolls"><td colspan="5">${may?_vnaB('frate',f.key,`Type a price for ${_vnaEsc(f.name)}`):''}<ul>${f.rolls.map(r=>`<li data-k="${_vnaEsc(r.code)}"><span><b>${_vnaEsc(r.code)}</b><span class="vna-sub">${[r.fab,r.held?'Held for '+r.held:'',(r.days===null?'Date ':'Moved ')+_fspDays(r.days).toLowerCase()].filter(Boolean).map(_vnaEsc).join(', ')}</span></span><span>${_fspQ(r.qty,r.unit)}</span><span>${money(r.worth,r.how==='none')}<span class="vna-sub">${r.how==='none'?'':_vnaRate(r.cost)+' a '+_fspU(r.unit)}${_FSP_COST[r.how]&&r.how!=='none'?'. '+_FSP_COST[r.how]:''}</span></span></li>`).join('')}</ul></td></tr>`:'');
  };
  return _fspTiles()+`<div class="vna-card"><div class="vna-top"><div class="vna-togs" role="group" aria-label="Show">${_FSP_FILT.map(([k,n])=>_vnaTog('ffilt',k,`${n} (${W.fabrics.filter(f=>hit(f,k)).length})`,_fsp.filt===k)).join('')}</div><span class="vna-grow"></span>${_fspFind('Fabric or roll')}</div>${_vnaCount('A fabric is dead when no roll of it came in, went out or came back for 60 days. Press one to see its rolls. An estimate uses the last price paid for the same fabric.')}
    ${_vnaTable(['Fabric','State','>In stock','Last moved','>Worth'],L.slice(0,_vna.n).map(row).join(''),'No fabric here.','fsp-w')}${_vnaRest(L.length,'fabric')}</div>`;
}

/* ── one supplier ── */
const _FSP_TABS=[['ledger','Ledger'],['unpaid','Not paid yet'],['off','Not counted']];
const _fspMenu=r=>{const L=[_fspMay(r.kind)&&r.status==='posted'?['fedit',r.kind==='supplier'?'Correct':'Edit']:'',r.kind==='payment'&&r.proof?['proof','Proof']:'',r.edits.length?['fhist','History']:'',_fspMay(r.kind)&&r.status==='posted'&&r.kind!=='supplier'?['fvoid','Void']:''].filter(Boolean);return L.length?_vnaMenu(r.no,_fspWhat(r),L):'';};
const _fspEntry=r=>`<b>${_vnaEsc(_fspWhat(r))}</b><span class="vna-sub">${[r.qty?_vnaEsc(_fspRate(r)):'',r.kind==='purchase'&&(r.unit!==r.rcpt.unit||r.qty!==r.recv)?`received ${_fspQ(r.recv,r.rcpt.unit)}`:'',r.kind==='back'?_fspBack(r):'',_vnaEsc(r.note),'by '+_vnaEsc(_vnaWho(r.by)),r.edits.length?'changed':''].filter(Boolean).join(', ')}</span>`;
const _fspCell=(l,x)=>`<td class="n s2${x?'':' none'}" data-l="${l}">${x?_vnaRs(x):''}</td>`;
const _FSP_TAB={
  ledger(s){
    const r=_vnaRange(),g=fscLedger(_fsp.book,s.no,r),n=_vna.ln||_VNA_MORE,L=g.rows.slice(-n),on=(x,k)=>x.side===k?x.move:0;
    return`${_vnaCount('Oldest first.')}${g.rows.length>L.length?`<div class="vna-rest"><span class="vna-small vna-mute">The last ${L.length} of ${_vnaMany(g.rows.length,'entry','entries')}</span>${_vnaB('earlier','','Show earlier ones')}</div>`:''}<table class="vna-t"><thead><tr><th>Date</th><th>Entry</th><th class="n">Bought</th><th class="n">Went back</th><th class="n">Adjusted</th><th class="n">Paid</th><th class="n">Balance</th><th></th></tr></thead><tbody>${r.from?`<tr data-k="fwd"><td class="s2">${_vnaDay(r.from)}</td><td class="s4"><b>Brought forward</b></td><td class="none" colspan="4"></td><td class="n s2 left" data-l="Balance">${_vnaRs(g.forward)}</td><td class="none"></td></tr>`:''}
      ${L.map(x=>`<tr data-k="${x.row.no}"${_vna.fresh===x.row.no?' class="fresh"':''}><td class="s2" data-l="Date">${_vnaDay(x.row.date)}</td><td class="s4">${_fspEntry(x.row)}</td>${_fspCell('Bought',on(x,'bought'))}${_fspCell('Went back',-on(x,'back'))}${_fspCell('Adjusted',on(x,'adjust'))}${_fspCell('Paid',-on(x,'paid'))}<td class="n s2 left" data-l="Balance">${_vnaRs(x.balance)}</td><td class="n s2">${_fspMenu(x.row)}</td></tr>`).join('')}${g.rows.length?'':'<tr data-k="none"><td colspan="8" class="vna-none">Nothing in these dates.</td></tr>'}</tbody>
      <tfoot><tr><td class="s4">Total</td><td class="none"></td>${_fspCell('Bought',g.bought)}${_fspCell('Went back',g.back)}${_fspCell('Adjusted',g.adjust)}${_fspCell('Paid',g.paid)}<td class="n s2" data-l="Balance">${_vnaRs(g.closing)}</td><td class="none"></td></tr></tfoot></table>`;
  },
  unpaid(s){return _vnaCount('A payment pays the oldest first. Today, whatever the dates above say.')+_vnaTable(['Date','Entry','>To pay','>Paid','>Left'],fscUnpaid(_fsp.book,s.no).map(x=>`<tr data-k="u${x.row.no}"><td class="s2" data-l="Date">${_vnaDay(x.row.date)}</td><td class="s4">${_fspEntry(x.row)}</td><td class="n s2" data-l="To pay">${_vnaRs(x.total)}</td><td class="n s2" data-l="Paid">${_vnaRs(x.paid)}</td><td class="n s2 left" data-l="Left">${_vnaRs(x.left)}</td></tr>`).join(''),'Everything is paid.');},
  off(s){
    const L=_fsp.book.filter(d=>d.vendor===s.no&&d.kind!=='supplier'&&(d.status==='void'||fscBefore(d,s))).sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:b.ts-a.ts);
    return _vnaCount('Void entries, and fabric that is in the opening balance already.')+_vnaTable(['Date','Entry','>Amount','Why',''],L.slice(0,_vna.n).map(d=>`<tr data-k="o${d.no}" class="${d.status==='void'?'off':''}"><td class="s2" data-l="Date">${_vnaDay(d.date)}</td><td class="s4">${_fspEntry(d)}</td><td class="n s2" data-l="Amount">${d.status==='void'?`<s>${_vnaRs(d.amount)}</s>`:_vnaRs(d.amount)}</td><td class="s4" data-l="Why">${d.status==='void'?`Void by ${_vnaEsc(_vnaWho(d.voidedBy))}: ${_vnaEsc(d.voidReason)}`:'In the opening balance. Used for the fabric worth.'}</td><td class="n s2">${_fspMenu(d)}</td></tr>`).join(''),'Nothing here.')+_vnaRest(L.length,'entry');
  }
};
function _fspSupplierHTML(){
  const s=_fspS(_fsp.supplier),g=fscLedger(_fsp.book,s.no,_vnaRange()),owed=fscBalance(_fsp.book,s.no),n=_fsp.C.price.filter(r=>r.need&&r.supplier===s).length+_fsp.C.wait.filter(r=>r.supplier===s).length;
  return(n?_fspNote('sp',`<b>${n} of its receipts or returns ${n===1?'waits':'wait'} for a price.</b>`,_vnaB('fgo','price','Open')):'')+_fspFlagHTML(s.no)
    +`<div class="vna-card fsp-tiles">${owed<0?_fspTile('Paid ahead, today',_vnaRs(-owed),'','','lead'):_fspTile('Left to pay, today',_vnaRs(owed),'','','lead')}${_fspTile('Owed before',_vnaRs(g.forward+g.open))}${_fspTile('Bought',_vnaRs(g.bought))}${_fspTile('Went back',_vnaRs(g.back))}${_fspTile('Adjusted',_vnaRs(g.adjust))}${_fspTile('Paid',_vnaRs(g.paid))}</div>
    <div class="vna-card"><div class="vna-top"><div class="vna-togs" role="group" aria-label="Show">${_FSP_TABS.map(([k,t])=>_vnaTog('ftab',k,t,_fsp.tab===k)).join('')}</div></div>${_FSP_TAB[_fsp.tab](s)}</div>`;
}

/* ── the dialogs: the same one enters and edits. D.id is the row that is edited, or what the new one is about ── */
const _fspWas=D=>_fsp.book.find(d=>d.no===D.id&&d.status==='posted')||null;
const _fspBuyOf=id=>{const w=_vnaRowOf(id);return w?fscOfRow(w,_fsp.book):_fsp.C.price.find(r=>r.id===id);};
const _fspBackOf=id=>{const w=_fsp.book.find(d=>d.no===id&&d.status==='posted'&&d.kind==='back');return w?fscOfBack(w):_fsp.C.returns.find(r=>r.id===id);};
const _fspRateOf=id=>{const w=_fsp.book.find(d=>d.no===id&&d.kind==='rate');return w?{key:w.key,name:w.fabric,unit:w.unit}:_fsp.C.worth.fabrics.find(f=>f.key===id);};
const _fspOld=key=>{const f=_fspRateOf(key);return f&&_fsp.book.find(d=>d.kind==='rate'&&d.status==='posted'&&d.key===f.key&&d.unit===f.unit);};
const _fspWhy=D=>'reason' in D.d?_vnaInput(D,'reason','Why is it changed',{more:' maxlength="200"'}):'';
const _fspNoteIn=D=>_vnaInput(D,'note','Note, if needed',{more:' maxlength="200"'});
const _fspPick=(D,f,label,list)=>`<div class="vna-field"><label for="vna-i-${f}">${label}</label><select id="vna-i-${f}" data-f="d.${f}"${D.field===f?' aria-invalid="true"':''}${_vna.busy?' disabled':''}>${list.map(([v,t])=>`<option value="${_vnaEsc(v)}"${v===D.d[f]?' selected':''}>${_vnaEsc(t)}</option>`).join('')}</select></div>`;
Object.assign(_VNA_DLG,{
  fsup(D){
    const w=_fspWas(D),L=[...new Set((w?w.names:[]).concat(_fsp.C.loose.map(x=>x.name)))].filter(n=>maNorm(n)!==maNorm(D.d.name)).sort((a,b)=>vacAlike(b,D.d.name)-vacAlike(a,D.d.name)),rec=n=>(_fsp.C.loose.find(x=>x.name===n)||{receipts:0}).receipts;
    return _vnaDlgHead(w?'Edit supplier':'Add supplier',w?'':'Once for each supplier. Everything can be corrected later.')+_vnaInput(D,'name','Name',{more:' maxlength="80"',focus:true})+(L.length?`<fieldset${_vna.busy?' disabled':''}><legend>Tick the other ways it is written</legend><div class="fsp-ticks">${L.map(n=>`<label class="vna-tick" data-k="${_vnaEsc(n)}"><input type="checkbox" data-f="fs.${_vnaEsc(n)}"${D.d.names.includes(n)?' checked':''}><span>${_vnaEsc(n)}<span class="vna-sub">${rec(n)?'Written '+_vnaMany(rec(n),'time'):'Now with this supplier'}</span></span></label>`).join('')}</div></fieldset>`:'')
      +`<div class="vna-two">${_vnaInput(D,'date','Opening day',{type:'date',more:` max="${vacToday()}"`})}${_vnaInput(D,'amount','Owed on that day',{more:' placeholder="Rs"'})}</div><p class="vna-small vna-mute">Fabric that came in up to that day is in this amount. Write 0 for nothing, or a minus if we paid ahead.</p>${_fspWhy(D)}${_vnaDlgErr(D)}${_vnaDlgActs(D,w?'Save the change':'Save supplier')}`;
  },
  fbuy(D){
    const r=_fspBuyOf(D.id),t=_fscTyped(D.d),un=D.d.unit!==r.unit;
    return _vnaDlgHead(`Price of ${r.id}`,`${_vnaEsc(r.supplier?r.supplier.name:'')}, ${_vnaEsc(r.fabric)}. Came in: ${_fspQ(r.qty,r.unit)}.`)+`<div class="vna-field"><span class="vna-label" id="fsp-ul">Billed by the</span><div class="vna-togs" role="group" aria-labelledby="fsp-ul">${[['kg','Kg'],['m','Metre']].map(u=>_vnaTog('funit',u[0],u[1],D.d.unit===u[0],_vna.busy?' disabled':'')).join('')}</div></div>
      <div class="vna-two">${_vnaInput(D,'qty',un?`Billed ${D.d.unit==='m'?'metres':'kg'}`:'Billed quantity',{more:' inputmode="decimal"',focus:un})}${_vnaInput(D,'rate',`Price of one ${_fspU(D.d.unit)}`,{more:' inputmode="decimal" placeholder="Rs"',focus:!un})}</div>${_fspNoteIn(D)}${_fspWhy(D)}${_vnaDlgErr(D)}
      <div class="vna-pays">${t.error?`<p class="vna-mute">${un?`Write the ${D.d.unit==='m'?'metres':'kilos'} on the bill.`:'Quantity times price is the bill.'}</p>`:`<p>${_fspRate(t)} = ${_vnaRs(t.amount)}.</p>${un||t.qty!==r.qty?`<p class="vna-mute">In stock that is ${_vnaRate(t.amount/r.qty)} a ${_fspU(r.unit)}.</p>`:''}`}</div>${_vnaDlgActs(D,'Save price')}`;
  },
  fback(D){
    const r=_fspBackOf(D.id),t=_fscTyped(Object.assign({unit:r.unit},D.d));
    return _vnaDlgHead('Credit for fabric that went back',`${_vnaEsc(r.fabric)}, ${_fspQ(r.qty,r.unit)}, ${_vnaDay(r.date)}. ${_fspBack(r)}.${r.fab?` From ${r.fab}.`:''}`)+_fspPick(D,'vendor','Supplier',(D.d.vendor?[]:[['','Pick the supplier']]).concat(fscSuppliers(_fsp.book).map(s=>[s.no,s.name])))+`<div class="vna-two">${_vnaInput(D,'qty',`Quantity, ${r.unit}`,{more:' inputmode="decimal"'})}${_vnaInput(D,'rate',`Price of one ${_fspU(r.unit)}`,{more:' inputmode="decimal" placeholder="Rs"',focus:true})}</div>${_fspNoteIn(D)}${_fspWhy(D)}${_vnaDlgErr(D)}
      <div class="vna-pays">${t.error?'':`<p>Takes ${_vnaRs(t.amount)} off what we owe.</p>`}${'reason' in D.d?'':`<p class="vna-mute">${r.rate?'The price is what was paid for it. Change it if they give less.':'What was paid for it is not known.'}</p>`}</div>${_vnaDlgActs(D,'Save credit')}`;
  },
  fpay(D){const w=_fspWas(D);D.proof=!!(D.up||w&&w.proof);const s=_fspS(w?w.vendor:_fsp.supplier),b=fscBalance(_fsp.book,s.no);return _vnaDlgPay(D,w?'Edit payment':'Record payment',`${_vnaEsc(s.name)}. ${b<0?_vnaRs(-b)+' is paid ahead':_vnaRs(b)+' left to pay'}.`,s.no,null,w?'Save the change':'Save payment');},
  fadj(D){
    const w=_fspWas(D),s=_fspS(w?w.vendor:_fsp.supplier),off=D.d.kind==='off',n=maParseRupees(D.d.amount),b=fscBalance(_fsp.book,s.no)-(w&&!fscBefore(w,s)?w.amount:0),go=b+(off?-n:n);
    return _vnaDlgHead(w?'Edit adjustment':'Adjust the balance',_vnaEsc(s.name)+'.')+`<div class="vna-togs" role="group" aria-label="Take off or add">${_vnaTog('kind','off','We owe less',off)}${_vnaTog('kind','add','We owe more',!off)}</div><div class="vna-two">${_vnaInput(D,'amount','Amount',{more:' inputmode="numeric" placeholder="Rs"',focus:true})}${_vnaInput(D,'date','Date',{type:'date',more:` max="${vacToday()}"`})}</div>${_vnaInput(D,'note','Why',{more:' maxlength="200" placeholder="Like: short weight on the last bill"'})}${_fspWhy(D)}${_vnaDlgErr(D)}
      <div class="vna-pays"><p>${Number.isInteger(n)&&n>0?`After this ${go<0?_vnaRs(-go)+' is paid ahead':_vnaRs(go)+' left to pay'}.`:'It changes the balance by itself, not a bill.'}</p></div>${_vnaDlgActs(D,w?'Save the change':'Save adjustment')}`;
  },
  frate(D){
    const f=_fspRateOf(D.id),w=_fspOld(D.id);
    return _vnaDlgHead(`Price for ${_vnaEsc(f.name)}`,'For rolls whose own receipt has no price.')+_vnaInput(D,'rate',`Price of one ${_fspU(f.unit)}`,{more:' inputmode="decimal" placeholder="Rs"',focus:true})+_fspNoteIn(D)+(w?`<p class="vna-small vna-mute">Now ${_vnaRate(w.rate)}, by ${_vnaEsc(_vnaWho(w.by))}. ${_vnaB('fvoid',w.no,'Take it away','fsp-in')}${w.edits.length?' '+_vnaB('fhist',w.no,'History','fsp-in'):''}</p>`:'')+_vnaDlgErr(D)+_vnaDlgActs(D,'Save price');
  },
  fvoid(D){const r=_vnaRowOf(D.id);return _vnaDlgHead(`Void: ${_vnaEsc(_fspWhat(r))}`,r.kind==='rate'?_vnaRate(r.rate)+'.':`${_vnaRs(r.amount)}, ${_vnaDay(r.date)}.`)+_vnaInput(D,'reason','Why',{more:' maxlength="200"',focus:true})+_vnaDlgErr(D)+`<div class="vna-pays"><p>${{purchase:'The receipt waits for a price again.',back:'The return waits for a price again.',payment:'What it paid is open again.',adjust:'The balance goes back.',rate:'Its rolls have no typed price any more.'}[r.kind]} It stays in the list as void.</p></div>`+_vnaDlgActs(D,'Void it');},
  fhist(D){
    const r=_vnaRowOf(D.id),name={vendor:'Supplier',date:'Date',amount:'Amount',note:'Note',names:'Other names',qty:'Quantity',unit:'Unit',rate:'Price',recv:'Received',method:'How it was paid',proof:'Proof',fabric:'Fabric',name:'Name'};
    const v=(k,x)=>x===null||x===undefined||x===''?'nothing':k==='vendor'?(_fspS(x)||{name:x}).name:k==='amount'?_vnaRs(x):k==='rate'?_vnaRate(x):k==='proof'?x.name:k==='method'?_fspHow(x):Array.isArray(x)?x.join(', ')||'none':String(x);
    return _vnaDlgHead('History',_vnaEsc(_fspWhat(r)))+`<ul class="vna-had fsp-hist"><li><span>Entered by ${_vnaEsc(_vnaWho(r.by))}<span class="vna-sub">${_vnaDay(vacToday(r.ts))}</span></span></li>${vacHistory(r).map((e,i)=>`<li data-k="e${i}"><span>${e.fields.filter(k=>name[k]).map(k=>`${name[k]}: ${_vnaEsc(v(k,e.before[k]))} to ${_vnaEsc(v(k,e.after[k]))}`).join('<br>')||(r.kind==='back'?'The return changed, the credit stayed':'The receipt changed, the bill stayed')}<span class="vna-sub">${_vnaDay(vacToday(e.at))}, ${_vnaEsc(_vnaWho(e.by))}: ${_vnaEsc(e.reason)}</span></span></li>`).join('')}</ul>`+_vnaDlgActs(D);
  }
});
const _fspEdit=(w,d)=>w?Object.assign(d,{reason:''}):d;
Object.assign(_VNA_NEW,{
  fsup:id=>{const w=_fspS(id);return _fspEdit(w,w?{name:w.name,names:w.names.slice(),date:w.date,amount:String(w.amount)}:{name:id||'',names:id?_fsp.C.loose.map(x=>x.name).filter(n=>n!==id&&vacAlike(n,id)):[],date:vacToday(),amount:''});},
  fbuy:id=>{const w=_vnaRowOf(id),r=_fspBuyOf(id),l=!w&&r.last,S=!w&&_fspRow(r);return _fspEdit(w,w?{qty:String(w.qty),unit:w.unit,rate:String(w.rate),note:w.note}:{qty:l&&l.unit!==r.unit?'':String(r.qty),unit:l?l.unit:r.unit,rate:S.typed?S.d.rate:l?String(l.rate):'',note:''});},
  fback:id=>{const r=_fspBackOf(id),w=_fsp.book.find(d=>d.no===id&&d.status==='posted'),x=w||r;return _fspEdit(w,{vendor:w?w.vendor:r.supplier?r.supplier.no:'',qty:String(x.qty),rate:x.rate?String(x.rate):'',note:w?w.note:''});},
  fpay:id=>{const w=_vnaRowOf(id);return _fspEdit(w,w?{amount:maGroup(w.amount),date:w.date,method:w.method,note:w.note}:{amount:'',date:vacToday(),method:'',note:''});},
  fadj:id=>{const w=_vnaRowOf(id);return _fspEdit(w,w?{kind:w.amount<0?'off':'add',amount:maGroup(Math.abs(w.amount)),date:w.date,note:w.note}:{kind:'off',amount:'',date:vacToday(),note:''});},
  frate:id=>{const w=_fspOld(id);return{rate:w?String(w.rate):'',note:w?w.note:''};},fvoid:()=>({reason:''}),fhist:()=>({})
});
Object.assign(_VNA_SAVE,{
  fsup:D=>_vnaOnce(D,()=>fscSupplier(D.d,vadMeta(),_fsp.book,_fspWas(D))),
  fbuy:D=>_vnaOnce(D,()=>{const w=_fspWas(D);return fscPurchase(_fspBuyOf(D.id),Object.assign({},D.d,w?{recv:w.recv,seen:w.rcpt.date}:{}),vadMeta(),_fsp.book,w);}),
  fback:D=>_vnaOnce(D,()=>{const w=_fspWas(D);return fscBack(_fspBackOf(D.id),Object.assign({},D.d,w?{unit:w.unit,seen:w.rcpt.date}:{}),vadMeta(),_fsp.book,w);}),
  fpay:async D=>{
    const w=_fspWas(D),cash=D.d.method==='cash',make=()=>fscPayment(Object.assign({vendor:w?w.vendor:_fsp.supplier,proof:!cash&&D.up||w&&w.proof||null},D.d),vadMeta(),_fsp.book,w);
    if(D.file&&!cash&&D.upOf!==D.file){   // the file goes up first, once
      const t=make();if(t.error&&t.field!=='proof')return t;
      const u=await _vadUpload(D.file);if(u.error)return u;
      D.up=u;D.upOf=D.file;D.w=null;
    }
    return _vnaOnce(D,make);
  },
  fadj:D=>_vnaOnce(D,()=>{const w=_fspWas(D),n=String(D.d.amount).trim();return/^-/.test(n)?{error:'Write the amount without a minus, and choose less or more.',field:'amount'}:fscAdjust({vendor:w?w.vendor:_fsp.supplier,amount:D.d.kind==='off'&&n?'-'+n.replace(/^rs\.?\s*/i,''):n,note:D.d.note,date:D.d.date,reason:D.d.reason},vadMeta(),_fsp.book,w);}),
  frate:D=>_vnaOnce(D,()=>fscRate(_fspRateOf(D.id),D.d,vadMeta(),_fsp.book)),
  fvoid:async D=>{const w=fscVoid(_vnaRowOf(D.id),D.d.reason,vadMeta());return w.error?w:_fspSave(w);}
});
const _fspSaid=(say,log)=>r=>[say(r),r.rev>1&&r.status!=='void'?log+', corrected':log];
Object.assign(_VNA_SAID,{fsup:_fspSaid(r=>`${r.name} is saved.`,'Fabric supplier set up'),fbuy:_fspSaid(r=>`${r.fab}: ${_vnaRs(r.amount)} saved.`,'Fabric price entered'),fback:_fspSaid(r=>`${_vnaRs(r.amount)} taken off what we owe.`,'Fabric return credited'),fpay:_fspSaid(r=>`${_vnaRs(r.amount)} paid. Saved.`,'Fabric supplier payment recorded'),
  fadj:_fspSaid(()=>'Adjustment saved.','Fabric supplier balance adjusted'),frate:_fspSaid(r=>`Price of ${r.fabric} saved.`,'Fabric price typed'),fvoid:_fspSaid(()=>'It is void.','Fabric accounts entry voided')});

/* ── one price on its line, and the answer to a flag ── */
async function _fspPrice(id){
  const r=_fsp.C.price.find(x=>x.id===id);if(!r||_vna.busy)return;
  const S=_fspRow(r),all=[...document.querySelectorAll('#vna-page [data-go=fprice]')].map(x=>x.dataset.id),next=all[all.indexOf(id)+1],focus=k=>{const x=_vnaEl('fsp-p-'+k);if(x)x.focus();return x;};
  S.err='';const w=await _vnaRun(id,()=>_vnaOnce(S,()=>fscPurchase(r,{qty:r.qty,unit:r.unit,rate:S.d.rate},vadMeta(),_fsp.book)));
  if(w.error){S.err=_vnaTxt(w.error);_vnaPaint();focus(id);return;}
  delete _fsp.row[id];_vnaLog('Fabric price entered',_vnaPg.about(w));_vnaPaint();showToast(`${id}: ${_vnaRs(w.amount)} saved.`);if(!next||!focus(next))_vnaEl('vna-h').focus({preventScroll:true});
}
async function _fspFixIt(id,keep){
  const f=_fsp.C.flags.find(x=>x.row.no===id);if(!f)return;
  const r=await _vnaRun('fix',async()=>{const w=fscFix(f,keep,vadMeta(),_fsp.book);return w.error?w:_fspSave(w);});
  _vnaPaint();if(!r)return;if(r.error)return showToast(_vnaTxt(r.error),true);
  _vnaLog(r.status==='void'?'Fabric accounts entry voided':'Fabric accounts entry follows the receipt',_vnaPg.about(r));showToast(r.status==='void'?'It is void.':keep?`The ${r.kind==='back'?'credit':'bill'} stays as it is.`:`Saved: ${_vnaRs(r.amount)}.`);
}

/* ── this page in the frame ── */
const _fspGo=x=>_vnaGo(Object.assign({q:''},x));
const _FSP_PG={id:FSP_PAGE,can:()=>fspCanSee(),what:'fabric accounts',at:[[_fsp,['view','supplier','tab','all','filt']],[_vna,['range','q','n','ln']]],name:()=>_fspName(),parent:()=>({view:'over'}),html:()=>_fspHTML(),calc:()=>_fspCalc(),keep:()=>_fspKeep(),book:()=>_fsp.book,save:w=>_fspSave(w),proofUrl:r=>vadProofUrl(r,null,'fabric_book'),
  proofSave:async(r,f)=>{const u=await _vadUpload(f);if(u.error)return u;const w=vacProof(r,u,vadMeta(),_fsp.book);return w.error?w:_fspSave(w);},
  still:D=>{const r=_vnaRowOf(D.id);return'reason' in D.d||D.type==='proofadd'?!!r&&r.status!=='void':D.type==='fbuy'?_fsp.C.price.some(x=>x.id===D.id):D.type==='fback'?_fsp.C.wait.some(x=>x.id===D.id):true;},
  about:r=>[(_fspS(r.vendor)||{}).name,r.fab||r.src||(r.kind==='rate'?r.fabric:r.kind==='supplier'?'':r.no)].filter(Boolean).join(', '),
  saved:(D,r)=>{if(D.type==='fbuy')delete _fsp.row[r.fab];return r.no;},
  pays:(vendor,amount)=>{const D=_vna.dlg,w=_fspWas(D),left=fscBalance(_fsp.book,vendor)-amount+(w?w.amount:0);return`<p>Pays the oldest first. After this, ${left<0?_vnaRs(-left)+' is paid ahead':_vnaRs(left)+' left to pay'}.</p>`;},
  typed:(el,a,b,c)=>{
    if(a==='fp'){const S=_fsp.row[b];S.d.rate=el.value;S.typed=true;S.err='';}
    if(a==='fs'){const d=_vna.dlg.d,n=el.dataset.f.slice(3);d.names=el.checked?d.names.concat(n):d.names.filter(x=>x!==n);_vnaTouched();}
  }};
Object.assign(_VNA_DO,{fagain:()=>_fspOpen(true),fgo:id=>_fspGo({view:id}),fopen:id=>_fspGo({view:'supplier',supplier:id,tab:'ledger'}),ftab:id=>{_fsp.tab=id;_vna.n=_VNA_MORE;_vna.menu='';_vnaPaint();},fall:id=>{_fsp.all=!!id;_vna.n=_VNA_MORE;_vnaPaint();},
  ffilt:id=>{if(_fsp.view!=='worth')_fspGo({view:'worth',filt:id});else{_fsp.filt=id;_vna.n=_VNA_MORE;_vnaPaint();}},froll:id=>{_fsp.open[id]=!_fsp.open[id];_vnaPaint();},fprice:id=>_fspPrice(id),ffix:id=>_fspFixIt(id),fkeep:id=>_fspFixIt(id,true),
  funit:id=>{const D=_vna.dlg,r=_fspBuyOf(D.id);D.d.unit=id;D.d.qty=id===r.unit?String(r.qty):'';_vnaTouched();},
  fedit:(id,el)=>_vnaDlgOpen({purchase:'fbuy',back:'fback',payment:'fpay',adjust:'fadj',supplier:'fsup',rate:'frate'}[_vnaRowOf(id).kind],id,el),
  fexcel:()=>{const s=_fspS(_fsp.supplier),r=_vnaRange();return _vnaXlsx(()=>fscExport({book:_fsp.book,supplier:s,range:r,who:_vnaWho,what:_fspWhat}),[s.name,r.from||(r.to?'start':'all'),r.to]);}});
['fsup','fbuy','fback','fpay','fadj','frate','fvoid','fhist'].forEach(k=>{_VNA_DO[k]=(id,el)=>_vnaDlgOpen(k,id!=='acts'?id:k==='fsup'?_fsp.supplier:'',el);});   // 'acts': from "More" of the supplier
_VNA_PGS[FSP_PAGE]=_FSP_PG;

function fspRenderPage(m){
  if(!fspCanSee()){m.innerHTML='<div class="empty">Fabric suppliers are for Afnan and Ammar.</div>';return;}
  if(_vnaMount(m,_FSP_PG))_fsp.back=false;
  _fspCalc();
  _vnaPaint();_fspOpen();
}
