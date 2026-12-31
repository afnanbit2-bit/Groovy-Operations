/* vendor-accounts.js: Accounts > Vendors, the screen. Prefix vna. For Afnan, Ammar and Mustafa; the test login looks only, nobody else opens it.
   View and handlers only: every sum and every check is js/vendor-accounts-core.js (vac), every read and save js/vendor-accounts-data.js (vad). Styles: css/vendor-accounts.css, on the Studio colours.
   How it draws: _vnaHTML() and _vnaDlgHTML() give the whole page and the whole dialog as text, and _vnaMorph changes only what is different in the page. So a box somebody types in, the focus and the
   scroll stay as they are when data arrives. What is typed is also kept in _vna (prices per line, the dates, the dialog), so it is still there after another page was opened.
   Reads: the book once when the page opens (again after 5 minutes, or with "Read again"), and the POs the app holds already.
   The frame (mount, paint, dialogs, clicks, one save at a time) also carries Accounts > Fabric suppliers (js/fabric-suppliers.js): _vnaPg is the page on the screen, and that file adds its lines to _VNA_DO, _VNA_DLG, _VNA_NEW, _VNA_SAVE and _VNA_SAID.
   docs/claude/vendor-accounts.md */
const VNA_PAGE='vendor-accounts',_VNA_KEEP=300000,_VNA_MORE=50;
const _vna={view:'list',vendor:'',tab:'pos',range:{key:'all',from:'',to:''},q:'',n:_VNA_MORE,lines:[],plan:[],price:{},perr:{},menu:'',fresh:'',more:false,dlg:null,busy:'',at:0,load:'',fail:'',autoFail:[],old:{},set:null,lib:{}};
const _vnaQa=()=>typeof qaCanLook==='function'&&qaCanLook();
const vnaCanSee=()=>vadCanWrite()||_vnaQa();
const _vnaOwner=()=>!!session&&['afnan','ammar'].includes(session.u)||_vnaQa();   // the ledger and the set-up step

/* ── words ── */
const _vnaEsc=s=>String(s===undefined||s===null?'':s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const _vnaRs=n=>(n<0?'-':'')+'Rs\u00a0'+maGroup(n);   // the space does not break
const _vnaTxt=s=>String(s).replace(/₨/g,'Rs ').replace(/−/g,'-');   // the core writes the money sign of the older pages
const _vnaRate=n=>_vnaTxt(maRsRate(n));
const _vnaDay=d=>maIsDay(d)?+d.slice(8)+' '+MA_MONTHS[+d.slice(5,7)-1]+(d.slice(0,4)===vacToday().slice(0,4)?'':' '+d.slice(0,4)):'';
const _vnaMany=(n,one,more)=>maGroup(n)+' '+(n===1?one:more||one+'s');
const _vnaWho=u=>(USER_DEFS.find(x=>x.u===u)||{name:u}).name;
const _vnaAdj=a=>`${a.amount<0?'Take off':'Add'} ${_vnaRs(Math.abs(a.amount))}, ${a.note}`;
const _VNA_ICO={check:'<path d="M20 6 9 17l-5-5"/>',ok:'<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',money:'<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
  clip:'<path d="m21 11-9 9a5.5 5.5 0 0 1-8-8l9-9a3.7 3.7 0 0 1 5.3 5.3l-9 9a1.8 1.8 0 0 1-2.6-2.6L15 6.5"/>',back:'<path d="m15 18-6-6 6-6"/>',warn:'<path d="M12 4 2.8 19.5h18.4zM12 10v4M12 17v.2"/>',no:'<circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/>'};
const _vnaI=(k,s)=>`<svg width="${s||15}" height="${s||15}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${_VNA_ICO[k]}</svg>`;
const _vnaChip=k=>{const c={price:['need','clock','Needs price'],unpaid:['due','money','To pay'],part:['due','money','To pay'],paid:['paid','ok','Paid'],void:['due','no','Void']}[k];return`<span class="vna-chip ${c[0]}">${_vnaI(c[1])}${c[2]}</span>`;};
/* A button. a: what it does (_VNA_DO), id: what it is about. */
const _vnaB=(a,id,text,cls,more)=>`<button type="button" class="${cls===undefined?'vna-btn':cls}" data-a="${a}" data-id="${_vnaEsc(id)}"${more||''}>${text}</button>`;
const _vnaTog=(a,id,text,on,more)=>_vnaB(a,id,_vnaI('check')+text,'vna-btn vna-tog',` aria-pressed="${!!on}"${more||''}`);

/* ── drawing: only what differs is changed ── */
function _vnaMorph(a,b){
  for(const x of [...a.attributes])if(!b.hasAttribute(x.name))a.removeAttribute(x.name);
  for(const x of [...b.attributes])if(a.getAttribute(x.name)!==x.value)a.setAttribute(x.name,x.value);
  const old={};for(const c of a.children)if(c.dataset.k)old[c.dataset.k]=c;
  let at=a.firstChild;
  for(const n of [...b.childNodes]){
    const k=n.dataset&&n.dataset.k,c=k?old[k]:at&&!(at.dataset&&at.dataset.k)&&at.nodeName===n.nodeName?at:null;
    if(!c){a.insertBefore(n,at);continue;}
    if(c===at)at=at.nextSibling;else a.insertBefore(c,at);
    if(c.nodeType===1)_vnaMorph(c,n);else if(c.nodeValue!==n.nodeValue)c.nodeValue=n.nodeValue;
  }
  while(at){const x=at.nextSibling;at.remove();at=x;}
  if(a.matches('input:not([type=file]):not([type=checkbox])')&&a.value!==(b.getAttribute('value')||''))a.value=b.getAttribute('value')||'';
  if(a.matches('input[type=checkbox]'))a.checked=b.hasAttribute('checked');
  if(a.matches('select')){const o=b.querySelector('[selected]');if(o&&a.value!==o.value)a.value=o.value;}
}
const _vnaEl=id=>document.getElementById(id);
function _vnaPut(id,html){const el=_vnaEl(id);if(!el||el._h===html&&!el.querySelector('input,select'))return;const t=el.cloneNode(false);t.innerHTML=html;for(const x of [...el.attributes])t.setAttribute(x.name,x.value);_vnaMorph(el,t);el._h=html;}
function _vnaPaint(){if(_vnaEl('vna')&&_vnaPg.can()){_vnaPut('vna-page',_vnaPg.html());_vnaPut('vna-dlg',_vnaDlgHTML());if(_vnaPg.keep)_vnaPg.keep();}}
/* The lines and who does which work, worked out again after a read or a save. */
/* The page on the screen. id, can: who opens it, html: its text, calc: work the figures out again, book: its rows, save: saves one answer of the core, proofUrl and proofSave,
   still: is there still something to do in this dialog after somebody else saved first, about: a row in words for the log, saved: after a save, gives the row to mark, keep: after each drawing, what is typed and not saved. */
const _VNA_PG={id:'vendor-accounts',can:()=>vnaCanSee(),html:()=>_vnaHTML(),calc:()=>_vnaCalc(),book:()=>vadData.book,save:w=>vadSave(w),proofUrl:r=>vadProofUrl(r),proofSave:(r,f)=>vadProof(r,f),still:D=>_vnaStill(D),about:r=>_vnaAbout(r),saved:(D,r)=>_vnaSaved(D,r)};
let _vnaPg=_VNA_PG;
/* Puts the empty page there. false: it is on the screen already. */
function _vnaMount(m,pg){
  const el=_vnaEl('vna');if(el&&el.dataset.p===pg.id)return false;
  _vnaPg=pg;m.innerHTML=`<div id="vna" data-p="${pg.id}" class="grvy-studio vna"><div id="vna-page" class="vna-page"></div><dialog id="vna-dlg" class="vna-dlg" role="dialog" aria-labelledby="vna-dt"></dialog></div>`;
  _vnaWire(_vnaEl('vna'));_vna.menu='';if(_vna.dlg&&!_vna.busy)_vna.dlg=null;
  return true;
}
function _vnaCalc(){if(!vadData)return;_vna.lines=vadLines();_vna.plan=vacSetupPlan({pos:allPOs,book:vadData.book,stores:[],today:vacToday()});}

/* ── opening the page ── */
const _vnaPosBad=()=>_posLoadAt===null?'wait':(_posLoadFailed||[]).includes('pos')?'bad':'';
function vnaRenderPage(m){
  if(!vnaCanSee()){m.innerHTML='<div class="empty">Accounts are for Afnan, Ammar and Mustafa.</div>';return;}
  if(_vnaMount(m,_VNA_PG)){_vnaPaint();_vnaOpen();return;}
  _vnaCalc();_vnaPaint();if(_vna.load==='pos')_vnaOpen();   // the POs have arrived
}
async function _vnaOpen(again){
  if(_vna.load==='on')return;
  _vna.load='on';_vna.fail='';_vnaPaint();
  try{
    if(again||!vadData||Date.now()-_vna.at>_VNA_KEEP){await vadLoad();_vna.at=Date.now();_vna.lib={};}
    if(again)await _vnaReadPos();
    _vna.load=_vnaPosBad()==='wait'?'pos':'';
    _vnaCalc();
  }catch(e){_vna.load='';_vna.fail=_vnaWhy(e,'read');_vnaPaint();return;}
  _vnaPaint();
  if(!_vnaPosBad())await _vnaAuto();
}
/* "Read again" also reads the POs of the new form, so a PO made or cut on another computer is here. */
async function _vnaReadPos(){
  const now=new Map((await getDocs(query(collection(db,'pos'),where('flow','==',2)))).docs.map(d=>[d.id,Object.assign({},d.data(),{fbKey:d.id})]));
  allPOs=allPOs.filter(p=>p.flow!==2||now.has(p.fbKey)).map(p=>now.get(p.fbKey)||p);
  const held=new Set(allPOs.map(p=>p.fbKey));allPOs=[...now.values()].filter(p=>!held.has(p.fbKey)).concat(allPOs);
}
async function _vnaAuto(){
  if(!vacVendors(vadData.book).length)return;
  const r=await vadAuto().catch(e=>({saved:0,failed:[{id:'',error:e.message}]}));
  _vna.autoFail=r.failed;
  if(r.saved){_vnaLog('Vendor bills brought up to date',_vnaMany(r.saved,'bill'));if(currentPage===VNA_PAGE)showToast(_vnaMany(r.saved,'bill')+' brought up to date by the app');}
  _vnaCalc();_vnaPaint();
}
const _vnaLog=(a,d)=>{try{Promise.resolve(logActivity(a,d)).catch(()=>{});}catch(_){}};   // never an amount: more people read the activity log
function _vnaWhy(e,read){
  const t=String(e&&e.message||e);console.warn('[vendor accounts]',e);
  if(e&&e.stale)return t;
  if(e&&e.code==='permission-denied'||/insufficient permissions/i.test(t))return read?'The database did not let this login read these accounts.':'The database refused this. It is not saved.';
  if(e&&e.code==='unavailable'||/offline|network|failed to fetch/i.test(t)||navigator.onLine===false)return read?'The accounts could not be read. Check the internet.':'The internet was lost. Try again: it is saved once only.';
  return _vnaTxt(t);
}

/* ── the page ── */
const _vnaV=()=>vadData&&vacVendors(vadData.book).find(v=>v.no===_vna.vendor);
const _vnaLine=id=>_vna.lines.find(l=>l.id===id);
const _vnaWork=v=>_vna.plan.filter(r=>r.vendor&&r.vendor.no===v.no).map(r=>r.jobLabel).join(', ')||'Outside work';
const _vnaAcc=(vendor,range)=>vacAccount({lines:_vna.lines,book:vadData.book,vendor,range});
const _vnaHead=(title,sub,right,back)=>`${back?`<div class="vna-back">${_vnaB('list','',_vnaI('back')+'Vendors','vna-link')}</div>`:''}<div class="vna-head"><div><h1 id="vna-h" tabindex="-1">${title}</h1><p class="vna-mute">${sub}</p></div><span class="vna-grow"></span>${right||''}</div>`;
function _vnaHTML(){
  if(_vna.fail)return _vnaHead('Vendors','')+`<div class="vna-card vna-pad vna-stop" role="alert"><p>${_vnaEsc(_vna.fail)}</p>${_vnaB('again','','Try again')}</div>`;
  if(_vnaPosBad()==='bad')return _vnaHead('Vendors','')+`<div class="vna-card vna-pad vna-stop" role="alert"><p>The POs could not be read, so the accounts are not shown.</p>${_vnaB('pos','','Try again')}</div>`;
  if(!vadData||_vna.load==='pos')return _vnaHead('Vendors','<span role="status">Reading the accounts</span>')+'<div class="vna-card vna-pad vna-wait" aria-hidden="true"><i></i><i></i><i></i><i></i></div>';
  const all=vacVendors(vadData.book);
  if(_vna.view==='setup'&&_vnaOwner())return _vnaSetHTML();
  if(!all.length)return _vnaHead('Vendors','Printing, embroidery, sublimation and garment dye.')+(_vnaOwner()?`<div class="vna-card vna-pad vna-stop"><h2>Set up the four vendors</h2><p>Choose for each vendor the first PO day that counts here and what is owed on that day. After that its POs come here by themselves, and it leaves Store &gt; Accounts.</p>${_vnaB('setup','','Set up the four vendors','vna-btn vna-main')}</div>`
    :'<div class="vna-card vna-pad vna-stop"><h2>Not ready yet</h2><p>Afnan or Ammar sets this up first.</p></div>');
  return _vna.view==='vendor'&&_vnaV()?_vnaVendorHTML(_vnaV()):_vnaListHTML(all);
}
const _vnaDates=say=>{
  const r=_vna.range,bad=_vnaRangeBad();
  return`<div class="vna-dates"><label for="vna-dates">Dates</label><select id="vna-dates" data-f="range.key">${VAC_RANGES.concat([['custom','Custom']]).map(([k,n])=>`<option value="${k}"${k===r.key?' selected':''}>${n}</option>`).join('')}</select>
  ${r.key==='custom'?`<span class="vna-pair" data-k="pair"><input type="date" data-f="range.from" value="${r.from}" aria-label="From date"${bad?' aria-invalid="true" aria-describedby="vna-re"':''}><span class="vna-mute">to</span><input type="date" data-f="range.to" value="${r.to}" aria-label="To date"></span>`:''}
  ${bad?'<span class="vna-err" id="vna-re" role="alert">The first date is after the last date.</span>':`<span class="vna-small vna-mute">${r.key==='all'?'':`${r.from?_vnaDay(r.from):'The start'} to ${r.to?_vnaDay(r.to):'today'}. `}${say||'Bills, adjustments and payments by their own date, a PO without a bill by its PO date.'}</span>`}</div>`;
};
const _vnaRangeBad=()=>_vna.range.key==='custom'&&!!_vna.range.from&&!!_vna.range.to&&_vna.range.from>_vna.range.to;
const _vnaRange=()=>_vnaRangeBad()?{from:'',to:''}:{from:_vna.range.from,to:_vna.range.to};
const _vnaRead=()=>`<span class="vna-small vna-mute vna-read">${_vna.at?'Read at '+new Date(_vna.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):''}${_vnaB('again','','Read again','vna-link',_vna.load?' disabled':'')}</span>`;
/* What a person has to look at: more is paid than a bill would be after cutting, vendors not set up, a new spelling, a save by the app that failed. */
function _vnaNotes(vendor){
  const out=[],ask=vacPieceEdits(_vna.lines.filter(l=>!vendor||l.vendor===vendor),vadMeta()).ask;
  ask.forEach(({line:l,over})=>out.push([l.id,`<b>${l.po} ${l.jobLabel.toLowerCase()} needs a decision.</b> Billed for ${_vnaMany(l.row.pieces,'piece')}, now ${maGroup(l.pieces)}${l.cut?' cut':' on the PO'}. ${_vnaRs(over)} more is paid than the new bill.`,_vnaB('ask',l.id,'Decide')]));
  _vna.autoFail.forEach((f,i)=>out.push(['f'+i,`<b>${_vnaEsc(f.id||'Bills')} could not be saved by the app.</b> ${_vnaEsc(_vnaTxt(f.error))}`,'']));
  if(!vendor){
    const miss=_vna.plan.filter(r=>!r.vendor),odd=_vna.plan.filter(r=>r.vendor&&r.names.some(n=>_vna.lines.some(l=>!l.vendor&&maNorm(l.vendorName)===maNorm(n))));
    if(miss.length)out.push(['miss',`<b>${miss.map(r=>_vnaEsc(r.name)).join(', ')}: not set up yet.</b> ${_vnaOwner()?'The POs come here after that.':'Afnan or Ammar does it first.'}`,_vnaOwner()?_vnaB('setup','','Set up'):'']);
    odd.forEach(r=>out.push(['odd'+r.job,`<b>${_vnaEsc(r.vendor.name)} is written in another way on some POs.</b> ${_vnaOwner()?'Open the set-up and save it again to bring them here.':'Afnan or Ammar brings them here in the set-up.'}`,_vnaOwner()?_vnaB('setup','','Open the set-up'):'']));
  }
  return out.map(([k,t,b])=>`<div class="vna-note" data-k="${k}">${_vnaI('warn',18)}<p>${t}</p>${b}</div>`).join('');
}
const _vnaLeft=n=>n<0?`${_vnaRs(-n)}<span class="vna-sub">paid ahead</span>`:_vnaRs(n);
function _vnaListHTML(all){
  const r=_vnaRange(),t=_vnaAcc('',r),A=all.map(v=>[v,_vnaAcc(v.no,r)]),need=A.reduce((n,x)=>n+x[1].needPrice,0),open=A.reduce((n,x)=>n+x[1].needPrice+x[1].unpaid,0),adj=n=>n?`<span class="vna-sub">Adjustments ${_vnaRs(n)}</span>`:'';
  return _vnaHead('Vendors','POs come here by themselves.',`${_vnaRead()}${_vnaOwner()?_vnaB('setup','','Set-up'):''}`)+_vnaNotes('')+_vnaDates()
    +`<div class="vna-card vna-pad vna-sum"><span>${t.balance<0?'Paid ahead, today':'Left to pay, today'} <b>${_vnaRs(Math.abs(t.balance))}</b></span><span>Waiting for a price <b>${need}</b></span></div>
    <div class="vna-card"><table class="vna-t"><thead><tr><th>Vendor</th><th>Work</th><th class="n">POs open</th><th class="n">Needs price</th><th class="n">Billed</th><th class="n">Paid</th><th class="n">Left to pay, today</th></tr></thead><tbody>${A.map(([v,a])=>`<tr class="go" data-k="${v.no}" data-a="vendor" data-id="${v.no}">
      <td class="s4 first">${_vnaB('vendor',v.no,_vnaEsc(v.name),'vna-open')}</td><td class="vna-mute s2 second">${_vnaWork(v)}</td><td class="n s3" data-l="POs open">${a.needPrice+a.unpaid}</td><td class="n s3" data-l="Needs price">${a.needPrice?`<span class="vna-chip need">${_vnaI('clock')}${a.needPrice} to price</span>`:'0'}</td>
      <td class="n s2" data-l="Billed">${_vnaRs(a.billed)}${adj(a.adjusted)}</td><td class="n s2" data-l="Paid">${_vnaRs(a.paid)}</td><td class="n s2 left" data-l="Left to pay">${_vnaLeft(a.balance)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td>Total</td><td class="none"></td><td class="n s3" data-l="POs open">${open}</td><td class="n s3" data-l="Needs price">${need}</td><td class="n s2" data-l="Billed">${_vnaRs(t.billed)}${adj(t.adjusted)}</td><td class="n s2" data-l="Paid">${_vnaRs(t.paid)}</td><td class="n s2" data-l="Left to pay">${_vnaLeft(t.balance)}</td></tr></tfoot></table></div>
    <p class="vna-small vna-mute">A PO is open until its bill is fully paid.</p>`;
}
function _vnaVendorHTML(v){
  const a=_vnaAcc(v.no,_vnaRange()),tab=_vna.tab,before=_vnaDay(v.date);
  const acts=`<div class="vna-acts2">${_vnaB('excel','','Export to Excel','vna-btn',_vna.busy==='excel'?' disabled':'')}${_vnaB('add','','Add PO')}${_vnaB('pay','','Record payment','vna-btn vna-main')}</div>`;
  const tabs=[['pos','POs'],['payments','Payments'],['prices','Remembered prices'],['old','Before '+before]].map(([k,n])=>_vnaTog('tab',k,n,tab===k)).join('');
  return _vnaHead(_vnaEsc(v.name),`${_vnaWork(v)}. POs from ${before}.`,acts,true)+_vnaNotes(v.no)+`<div class="vna-line">${_vnaDates()}<span class="vna-grow"></span>${_vnaRead()}</div>`+_vnaDash(a)
    +`<div class="vna-card"><div class="vna-top"><div class="vna-togs" role="group" aria-label="Show">${tabs}</div><span class="vna-grow"></span>${tab==='pos'?`<div class="vna-find" data-k="find"><input type="text" id="vna-q" data-f="q" value="${_vnaEsc(_vna.q)}" autocomplete="off" placeholder="PO number or product" aria-label="Search POs by number or product">${_vna.q?_vnaB('clear','','Clear'):''}</div>`:''}</div>${_VNA_TAB[tab](v,a)}</div>`
    +(_vnaOwner()?_vnaLedger(v):'');
}
function _vnaDash(a){
  const four=!!a.adjusted,figs=[['Billed',_vnaRs(a.billed)]].concat(four?[['Adjustments',_vnaRs(a.adjusted)]]:[],[['Paid',_vnaRs(a.paid)],a.balance<0?['Paid ahead, today',_vnaRs(a.advance),'lead']:['Left to pay, today',_vnaRs(a.balance),'lead'],
    ['Pieces billed',maGroup(a.pieces)],['Average price',a.pieces?_vnaRate(a.billed/a.pieces):'None'],['Waiting for a price',a.needPrice]]);
  const M=a.months.slice(-3),top=Math.max(1,...M.flatMap(m=>[m.billed,m.paid])),bar=(n,w)=>`<p><i style="--w:${n/top}"></i>${_vnaRs(n)} ${w}</p>`,none='<p class="vna-small vna-mute">Nothing in these dates.</p>';
  return`<div class="vna-card vna-dash${_vna.more?' all':''}"><div class="vna-nums${four?' four':''}">${figs.map(([n,x,c])=>`<div class="${c||''}"><span>${n}</span><b>${x}</b></div>`).join('')}</div>
    <div class="extra"><h2>Billed and paid by month</h2>${M.map(m=>`<div class="vna-mon"><span>${MA_MONTHS[+m.month.slice(5)-1]}</span><div>${bar(m.billed,'billed')}${bar(m.paid,'paid')}</div></div>`).join('')||none}</div>
    <div class="extra"><h2>Highest bills by product</h2>${a.products.length?`<ol class="vna-best">${a.products.slice(0,3).map(p=>`<li><span>${_vnaEsc(p.articleName)}</span><b>${_vnaRs(p.amount)}</b></li>`).join('')}</ol>`:none}</div>
    <div class="showmore">${_vnaB('more','',_vna.more?'Hide months and products':'Show months and products','vna-link',` aria-expanded="${_vna.more}"`)}</div></div>`;
}
const _vnaCount=t=>`<p class="vna-small vna-mute vna-count" role="status">${t}</p>`;
const _vnaRest=(all,what)=>all>_vna.n?`<div class="vna-rest"><span class="vna-small vna-mute">Showing ${_vna.n} of ${_vnaMany(all,what)}</span>${_vnaB('next','',`Show ${Math.min(_VNA_MORE,all-_vna.n)} more`)}</div>`:'';
const _vnaTable=(heads,rows,none,cls)=>`<table class="vna-t ${cls||''}"><thead><tr>${heads.map(h=>h[0]==='>'?`<th class="n">${h.slice(1)}</th>`:`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows||`<tr data-k="none"><td colspan="${heads.length}" class="vna-none">${none}</td></tr>`}</tbody></table>`;
const _VNA_TAB={
  pos(v,a){
    const L=vacSearch(a.lines,_vna.q),q=_vna.q.trim();
    return _vnaCount(q?`${L.length} of ${_vnaMany(a.lines.length,'PO')}`:_vnaMany(a.lines.length,'PO')+(a.needPrice?`, ${a.needPrice} to price`:''))
      +_vnaTable(['PO','Product','Units','>Price per piece','>Bill','State',''],L.slice(0,_vna.n).map(_vnaRow).join(''),a.lines.length?'No PO has this number or product.':'No POs in these dates.','lines')+_vnaRest(L.length,'PO');
  },
  payments(v){
    const r=_vnaRange(),L=vadData.book.filter(d=>d.kind==='payment'&&d.vendor===v.no&&(!r.from||d.date>=r.from)&&(!r.to||d.date<=r.to)).sort((x,y)=>x.date<y.date?1:x.date>y.date?-1:y.ts-x.ts);
    return _vnaCount(_vnaMany(L.length,'payment'))+_vnaTable(['Date','How','Pays','Note','Entered by','Proof','>Amount',''],L.slice(0,_vna.n).map(p=>{
      const off=p.status==='void',say=`payment of ${_vnaRs(p.amount)} on ${_vnaDay(p.date)}`,menu=[p.proof&&!off?['proofadd','Another proof']:'',!off&&!p.proof&&p.method==='cash'?['proofadd','Add proof']:'',vacCanVoid(p,session.u)?['void','Void payment']:''].filter(Boolean);
      return`<tr data-k="${p.no}" class="${_vna.fresh===p.no?'fresh':''}${off?' off':''}"><td class="s3" data-l="Date">${_vnaDay(p.date)}</td><td class="s3" data-l="How">${VAC_METHODS.find(m=>m[0]===p.method)[2]}</td><td class="s3" data-l="Pays">${p.bill?_vnaBillName(p.bill):'Oldest bill first'}</td><td class="${p.note||off?'':'none'}" data-l="Note">${_vnaEsc(p.note)}${off?`<span class="vna-sub">Void by ${_vnaEsc(_vnaWho(p.voidedBy))}: ${_vnaEsc(p.voidReason)}</span>`:''}</td><td class="s3" data-l="Entered by">${_vnaEsc(_vnaWho(p.by))}</td>
        <td class="s3" data-l="Proof">${p.proof?_vnaB('proof',p.no,_vnaI('clip')+'Proof','vna-btn',` aria-label="Open the proof, ${say}"`):off?'None':p.method==='cash'?'<span class="vna-mute">Not needed</span>':_vnaB('proofadd',p.no,'Add proof','vna-link')}</td><td class="n s3 left" data-l="Amount">${off?`<s>${_vnaRs(p.amount)}</s> ${_vnaChip('void')}`:_vnaRs(p.amount)}</td><td class="n s3${menu.length?'':' none'}">${menu.length?_vnaMenu(p.no,say,menu):''}</td></tr>`;
    }).join(''),'No payments in these dates.')+_vnaRest(L.length,'payment');
  },
  prices(v){
    const bills=vadData.book.filter(b=>b.kind==='bill'&&b.vendor===v.no&&b.status==='posted'),by={};
    bills.forEach(b=>{(by[b.article+' '+b.job]=by[b.article+' '+b.job]||[]).push(b);});
    const L=Object.values(by).map(l=>({b:l.sort((x,y)=>y.ts-x.ts)[0],p:vacPrice(vadData.book,l[0].article,l[0].job)})).sort((x,y)=>x.b.articleName.localeCompare(y.b.articleName));
    return _vnaCount('A new price on any bill is remembered for the next PO of that product.')+_vnaTable(['Product','Work','>Price per piece','From','Set by','When'],L.slice(0,_vna.n).map(({b,p})=>`<tr data-k="${_vnaEsc(b.article+b.job)}"><td><b>${_vnaEsc(b.articleName)}</b></td><td class="s3" data-l="Work">${vacJobLabel(b.job)}</td><td class="n s3 left" data-l="Price per piece">${_vnaRate(p.rate)}</td><td class="s2" data-l="From">${_vnaBillName(p.bill)}</td><td class="s2" data-l="Set by">${_vnaEsc(_vnaWho(p.by))}</td><td class="s2" data-l="When">${_vnaDay(vacToday(p.at))}</td></tr>`).join(''),'No price is remembered yet.')+_vnaRest(L.length,'price');
  },
  old(v){
    const o=_vna.old[v.no];
    if(!o||o==='on')return _vnaCount('Reading the store book');
    if(o.error)return`<div class="vna-pad vna-stop" role="alert"><p>${_vnaEsc(o.error)}</p>${_vnaB('tab','old','Try again')}</div>`;
    return _vnaCount(`Before ${_vnaDay(v.date)}, store book. To look at only. ${o.rows.length?`Balance there ${_vnaRs(o.balance)}. `:''}Brought over here: ${_vnaRs(v.amount)}.`)+_vnaTable(['Date','Entry','Reference','>Billed','>Paid','>Balance'],o.rows.slice().reverse().slice(0,_vna.n).map((r,i)=>`<tr class="${r.void?'off':''}" data-k="o${i}"><td class="s2" data-l="Date">${_vnaDay(r.date)}</td><td class="s4">${_vnaEsc(r.what)}${r.late?'<span class="vna-sub">Entered after the move, in no balance here</span>':''}</td><td class="${r.ref?'':'none'}" data-l="Reference">${_vnaEsc(r.ref)}</td><td class="n s2" data-l="Billed">${r.billed?_vnaRs(r.billed):''}</td><td class="n s2" data-l="Paid">${r.paid?_vnaRs(r.paid):''}</td><td class="n s2 left" data-l="Balance">${r.void?'Void':_vnaRs(r.balance)}</td></tr>`).join(''),'Nothing in the store book for this vendor.')+_vnaRest(o.rows.length,'row');
  }
};
const _vnaBillName=id=>{const b=vadData.book.find(d=>d.no===id);return b?`${b.po} ${vacJobLabel(b.job).toLowerCase()}`:id;};
const _vnaMenu=(id,of,items)=>`<div class="vna-menubox">${_vnaB('menu',id,'More','vna-link vna-more',` aria-haspopup="menu" aria-expanded="${_vna.menu===id}" aria-label="More for ${_vnaEsc(of)}"`)}<div class="vna-menu" role="menu"${_vna.menu===id?'':' hidden'}>${items.map(([a,t])=>_vnaB(a,id,t,'',' role="menuitem" tabindex="-1"')).join('')}</div></div>`;
const _VNA_WARN={cancelled:()=>'The PO is cancelled. Void this bill if nothing is owed.',vendor:()=>'The PO names another vendor now. Void this bill to move it.',job:l=>`The PO has no ${l.jobLabel.toLowerCase()} any more.`};
function _vnaRow(l){
  const b=l.row&&l.row.status==='posted'?l.row:null,units=b?b.pieces:l.pieces,typed=_vna.price[l.id]||'',err=_vna.perr[l.id],busy=_vna.busy===l.id;
  const how=!l.inApp?'Typed by hand':l.cut?l.cut===l.ordered?'All cut':`${maGroup(l.ordered)} ordered, ${maGroup(l.cut)} cut`:'Ordered, not cut yet';
  const first=`<td class="s3 first"><b>${_vnaEsc(l.po)}</b><span class="vna-sub">${_vnaDay(l.day)}${l.hand?', added by '+_vnaEsc(_vnaWho(l.row.by)):''}</span></td><td class="s3" data-l="Product">${_vnaEsc(l.articleName)}<span class="vna-sub">${l.jobLabel}</span></td><td class="s3" data-l="Units">${maGroup(units)}<span class="vna-sub">${how}</span></td>`;
  const warn=l.warn?`<span class="vna-sub vna-warn">${_vnaI('warn',13)}${_VNA_WARN[l.warn](l)}</span>`:'',tr=x=>`<tr data-k="${l.id}"${_vna.fresh===l.id?' class="fresh"':''}>${x}</tr>`;
  if(!b){
    const rate=vacRate(typed),menu=l.hand&&vacCanVoid(l.row,session.u)?[['void','Remove']]:[];
    return tr(`${first}<td class="n vna-paycell" data-l="Price per piece"><div class="vna-enter"><input type="text" inputmode="decimal" id="vna-p-${l.id}" data-f="price.${l.id}" data-go="price" data-id="${l.id}" value="${_vnaEsc(typed)}" autocomplete="off" placeholder="Rs" aria-label="Price per piece for ${_vnaEsc(l.po)}, ${_vnaEsc(l.articleName)}"${err?` aria-invalid="true" aria-describedby="vna-e-${l.id}"`:''}${busy?' disabled':''}>${_vnaB('price',l.id,busy?'Saving':'Make bill','vna-btn vna-main',busy?' disabled':'')}</div>${err?`<p class="vna-err" id="vna-e-${l.id}" role="alert">${_vnaEsc(err)}</p>`:l.voided?`<span class="vna-sub">Its bill was void: ${_vnaEsc(l.voided.voidReason)}</span>`:''}</td>
      <td class="n s3 left" data-l="Bill">${rate?`${_vnaRs(vacAmount(l.pieces,rate))}<span class="vna-sub">${maGroup(l.pieces)} x ${_vnaRate(rate)}</span>`:'<span class="vna-mute">None yet</span>'}</td><td class="s3 second">${_vnaChip('price')}</td><td class="n s3${menu.length?'':' none'}">${menu.length?_vnaMenu(l.id,l.po,menu):''}</td>`);
  }
  const last=vacHistory(b).pop(),live=l.adjusts.filter(x=>x.status==='posted'),note=last&&last.before.rate&&last.before.rate!==b.rate?`Was ${_vnaRate(last.before.rate)}. ${_vnaEsc(last.reason)}`:b.auto&&!b.edits.length?'Remembered price':'';
  return tr(`${first}<td class="n s3" data-l="Price per piece">${_vnaRate(b.rate)}${note?`<span class="vna-sub">${note}</span>`:''}</td><td class="n${live.length?'':' s3'} left" data-l="Bill">${_vnaRs(l.amount)}${live.length?`<span class="vna-sub">${live.map(x=>_vnaEsc(_vnaAdj(x))).join('<br>')}</span><span class="vna-sub"><b>To pay ${_vnaRs(l.total)}</b></span>`:''}</td>
    <td class="s3 second">${_vnaChip(l.state)}${l.state==='part'?`<span class="vna-sub">Part paid, ${_vnaRs(l.left)} left</span>`:''}${warn}</td><td class="n${l.left>0?'':' s3'} vna-end"><div class="vna-rowacts">${l.left>0?_vnaB('mark',l.id,'Mark paid','vna-btn',` aria-label="Mark ${_vnaEsc(l.po)} paid"`):''}${_vnaMenu(l.id,l.po,[['adjust','Adjust'],['change','Change price'],['void','Void bill']])}</div></td>`);
}
function _vnaLedger(v){
  const g=vacLedger(vadData.book,v.no,_vnaRange()),adj=g.rows.some(x=>x.adjusted),n=_vna.ln||_VNA_MORE,L=g.rows.slice(-n),more=g.rows.length-L.length,cell=(l,x,c)=>`<td class="n s2${x?'':' none'}${c||''}" data-l="${l}">${x?_vnaRs(x):''}</td>`,hid=adj?'':' hide';
  return`<div class="vna-card"><div class="vna-top"><h2>Ledger</h2><span class="vna-small vna-mute">Oldest first. Only Afnan and Ammar see this.</span></div>${more?`<div class="vna-rest"><span class="vna-small vna-mute">The last ${L.length} of ${_vnaMany(g.rows.length,'entry','entries')}</span>${_vnaB('earlier','','Show earlier ones')}</div>`:''}
    <table class="vna-t"><thead><tr><th>Date</th><th>Entry</th><th>Entered by</th><th class="n">Bill</th><th class="n${hid}">Adjustment</th><th class="n">Payment</th><th class="n">Balance</th></tr></thead><tbody>${_vnaRange().from?`<tr data-k="fwd"><td class="s2" data-l="Date">${_vnaDay(_vnaRange().from)}</td><td class="s4"><b>Brought forward</b></td><td class="none"></td><td class="none"></td><td class="none${hid}"></td><td class="none"></td><td class="n s2 left" data-l="Balance">${_vnaRs(g.forward)}</td></tr>`:''}
    ${L.map(x=>`<tr data-k="l${x.no}"${_vna.fresh===x.no?' class="fresh"':''}><td class="s2" data-l="Date">${_vnaDay(x.date)}</td><td class="s4"><b>${_vnaEsc(x.row.kind==='payment'?VAC_METHODS.find(m=>m[0]===x.row.method)[2]+(x.row.bill?' for '+_vnaBillName(x.row.bill):''):x.what)}</b>${x.detail?`<span class="vna-sub">${_vnaEsc(_vnaTxt(x.detail))}</span>`:''}</td><td data-l="Entered by">${_vnaEsc(_vnaWho(x.row.by))}${x.row.auto?'<span class="vna-sub">Remembered price</span>':''}</td>${cell('Bill',x.billed)}${cell('Adjustment',x.adjusted,hid)}${cell('Payment',x.paid)}<td class="n s2 left" data-l="Balance">${_vnaRs(x.balance)}</td></tr>`).join('')}${g.rows.length?'':'<tr data-k="none"><td colspan="7" class="vna-none">Nothing in these dates.</td></tr>'}</tbody>
    <tfoot><tr><td>Total</td><td class="none"></td><td class="none"></td>${cell('Bills',g.billed)}${cell('Adjustments',g.adjusted,hid)}${cell('Payments',g.paid)}<td class="n s2" data-l="Balance">${_vnaRs(g.closing)}</td></tr></tfoot></table></div>`;
}

/* ── the set-up step (Afnan and Ammar) ── */
async function _vnaSetOpen(){
  _vna.view='setup';_vna.set={load:true,d:{},open:{},err:{}};_vnaPaint();
  try{
    const plan=vadCanWrite()?await vadSetupRead():vacSetupPlan({pos:allPOs,book:vadData.book,stores:[],today:vacToday()});   // the test login does not read what the store owes
    _vna.at=Date.now();_vna.set.plan=plan;_vna.set.load=false;
    plan.forEach(r=>{_vna.set.d[r.job]={day:r.day,opening:String(r.opening),reason:'',stores:r.stores.map(v=>v.id),own:!!r.vendor};});
  }catch(e){_vna.set={fail:_vnaWhy(e,'read')};}
  _vnaCalc();_vnaPaint();
}
function _vnaSetHTML(){
  const S=_vna.set,head=_vnaHead('Set up the vendors','Once for each vendor. Only Afnan and Ammar do this.','',true);
  if(S.fail)return head+`<div class="vna-card vna-pad vna-stop" role="alert"><p>${_vnaEsc(S.fail)}</p>${_vnaB('setup','','Try again')}</div>`;
  if(S.load)return head+'<div class="vna-card vna-pad vna-wait" role="status" aria-label="Reading the store accounts"><i></i><i></i><i></i></div>';
  return head+'<div class="vna-card vna-pad vna-small"><p>From the day you choose, the POs of the vendor come here. Before that day everything stays in the store book, and you can still look at it.</p><p>A vendor that is set up leaves Store &gt; Accounts for everyone. The cash of the store does not change.</p></div>'
    +`<div class="vna-sets">${S.plan.map(r=>{
      const v=r.vendor&&vadData.book.find(x=>x.no===r.vendor.no)||r.vendor,d=S.d[r.job],e=S.err[r.job],busy=_vna.busy==='set'+r.job,id='vna-s-'+r.job,open=!v||S.open[r.job],bad=f=>e&&e.field===f?` aria-invalid="true" aria-describedby="${id}-e"`:'';
      const names=r.names.filter(n=>n!==(v?v.name:r.name));
      return`<section class="vna-card vna-pad vna-set" data-k="${r.job}"><div class="vna-head"><div><h2>${_vnaEsc(v?v.name:r.name)}</h2><p class="vna-small vna-mute">${r.jobLabel}${names.length?'. On POs also: '+names.map(_vnaEsc).join(', '):r.names.length?'':'. No PO names it yet'}</p></div><span class="vna-grow"></span>${v?`<span class="vna-chip paid">${_vnaI('ok')}Set up</span>`:`<span class="vna-chip need">${_vnaI('clock')}Not set up</span>`}</div>
        ${v?`<p>POs from ${_vnaDay(v.date)}. Owed on that day: ${_vnaRs(v.amount)}.</p>`:''}
        ${open?`<fieldset${busy?' disabled':''}><legend class="vna-small">Its accounts in the store</legend>${r.stores.length?r.stores.map(s=>{const kept=v&&v.stores.includes(s.id);return`<label class="vna-tick"><input type="checkbox" data-f="set.${r.job}.${_vnaEsc(s.id)}"${d.stores.includes(s.id)?' checked':''}${kept?' disabled':''}><span>${_vnaEsc(s.name)}<span class="vna-sub">${s.balance<0?`The store has paid ${_vnaRs(-s.balance)} ahead`:`The store owes ${_vnaRs(s.balance)} today`}</span></span></label>`;}).join(''):'<p class="vna-small vna-mute">None found. It starts here.</p>'}</fieldset>
        <div class="vna-two"><div class="vna-field"><label for="${id}-d">First PO day here</label><input type="date" id="${id}-d" data-f="set.${r.job}.day" value="${d.day}" max="${vacToday()}"${bad('day')}${busy?' disabled':''}></div><div class="vna-field"><label for="${id}-o">Owed on that day</label><input type="text" inputmode="text" id="${id}-o" data-f="set.${r.job}.opening" value="${_vnaEsc(d.opening)}" autocomplete="off"${bad('opening')}${busy?' disabled':''}></div></div>
        <p class="vna-small vna-mute">${d.own?'':'This is what the store owes today. '}Write 0 for nothing, or a minus if we paid ahead.</p>
        ${v?`<div class="vna-field"><label for="${id}-r">Why is it changed</label><input type="text" id="${id}-r" data-f="set.${r.job}.reason" value="${_vnaEsc(d.reason)}" maxlength="200" autocomplete="off"${bad('reason')}${busy?' disabled':''}></div>`:''}
        ${e?`<p class="vna-err" id="${id}-e" role="alert">${_vnaEsc(e.text)}</p>`:''}<div class="vna-acts">${v?_vnaB('setopen',r.job,'Cancel','vna-btn',busy?' disabled':''):''}${_vnaB('setsave',r.job,busy?'Saving':v?'Save the change':'Set up '+_vnaEsc(r.name),'vna-btn vna-main',busy?' disabled':'')}</div>`:`<div class="vna-acts">${_vnaB('setopen',r.job,'Correct it')}</div>`}</section>`;}).join('')}</div>`;
}

/* ── the dialogs. _vna.dlg: {type, id: a line or a row, d: what is typed, file, start, err, field, leave, w} ── */
const _vnaRowOf=id=>_vnaPg.book().find(b=>b.no===id);
const _vnaInput=(D,f,label,o)=>{o=o||{};const bad=D.field===f||(D.field||'').split(' ').includes(f);return`<div class="vna-field"><label for="vna-i-${f}">${label}</label><input type="${o.type||'text'}" id="vna-i-${f}" data-f="d.${f}" data-go="save" value="${_vnaEsc(D.d[f])}" autocomplete="off"${o.more||''}${o.focus?' data-focus':''}${bad?' aria-invalid="true" aria-describedby="vna-de"':''}${_vna.busy?' disabled':''}></div>`;};
const _vnaDlgHead=(t,s)=>`<div><h2 id="vna-dt" tabindex="-1">${t}</h2>${s?`<p class="vna-mute vna-small">${s}</p>`:''}</div>`;
const _vnaDlgErr=D=>D.err?`<p class="vna-err" id="vna-de" role="alert">${_vnaEsc(D.err)}</p>`:'';
function _vnaDlgActs(D,save){
  if(D.leave)return`<div class="vna-leave" role="alert"><p>Close without saving?</p>${_vnaB('stay','','Keep it open')}${_vnaB('leave','','Close, do not save','vna-btn vna-bad')}</div>`;
  return`<div class="vna-acts">${_vnaB('close','',save?'Cancel':'Close','vna-btn'+(save?'':' vna-main'),_vna.busy?' disabled':'')}${save?_vnaB('save','',_vna.busy==='up'?'Sending the file':_vna.busy?'Saving':save,'vna-btn vna-main',_vna.busy?' disabled':''):''}</div>`;
}
const _vnaDrop=(D,text)=>`<div data-k="drop"><label class="vna-drop"><input type="file" accept="image/*,application/pdf" data-file aria-describedby="vna-de"${_vna.busy?' disabled':''}>${_vnaI('clip',18)}<span>${D.file?`<b>${_vnaEsc(D.file.name)}</b>, ${D.file.size<1048576?Math.max(1,Math.round(D.file.size/1024))+' KB':(D.file.size/1048576).toFixed(1)+' MB'}`:text}</span></label>${D.file?_vnaB('nofile','','Remove this file','vna-link',_vna.busy?' disabled':''):''}</div>`;
const _vnaOf=l=>`${_vnaEsc(l.vendorName)}, ${_vnaEsc(l.articleName)}`;
/* What a payment that is being typed would pay, worked out by the core on a copy of the book. */
function _vnaPays(vendor,amount,bill){
  const book=vadData.book,was=vacAllocate(book,vendor).paid,row={kind:'payment',no:'~',vendor,status:'posted',amount,bill:bill||null,date:vacToday()},now=vacAllocate(book.concat(row),vendor).paid,left=vacAccount({book:book.concat(row),lines:[],vendor}).balance;
  const P=Object.keys(now).filter(k=>now[k]>(was[k]||0)).map(k=>[k,now[k]-(was[k]||0),book.find(b=>b.no===k)]).sort((a,b)=>(b[2].kind==='vendor')-(a[2].kind==='vendor')||(a[2].date<b[2].date?-1:1));
  const full=k=>{const l=_vnaLine(k),b=_vnaRowOf(k);return now[k]>=(l?l.total:b.amount)?'paid in full':'part paid';};
  return P.slice(0,4).map(([k,n,b])=>`<p>${b.kind==='vendor'?'Owed at the start':_vnaBillName(k)}: ${full(k)}, ${_vnaRs(n)}</p>`).join('')+(P.length>4?`<p>And ${_vnaMany(P.length-4,'more bill')}</p>`:'')+`<p class="vna-mute">After this, ${left<0?_vnaRs(-left)+' is paid ahead':_vnaRs(left)+' left to pay'}.</p>`;
}
const _vnaDlgPay=(D,title,sub,vendor,line,save)=>{
  const amount=maParseRupees(D.d.amount),ok=Number.isInteger(amount)&&amount>0&&(!line||amount<=line.left),cash=D.d.method==='cash';
  return _vnaDlgHead(title,sub)+`<div class="vna-two">${_vnaInput(D,'amount','Amount',{more:' inputmode="numeric" placeholder="Rs"',focus:true})}${_vnaInput(D,'date','Date',{type:'date',more:` max="${vacToday()}"`})}</div>
    <div class="vna-field"><span class="vna-label" id="vna-ml">How it was paid</span><div class="vna-togs" role="group" aria-labelledby="vna-ml">${VAC_METHODS.map(m=>_vnaTog('method',m[0],m[1],D.d.method===m[0],_vna.busy?' disabled':'')).join('')}</div></div>
    ${cash?'<p class="vna-small vna-mute" data-k="cash">Saved as paid in cash. No proof is needed.</p>':D.d.method?_vnaDrop(D,D.proof?'The proof is saved. Choose a file only to replace it':'Add the proof: a picture or a PDF, 10 MB at most'):''}${_vnaInput(D,'note','Note, if needed',{more:' maxlength="200"'})}${'reason' in D.d?_vnaInput(D,'reason','Why is it changed',{more:' maxlength="200"'}):''}
    ${_vnaDlgErr(D)}<div class="vna-pays">${ok?(_vnaPg.pays||_vnaPays)(vendor,amount,line&&line.id):`<p class="vna-mute">${line?`Pays only ${line.po}.`:'Pays the oldest bill first.'}</p>`}</div>${_vnaDlgActs(D,save)}`;
};
const _VNA_DLG={
  pay(D){const v=_vnaV(),b=_vnaAcc(v.no).balance;return _vnaDlgPay(D,'Record payment',`${_vnaEsc(v.name)}. ${b<0?_vnaRs(-b)+' is paid ahead':_vnaRs(b)+' left to pay'}.`,v.no,null,'Save payment');},
  mark(D){const l=_vnaLine(D.id);return _vnaDlgPay(D,`Mark ${l.po} paid`,`${_vnaOf(l)}. ${l.adjust?'After adjustments':'Bill'} ${_vnaRs(l.total)}, ${_vnaRs(l.left)} left.`,l.vendor,l,'Mark paid');},
  change(D){
    const l=_vnaLine(D.id),r=vacSetPrice(l,D.d.rate,vadMeta(),{reason:D.d.reason||'-'}),other=l.price&&l.price.rate!==l.rate?` Remembered now: ${_vnaRate(l.price.rate)}.`:'';
    return _vnaDlgHead(`Change price on ${l.po}`,`${_vnaEsc(l.articleName)}, ${l.jobLabel.toLowerCase()}. Now ${maGroup(l.row.pieces)} x ${_vnaRate(l.rate)} = ${_vnaRs(l.amount)}.${other}`)+_vnaInput(D,'rate','New price per piece',{more:' inputmode="decimal" placeholder="Rs"',focus:true})+_vnaInput(D,'reason','Why',{more:' maxlength="200"'})
      +`${_vnaDlgErr(D)}<div class="vna-pays"><p>${r.error?'Only this bill changes.':`New bill: ${maGroup(r.data.pieces)} x ${_vnaRate(r.data.rate)} = ${_vnaRs(r.data.amount)}.${l.adjust?` To pay after adjustments ${_vnaRs(r.data.amount+l.adjust)}.`:''} Only this bill changes.`}</p>${r.over?`<p>${_vnaRs(r.over)} more is paid than the new bill. It goes to the oldest bill.</p>`:''}<p class="vna-mute">The new price is remembered for the next PO.</p></div>${_vnaDlgActs(D,'Save new price')}`;
  },
  ask(D){
    const l=_vnaLine(D.id),r=vacSetPrice(l,l.rate,vadMeta(),{reason:'-'});
    return _vnaDlgHead(`${l.po}, ${maGroup(l.pieces)} pieces`,_vnaOf(l))+`<div class="vna-pays"><p>Bill now: ${maGroup(l.row.pieces)} x ${_vnaRate(l.rate)} = ${_vnaRs(l.amount)}.</p>${r.error?'':`<p>New bill: ${maGroup(l.pieces)} x ${_vnaRate(l.rate)} = ${_vnaRs(r.data.amount)}.</p>${r.over?`<p>${_vnaRs(r.over)} more is paid than that. It goes to the oldest bill, or stays paid ahead.</p>`:''}`}</div>${D.err?_vnaDlgErr(D):r.error?`<p class="vna-err" role="alert">${_vnaEsc(_vnaTxt(r.error))}</p>`:''}${_vnaDlgActs(D,`Bill ${maGroup(l.pieces)} pieces`)}`;
  },
  adjust(D){
    const l=_vnaLine(D.id),off=D.d.kind==='off',n=maParseRupees(D.d.amount),ok=Number.isInteger(n)&&n>0;
    return _vnaDlgHead(`Adjust ${l.po}`,`${_vnaOf(l)}. The bill itself does not change.`)+(l.adjusts.length?`<ul class="vna-had">${l.adjusts.map(a=>`<li data-k="${a.no}"><span>${a.status==='void'?`<s>${_vnaEsc(_vnaAdj(a))}</s><span class="vna-sub">Cancelled by ${_vnaEsc(_vnaWho(a.voidedBy))}: ${_vnaEsc(a.voidReason)}</span>`:`${_vnaEsc(_vnaAdj(a))}<span class="vna-sub">${_vnaDay(a.date)}, ${_vnaEsc(_vnaWho(a.by))}</span>`}</span><span class="vna-grow"></span>${a.status==='void'?'':_vnaB('void',a.no,'Cancel it','vna-link',_vna.busy?' disabled':'')}</li>`).join('')}</ul>`:'')
      +`<div class="vna-togs" role="group" aria-label="Take off or add">${_vnaTog('kind','off','Take off',off)}${_vnaTog('kind','add','Add',!off)}</div><div class="vna-two">${_vnaInput(D,'amount','Amount',{more:' inputmode="numeric" placeholder="Rs"',focus:true})}${_vnaInput(D,'date','Date',{type:'date',more:` max="${vacToday()}"`})}</div>${_vnaInput(D,'note','Why',{more:' maxlength="200" placeholder="Like: 5 damaged"'})}
      ${_vnaDlgErr(D)}<div class="vna-pays"><p>To pay now ${_vnaRs(l.total)}${ok?`, after this ${_vnaRs(l.total+(off?-n:n))}`:''}.</p></div>${_vnaDlgActs(D,'Save adjustment')}`;
  },
  void(D){
    const r=_vnaRowOf(D.id),open=r.kind==='bill'&&r.status==='open',t=r.kind==='bill'?[open?`Remove ${r.po}`:`Void the bill of ${r.po}`,open?'It has no price yet, so nothing is lost.':`${_vnaEsc(r.articleName)}, ${_vnaRs(r.amount)}.`,open?'Remove':'Void bill',open?'':'The PO stays here and waits for a price. A payment on it goes to the oldest bill.']
      :r.kind==='adjust'?[`Cancel the adjustment on ${r.po}`,_vnaEsc(_vnaAdj(r))+'.','Cancel adjustment','It stays in the list as cancelled.']:['Void this payment',`${_vnaRs(r.amount)} on ${_vnaDay(r.date)}.`,'Void payment','The bills it paid are open again. The payment stays in the list as void.'],w=vacVoid(r,'-',vadMeta(),vadData.book);
    return _vnaDlgHead(t[0],t[1])+_vnaInput(D,'reason','Why',{more:' maxlength="200"',focus:true})+_vnaDlgErr(D)+(t[3]||w.over?`<div class="vna-pays"><p>${t[3]}</p>${w.over?`<p>${_vnaRs(w.over)} more is paid than the bill would be. It goes to the oldest bill.</p>`:''}</div>`:'')+_vnaDlgActs(D,t[2]);
  },
  proof(D){
    const p=_vnaRowOf(D.id);
    return _vnaDlgHead('Payment proof',`${_vnaRs(p.amount)} on ${_vnaDay(p.date)}. ${VAC_METHODS.find(m=>m[0]===p.method)[2]}. Added by ${_vnaEsc(_vnaWho(p.proof.by))}.`)+(D.err?`<p class="vna-err" role="alert">${_vnaEsc(D.err)}</p>`:!D.url?'<div class="vna-wait" role="status" aria-label="Opening the file"><i></i><i></i></div>'
      :`${p.proof.format==='pdf'||D.bad?`<p class="vna-pays">${D.bad?'This picture cannot be shown here.':'This is a PDF.'} Open it in a new tab.</p>`:`<img class="vna-photo" src="${_vnaEsc(D.url)}" alt="Payment proof, ${_vnaEsc(p.proof.name)}">`}<p><a class="vna-btn" href="${_vnaEsc(D.url)}" target="_blank" rel="noopener noreferrer">Open in a new tab</a></p>`)+_vnaDlgActs(D);
  },
  proofadd(D){const p=_vnaRowOf(D.id);return _vnaDlgHead(p.proof?'Another proof':'Add proof',`${_vnaRs(p.amount)} on ${_vnaDay(p.date)}.${p.proof?' The first one stays in the history.':''}`)+_vnaDrop(D,'Choose a picture or a PDF, 10 MB at most')+_vnaDlgErr(D)+_vnaDlgActs(D,'Save proof');},
  add(D){
    const v=_vnaV(),d=D.d,hand=d.mode==='hand',work=`<div class="vna-field"><label for="vna-i-job">Work</label><select id="vna-i-job" data-f="d.job"${_vna.busy?' disabled':''}>${VGP_JOBS.map(j=>`<option value="${j[0]}"${j[0]===d.job?' selected':''}>${j[1]}</option>`).join('')}</select></div>`;
    const known=!D.w0?null:D.w0.error?null:D.w0.data,price=_vnaInput(D,'rate','Price per piece, if known',{more:' inputmode="decimal" placeholder="Rs"'});
    return _vnaDlgHead('Add PO',`${_vnaEsc(v.name)}. For a PO that is not here by itself.`)+`<div class="vna-togs" role="group" aria-label="Where the PO is">${_vnaTog('mode','app','PO in the app',!hand)}${_vnaTog('mode','hand','PO is not in the app',hand)}</div>`
      +(hand?`<div class="vna-two" data-k="h1">${_vnaInput(D,'po','PO number',{more:' maxlength="20" placeholder="PO-"',focus:true})}${_vnaInput(D,'pieces','Pieces',{more:' inputmode="numeric"'})}</div><div data-k="h2">${_vnaInput(D,'articleName','Product',{more:' maxlength="120"'})}</div><div class="vna-two" data-k="h3">${work}${_vnaInput(D,'date','Date',{type:'date',more:` max="${vacToday()}"`})}</div>`
        :`<div data-k="a1">${work}</div><div data-k="a2">${_vnaInput(D,'q','Find the PO',{more:' placeholder="PO number or product"',focus:true})}</div><div class="vna-pick" data-k="a3">${_vnaPicks(d)}</div>`)+price
      +_vnaDlgErr(D)+`<div class="vna-pays">${known?`<p>${_vnaEsc(known.po)}, ${_vnaEsc(known.articleName)}, ${_vnaMany(known.pieces,'piece')}.</p><p class="vna-mute">${known.rate?`${known.auto?'Remembered price. ':''}Bill ${maGroup(known.pieces)} x ${_vnaRate(known.rate)} = ${_vnaRs(known.amount)}.`:'No price is remembered. You enter it on the line.'}</p>`:'<p class="vna-mute">A PO can be here once for each work.</p>'}</div>${_vnaDlgActs(D,'Add PO')}`;
  }
};
function _vnaPicks(d){
  const q=maNorm(d.q),n=/^(?:po)?[\s-]*0*(\d+)$/.exec(q),hit=allPOs.filter(p=>p&&p.poStatus!=='cancelled'&&vacPoKey(p.id)&&(!q||(n?vacPoKey(p.id).replace(/^PO-0*/,'').includes(n[1]):maNorm(p.id+' '+p.name+' '+p.code).includes(q)))).sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
  const at=p=>_vnaLine(vacBillId(p.id,d.job)),free=hit.filter(p=>!at(p)),had=q?hit.filter(at):[];
  return free.slice(0,5).map(p=>{const k=vacPoKey(p.id),x=vacPieces(p);return _vnaB('pick',k,`${_vnaI('check')}<span><b>${k}</b> ${_vnaEsc(p.name)}</span><span class="vna-grow"></span><span class="vna-mute">${_vnaMany(x.cut||x.ordered,'piece')}</span>`,'vna-item',` data-k="${k}" aria-pressed="${d.po===k}"`);}).join('')+(free.length>5?`<p class="vna-small vna-mute" data-k="more">${maGroup(free.length-5)} more. Type to find them.</p>`:'')
    +had.slice(0,3).map(p=>`<p class="vna-small" data-k="h${vacPoKey(p.id)}">${vacPoKey(p.id)} is already with ${_vnaEsc(at(p).vendorName||'another vendor')}.</p>`).join('')+(free.length+had.length?'':'<p class="vna-small vna-mute" data-k="no">No PO found. Is it not in the app? Type it by hand.</p>');
}
const _vnaAddX=d=>({po:d.po,job:d.job,vendor:_vna.vendor,articleName:d.articleName,pieces:d.pieces,rate:d.rate,date:d.mode==='hand'?d.date:''});
function _vnaDlgHTML(){const D=_vna.dlg;if(!D)return'';if(D.type==='add')D.w0=D.d.po?vacAddPo(_vnaAddX(D.d),vadMeta(),{pos:allPOs,book:vadData.book}):null;return`<div class="vna-in">${_VNA_DLG[D.type](D)}</div>`;}
const _VNA_NEW={pay:()=>({amount:'',date:vacToday(),method:'',note:''}),mark:id=>({amount:maGroup(_vnaLine(id).left),date:vacToday(),method:'',note:''}),change:()=>({rate:'',reason:''}),adjust:()=>({kind:'off',amount:'',date:vacToday(),note:''}),void:()=>({reason:''}),
  add:()=>({mode:'app',q:'',po:'',job:(_vna.plan.find(r=>r.vendor&&r.vendor.no===_vna.vendor)||{job:'printing'}).job,pieces:'',articleName:'',rate:'',date:vacToday()})};
let _vnaBackTo=null;
function _vnaDlgOpen(type,id,el){
  if(_vna.busy)return;
  if(el&&!el.closest('dialog'))_vnaBackTo=[el.closest('.vna-menu')?'menu':el.dataset.a,el.dataset.id];
  const d=(_VNA_NEW[type]||(()=>({})))(id);_vna.menu='';_vna.dlg={type,id,d,start:JSON.stringify(d),err:'',field:''};
  _vnaPaint();
  const box=_vnaEl('vna-dlg');if(!box.open)box.showModal();
  const f=box.querySelector('[data-focus]')||_vnaEl('vna-dt');f.focus();box.scrollTop=0;
  if(type==='proof')_vnaProof();
}
async function _vnaProof(){
  const D=_vna.dlg;
  try{const u=await _vnaPg.proofUrl(_vnaRowOf(D.id));if(!/^(https:\/\/(api|res)\.cloudinary\.com\/|blob:|data:image\/)/.test(u))throw new Error('The server did not give a link to the file.');D.url=u;}catch(e){D.err=_vnaWhy(e,'read').replace('The accounts','The file');}
  if(_vna.dlg===D)_vnaPaint();
}
function _vnaDlgShut(sure){
  const D=_vna.dlg;if(!D||_vna.busy)return;
  if(!sure&&(D.file||JSON.stringify(D.d)!==D.start)){D.leave=true;_vnaPaint();const b=document.querySelector('#vna-dlg [data-a=stay]');if(b)b.focus();return;}
  _vna.dlg=null;const box=_vnaEl('vna-dlg');if(box){box.close();_vnaPaint();}
  const [a,id]=_vnaBackTo||[],el=a&&[...document.querySelectorAll(`#vna-page [data-a="${a}"]`)].find(x=>x.dataset.id===id&&!x.disabled)||_vnaEl('vna-h');if(el)el.focus({preventScroll:true});
}

/* ── saving: one at a time, so a double click saves once ── */
async function _vnaRun(name,job){
  if(_vna.busy)return null;
  _vna.busy=name;_vnaPaint();
  try{return await job();}catch(e){return{error:_vnaWhy(e),stale:!!(e&&e.stale)};}finally{_vna.busy='';_vnaPg.calc();}
}
/* A row with a number of its own is tried again with the same number: a save that did go through before the internet was lost is not saved twice. */
async function _vnaOnce(D,make){
  const k=JSON.stringify(D.d);if(!D.w||D.wk!==k){D.w=make();D.wk=k;}
  if(D.w.error)return D.w;
  try{return await _vnaPg.save(D.w);}catch(e){const r=e.stale&&_vnaRowOf(D.w.id);if(r&&!D.w.was&&r.ts===D.w.data.ts)return r;if(e.stale)D.w=null;throw e;}
}
const _VNA_SAVE={
  pay:D=>vadPay(Object.assign({vendor:_vna.vendor},D.d),D.d.method==='cash'?null:D.file),
  mark:D=>{const l=_vnaLine(D.id);return vadPay(Object.assign({vendor:l.vendor,bill:l.id,line:l},D.d),D.d.method==='cash'?null:D.file);},
  change:async D=>{const w=vacSetPrice(_vnaLine(D.id),D.d.rate,vadMeta(),{reason:D.d.reason});return w.error?Object.assign({field:w.field||(Number.isNaN(vacRate(D.d.rate))?'rate':'')},w):vadSave(w);},
  ask:async D=>{const l=_vnaLine(D.id),w=vacSetPrice(l,l.rate,vadMeta(),{reason:l.cut?'Cutting is final':'The PO was changed'});return w.error?w:vadSave(w);},
  adjust:D=>_vnaOnce(D,()=>{const n=String(D.d.amount).trim();return/^-/.test(n)?{error:'Write the amount without a minus, and choose Take off or Add.',field:'amount'}:vacAdjust({line:_vnaLine(D.id),amount:D.d.kind==='off'&&n?'-'+n.replace(/^rs\.?\s*/i,''):n,note:D.d.note,date:D.d.date},vadMeta());}),
  void:async D=>{const w=vacVoid(_vnaRowOf(D.id),D.d.reason,vadMeta(),vadData.book);return w.error?Object.assign({field:D.d.reason.trim()?'':'reason'},w):vadSave(w);},
  proofadd:async D=>D.file?_vnaPg.proofSave(_vnaRowOf(D.id),D.file):{error:'Choose a picture or a PDF first.',field:'proof'},
  add:async D=>{if(!D.d.po)return{error:D.d.mode==='hand'?'Write the PO number, like 1404.':'Choose a PO from the list.',field:D.d.mode==='hand'?'po':'q'};const w=vacAddPo(_vnaAddX(D.d),vadMeta(),{pos:allPOs,book:vadData.book});return w.error?w:vadSave(w);}
};
const _VNA_SAID={pay:r=>[`${_vnaRs(r.amount)} paid. Saved.`,'Vendor payment recorded'],mark:r=>[`${_vnaBillName(r.bill)}: ${_vnaRs(r.amount)} paid. Saved.`,'Vendor bill marked paid'],change:r=>[`New price saved on ${r.po}. Other bills did not change.`,'Vendor price changed'],ask:r=>[`${r.po} is billed for ${maGroup(r.pieces)} pieces.`,'Vendor bill follows the pieces'],
  adjust:r=>[`Adjustment saved on ${r.po}.`,'Vendor bill adjusted'],void:r=>[r.kind==='payment'?'The payment is void.':r.kind==='adjust'?`The adjustment on ${r.po} is cancelled.`:r.edits.length||r.amount?`The bill of ${r.po} is void.`:`${r.po} is removed.`,r.kind==='payment'?'Vendor payment voided':r.kind==='adjust'?'Vendor adjustment cancelled':'Vendor bill voided'],
  proofadd:()=>['The proof is saved with the payment.','Vendor payment proof added'],add:r=>[r.rate?`${r.po} is added. Bill ${_vnaRs(r.amount)}.`:`${r.po} is added. It needs a price.`,'PO added to a vendor']};
const _vnaAbout=r=>[(vacVendors(vadData.book).find(v=>v.no===r.vendor)||{}).name,r.po?r.po+' '+vacJobLabel(r.job).toLowerCase():r.bill?_vnaBillName(r.bill):r.no].filter(Boolean).join(', ');
async function _vnaSave(){
  const D=_vna.dlg;if(!D||_vna.busy)return;
  D.err=D.field='';D.leave=false;
  const r=await _vnaRun(D.file&&D.d.method!=='cash'?'up':'dlg',()=>_VNA_SAVE[D.type](D));
  if(!r)return;
  if(r.error){D.err=_vnaTxt(r.error);D.field=r.field||'';
    if(r.stale&&!_vnaPg.still(D)){_vna.dlg=null;const b=_vnaEl('vna-dlg');if(b)b.close();showToast(D.err,'warn');}
    _vnaPaint();const x=document.querySelector('#vna-dlg [aria-invalid]');if(x)x.focus();return;}
  const [say,log]=_VNA_SAID[D.type](r);_vnaLog(log,_vnaPg.about(r));
  _vnaFresh(_vnaPg.saved(D,r));
  _vnaDlgShut(true);showToast(say);
}
function _vnaSaved(D,r){
  if(D.type==='add'){_vna.tab='pos';_vna.q='';const l=_vnaLine(r.no);if(l&&!vacAccount({lines:_vna.lines,book:vadData.book,vendor:_vna.vendor,range:_vnaRange()}).lines.includes(l))_vna.range={key:'all',from:'',to:''};}
  return r.kind==='adjust'?r.bill:r.kind==='payment'&&_vna.tab==='pos'&&r.bill||r.no;
}
/* After somebody else saved first: is there still something to do in this dialog? */
const _vnaStill=D=>{const l=_vnaLine(D.id),r=_vnaRowOf(D.id);return{pay:1,add:1,mark:l&&l.left>0,change:l&&l.row,adjust:l&&l.row,ask:l&&l.row&&l.pieces!==l.row.pieces,void:r&&r.status!=='void',proofadd:r&&r.status!=='void'}[D.type];};
let _vnaFreshT=0;
function _vnaFresh(id){_vna.fresh=id;clearTimeout(_vnaFreshT);_vnaFreshT=setTimeout(()=>{_vna.fresh='';_vnaPaint();},2400);}
async function _vnaPrice(id){
  const l=_vnaLine(id);if(!l||_vna.busy)return;
  const w=vacSetPrice(l,_vna.price[id],vadMeta());
  if(w.error){_vna.perr[id]=_vnaTxt(w.error);_vnaPaint();const x=_vnaEl('vna-p-'+id);if(x)x.focus();return;}
  delete _vna.perr[id];
  const all=[...document.querySelectorAll('#vna-page [data-go=price]')].map(x=>x.dataset.id),next=all[all.indexOf(id)+1]||all[0];
  const r=await _vnaRun(id,()=>vadSave(w));
  if(r.error){
    const now=_vnaLine(id);
    if(r.stale&&now&&now.state!=='price'){delete _vna.price[id];showToast(`Somebody else saved ${now.po} a moment ago: ${_vnaRate(now.rate)} a piece.`,'warn');}else _vna.perr[id]=r.error;
    _vnaPaint();const x=_vnaEl('vna-p-'+id);if(x)x.focus();return;
  }
  delete _vna.price[id];_vnaLog('Vendor bill made',_vnaAbout(r));_vnaFresh(id);_vnaPaint();
  showToast(`Bill made for ${r.po}: ${_vnaRs(r.amount)}. The price is remembered.`);
  const x=next&&next!==id&&_vnaEl('vna-p-'+next);(x||_vnaEl('vna-h')).focus({preventScroll:true});
}
async function _vnaSetSave(job){
  const S=_vna.set,row=S.plan.find(r=>r.job===job),d=S.d[job];
  if(!vadCanWrite()){S.err[job]={text:'This login looks only.'};_vnaPaint();return;}
  const r=await _vnaRun('set'+job,()=>vadSetup({row,day:d.day,opening:d.opening,stores:d.stores,reason:d.reason}));
  if(!r)return;
  if(r.error){S.err[job]={text:_vnaTxt(r.error),field:r.field||(row.vendor&&!d.reason.trim()?'reason':'')};_vnaPaint();const x=document.querySelector(`.vna-set[data-k="${job}"] [aria-invalid]`);if(x)x.focus();return;}
  delete S.err[job];S.open[job]=false;S.plan=vacSetupPlan(Object.assign({},_vadPlan,{book:vadData.book}));
  S.plan.forEach(p=>{if(p.vendor||!S.d[p.job].own)S.d[p.job]={day:p.vendor?p.day:S.d[p.job].day,opening:String(p.opening),reason:'',stores:p.stores.map(v=>v.id),own:!!p.vendor};});
  _vna.old={};_vnaLog(row.vendor?'Vendor set-up corrected':'Vendor set up',r.name);_vnaPaint();showToast(`${r.name} is ${row.vendor?'corrected':'set up'}.`);_vnaEl('vna-h').focus({preventScroll:true});
}
async function _vnaOld(){
  const v=_vnaV(),o=_vna.old;if(!v||o[v.no]&&!o[v.no].error)return;
  o[v.no]='on';_vnaPaint();
  try{o[v.no]=await vadStoreBook(v);}catch(e){o[v.no]={error:_vnaWhy(e,'read').replace('these accounts','the store book').replace('The accounts','The store book')};}
  _vnaPaint();
}
async function _vnaExcel(){
  const v=_vnaV(),r=_vnaRange();if(_vna.busy)return;
  await _vnaXlsx(vacExport({lines:_vna.lines,book:vadData.book,vendor:v.no,range:r,name:v.name,who:_vnaWho}).filter(s=>s.name!=='Ledger'||_vnaOwner()),[v.name,r.from||(r.to?'start':'all'),r.to]);
}
/* sheets: [{name,rows}], file: the parts of its name */
async function _vnaXlsx(sheets,file){
  const x=await _vnaRun('excel',async()=>{
    const XLSX=await gvLib('xlsx'),wb=XLSX.utils.book_new();
    sheets.forEach(s=>{
      const rows=s.rows.map(l=>l.map(c=>typeof c==='string'?_vnaTxt(c):c)),ws=XLSX.utils.aoa_to_sheet(rows);
      ws['!cols']=rows.reduce((w,l)=>{l.forEach((c,i)=>{w[i]=Math.min(44,Math.max(w[i]||8,String(c).length+2));});return w;},[]).map(wch=>({wch}));XLSX.utils.book_append_sheet(wb,ws,s.name);
    });
    XLSX.writeFile(wb,file.filter(Boolean).join('-').replace(/[^A-Za-z0-9]+/g,'-')+'.xlsx');return{ok:true};
  });
  _vnaPaint();showToast(x.error?'The Excel file could not be made. '+x.error:'The Excel file is made.',!!x.error);
}

/* ── clicks and typing ── */
const _vnaGo=x=>{Object.assign(_vna,{n:_VNA_MORE,ln:_VNA_MORE,menu:''},x);_vnaTop();};
const _vnaTop=()=>{_vnaPaint();const m=_vnaEl('main-content');if(m)m.scrollTop=0;window.scrollTo(0,0);_vnaEl('vna-h').focus({preventScroll:true});};
const _VNA_DO={
  again:()=>_vnaOpen(true),pos:()=>loadData(),list:()=>_vnaGo({view:'list'}),vendor:id=>_vnaGo({view:'vendor',vendor:id,tab:'pos',q:''}),setup:()=>_vnaSetOpen(),
  setopen:id=>{const S=_vna.set;S.open[id]=!S.open[id];delete S.err[id];_vnaPaint();const x=_vnaEl(`vna-s-${id}-d`);if(x)x.focus();},setsave:id=>_vnaSetSave(id),
  tab:id=>{Object.assign(_vna,{tab:id,n:_VNA_MORE,menu:''});_vnaPaint();if(id==='old')_vnaOld();},more:()=>{_vna.more=!_vna.more;_vnaPaint();},next:()=>{_vna.n+=_VNA_MORE;_vnaPaint();},earlier:()=>{_vna.ln=(_vna.ln||_VNA_MORE)+_VNA_MORE;_vnaPaint();},
  clear:()=>{_vna.q='';_vnaPaint();_vnaEl('vna-q').focus();},price:id=>_vnaPrice(id),excel:()=>_vnaExcel(),
  menu:(id,el)=>{_vna.menu=_vna.menu===id?'':id;_vnaPaint();if(_vna.menu){const b=el.nextElementSibling;b.firstElementChild.focus({preventScroll:true});b.scrollIntoView({block:'nearest'});}},
  close:()=>_vnaDlgShut(),leave:()=>_vnaDlgShut(true),stay:()=>{_vna.dlg.leave=false;_vnaPaint();const x=document.querySelector('#vna-dlg [data-focus],#vna-dlg [data-a=close]');if(x)x.focus();},save:()=>_vnaSave(),
  nofile:()=>{_vna.dlg.file=null;_vnaPaint();},method:id=>{const D=_vna.dlg;D.d.method=id;if(id==='cash')D.file=null;_vnaTouched();},kind:id=>{_vna.dlg.d.kind=id;_vnaTouched();},
  mode:id=>{const d=_vna.dlg.d;if(d.mode!==id)Object.assign(d,{mode:id,po:''});_vnaTouched();const x=document.querySelector('#vna-dlg [data-focus]');if(x)x.focus();},pick:id=>{_vna.dlg.d.po=id;_vnaTouched();}
};
['pay','mark','change','ask','adjust','void','proof','proofadd','add'].forEach(k=>{_VNA_DO[k]=(id,el)=>_vnaDlgOpen(k,id,el);});
function _vnaTouched(){const D=_vna.dlg;D.err=D.field='';D.leave=false;_vnaPaint();}
function _vnaTyped(el){
  const [a,b,...c]=el.dataset.f.split('.'),v=el.value;
  if(a==='q'){_vna.q=v;_vna.n=_VNA_MORE;}
  else if(a==='price'){const id=[b,...c].join('.');_vna.price[id]=v;delete _vna.perr[id];}
  else if(a==='range'){_vna.n=_VNA_MORE;if(b==='key')_vna.range=v==='custom'?{key:v,from:_vna.range.from,to:_vna.range.to}:Object.assign({key:v},vacRange(v,vacToday()));else _vna.range[b]=v;}
  else if(a==='d'){const d=_vna.dlg.d;d[b]=v;if(b==='job'&&d.mode==='app')d.po='';return _vnaTouched();}
  else if(a==='set'){const d=_vna.set.d[b],f=c.join('.');delete _vna.set.err[b];
    if(el.type==='checkbox'){d.stores=el.checked?d.stores.concat(f):d.stores.filter(x=>x!==f);if(!d.own)d.opening=String(_vna.set.plan.find(r=>r.job===b).stores.filter(s=>d.stores.includes(s.id)).reduce((n,s)=>n+s.balance,0));}
    else{d[f]=v;if(f==='opening')d.own=true;}}
  else _vnaPg.typed(el,a,b,c.join('.'));
  _vnaPaint();
}
function _vnaFile(f){const D=_vna.dlg;if(!f||!D||_vna.busy)return;D.err=D.field='';D.leave=false;
  if(!/^image\/|^application\/pdf$/.test(f.type)&&!/\.(heic|heif|pdf)$/i.test(f.name)||f.size>VAC_PROOF_MAX||!f.size)D.err=_VAC_NOFILE;else D.file=f;_vnaPaint();}
function _vnaWire(root){
  const dlg=_vnaEl('vna-dlg');
  root.addEventListener('click',e=>{
    if(e.target===dlg){const r=dlg.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)_vnaDlgShut();return;}
    const el=e.target.closest('[data-a]'),a=el&&el.dataset.a;
    if(_vna.menu&&a!=='menu'&&!e.target.closest('.vna-menu')){_vna.menu='';_vnaPaint();}
    if(el&&!el.disabled&&_VNA_DO[a])_VNA_DO[a](el.dataset.id,el);
  });
  root.addEventListener('input',e=>{if(e.target.dataset.f)_vnaTyped(e.target);});
  root.addEventListener('change',e=>{if('file' in e.target.dataset){_vnaFile(e.target.files[0]);e.target.value='';}});
  root.addEventListener('error',e=>{if(e.target.matches&&e.target.matches('.vna-photo')&&_vna.dlg){_vna.dlg.bad=true;_vnaPaint();}},true);
  root.addEventListener('keydown',e=>{
    const m=e.target.closest('.vna-menu');
    if(e.key==='Escape'&&_vna.menu){e.preventDefault();const id=_vna.menu;_vna.menu='';_vnaPaint();const b=[...root.querySelectorAll('[data-a=menu]')].find(x=>x.dataset.id===id);if(b)b.focus();return;}
    if(e.key==='Escape'&&_vna.dlg){e.preventDefault();_vnaDlgShut();return;}
    if(m&&(e.key==='ArrowDown'||e.key==='ArrowUp')){e.preventDefault();const l=[...m.children],i=l.indexOf(e.target);l[(i+(e.key==='ArrowDown'?1:l.length-1))%l.length].focus();return;}
    if(m&&e.key==='Tab'){_vna.menu='';_vnaPaint();return;}
    if(e.key==='Enter'&&e.target.dataset.go){e.preventDefault();if(e.target.dataset.go!=='save')_VNA_DO[e.target.dataset.go](e.target.dataset.id);else if(!(_vna.dlg&&e.target.dataset.f==='d.q'))_vnaSave();}
  });
  dlg.addEventListener('cancel',e=>{e.preventDefault();_vnaDlgShut();});
  dlg.addEventListener('close',()=>{if(_vna.dlg&&dlg.isConnected)dlg.showModal();});   // a browser that closes it anyway (a second Escape) loses nothing
  ['dragover','drop'].forEach(k=>root.addEventListener(k,e=>{const z=e.target.closest('.vna-drop');if(z||_vna.dlg)e.preventDefault();if(z&&k==='drop')_vnaFile(e.dataTransfer.files[0]);}));
}

/* ── the product page of the Product Library: the remembered prices of one product, to look at, for the three only. Nobody else causes a read; for them it reads the bills of this product, not the book ── */
function vnaLibHTML(it){
  if(typeof vacPrice!=='function'||!vnaCanSee()||!it||!it.name)return'';
  const k=vacArticle(it.code,it.name);let b=vadData&&vadData.book||_vna.lib[k];
  if(!b){b=_vna.lib[k]=[];getDocs(query(collection(db,'vendor_book'),where('article','==',k))).then(s=>{_vna.lib[k]=s.docs.map(d=>d.data());if(s.docs.length)_plibPaint();}).catch(e=>console.warn('[vendor accounts] prices of a product',e));}
  const L=VGP_JOBS.map(j=>[j[1],vacPrice(b,k,j[0])]).filter(x=>x[1]);
  return L.length?`<h3>Vendor prices</h3><ul class="plib-ul">${L.map(([n,p])=>`<li><b>${n}</b><span>${_vnaRate(p.rate)} a piece</span><span class="plib-mute">from ${_vnaEsc(p.bill.replace(/-[a-z]+$/,''))}, ${_vnaEsc(_vnaWho(p.by))}, ${_vnaDay(vacToday(p.at))}</span></li>`).join('')}</ul><p class="plib-mute">Changed in Accounts, Vendors. Only Afnan, Ammar and Mustafa see it.</p>`:'';
}
