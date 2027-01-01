/* vendor-accounts.js: Accounts > Vendors, the screen. Prefix vna. For Afnan, Ammar and Mustafa; the test login looks only, nobody else opens it.
   View and handlers only: every sum and every check is js/vendor-accounts-core.js (vac), every read and save js/vendor-accounts-data.js (vad). Styles: css/vendor-accounts.css, on the Studio colours.
   How it draws: _vnaHTML() and _vnaDlgHTML() give the whole page and the whole dialog as text, and _vnaMorph changes only what is different in the page. So a box somebody types in, the focus and the
   scroll stay as they are when data arrives. What is typed is also kept in _vna (prices per line, the dates, the dialog), so it is still there after another page was opened.
   Reads: the book once when the page opens (again after 5 minutes, or with "Read again"), with the POs and gate passes that moved since the app read them. "Read again" reads every PO of the new form too.
   Where the person is (view, vendor, tab, filters, scroll) is kept in the browser's history (_vnaGo), so Back of the browser and of the phone, and the button on the page, return to the same place.
   Decisions and invoices: js/vendor-accounts-views.js.
   The frame (mount, paint, bar, history, dates, dialogs, clicks, one save at a time) also carries Accounts > Fabric suppliers (js/fabric-suppliers.js) and the roll count: _vnaPg is the page on the screen, and those files add their lines to _VNA_DO, _VNA_DLG, _VNA_NEW, _VNA_SAVE and _VNA_SAID.
   docs/claude/vendor-accounts.md */
const VNA_PAGE='vendor-accounts',_VNA_KEEP=300000,_VNA_MORE=50;
const _vna={view:'list',vendor:'',tab:'pos',range:{key:'all',from:'',to:''},q:'',only:'',help:false,n:_VNA_MORE,ln:_VNA_MORE,inv:'',dv:'',kind:'',did:false,tick:{},off:{},dopen:false,lines:[],plan:[],price:{},perr:{},menu:'',fresh:'',more:false,dlg:null,busy:'',at:0,load:'',fail:'',autoFail:[],old:{},set:null,lib:{}};
const _vnaQa=()=>typeof qaCanLook==='function'&&qaCanLook();
const vnaCanSee=()=>vadCanWrite()||_vnaQa();
const _vnaOwner=()=>_acctIsSuper()||_vnaQa();   // the ledger and the set-up step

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
  clip:'<path d="m21 11-9 9a5.5 5.5 0 0 1-8-8l9-9a3.7 3.7 0 0 1 5.3 5.3l-9 9a1.8 1.8 0 0 1-2.6-2.6L15 6.5"/>',back:'<path d="m15 18-6-6 6-6"/>',warn:'<path d="M12 4 2.8 19.5h18.4zM12 10v4M12 17v.2"/>',no:'<circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/>',
  x:'<path d="M18 6 6 18M6 6l12 12"/>',cal:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',full:'<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',small:'<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',print:'<path d="M7 9V3h10v6M7 18H4v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7h-3M7 14h10v7H7z"/>'};
const _vnaI=(k,s)=>`<svg width="${s||15}" height="${s||15}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${_VNA_ICO[k]}</svg>`;
const _vnaChip=k=>{const c={price:['need','clock','Needs price'],unpaid:['due','money','To pay'],part:['due','money','To pay'],free:['paid','ok','No charge'],paid:['paid','ok','Paid'],void:['due','no','Void'],open:['due','clock','Open'],off:['due','no','Cancelled']}[k];return`<span class="vna-chip ${c[0]}">${_vnaI(c[1])}${c[2]}</span>`;};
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
/* The page on the screen. id, can: who opens it, what: its name in a message, html: its text, calc: work the figures out again, book: its rows, save: saves one answer of the core, proofUrl and proofSave,
   still: is there still something to do in this dialog after somebody else saved first, about: a row in words for the log, saved: after a save, gives the row to mark, keep: after each drawing, what is typed and not saved.
   at: where the person is, as [object,keys]; first: it is the first view, its full screen button is in the title row and it has no bar; name: that place in words; parent: the place above it; there: after Back or Forward put it there. */
const _VNA_PG={id:VNA_PAGE,can:()=>vnaCanSee(),what:'vendor accounts',html:()=>_vnaHTML(),calc:()=>_vnaCalc(),book:()=>vadData.book,save:w=>vadSave(w),proofUrl:r=>vadProofUrl(r),proofSave:(r,f)=>vadProof(r,f),still:D=>_vnaStill(D),about:r=>_vnaAbout(r),saved:(D,r)=>_vnaSaved(D,r),
  first:()=>_vna.view==='list',at:[[_vna,['view','vendor','tab','range','q','only','n','ln','inv','dv','kind','did']]],name:()=>vadData?_vnaName(_vna):'',parent:()=>_vnaParent(),there:()=>{if(_vna.view==='setup'&&!_vna.set)_vnaSetOpen(true);}};
const _VNA_PGS={[VNA_PAGE]:_VNA_PG};   // the pages with places of their own in the browser's history
let _vnaPg=_VNA_PG;
/* Another page takes the frame. Each one has its own dates and its own search. */
const _VNA_OWN=()=>({range:{key:'all',from:'',to:''},q:'',n:_VNA_MORE,ln:_VNA_MORE,dopen:false,help:false,up:''});
function _vnaTurn(pg){if(pg===_vnaPg)return;_vnaPg.own=Object.fromEntries(Object.keys(_VNA_OWN()).map(k=>[k,_vna[k]]));_vnaPg=pg;Object.assign(_vna,pg.own||_VNA_OWN());}
/* Puts the empty page there. false: it is on the screen already. */
function _vnaMount(m,pg){
  const el=_vnaEl('vna');if(el&&el.dataset.p===pg.id)return false;
  _vnaTurn(pg);if(!_VNA_PGS[pg.id])document.body.classList.remove('vna-full');   // it has no button to leave the full screen
  m.innerHTML=`<div id="vna" data-p="${pg.id}" class="grvy-studio vna"><div id="vna-page" class="vna-page"></div><input id="vna-cal" class="vna-cal" type="text" tabindex="-1" aria-hidden="true"><dialog id="vna-dlg" class="vna-dlg" role="dialog" aria-labelledby="vna-dt"></dialog></div>`;
  _vnaWire(_vnaEl('vna'));_vnaMark();if(_vna.dlg&&!_vna.busy)_vna.dlg=null;
  return true;
}
/* The lines and who does which work, worked out again after a read or a save. */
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
  const late=!!_vna.fail;_vna.load='on';if(!vadData)_vna.fail='';_vnaPaint();   // figures that are not updated keep their note until the read is through
  try{
    const copy=_vnaPosOld(),since=Math.max(_vna.posAt||0,_posLoadAt||0),now=Date.now();
    if(again||copy)await _vnaReadPos();
    if(again||copy||_posLoadAt&&now-since>_VNA_KEEP){await vadChanged(since-(copy?7*864e5:600000));_vna.posAt=now;}   // ten minutes back: the clocks of two devices differ. The device's own copy may be days old
    const read=again||late||!vadData||now-_vna.at>_VNA_KEEP;
    if(read){await vadLoad();_vna.at=now;_vna.lib={};}
    if((read||!vadData.gone)&&!_vnaPosBad())await vadGone();
    _vna.fail='';_vna.load=_vnaPosBad()==='wait'?'pos':'';
    _vnaCalc();
  }catch(e){_vna.load='';_vna.fail=_vnaWhy(e,'read');_vnaPaint();return;}
  _vnaPaint();
  if(!_vnaPosBad())await _vnaAuto();
}
/* Did the app get its POs from the device's own copy (no internet then), and were they not read since? */
const _vnaPosOld=()=>_POS_LOADS.some(j=>j.name==='pos'&&j.cached)&&(_vna.posAt||0)<_posLoadAt;
/* "Read again" also reads the POs of the new form, so a PO made or cut on another computer is here. */
async function _vnaReadPos(){
  const now=new Map(_vadServer(await getDocs(query(collection(db,'pos'),where('flow','==',2)))).docs.map(d=>[d.id,Object.assign({},d.data(),{fbKey:d.id})]));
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
  if(e&&e.code==='permission-denied'||/insufficient permissions/i.test(t))return read?`The database did not let this login read the ${_vnaPg.what}.`:'The database refused this. It is not saved. Is the clock of this device right? When it is more than 5 minutes wrong, nothing can be saved.';
  if(e&&e.code==='unavailable'||/offline|network|failed to fetch/i.test(t)||navigator.onLine===false)return read?`The ${_vnaPg.what} could not be read. Check the internet.`:'The internet was lost. Try again: it is saved once only.';
  return _vnaTxt(t);
}

/* ── the page ── */
const _vnaPhone=()=>window.innerWidth<=600;   // there the list of a vendor starts on what is to pay
const _vnaV=()=>vadData&&vacVendors(vadData.book).find(v=>v.no===_vna.vendor);
const _vnaLine=id=>_vna.lines.find(l=>l.id===id);
const _vnaWork=v=>_vna.plan.filter(r=>r.vendor&&r.vendor.no===v.no).map(r=>r.jobLabel).join(', ')||'Outside work';
const _vnaAcc=(vendor,range)=>vacAccount({lines:_vna.lines,book:vadData.book,vendor,range});
const _vnaHead=(title,sub,right)=>`<div class="vna-head"><div><h1 id="vna-h" tabindex="-1">${title}</h1><p class="vna-mute">${sub}</p></div><span class="vna-grow"></span>${right||''}${_vnaPg.first&&_vnaPg.first()?_vnaFullB():''}</div>`;
/* The bar on top: back, where we are, full screen. */
const _vnaParent=()=>_vna.view==='vendor'||_vna.view==='setup'||_vna.view==='decide'&&!_vna.dv||!_vnaV()?{view:'list'}:{view:'vendor',vendor:_vna.vendor};
const _vnaName=x=>x.view==='list'?'all vendors':x.view==='decide'?'Decisions':x.view==='setup'?'the set-up':x.view==='invoice'?'invoice '+x.inv:x.view==='make'?'Make invoice':(vacVendors(vadData.book).find(v=>v.no===x.vendor)||{name:'all vendors'}).name;
const _vnaFullB=()=>{const full=document.body.classList.contains('vna-full');return _vnaB('full','',_vnaI(full?'small':'full',16)+`<span>${full?'Exit full screen':'Full screen'}</span>`,'vna-btn vna-fullbtn',` aria-pressed="${full}"`);};
function _vnaBar(){
  const here=_vna.view,h=_vnaHist(),up=h&&h.up||(vadData?_vnaName(_vnaParent()):''),v=vadData&&_vnaV(),in1=v&&(here==='vendor'||here==='make'||here==='invoice'||here==='decide'&&_vna.dv);
  return _vnaBarOf([_vnaB('home','','Vendors','vna-link')].concat(in1?here==='vendor'?`<b aria-current="page">${_vnaEsc(v.name)}</b>`:_vnaB('vendor',v.no,_vnaEsc(v.name),'vna-link'):[],here==='vendor'?[]:`<b aria-current="page">${{decide:'Decisions',setup:'Set-up',make:'Make invoice',invoice:_vnaEsc(_vna.inv)}[here]}</b>`),up);
}
/* path: the places in it, each as html. up: where Back goes. None on the first view: the bar of Accounts says where we are, full screen is beside the title. */
const _vnaBarOf=(path,up)=>_vnaPg.first()?'':`<div class="vna-bar" data-k="bar">${_vnaB('back','',`${_vnaI('back',18)}Back to ${_vnaEsc(up)}`,'vna-btn vna-main vna-backbtn')}<nav class="vna-path" aria-label="Where you are"><span>Accounts</span>${path.map(x=>`<i aria-hidden="true">/</i>${x}`).join('')}</nav><span class="vna-grow"></span>${_vnaFullB()}</div>`;
const _vnaHTML=()=>_vnaBar()+_vnaMainHTML();
function _vnaMainHTML(){
  if(_vna.fail&&!vadData)return _vnaHead('Vendors','')+`<div class="vna-card vna-pad vna-stop" role="alert"><p>${_vnaEsc(_vna.fail)}</p>${_vnaB('again','','Try again')}</div>`;
  if(_vnaPosBad()==='bad')return _vnaHead('Vendors','')+`<div class="vna-card vna-pad vna-stop" role="alert"><p>The POs could not be read, so the accounts are not shown.</p>${_vnaB('pos','','Try again')}</div>`;
  if(!vadData||_vna.load==='pos')return _vnaHead('Vendors','<span role="status">Reading the accounts</span>')+'<div class="vna-card vna-pad vna-wait" aria-hidden="true"><i></i><i></i><i></i><i></i></div>';
  return _vnaLate()+_vnaBodyHTML();
}
/* The last read failed: the figures of the read before it stay, and say so. */
const _vnaLate=()=>_vna.fail?`<div class="vna-note" data-k="late" role="alert">${_vnaI('warn',18)}<p><b>Not updated.</b> ${_vnaEsc(_vna.fail)} These figures are from ${_vnaAt()}.</p>${_vnaB('again','','Try again','vna-btn',_vna.load?' disabled':'')}</div>`:'';
function _vnaBodyHTML(){
  const all=vacVendors(vadData.book);
  if(_vna.view==='setup'&&_vnaOwner())return _vnaSetHTML();
  if(!all.length)return _vnaHead('Vendors','Printing, embroidery, sublimation and garment dye.')+(_vnaOwner()?`<div class="vna-card vna-pad vna-stop"><h2>Set up the four vendors</h2><p>Choose for each vendor the first PO day that counts here and what is owed on that day. After that its POs come here by themselves, and it leaves Store &gt; Accounts.</p>${_vnaB('setup','','Set up the four vendors','vna-btn vna-main')}</div>`
    :'<div class="vna-card vna-pad vna-stop"><h2>Not ready yet</h2><p>Afnan or Ammar sets this up first.</p></div>');
  if(_vna.view==='decide')return _vnaDecideHTML();
  if(_vnaV()){if(_vna.view==='make')return _vnaMakeHTML(_vnaV());if(_vna.view==='invoice'&&_vnaInv(_vna.inv))return _vnaInvoiceHTML(_vnaInv(_vna.inv));if(_vna.view!=='list')return _vnaVendorHTML(_vnaV());}
  return _vnaListHTML(all);
}
/* One tap for the usual dates; "Pick dates" opens the calendar of the app for the first and the last day. The same dates count on every page here until they are changed. */
const _vnaDates=say=>{
  const r=_vnaRange(),k=_vna.range.key;
  return`<div class="vna-dates${_vna.dopen?' open':''}">${_vnaB('dates','',`${_vnaI('cal')}Dates: ${k==='all'?'All':vinDates(r)}`,'vna-btn vna-dbtn',` aria-expanded="${_vna.dopen}"`)}<div class="vna-togs" role="group" aria-label="Dates">${VAC_RANGES.map(([x,n])=>_vnaTog('range',x,x==='all'?'All':n,k===x)).join('')}${_vnaB('pickdates','',_vnaI('cal')+'Pick dates','vna-btn vna-tog vna-pickd',` aria-pressed="${k==='custom'}" aria-haspopup="dialog"`)}${_vnaB('datehelp','','?','vna-x vna-q',` aria-label="What do the dates mean" aria-expanded="${_vna.help}"`)}</div>
    ${k==='all'?'':`<span class="vna-when" data-k="when" role="status"><b>${vinDates(r)}</b>${_vnaB('range','all',_vnaI('x',16),'vna-x',' aria-label="Clear the dates" title="Clear the dates"')}</span>`}
    ${_vna.help?'<p class="vna-small vna-mute vna-helpt" data-k="help">'+(say||'Bills, adjustments and payments count by their own date, a PO without a bill by its PO date. What is left to pay is always of today.')+'</p>':''}</div>`;
};
const _vnaRange=()=>_vna.range.key!=='custom'?vacRange(_vna.range.key,vacToday()):{from:_vna.range.from,to:_vna.range.to};   // counted each time: a page stays open over midnight
const _vnaIso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
let _vnaFp=null;
function _vnaPickDates(btn){
  const el=_vnaEl('vna-cal');if(typeof flatpickr!=='function'){showToast('The calendar is not loaded. Open the page again.',true);return;}
  if(_vnaFp&&_vnaFp.input!==el){_vnaFp.destroy();_vnaFp=null;}
  const set=l=>{if(!l.length)return;_vna.dopen=false;_vna.range={key:'custom',from:_vnaIso(l[0]),to:_vnaIso(l[l.length-1])};_vna.n=_VNA_MORE;_vnaPaint();_vnaMark();};
  if(!_vnaFp)_vnaFp=flatpickr(el,{mode:'range',dateFormat:'Y-m-d',locale:{firstDayOfWeek:1},disableMobile:true,onChange:l=>{if(l.length===2)set(l);},onClose:l=>{set(l);const b=document.querySelector('#vna [data-a=pickdates]');if(b)b.focus({preventScroll:true});}});
  const r=_vnaRange();_vnaFp.set('positionElement',btn);_vnaFp.set('maxDate',vacToday());_vnaFp.setDate(_vna.range.key==='custom'?[r.from,r.to]:[]);_vnaFp.open();
}
const _vnaClock=ms=>new Date(ms+5*3600000).toISOString().slice(11,16);   // in Pakistan
const _vnaAt=()=>`${_vnaDay(vacToday(_vna.at))}, ${_vnaClock(_vna.at)}`;
const _vnaRead=()=>`<span class="vna-small vna-mute vna-read">${_vna.at?'Read '+_vnaAt():''}${_vnaB('again','','Read again','vna-link',_vna.load?' disabled':'')}</span>`;
/* What the money left to pay is for, only the parts that are there. */
function _vnaSplit(vendor){
  const x=vacLeft(_vna.lines,vadData.book,vendor),p=[[x.back,'work is back'],[x.out,'work not back yet or not known'],[x.old.left,'old balance']].filter(y=>y[0]);
  return p.length?`<p class="vna-small vna-mute vna-split">Left to pay: ${p.map(([n,t])=>`<b>${_vnaRs(n)}</b> ${t}`).join(', ')}.</p>`:'';
}
const _vnaLeft=n=>n<0?`${_vnaRs(-n)}<span class="vna-sub">paid ahead</span>`:_vnaRs(n);
function _vnaListHTML(all){
  const r=_vnaRange(),t=_vnaAcc('',r),A=all.map(v=>[v,_vnaAcc(v.no,r)]),need=A.reduce((n,x)=>n+x[1].needPrice,0),open=A.reduce((n,x)=>n+x[1].needPrice+x[1].unpaid,0),adj=n=>n?`<span class="vna-sub">Adjustments ${_vnaRs(n)}</span>`:'';
  return _vnaHead('Vendors','POs come here by themselves.',`${_vnaRead()}${_vnaOwner()?_vnaB('setup','','Set-up'):''}`)+_vnaDecideLine('')+_vnaDates()
    +`<div class="vna-card vna-pad vna-sum"><span>${t.balance<0?'Paid ahead, today':'Left to pay, today'} <b>${_vnaRs(Math.abs(t.balance))}</b></span><span>Waiting for a price <b>${need}</b></span>${_vnaSplit('')}</div>
    <div class="vna-card"><table class="vna-t"><thead><tr><th>Vendor</th><th>Work</th><th class="n">POs open</th><th class="n">Needs price</th><th class="n">Billed</th><th class="n">Paid</th><th class="n">Left to pay, today</th></tr></thead><tbody>${A.map(([v,a])=>`<tr class="go" data-k="${v.no}" data-a="vendor" data-id="${v.no}">
      <td class="s4 first">${_vnaB('vendor',v.no,_vnaEsc(v.name),'vna-open')}</td><td class="vna-mute s2 second">${_vnaWork(v)}</td><td class="n s3" data-l="POs open">${a.needPrice+a.unpaid}</td><td class="n s3" data-l="Needs price">${a.needPrice?`<span class="vna-chip need">${_vnaI('clock')}${a.needPrice} to price</span>`:'0'}</td>
      <td class="n s2" data-l="Billed">${_vnaRs(a.billed)}${adj(a.adjusted)}</td><td class="n s2" data-l="Paid">${_vnaRs(a.paid)}</td><td class="n s2 left" data-l="Left to pay">${_vnaLeft(a.balance)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td>Total</td><td class="none"></td><td class="n s3" data-l="POs open">${open}</td><td class="n s3" data-l="Needs price">${need}</td><td class="n s2" data-l="Billed">${_vnaRs(t.billed)}${adj(t.adjusted)}</td><td class="n s2" data-l="Paid">${_vnaRs(t.paid)}</td><td class="n s2" data-l="Left to pay">${_vnaLeft(t.balance)}</td></tr></tfoot></table></div>
    <p class="vna-small vna-mute">A PO is open until its bill is fully paid.</p>`;
}
function _vnaVendorHTML(v){
  const a=_vnaAcc(v.no,_vnaRange()),tab=_vna.tab,before=_vnaDay(v.date);
  // on a phone the three stand in "More" (css), and the figures but one wait behind "Show more"
  const more=[['excel','Export to Excel'],['add','Add PO'],['make','Make invoice']],acts=`<div class="vna-acts2 vna-vacts">${more.map(([k,t])=>_vnaB(k,'',t,'vna-btn vna-wide',k==='excel'&&_vna.busy==='excel'?' disabled':'')).join('')}${_vnaB('pay','','Record payment','vna-btn vna-main')}<span class="vna-narrow">${_vnaMenu('acts',v.name,more)}</span></div>`;
  const tabs=[['pos','POs'],['invoices','Invoices'],['payments','Payments'],['prices','Remembered prices'],['old','Before '+before]].map(([k,n])=>_vnaTog('tab',k,n,tab===k)).join('');
  return _vnaHead(_vnaEsc(v.name),`${_vnaWork(v)}. POs from ${before}.`,acts)+_vnaDecideLine(v.no)+`<div class="vna-line">${_vnaDates()}<span class="vna-grow"></span>${_vnaRead()}</div>`+_vnaDash(a,v)
    +`<div class="vna-card"><div class="vna-top"><div class="vna-togs" role="group" aria-label="Show">${tabs}</div>${tab==='pos'?`<div class="vna-togs vna-paysw" role="group" aria-label="Which POs">${_vnaTog('only','','All POs',_vna.only!=='pay')}${_vnaTog('only','pay','To pay',_vna.only==='pay')}</div>`:''}<span class="vna-grow"></span>${tab==='pos'||tab==='prices'?`<div class="vna-find" data-k="find"><input type="text" id="vna-q" data-f="q" value="${_vnaEsc(_vna.q)}" autocomplete="off" placeholder="${tab==='pos'?'PO or product':'Product or code'}" aria-label="Search">${_vna.q?_vnaB('clear','','Clear'):''}</div>`:''}</div>${_VNA_TAB[tab](v,a)}</div>`
    +(_vnaOwner()?_vnaLedger(v):'');
}
function _vnaDash(a,v){
  const four=!!a.adjusted,figs=[['Billed',_vnaRs(a.billed)]].concat(four?[['Adjustments',_vnaRs(a.adjusted)]]:[],[['Paid',_vnaRs(a.paid)],a.balance<0?['Paid ahead, today',_vnaRs(a.advance),'lead']:['Left to pay, today',_vnaRs(a.balance),'lead'],
    ['Pieces billed',maGroup(a.pieces)],['Average price',a.pieces?_vnaRate(a.billed/a.pieces):'None'],['Waiting for a price',a.needPrice]]);
  const M=a.months.slice(-3),top=Math.max(1,...M.flatMap(m=>[m.billed,m.paid])),bar=(n,w)=>`<p><i style="--w:${n/top}"></i>${_vnaRs(n)} ${w}</p>`,none='<p class="vna-small vna-mute">Nothing in these dates.</p>';
  return`<div class="vna-card vna-dash${_vna.more?' all':''}"><div class="vna-nums${four?' four':''}">${figs.map(([n,x,c])=>`<div class="${c||''}"><span>${n}</span><b>${x}</b></div>`).join('')}${_vnaSplit(v.no)}</div>
    <div class="extra"><h2>Billed and paid by month</h2>${M.map(m=>`<div class="vna-mon"><span>${MA_MONTHS[+m.month.slice(5)-1]}</span><div>${bar(m.billed,'billed')}${bar(m.paid,'paid')}</div></div>`).join('')||none}</div>
    <div class="extra"><h2>Highest bills by product</h2>${a.products.length?`<ol class="vna-best">${a.products.slice(0,3).map(p=>`<li><span>${_vnaEsc(p.articleName)}</span><b>${_vnaRs(p.amount)}</b></li>`).join('')}</ol>`:none}</div>
    <div class="showmore">${_vnaB('more','',_vna.more?'Show less':'Show more','vna-link',` aria-expanded="${_vna.more}"`)}</div></div>`;
}
const _vnaCount=t=>`<p class="vna-small vna-mute vna-count" role="status">${t}</p>`;
const _vnaRest=(all,what)=>all>_vna.n?`<div class="vna-rest"><span class="vna-small vna-mute">Showing ${_vna.n} of ${_vnaMany(all,what)}</span>${_vnaB('next','',`Show ${Math.min(_VNA_MORE,all-_vna.n)} more`)}</div>`:'';
const _vnaTable=(heads,rows,none,cls)=>`<table class="vna-t ${cls||''}"><thead><tr>${heads.map(h=>h[0]==='>'?`<th class="n">${h.slice(1)}</th>`:`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows||`<tr data-k="none"><td colspan="${heads.length}" class="vna-none">${none}</td></tr>`}</tbody></table>`;
const _VNA_TAB={
  pos(v,a){
    const due=_vna.only==='pay',all=due?_vna.lines.filter(l=>l.vendor===v.no&&l.left>0):a.lines,L=vacSearch(all,_vna.q),q=_vna.q.trim(),old=due&&!q?vacLeft(_vna.lines,vadData.book,v.no).old:{};
    return`${_vnaCount(q?`${L.length} of ${_vnaMany(all.length,'PO')}`:due?`${_vnaMany(all.length,'PO')}, ${_vnaRs(Math.max(0,a.balance))} to pay, whatever the dates above`:_vnaMany(all.length,'PO')+(a.needPrice?`, ${a.needPrice} to price`:''))}`
      +(old.left?`<p class="vna-oldbal"><span><b>Old balance</b><span class="vna-sub">Owed on ${_vnaDay(old.date)}: ${_vnaRs(old.amount)}${old.paid?`, ${_vnaRs(old.paid)} paid`:''}. Record payment pays it first.</span></span><b>${_vnaRs(old.left)}</b></p>`:'')+_vnaTable(['PO','Product','Units','>Price per piece','>Bill','State',''],L.slice(0,_vna.n).map(_vnaRow).join(''),all.length||q&&due?due?'None of those to pay has this number or product. Look under All POs.':'No PO has this number or product.':due?'No bill is left to pay.':'No POs in these dates.','lines')+_vnaRest(L.length,'PO');
  },
  payments(v){
    const r=_vnaRange(),L=vadData.book.filter(d=>d.kind==='payment'&&d.vendor===v.no&&(!r.from||d.date>=r.from)&&(!r.to||d.date<=r.to)).sort((x,y)=>x.date<y.date?1:x.date>y.date?-1:y.ts-x.ts);
    return _vnaCount(_vnaMany(L.length,'payment'))+_vnaTable(['Date','How','Pays','Note','Entered by','Proof','>Amount',''],L.slice(0,_vna.n).map(p=>{
      const off=p.status==='void',say=`payment of ${_vnaRs(p.amount)} on ${_vnaDay(p.date)}`,mine=_vacMine(p,session.u,vadData.book),menu=[mine&&p.proof&&!off?['proofadd','Another proof']:'',mine&&!off&&!p.proof&&p.method==='cash'?['proofadd','Add proof']:'',vacCanVoid(p,session.u,vadData.book)?['void','Void payment']:''].filter(Boolean);
      return`<tr data-k="${p.no}" class="${_vna.fresh===p.no?'fresh':''}${off?' off':''}"><td class="s3" data-l="Date">${_vnaDay(p.date)}</td><td class="s3" data-l="How">${VAC_METHODS.find(m=>m[0]===p.method)[2]}</td><td class="s3" data-l="Pays">${!p.bill?'Oldest bill first':_vnaInv(p.bill)?_vnaB('invoice',p.bill,_vnaBillName(p.bill),'vna-link'):_vnaBillName(p.bill)}</td><td class="${p.note||off?'':'none'}" data-l="Note">${_vnaEsc(p.note)}${off?`<span class="vna-sub">Void by ${_vnaEsc(_vnaWho(p.voidedBy))}: ${_vnaEsc(p.voidReason)}</span>`:''}</td><td class="s3" data-l="Entered by">${_vnaEsc(_vnaWho(p.by))}</td>
        <td class="s3" data-l="Proof">${p.proof?_vnaB('proof',p.no,_vnaI('clip')+'Proof','vna-btn',` aria-label="Open the proof, ${say}"`):off?'None':p.method==='cash'?'<span class="vna-mute">Not needed</span>':_vnaB('proofadd',p.no,'Add proof','vna-link')}</td><td class="n s3 left" data-l="Amount">${off?`<s>${_vnaRs(p.amount)}</s> ${_vnaChip('void')}`:_vnaRs(p.amount)}</td><td class="n s3${menu.length?'':' none'}">${menu.length?_vnaMenu(p.no,say,menu):''}</td></tr>`;
    }).join(''),'No payments in these dates.')+_vnaRest(L.length,'payment');
  },
  prices(v){
    const G=[],q=maNorm(_vna.q),day=p=>_vnaDay(vacToday(p.at));   // one row per product and work: by its code, and a product that got its code later is one with its name
    vadData.book.filter(b=>b.kind==='bill'&&b.vendor===v.no&&b.status==='posted').forEach(b=>{const g=G.find(x=>x.job===b.job&&vacSame(x,b));if(!g)G.push({job:b.job,article:b.article,articleName:b.articleName,ts:b.ts});else if(_vacNameOnly(g)&&!_vacNameOnly(b)||b.ts>g.ts&&_vacNameOnly(g)===_vacNameOnly(b))Object.assign(g,{article:b.article,articleName:b.articleName,ts:b.ts});});
    const L=G.map(g=>({g,p:vacPrice(vadData.book,g.article,g.job,g.articleName),code:_vacNameOnly(g)?'':g.article})).filter(x=>x.p&&(!q||maNorm(x.g.article+' '+x.g.articleName).includes(q))).sort((x,y)=>x.g.articleName.localeCompare(y.g.articleName));
    return _vnaCount('The next PO of the product is billed with this price. The product page in the Product Library shows it too.')+_vnaTable(['Product','Code','Work','>Price per piece','From','Set by','When'],L.slice(0,_vna.n).map(({g,p,code})=>`<tr data-k="${_vnaEsc(g.article+g.job)}"><td class="s4"><b>${_vnaEsc(g.articleName)}</b></td><td class="s2" data-l="Code">${code?_vnaB('lib',code,_vnaEsc(code),'vna-link',` aria-label="Open ${_vnaEsc(code)} in the Product Library"`):'<span class="vna-mute">No code yet</span>'}</td><td class="s3" data-l="Work">${vacJobLabel(g.job)}</td><td class="n s3 left" data-l="Price per piece">${_vnaRate(p.rate)}</td><td class="s2" data-l="From">${_vnaBillName(p.bill)}</td><td class="s2" data-l="Set by">${_vnaEsc(_vnaWho(p.by))}</td><td class="s2" data-l="When">${day(p)}</td></tr>`).join(''),q?'No product has this name or code.':'No price is remembered yet.')+_vnaRest(L.length,'price');
  },
  old(v){
    const o=_vna.old[v.no];
    if(!o||o==='on')return _vnaCount('Reading the store book');
    if(o.error)return`<div class="vna-pad vna-stop" role="alert"><p>${_vnaEsc(o.error)}</p>${_vnaB('tab','old','Try again')}</div>`;
    return _vnaCount(`Before ${_vnaDay(v.date)}, store book. To look at only. ${o.rows.length?`Balance there ${_vnaRs(o.balance)}. `:''}Brought over here: ${_vnaRs(v.amount)}.`)+_vnaTable(['Date','Entry','Reference','>Billed','>Paid','>Balance'],o.rows.slice().reverse().slice(0,_vna.n).map((r,i)=>`<tr class="${r.void?'off':''}" data-k="o${i}"><td class="s2" data-l="Date">${_vnaDay(r.date)}</td><td class="s4">${_vnaEsc(r.what)}${r.late?'<span class="vna-sub">Entered after the move, in no balance here</span>':''}</td><td class="${r.ref?'':'none'}" data-l="Reference">${_vnaEsc(r.ref)}</td><td class="n s2" data-l="Billed">${r.billed?_vnaRs(r.billed):''}</td><td class="n s2" data-l="Paid">${r.paid?_vnaRs(r.paid):''}</td><td class="n s2 left" data-l="Balance">${r.void?'Void':_vnaRs(r.balance)}</td></tr>`).join(''),'Nothing in the store book for this vendor.')+_vnaRest(o.rows.length,'row');
  }
};
const _vnaBillName=id=>{const b=vadData.book.find(d=>d.no===id);return b&&b.kind==='invoice'?'invoice '+id:b?`${b.po} ${vacJobLabel(b.job).toLowerCase()}`:id;};
const _vnaMenu=(id,of,items)=>`<div class="vna-menubox">${_vnaB('menu',id,'More','vna-link vna-more',` aria-haspopup="menu" aria-expanded="${_vna.menu===id}" aria-label="More for ${_vnaEsc(of)}"`)}<div class="vna-menu" role="menu"${_vna.menu===id?'':' hidden'}>${items.map(([a,t])=>_vnaB(a,id,t,'',' role="menuitem" tabindex="-1"')).join('')}</div></div>`;
const _VNA_WARN={cancelled:()=>'The PO is cancelled.',deleted:()=>'This PO was deleted.',missing:()=>'This PO is not in the list. Press Read again.',vendor:l=>`The PO says ${_vnaEsc(l.poVendor)} now.`,clash:l=>`<span>This number is there twice.<br>${_vnaB('clash',l.id,'Choose','vna-link')}</span>`,job:l=>`The PO has no ${l.jobLabel.toLowerCase()} any more.`};
/* The gate passes of a line in a few words, or ''. */
const _vnaOut=o=>!o?'':!o.sent?(o.done?'Back from the vendor':'Not back yet'):[`${maGroup(o.sent)} sent`,o.back===o.sent?'all back':`${maGroup(o.back)} back`,o.damaged?`${maGroup(o.damaged)} damaged`:'',o.missing?`${maGroup(o.missing)} missing`:''].filter(Boolean).join(', ');
const _vnaOffer=l=>`${maGroup(l.offer.pieces)} x ${_vnaRate(l.rate)} = ${_vnaRs(l.offer.amount)}`;
function _vnaRow(l){
  const b=l.row&&l.row.status==='posted'?l.row:null,units=b?b.pieces:l.pieces,typed=_vna.price[l.id]||'',err=_vna.perr[l.id],busy=_vna.busy===l.id;
  const how=!l.inApp?l.hand?'Typed by hand':'':l.cut?l.cut===l.ordered?'All cut':`${maGroup(l.ordered)} ordered, ${maGroup(l.cut)} cut`:'Ordered, not cut yet';
  const first=`<td class="s3 first"><b>${_vnaEsc(l.po)}</b><span class="vna-sub">${_vnaDay(l.day)}${l.hand?', added by '+_vnaEsc(_vnaWho(l.row.by)):''}</span></td><td class="s3" data-l="Product">${_vnaEsc(l.articleName)}<span class="vna-sub">${l.jobLabel}</span></td><td class="s3" data-l="Units">${maGroup(units)}${how?`<span class="vna-sub">${how}</span>`:''}${l.out?`<span class="vna-sub">${_vnaOut(l.out)}</span>`:''}</td>`;
  const lock=l.locked&&!_vnaOwner(),onInv=l.inv?`<span class="vna-sub">${l.locked?'Paid on invoice ':'On invoice '}${_vnaB('invoice',l.inv,l.inv,'vna-link vna-in-l')}</span>`:'';
  const warn=l.warn?`<span class="vna-sub vna-warn">${_vnaI('warn',13)}${_VNA_WARN[l.warn](l)}</span>`:'',tr=x=>`<tr data-k="${l.id}"${_vna.fresh===l.id?' class="fresh"':''}>${x}</tr>`;
  if(l.state==='free'){
    const e=l.row.edits[l.row.edits.length-1];
    return tr(`${first}<td class="s3" data-l="Why">${_vnaEsc(e?e.reason:l.row.note)}<span class="vna-sub">${_vnaEsc(_vnaWho(e?e.by:l.row.by))}</span></td><td class="n s3 left" data-l="Bill">${_vnaRs(0)}</td><td class="s3 second">${_vnaChip('free')}${warn}</td><td class="n s3">${_vnaMenu(l.id,l.po,[['change','Enter a price'],['move','Other vendor did it'],['void','Void']])}</td>`);
  }
  if(!b){
    const rate=vacRate(typed),menu=[['free','No charge'],['move','Other vendor did it']].concat(l.hand&&vacCanVoid(l.row,session.u,vadData.book)?[['void','Remove']]:[]);
    return tr(`${first}<td class="n vna-paycell" data-l="Price per piece"><div class="vna-enter"><input type="text" inputmode="decimal" id="vna-p-${l.id}" data-f="price.${l.id}" data-go="price" data-id="${l.id}" value="${_vnaEsc(typed)}" autocomplete="off" placeholder="Rs" aria-label="Price per piece for ${_vnaEsc(l.po)}, ${_vnaEsc(l.articleName)}"${err?` aria-invalid="true" aria-describedby="vna-e-${l.id}"`:''}${busy?' disabled':''}>${_vnaB('price',l.id,busy?'Saving':'Make bill','vna-btn vna-main',busy?' disabled':'')}</div>${err?`<p class="vna-err" id="vna-e-${l.id}" role="alert">${_vnaEsc(err)}</p>`:l.locked?`<span class="vna-sub">${onInv}</span>`:l.voided?`<span class="vna-sub">Its bill was void: ${_vnaEsc(l.voided.voidReason)}</span>`:''}</td>
      <td class="n s3 left" data-l="Bill">${rate?`${_vnaRs(vacAmount(l.pieces,rate))}<span class="vna-sub">${maGroup(l.pieces)} x ${_vnaRate(rate)}</span>`:'<span class="vna-mute">None yet</span>'}</td><td class="s3 second">${_vnaChip('price')}${warn}</td><td class="n s3">${_vnaMenu(l.id,l.po,menu)}</td>`);
  }
  const last=vacHistory(b).pop(),live=l.adjusts.filter(x=>x.status==='posted'),note=last&&last.before.rate&&last.before.rate!==b.rate?`Was ${_vnaRate(last.before.rate)}. ${_vnaEsc(last.reason)}`:b.auto&&!b.edits.length?'Remembered price':'';
  return tr(`${first}<td class="n s3" data-l="Price per piece">${_vnaRate(b.rate)}${note?`<span class="vna-sub">${note}</span>`:''}</td><td class="n${live.length||l.offer?'':' s3'} left" data-l="Bill">${_vnaRs(l.amount)}${live.length?`<span class="vna-sub">${live.length>1?`${live.length} adjustments<br>${_vnaRs(l.adjust)}`:_vnaEsc(_vnaAdj(live[0]))}</span><span class="vna-sub"><b>To pay ${_vnaRs(l.total)}</b></span>`:''}${l.offer&&!lock?`<span class="vna-sub vna-offer">${_vnaB('take',l.id,`${_vnaOffer(l)}, take off?`,'vna-link')}</span>`:''}</td>
    <td class="s3 second">${_vnaChip(l.state)}${l.state==='part'?`<span class="vna-sub">Part paid, ${_vnaRs(l.left)} left</span>`:''}${onInv}${warn}</td><td class="n${l.left>0?'':' s3'} vna-end"><div class="vna-rowacts">${l.left>0&&!l.inv?_vnaB('mark',l.id,'Mark paid','vna-btn',` aria-label="Mark ${_vnaEsc(l.po)} paid"`):''}${lock?'<span class="vna-sub">Only Afnan or Ammar can change this.</span>':_vnaMenu(l.id,l.po,(l.left>0&&l.inv?[['mark','Mark only this paid']]:[]).concat([['adjust','Adjust'],['change','Change price'],['day','Change date'],['move','Other vendor did it'],['free','No charge'],['void','Void bill']]))}</div></td>`);
}
function _vnaLedger(v){
  const g=vacLedger(vadData.book,v.no,_vnaRange()),adj=g.rows.some(x=>x.adjusted),n=_vna.ln||_VNA_MORE,L=g.rows.slice(-n),more=g.rows.length-L.length,cell=(l,x,c)=>`<td class="n s2${x?'':' none'}${c||''}" data-l="${l}">${x?_vnaRs(x):''}</td>`,hid=adj?'':' hide';
  return`<div class="vna-card"><div class="vna-top"><h2>Ledger</h2><span class="vna-small vna-mute">Oldest first. Only Afnan and Ammar see this.</span></div>${more?`<div class="vna-rest"><span class="vna-small vna-mute">The last ${L.length} of ${_vnaMany(g.rows.length,'entry','entries')}</span>${_vnaB('earlier','','Show earlier ones')}</div>`:''}
    <table class="vna-t"><thead><tr><th>Date</th><th>Entry</th><th>Entered by</th><th class="n">Bill</th><th class="n${hid}">Adjustment</th><th class="n">Payment</th><th class="n">Balance</th></tr></thead><tbody>${_vnaRange().from?`<tr data-k="fwd"><td class="s2" data-l="Date">${_vnaDay(_vnaRange().from)}</td><td class="s4"><b>Brought forward</b></td><td class="none"></td><td class="none"></td><td class="none${hid}"></td><td class="none"></td><td class="n s2 left" data-l="Balance">${_vnaRs(g.forward)}</td></tr>`:''}
    ${L.map(x=>`<tr data-k="l${x.no}"${_vna.fresh===x.no?' class="fresh"':''}><td class="s2" data-l="Date">${_vnaDay(x.date)}</td><td class="s4"><b>${_vnaEsc(x.row.kind==='payment'?VAC_METHODS.find(m=>m[0]===x.row.method)[2]+(x.row.bill?' for '+_vnaBillName(x.row.bill):''):x.what)}</b>${x.detail?`<span class="vna-sub">${_vnaEsc(_vnaTxt(x.detail))}</span>`:''}</td><td data-l="Entered by">${_vnaEsc(_vnaWho(x.row.by))}${x.row.auto?'<span class="vna-sub">Remembered price</span>':''}</td>${cell('Bill',x.billed)}${cell('Adjustment',x.adjusted,hid)}${cell('Payment',x.paid)}<td class="n s2 left" data-l="Balance">${_vnaRs(x.balance)}</td></tr>`).join('')}${g.rows.length?'':'<tr data-k="none"><td colspan="7" class="vna-none">Nothing in these dates.</td></tr>'}</tbody>
    <tfoot><tr><td>Total</td><td class="none"></td><td class="none"></td>${cell('Bills',g.billed)}${cell('Adjustments',g.adjusted,hid)}${cell('Payments',g.paid)}<td class="n s2" data-l="Balance">${_vnaRs(g.closing)}</td></tr></tfoot></table></div>`;
}

/* ── the set-up step (Afnan and Ammar) ── */
async function _vnaSetOpen(here){
  if(!here&&_vna.view!=='setup')_vnaGo({view:'setup'});
  _vna.set={load:true,d:{},open:{},err:{}};_vnaPaint();
  try{
    const plan=vadCanWrite()?await vadSetupRead():vacSetupPlan({pos:allPOs,book:vadData.book,stores:[],today:vacToday()});   // the test login does not read what the store owes
    if(vadCanWrite()){_vna.at=Date.now();_vna.fail='';}_vna.set.plan=plan;_vna.set.load=false;
    plan.forEach(r=>{_vna.set.d[r.job]={day:r.day,opening:String(r.opening),reason:'',stores:r.stores.map(v=>v.id),own:!!r.vendor};});
  }catch(e){_vna.set={fail:_vnaWhy(e,'read')};}
  _vnaCalc();_vnaPaint();
}
function _vnaSetHTML(){
  const S=_vna.set||{load:true},head=_vnaHead('Set up the vendors','Once for each vendor. Only Afnan and Ammar do this.');
  if(S.fail)return head+`<div class="vna-card vna-pad vna-stop" role="alert"><p>${_vnaEsc(S.fail)}</p>${_vnaB('setup','','Try again')}</div>`;
  if(S.load)return head+'<div class="vna-card vna-pad vna-wait" role="status" aria-label="Reading the store accounts"><i></i><i></i><i></i></div>';
  return head+'<div class="vna-card vna-pad vna-small"><p>From the day you choose, the POs of the vendor come here. Before that day everything stays in the store book, and you can still look at it.</p><p>A vendor that is set up leaves Store &gt; Accounts for everyone. The cash of the store does not change.</p></div>'
    +`<div class="vna-sets">${S.plan.map(r=>{
      const v=r.vendor&&vadData.book.find(x=>x.no===r.vendor.no)||r.vendor,d=S.d[r.job],e=S.err[r.job],busy=_vna.busy==='set'+r.job,id='vna-s-'+r.job,open=!v||S.open[r.job],bad=f=>e&&e.field===f?` aria-invalid="true" aria-describedby="${id}-e"`:'';
      const left=open&&d.opening.trim()?vacSetupLeft(Object.assign({},r,{vendor:v}),d.opening,vadData.book):null,names=r.names.filter(n=>n!==(v?v.name:r.name));
      return`<section class="vna-card vna-pad vna-set" data-k="${r.job}"><div class="vna-head"><div><h2>${_vnaEsc(v?v.name:r.name)}</h2><p class="vna-small vna-mute">${r.jobLabel}${names.length?'. On POs also: '+names.map(_vnaEsc).join(', '):r.names.length?'':'. No PO names it yet'}</p></div><span class="vna-grow"></span>${v&&open?_vnaB('setopen',r.job,_vnaI('x',18),'vna-x',` aria-label="Close without saving" title="Close"${busy?' disabled':''}`):v?`<span class="vna-chip paid">${_vnaI('ok')}Set up</span>`:`<span class="vna-chip need">${_vnaI('clock')}Not set up</span>`}</div>
        ${v?`<p>POs from ${_vnaDay(v.date)}. Owed on that day: ${_vnaRs(v.amount)}.</p>`:''}
        ${open?`<fieldset${busy?' disabled':''}><legend class="vna-small">Its accounts in the store</legend>${r.stores.length?r.stores.map(s=>{const kept=v&&v.stores.includes(s.id);return`<label class="vna-tick"><input type="checkbox" data-f="set.${r.job}.${_vnaEsc(s.id)}"${d.stores.includes(s.id)?' checked':''}${kept?' disabled':''}><span>${_vnaEsc(s.name)}<span class="vna-sub">${s.balance<0?`The store has paid ${_vnaRs(-s.balance)} ahead`:`The store owes ${_vnaRs(s.balance)} today`}</span></span></label>`;}).join(''):'<p class="vna-small vna-mute">None found. It starts here.</p>'}</fieldset>
        <div class="vna-two"><div class="vna-field"><label for="${id}-d">First PO day here</label><input type="date" id="${id}-d" data-f="set.${r.job}.day" value="${d.day}" max="${vacToday()}"${bad('day')}${busy?' disabled':''}></div><div class="vna-field"><label for="${id}-o">Owed on ${_vnaDay(d.day)||'that day'}</label><input type="text" inputmode="text" id="${id}-o" data-f="set.${r.job}.opening" value="${_vnaEsc(d.opening)}" autocomplete="off"${bad('opening')}${busy?' disabled':''}></div></div>
        <p class="vna-small vna-mute">${d.own?'':'This is what the store owes today. '}Write 0 for nothing, or a minus if we paid ahead.</p>
        ${v?`<div class="vna-field"><label for="${id}-r">Why is it changed</label><input type="text" id="${id}-r" data-f="set.${r.job}.reason" value="${_vnaEsc(d.reason)}" maxlength="200" autocomplete="off"${bad('reason')}${busy?' disabled':''}></div>`:''}
        ${left?`<p class="vna-pays">Left to pay today: now ${_vnaRs(left.now)}, after this ${_vnaRs(left.after)}.</p>`:''}${e?`<p class="vna-err" id="${id}-e" role="alert">${_vnaEsc(e.text)}</p>`:''}<div class="vna-acts">${_vnaB('setsave',r.job,busy?'Saving':v?'Save the change':'Set up '+_vnaEsc(r.name),'vna-btn vna-main',busy?' disabled':'')}</div>`:`<div class="vna-acts">${_vnaB('setopen',r.job,'Correct it')}</div>`}</section>`;}).join('')}</div>`;
}

/* ── the dialogs. _vna.dlg: {type, id: a line or a row, d: what is typed, file, start, err, field, leave, w} ── */
const _vnaRowOf=id=>_vnaPg.book().find(b=>b.no===id);
const _vnaInput=(D,f,label,o)=>{o=o||{};const bad=D.field===f||(D.field||'').split(' ').includes(f);return`<div class="vna-field"><label for="vna-i-${f}">${label}</label><input type="${o.type||'text'}" id="vna-i-${f}" data-f="d.${f}" data-go="save" value="${_vnaEsc(D.d[f])}" autocomplete="off"${o.more||''}${o.focus?' data-focus':''}${bad?' aria-invalid="true" aria-describedby="vna-de"':''}${_vna.busy?' disabled':''}></div>`;};
const _vnaDlgHead=(t,s)=>`<div class="vna-dh"><div><h2 id="vna-dt" tabindex="-1">${t}</h2>${s?`<p class="vna-mute vna-small">${s}</p>`:''}</div>${_vnaB('close','',_vnaI('x',20),'vna-x',` aria-label="Close" title="Close"${_vna.busy?' disabled':''}`)}</div>`;
const _vnaDlgErr=D=>D.err?`<p class="vna-err" id="vna-de" role="alert">${_vnaEsc(D.err)}</p>`:'';
const _vnaTick=(D,f,label)=>`<label class="vna-tick" data-k="t-${f}"><input type="checkbox" data-f="d.${f}"${D.d[f]?' checked':''}${_vna.busy?' disabled':''}><span>${label}</span></label>`;
const _vnaOver=n=>n>0?`<p>${_vnaRs(n)} more is paid than this bill. It goes to the oldest bill, or stays paid ahead.</p>`:'';
const _vnaVendorTogs=(D,out)=>`<div class="vna-field"><span class="vna-label" id="vna-vl">Who did it</span><div class="vna-togs" role="group" aria-labelledby="vna-vl">${vacVendors(vadData.book).filter(v=>v.no!==out).map(v=>_vnaTog('who',v.no,_vnaEsc(v.name),D.d.who===v.no,_vna.busy?' disabled':'')).join('')}</div></div>`;
/* The three questions before a payment is saved (vacPayAsk), and what others did meanwhile (vacNews). */
const _vnaAsk=a=>[a.ahead?`${_vnaRs(a.ahead.over)} more than ${a.ahead.owed?`the ${_vnaRs(a.ahead.owed)} `:''}you owe. Pay ahead?`:'',a.same?`${_vnaRs(a.same.amount)} on ${_vnaDay(a.same.date)} is there already, by ${_vnaWho(a.same.by)}, saved ${_vnaDay(vacToday(a.same.ts))} at ${_vnaClock(a.same.ts)}. Is this a second payment?`:'',a.early?`The day is before ${_vnaDay(a.early)}, when this account starts. Is it not in the old balance already?`:'',a.old&&!a.early?`The day is ${a.old} days ago. Is it right?`:''].filter(Boolean).join(' ');
const _vnaNews=l=>l.slice(-3).map(d=>{
  const off=d.status==='void',who=_vnaWho(off?d.voidedBy:d.by),t=off?d.voidedAt:d.ts,at=`${_vnaDay(vacToday(t))} at ${_vnaClock(t)}`,on=d.bill?' on '+_vnaBillName(d.bill):'';
  return d.kind==='bill'?`The bill of ${_vnaBillName(d.no)} was changed${off?`: void, by ${who}`:`, now ${_vnaRs(d.amount)}`}.`:d.kind==='payment'?`${who} ${off?'voided a payment of':'paid'} ${_vnaRs(d.amount)}${on}, ${at}.`:`${who} ${off?'cancelled an adjustment':d.amount<0?'took off '+_vnaRs(-d.amount):'added '+_vnaRs(d.amount)}${on}, ${at}.`;
}).join(' ')+' Yours is not saved. Look again, then save if it is still right.';
function _vnaDlgActs(D,save){
  if(D.leave)return`<div class="vna-leave" role="alert"><p>Close without saving?</p>${_vnaB('stay','','Keep it open')}${_vnaB('leave','','Close, do not save','vna-btn vna-bad')}</div>`;
  return save?`<div class="vna-acts">${_vnaB('save','',_vna.busy==='up'?'Sending the file':_vna.busy?'Saving':save,'vna-btn vna-main',_vna.busy?' disabled':'')}</div>`:'';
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
const _vnaDlgPay=(D,title,sub,vendor,line,save,inv)=>{
  const amount=maParseRupees(D.d.amount),ok=Number.isInteger(amount)&&amount>0&&(!line||amount<=line.left),cash=D.d.method==='cash';
  return _vnaDlgHead(title,sub)+(inv?_vnaPayWarn(inv):line||_vnaPg.pays?'':_vnaPayOpen(vendor))+`<div class="vna-two">${inv?`<div class="vna-field"><span class="vna-label">Amount</span><b class="vna-fixed">${_vnaRs(inv.amount)}</b></div>`:_vnaInput(D,'amount','Amount',{more:' inputmode="numeric" placeholder="Rs"',focus:true})}${_vnaInput(D,'date','Date',{type:'date',more:` max="${vacToday()}"`})}</div>
    <div class="vna-field"><span class="vna-label" id="vna-ml">How it was paid</span><div class="vna-togs" role="group" aria-labelledby="vna-ml">${VAC_METHODS.map(m=>_vnaTog('method',m[0],m[1],D.d.method===m[0],_vna.busy?' disabled':'')).join('')}</div></div>
    ${cash?'<p class="vna-small vna-mute" data-k="cash">Saved as paid in cash. No proof is needed.</p>':D.d.method?_vnaDrop(D,D.proof?'The proof is saved. Choose a file only to replace it':'Add the proof: a picture or a PDF, 10 MB at most'):''}${_vnaInput(D,'note','Note, if needed',{more:' maxlength="200"'})}${'reason' in D.d?_vnaInput(D,'reason','Why is it changed',{more:' maxlength="200"'}):''}
    ${_vnaDlgErr(D)}<div class="vna-pays">${inv?`<p>Every PO on it (${Object.keys(inv.lines).length}) is then paid and locked: only Afnan or Ammar can change it.</p>`:ok?(_vnaPg.pays||_vnaPays)(vendor,amount,line&&line.id):`<p class="vna-mute">${line?`Pays only ${line.po}.`:'Pays the oldest bills first.'}</p>`}</div>${D.ask?`<p class="vna-leave" data-k="ask" role="alert">${_vnaEsc(D.ask)}</p>`:''}${_vnaDlgActs(D,D.ask?/Pay ahead/.test(D.ask)?'Yes, pay ahead':'Yes, save it':save)}`;
};
/* Record payment while an invoice is open: that one first, or the money goes to the oldest bills. */
const _vnaPayOpen=vendor=>{const L=vinList(vadData.book,vendor).filter(i=>i.status==='open');return L.length?`<div class="vna-payinv" data-k="open">${L.slice(0,3).map(i=>vinStale(i,_vna.lines).length?_vnaB('invoice',i.no,`Open invoice ${i.no}: it changed, update it first`):_vnaB('payinv',i.no,`Pay invoice ${i.no}, ${_vnaRs(i.amount)}`,'vna-btn vna-main')).join('')}${L.length>3?`<p class="vna-small">${L.length-3} more under Invoices.</p>`:''}<p class="vna-small vna-mute">Or record another payment below. It goes to the oldest bills, not to ${L.length>1?'these invoices':'this invoice'}.</p></div>`:'';};
const _VNA_DLG={
  pay(D){const v=_vnaV(),b=_vnaAcc(v.no).balance;return _vnaDlgPay(D,'Record payment',`${_vnaEsc(v.name)}. ${b<0?_vnaRs(-b)+' is paid ahead':_vnaRs(b)+' left to pay'}.`,v.no,null,'Save payment');},
  mark(D){const l=_vnaLine(D.id);return _vnaDlgPay(D,`Mark ${l.po} paid`,`${_vnaOf(l)}. ${l.adjust?'After adjustments':'Bill'} ${_vnaRs(l.total)}, ${_vnaRs(l.left)} left.`,l.vendor,l,'Mark paid');},
  change(D){
    const l=_vnaLine(D.id),free=l.state==='free',r=vacSetPrice(l,D.d.rate,vadMeta(),{reason:D.d.reason||'-'}),kept=l.price&&l.price.bill!==l.id?` Remembered now: ${_vnaRate(l.price.rate)}.`:'';
    return _vnaDlgHead(`${free?'Price for':'Change price on'} ${l.po}`,`${_vnaEsc(l.articleName)}, ${l.jobLabel.toLowerCase()}. ${free?'No charge now.':`Now ${maGroup(l.row.pieces)} x ${_vnaRate(l.rate)} = ${_vnaRs(l.amount)}.`}${kept}`)+_vnaInput(D,'rate','New price per piece',{more:' inputmode="decimal" placeholder="Rs"',focus:true})+_vnaInput(D,'reason','Why',{more:' maxlength="200"'})
      +_vnaTick(D,'next',`Use this price for the next POs${vacNextOn(l)?'':`<span class="vna-sub">Off, because the remembered price is from ${_vnaBillName(l.price.bill)}, a newer PO.</span>`}`)
      +`${_vnaDlgErr(D)}<div class="vna-pays"><p>${r.error?'Only this bill changes.':`New bill: ${maGroup(r.data.pieces)} x ${_vnaRate(r.data.rate)} = ${_vnaRs(r.data.amount)}.${l.adjust?` To pay after adjustments ${_vnaRs(r.data.amount+l.adjust)}.`:''} Only this bill changes.`}</p>${_vnaOver(r.over)}</div>${_vnaDlgActs(D,'Save new price')}`;
  },
  day(D){const l=_vnaLine(D.id);return _vnaDlgHead(`Change date of ${l.po}`,`The bill is of ${_vnaDay(l.row.date)}. The PO is of ${_vnaDay(l.day)}.`)+_vnaInput(D,'date','New date',{type:'date',more:` min="${l.start}" max="${vacToday()}"`,focus:true})+_vnaInput(D,'reason','Why',{more:' maxlength="200"'})+_vnaDlgErr(D)+_vnaDlgActs(D,'Save new date');},
  move(D){
    const l=_vnaLine(D.id),v=vacVendors(vadData.book).find(x=>x.no===D.d.who),to=v?_vnaEsc(v.name):'the vendor you pick';
    return _vnaDlgHead(l.vendor?`Other vendor did ${l.po}`:`Vendor of ${l.po}`,`${_vnaEsc(l.articleName)}, ${l.jobLabel.toLowerCase()}. ${l.vendor?'Now with '+_vnaEsc(l.vendorName):'The PO says '+_vnaEsc(l.poVendor)}.`)+_vnaVendorTogs(D,l.vendor)+_vnaInput(D,'reason','Why',{more:' maxlength="200"'})
      +`${_vnaDlgErr(D)}<div class="vna-pays"><p>${l.row&&l.amount?`The bill of ${_vnaRs(l.amount)} goes to ${to}.`:`The PO goes to ${to}${l.price?`, at the remembered ${_vnaRate(l.price.rate)} a piece`:' and waits for a price'}.`}</p>${l.paid?`<p>${_vnaRs(l.paid)} was paid to ${_vnaEsc(l.vendorName)} for it. That stays there, for the oldest bill.</p>`:''}</div>${_vnaDlgActs(D,'Move it')}`;
  },
  free(D){const l=_vnaLine(D.id);return _vnaDlgHead(`No charge for ${l.po}`,`${_vnaOf(l)}, ${_vnaMany(l.pieces,'piece')}.`)+_vnaInput(D,'reason','Why',{more:' maxlength="200" placeholder="Like: sample, or done again for free"',focus:true})+`${_vnaDlgErr(D)}<div class="vna-pays"><p>The bill is Rs 0. The remembered price stays as it is.</p>${_vnaOver(l.paid)}</div>${_vnaDlgActs(D,'Save, no charge')}`;},
  clash(D){
    const l=_vnaLine(D.id),a=l.app,same=D.d.how==='same';
    return _vnaDlgHead(`${l.po} is there twice`,`${l.jobLabel}. Nothing is changed until you choose.`)+`<div class="vna-pays"><p><b>Typed by hand:</b> ${_vnaEsc(l.articleName)}, ${_vnaMany(l.pieces,'piece')}, ${_vnaEsc(l.vendorName)}${l.amount?`, bill ${_vnaRs(l.amount)}`:''}.</p><p><b>In the app:</b> ${_vnaEsc(a.articleName)}, ${_vnaMany(a.pieces,'piece')}${a.vendorName?', '+_vnaEsc(a.vendorName):''}.</p></div>
      <div class="vna-togs" role="group" aria-label="What it is">${_vnaTog('how','same','The same PO',same)}${_vnaTog('how','other','Two different POs',!same)}</div>${same?'':_vnaInput(D,'no','New number for the one typed by hand',{more:' maxlength="20"'})}
      ${_vnaDlgErr(D)}<div class="vna-pays"><p>${same?`The line takes the product${a.vendor&&a.vendor!==l.vendor?', the vendor':''} and the ${_vnaMany(a.pieces,'piece')} of the PO${l.amount?`, at ${_vnaRate(l.rate)}`:''}.`:`The bill goes on under the new number. ${l.po} of the app then waits for its own price.`}</p>${l.paid?`<p>${_vnaRs(l.paid)} is paid on it. What does not fit goes to the oldest bill.</p>`:''}</div>${_vnaDlgActs(D,'Save')}`;
  },
  adjust(D){
    const l=_vnaLine(D.id),off=D.d.kind==='off',n=maParseRupees(D.d.amount),ok=Number.isInteger(n)&&n>0;
    return _vnaDlgHead(`Adjust ${l.po}`,`${_vnaOf(l)}. The bill itself does not change.`)+(l.adjusts.length?`<ul class="vna-had">${l.adjusts.map(a=>`<li data-k="${a.no}"><span>${a.status==='void'?`<s>${_vnaEsc(_vnaAdj(a))}</s><span class="vna-sub">Taken back by ${_vnaEsc(_vnaWho(a.voidedBy))}: ${_vnaEsc(a.voidReason)}</span>`:`${_vnaEsc(_vnaAdj(a))}<span class="vna-sub">${_vnaDay(a.date)}, ${_vnaEsc(_vnaWho(a.by))}</span>`}</span><span class="vna-grow"></span>${a.status==='void'?'':_vnaB('void',a.no,'Take it back','vna-link',_vna.busy?' disabled':'')}</li>`).join('')}</ul>`:'')
      +`<div class="vna-togs" role="group" aria-label="Take off or add">${_vnaTog('kind','off','Take off',off)}${_vnaTog('kind','add','Add',!off)}</div><div class="vna-two">${_vnaInput(D,'amount','Amount',{more:' inputmode="numeric" placeholder="Rs"',focus:true})}${_vnaInput(D,'date','Date',{type:'date',more:` max="${vacToday()}"`})}</div>${_vnaInput(D,'note','Why',{more:' maxlength="200" placeholder="Like: 5 damaged"'})}
      ${off?_vnaInput(D,'pieces',`Damaged or missing pieces, if it is for that${l.offer?`. ${maGroup(l.offer.pieces)} not taken off yet: ${_vnaOffer(l)}`:''}`,{more:' inputmode="numeric"'}):''}${_vnaDlgErr(D)}<div class="vna-pays"><p>To pay for this bill: now ${_vnaRs(l.total)}${ok&&(!off||n<=l.total)?`, after this ${_vnaRs(l.total+(off?-n:n))}`:''}.</p>${ok&&off&&n<=l.total?_vnaOver(l.paid-l.total+n):''}</div>${_vnaDlgActs(D,'Save adjustment')}`;
  },
  void(D){
    const r=_vnaRowOf(D.id),open=r.kind==='bill'&&r.status==='open',t=r.kind==='bill'?[open?`Remove ${r.po}`:`Void the bill of ${r.po}`,open?'It has no price yet, so nothing is lost.':`${_vnaEsc(r.articleName)}, ${_vnaRs(r.amount)}.`,open?'Remove':'Void bill',open?'':'The PO stays here and waits for a price. A payment on it goes to the oldest bill.']
      :r.kind==='adjust'?[`Take back the adjustment on ${r.po}`,_vnaEsc(_vnaAdj(r))+'.','Take it back','It stays in the list as taken back.']:r.kind==='invoice'?[`Cancel invoice ${r.no}`,`${_vnaMany(Object.keys(r.lines).length,'PO')}, ${_vnaRs(r.amount)}.`,'Cancel this invoice','Its bills stay as they are and can go on another invoice.']:['Void this payment',`${_vnaRs(r.amount)} on ${_vnaDay(r.date)}.`,'Void payment',_vnaInv(r.bill)?`Invoice ${r.bill} is cancelled with it. Its bills are open again, and anyone of you can change them.`:'The bills it paid are open again. The payment stays in the list as void.'],w=vacVoid(r,'-',vadMeta(),vadData.book);
    return _vnaDlgHead(t[0],t[1])+_vnaInput(D,'reason','Why',{more:' maxlength="200"',focus:true})+_vnaDlgErr(D)+(t[3]||w.over?`<div class="vna-pays"><p>${t[3]}</p>${_vnaOver(w.over)}</div>`:'')+_vnaDlgActs(D,t[2]);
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
      +_vnaDlgErr(D)+`<div class="vna-pays">${known?`<p>${_vnaEsc(known.po)}, ${_vnaEsc(known.articleName)}, ${_vnaMany(known.pieces,'piece')}.</p><p class="vna-mute">${known.rate?`${known.auto?'Remembered price. ':''}Bill ${maGroup(known.pieces)} x ${_vnaRate(known.rate)} = ${_vnaRs(known.amount)}.${known.once?' This PO is older than the one of the remembered price, so that price stays.':''}`:'No price is remembered. You enter it on the line.'}</p>`:'<p class="vna-mute">A PO can be here once for each work.</p>'}</div>${_vnaDlgActs(D,'Add PO')}`;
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
const _VNA_NEW={pay:()=>({amount:'',date:vacToday(),method:'',note:''}),mark:id=>({amount:maGroup(_vnaLine(id).left),date:vacToday(),method:'',note:''}),change:id=>({rate:'',reason:'',next:vacNextOn(_vnaLine(id))}),day:id=>({date:_vnaLine(id).row.date,reason:''}),move:()=>({who:'',reason:''}),free:()=>({reason:''}),clash:id=>({how:'same',no:_vnaLine(id).po.replace(/^PO-/,'')+'-A'}),
  adjust:()=>({kind:'off',amount:'',date:vacToday(),note:'',pieces:''}),void:()=>({reason:''}),
  add:()=>({mode:'app',q:'',po:'',job:(_vna.plan.find(r=>r.vendor&&r.vendor.no===_vna.vendor)||{job:'printing'}).job,pieces:'',articleName:'',rate:'',date:vacToday()})};
let _vnaBackTo=null;
/* The adjustment for the pieces that the vendor damaged or lost, filled in. */
const _vnaTake=id=>{const l=_vnaLine(id),o=l.out,all=o.damaged+o.missing===l.offer.pieces;return{amount:maGroup(l.offer.amount),note:all?[o.damaged?o.damaged+' damaged':'',o.missing?o.missing+' missing':''].filter(Boolean).join(', '):l.offer.pieces+' damaged or missing',pieces:String(l.offer.pieces)};};
function _vnaDlgOpen(type,id,el,fill,many){
  if(_vna.busy)return;
  if(el&&!el.closest('dialog'))_vnaBackTo=[el.closest('.vna-menu')?'menu':el.dataset.a,el.dataset.id];
  const d=Object.assign((_VNA_NEW[type]||(()=>({})))(id),fill);_vna.menu='';_vna.dlg={type,id,d,start:JSON.stringify(d),err:'',field:'',many};
  _vnaPaint();
  const box=_vnaEl('vna-dlg');if(!box.open)box.showModal();
  const f=box.querySelector('[data-focus]')||_vnaEl('vna-dt');f.focus();box.scrollTop=0;
  if(type==='proof')_vnaProof();
}
async function _vnaProof(){
  const D=_vna.dlg;
  try{const u=await _vnaPg.proofUrl(_vnaRowOf(D.id));if(!/^(https:\/\/(api|res)\.cloudinary\.com\/|blob:|data:image\/)/.test(u))throw new Error('The server did not give a link to the file.');D.url=u;}catch(e){D.err=_vnaWhy(e,'read').replace('The '+_vnaPg.what,'The file');}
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
  try{return await job();}catch(e){return{error:_vnaWhy(e),stale:!!(e&&e.stale),changed:e&&e.changed};}finally{_vna.busy='';_vnaPg.calc();}
}
/* A row with a number of its own is tried again with the same number: a save that did go through before the internet was lost is not saved twice. */
async function _vnaOnce(D,make){
  const k=JSON.stringify(D.d);if(!D.w||D.wk!==k){D.w=make();D.wk=k;}
  if(D.w.error)return D.w;
  try{return await _vnaPg.save(D.w);}catch(e){const r=e.stale&&_vnaRowOf(D.w.id);if(r&&!D.w.was&&r.ts===D.w.data.ts)return r;if(e.stale)D.w=null;throw e;}
}
const _vnaTry=w=>w.error?w:vadSave(w.writes||w);
const _VNA_SAVE={
  pay:D=>vadPay(Object.assign({vendor:_vna.vendor,sure:!!D.ask},D.d),D.d.method==='cash'?null:D.file),
  mark:D=>{const l=_vnaLine(D.id);return vadPay(Object.assign({vendor:l.vendor,bill:l.id,sure:!!D.ask},D.d),D.d.method==='cash'?null:D.file);},
  day:async D=>_vnaTry(vacSetDay(_vnaLine(D.id),D.d.date,D.d.reason,vadMeta())),move:async D=>_vnaTry(vacMove(_vnaLine(D.id),D.d.who,D.d.reason,vadMeta(),vadData.book)),free:async D=>_vnaTry(vacFree(_vnaLine(D.id),D.d.reason,vadMeta())),
  clash:async D=>_vnaTry(vacClash(_vnaLine(D.id),D.d,vadMeta(),{pos:allPOs,book:vadData.book})),
  change:async D=>{const w=vacSetPrice(_vnaLine(D.id),D.d.rate,vadMeta(),{reason:D.d.reason,once:!D.d.next});return w.error?Object.assign({field:w.field||(Number.isNaN(vacRate(D.d.rate))?'rate':'')},w):vadSave(w);},
  adjust:async D=>{const l=_vnaLine(D.id),changed=await vadNews({vendor:l.vendor,bill:l.id}),mine=D.w&&_vnaRowOf(D.w.id);if(mine)return mine;if(changed.length)return{changed};return _vnaOnce(D,()=>{const n=String(D.d.amount).trim();return/^-/.test(n)?{error:'Write the amount without a minus, and choose Take off or Add.',field:'amount'}:vacAdjust({line:_vnaLine(D.id),amount:D.d.kind==='off'&&n?'-'+n.replace(/^rs\.?\s*/i,''):n,note:D.d.note,date:D.d.date,pieces:D.d.kind==='off'?D.d.pieces:''},vadMeta());});},
  void:async D=>{const w=vacVoid(_vnaRowOf(D.id),D.d.reason,vadMeta(),vadData.book);return w.error?Object.assign({field:D.d.reason.trim()?'':'reason'},w):vadSave(w);},
  proofadd:async D=>D.file?_vnaPg.proofSave(_vnaRowOf(D.id),D.file):{error:'Choose a picture or a PDF first.',field:'proof'},
  add:async D=>{if(!D.d.po)return{error:D.d.mode==='hand'?'Write the PO number, like 1404.':'Choose a PO from the list.',field:D.d.mode==='hand'?'po':'q'};const w=vacAddPo(_vnaAddX(D.d),vadMeta(),{pos:allPOs,book:vadData.book});return w.error?w:vadSave(w);}
};
const _VNA_SAID={pay:r=>[`${_vnaRs(r.amount)} paid. Saved.`,'Vendor payment recorded'],mark:r=>[`${_vnaBillName(r.bill)}: ${_vnaRs(r.amount)} paid. Saved.`,'Vendor bill marked paid'],change:r=>[`New price saved on ${r.po}. Other bills did not change.`,'Vendor price changed'],
  day:r=>[`The bill of ${r.po} is of ${_vnaDay(r.date)} now.`,'Vendor bill date changed'],move:r=>[`${r.po} is with ${(vacVendors(vadData.book).find(v=>v.no===r.vendor)||{}).name} now.`,'Vendor work moved to another vendor'],free:r=>[`${r.po}: no charge. Saved.`,'Vendor work without charge'],clash:r=>[`Saved as ${r.po}.`,'Vendor line and PO sorted out'],
  adjust:r=>[`Adjustment saved on ${r.po}.`,'Vendor bill adjusted'],void:r=>[r.kind==='invoice'?`Invoice ${r.no} is cancelled.`:r.kind==='payment'?'The payment is void.':r.kind==='adjust'?`The adjustment on ${r.po} is taken back.`:r.edits.length||r.amount?`The bill of ${r.po} is void.`:`${r.po} is removed.`,r.kind==='invoice'?'Vendor invoice cancelled':r.kind==='payment'?'Vendor payment voided':r.kind==='adjust'?'Vendor adjustment cancelled':'Vendor bill voided'],
  proofadd:()=>['The proof is saved with the payment.','Vendor payment proof added'],add:r=>[r.rate?`${r.po} is added. Bill ${_vnaRs(r.amount)}.`:`${r.po} is added. It needs a price.`,'PO added to a vendor']};
const _vnaAbout=r=>r.many?_vnaMany(r.many,'PO'):[(vacVendors(vadData.book).find(v=>v.no===r.vendor)||{}).name,r.po?r.po+' '+vacJobLabel(r.job).toLowerCase():r.bill?_vnaBillName(r.bill):r.no].filter(Boolean).join(', ');
async function _vnaSave(){
  const D=_vna.dlg;if(!D||_vna.busy)return;
  D.err=D.field='';D.leave=false;
  const r=await _vnaRun(D.file&&D.d.method!=='cash'?'up':'dlg',()=>_VNA_SAVE[D.type](D));
  if(!r)return;
  if(r.ask){D.ask=_vnaAsk(r.ask);_vnaPaint();const x=document.querySelector('#vna-dlg [data-a=save]');if(x)x.focus();return;}
  D.ask='';if(r.changed&&r.changed.length)Object.assign(r,{error:_vnaNews(r.changed),stale:true});
  if(r.error){D.err=_vnaTxt(r.error);D.field=r.field||'';
    if(r.stale&&!_vnaPg.still(D)){_vna.dlg=null;const b=_vnaEl('vna-dlg');if(b)b.close();showToast(D.err,'warn');}
    _vnaPaint();const x=document.querySelector('#vna-dlg [aria-invalid]');if(x)x.focus();return;}
  const [say,log]=_VNA_SAID[D.type](r);_vnaLog(log,_vnaPg.about(r));
  if(!r.many)_vnaFresh(_vnaPg.saved(D,r));
  _vnaDlgShut(true);showToast(say);
  if(r.kind==='bill'||D.many)_vnaAuto();   // other POs of the product may have waited for this price
}
function _vnaSaved(D,r){
  if(D.type==='add'){_vna.tab='pos';_vna.q='';const l=_vnaLine(r.no);if(l&&!vacAccount({lines:_vna.lines,book:vadData.book,vendor:_vna.vendor,range:_vnaRange()}).lines.includes(l))_vna.range={key:'all',from:'',to:''};}
  return r.kind==='adjust'?r.bill:r.kind==='payment'&&_vna.tab==='pos'&&r.bill||r.no;
}
/* After somebody else saved first: is there still something to do in this dialog? */
const _vnaStill=D=>{const l=_vnaLine(D.id),r=_vnaRowOf(D.id);return{pay:1,add:1,mark:l&&l.left>0,change:l&&l.row,adjust:l&&l.state!=='price'&&l.state!=='free',day:l&&l.row,move:l,free:l&&l.state!=='free',clash:l&&l.warn==='clash',void:r&&r.status!=='void',payinv:r&&r.status==='open',keep:l&&l.locked,keepshort:l&&l.offer,keepgone:l&&vacGone(l),voidmany:D.many&&D.many.length,movemany:D.many&&D.many.length,proofadd:r&&r.status!=='void'}[D.type];};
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
  showToast(`Bill made for ${r.po}: ${_vnaRs(r.amount)}. ${r.once?'The remembered price stays: it is from a newer PO.':'The price is remembered.'}`);
  const x=next&&next!==id&&_vnaEl('vna-p-'+next);(x||_vnaEl('vna-h')).focus({preventScroll:true});
  _vnaAuto();   // the other POs of this product that waited for the price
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
  try{o[v.no]=await vadStoreBook(v);}catch(e){o[v.no]={error:_vnaWhy(e,'read').replace('vendor accounts','store book')};}
  _vnaPaint();
}
async function _vnaExcel(){
  const v=_vnaV(),r=_vnaRange();if(_vna.busy)return;
  if(_vna.fail){showToast('Not updated. Press Try again first, then make the Excel file.',true);return;}
  await _vnaXlsx(()=>vacExport({lines:_vna.lines,book:vadData.book,vendor:v.no,range:r,name:v.name,who:_vnaWho,today:vacToday()}).filter(s=>s.name!=='Ledger'||_vnaOwner()),[v.name,r.from||(r.to?'start':'all'),r.to]);
}
/* sheets: gives [{name,rows}]. file: the parts of its name */
async function _vnaXlsx(sheets,file){
  const x=await _vnaRun('excel',async()=>{
    const XLSX=await gvLib('xlsx'),wb=XLSX.utils.book_new();
    sheets().forEach(s=>{
      const rows=s.rows.map(l=>l.map(c=>typeof c==='string'?_vnaTxt(c):c)),ws=XLSX.utils.aoa_to_sheet(rows);
      ws['!cols']=rows.reduce((w,l)=>{l.forEach((c,i)=>{w[i]=Math.min(44,Math.max(w[i]||8,String(c).length+2));});return w;},[]).map(wch=>({wch}));XLSX.utils.book_append_sheet(wb,ws,s.name);
    });
    XLSX.writeFile(wb,file.filter(Boolean).join('-').replace(/[^A-Za-z0-9]+/g,'-')+'.xlsx');return{ok:true};
  });
  _vnaPaint();showToast(x.error?'The Excel file could not be made. '+x.error:'The Excel file is made.',!!x.error);
}

/* ── where the person is. Each step to another view is one step in the browser's history: {vna: _vnaSnap(), p: the page, up: the name of the view it came from}. Tabs and filters change the step they are on. ── */
const _vnaHist=()=>typeof history!=='undefined'&&history.state&&history.state.vna&&history.state.p===_vnaPg.id?history.state:null;
const _vnaSnap=()=>{const m=_vnaEl('main-content');return Object.assign(JSON.parse(JSON.stringify(Object.assign({},..._vnaPg.at.map(([o,l])=>Object.fromEntries(l.map(k=>[k,o[k]])))))),{y:[m&&m.scrollTop||0,window.scrollY||0]});};
function _vnaMark(){
  if(typeof history==='undefined'||!history.replaceState||currentPage!==_vnaPg.id)return;
  const s=history.state,x={vna:_vnaSnap(),p:_vnaPg.id};
  if(s&&s.vna&&s.p!==_vnaPg.id)history.pushState(x,'');else history.replaceState(Object.assign({},s,x),'');   // the step of the other page stays, so Back returns to it
}
/* Puts the keys of x where the page keeps them. */
const _vnaPlace=x=>_vnaPg.at.forEach(([o,l])=>l.forEach(k=>{if(k in x)o[k]=x[k];}));
const _vnaTo=y=>{const m=_vnaEl('main-content');if(m)m.scrollTop=y[0];window.scrollTo(0,y[1]);};
function _vnaGo(x){
  _vnaMark();const up=_vna.up=_vnaPg.name();
  Object.assign(_vna,{n:_VNA_MORE,ln:_VNA_MORE,menu:'',tick:{}});_vnaPlace(x);
  if(typeof history!=='undefined'&&history.pushState)history.pushState({vna:_vnaSnap(),p:_vnaPg.id,up},'');
  _vnaPaint();_vnaTo([0,0]);_vnaEl('vna-h').focus({preventScroll:true});
}
function _vnaBack(){const h=_vnaHist();if(h&&h.up)history.back();else _vnaGo(_vnaPg.parent());}
function _vnaPop(e){
  const h=e.state&&e.state.vna&&e.state,pg=h&&_VNA_PGS[h.p];
  if(_vna.dlg&&currentPage===_vnaPg.id){history.pushState({vna:_vnaSnap(),p:_vnaPg.id,up:_vna.up},'');_vnaDlgShut();return;}   // Back closes the dialog first
  if(!pg||!pg.can())return;
  _vnaTurn(pg);_vnaPlace(h.vna);Object.assign(_vna,{menu:'',tick:{},up:h.up});
  if(currentPage!==pg.id)window.showPage(pg.id);else _vnaPaint();
  _vnaTo(h.vna.y);if(pg.there)pg.there();
}
function _vnaFull(on){document.body.classList.toggle('vna-full',on);_vnaPaint();}
if(typeof window!=='undefined'&&window.addEventListener){
  window.addEventListener('popstate',_vnaPop);
  document.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.defaultPrevented||currentPage!==_vnaPg.id||_vna.dlg)return;if(_vnaFp&&_vnaFp.isOpen)_vnaFp.close();else if(document.body.classList.contains('vna-full'))_vnaFull(false);});
  document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-vna-price]');if(b)_vnaFromLib(b.dataset.vnaPrice,b.dataset.q);});
}

/* ── clicks and typing ── */
const _VNA_DO={
  again:()=>_vnaOpen(true),pos:()=>loadData(),home:()=>_vnaGo({view:'list'}),back:()=>_vnaBack(),full:()=>_vnaFull(!document.body.classList.contains('vna-full')),vendor:id=>_vnaGo({view:'vendor',vendor:id,tab:id===_vna.vendor?_vna.tab:'pos',only:_vnaPhone()?'pay':'',q:''}),
  dates:()=>{_vna.dopen=!_vna.dopen;_vnaPaint();},range:id=>{_vna.range={key:id,from:'',to:''};_vna.dopen=false;_vna.n=_VNA_MORE;_vnaPaint();_vnaMark();},pickdates:(id,el)=>_vnaPickDates(el),datehelp:()=>{_vna.help=!_vna.help;_vnaPaint();},lib:id=>{_vnaMark();location.hash='#library/p/'+encodeURIComponent(id)+'/work';},setup:()=>_vnaSetOpen(),
  setopen:id=>{const S=_vna.set;S.open[id]=!S.open[id];delete S.err[id];_vnaPaint();const x=_vnaEl(`vna-s-${id}-d`);if(x)x.focus();},setsave:id=>_vnaSetSave(id),
  tab:id=>{Object.assign(_vna,{tab:id,n:_VNA_MORE,menu:'',q:''});_vnaPaint();if(id==='old')_vnaOld();},more:()=>{_vna.more=!_vna.more;_vnaPaint();},next:()=>{_vna.n+=_VNA_MORE;_vnaPaint();},earlier:()=>{_vna.ln=(_vna.ln||_VNA_MORE)+_VNA_MORE;_vnaPaint();},
  only:id=>{Object.assign(_vna,{only:id,n:_VNA_MORE});_vnaPaint();},see:id=>_vnaGo({view:'vendor',vendor:_vnaLine(id).vendor,tab:'pos',only:'',range:_vnaLine(id).row&&!_vacIn(_vnaLine(id).row.date,_vnaRange())?{key:'all',from:'',to:''}:_vna.range,q:_vnaLine(id).po}),
  take:(id,el)=>_vnaDlgOpen('adjust',id,el,_vnaTake(id)),who:id=>{_vna.dlg.d.who=id;_vnaTouched();},how:id=>{_vna.dlg.d.how=id;_vnaTouched();},
  clear:()=>{_vna.q='';_vnaPaint();_vnaEl('vna-q').focus();},price:id=>_vnaPrice(id),excel:()=>_vnaExcel(),
  menu:(id,el)=>{_vna.menu=_vna.menu===id?'':id;_vnaPaint();if(_vna.menu){const b=el.nextElementSibling;b.firstElementChild.focus({preventScroll:true});b.scrollIntoView({block:'nearest'});}},
  close:()=>_vnaDlgShut(),leave:()=>_vnaDlgShut(true),stay:()=>{_vna.dlg.leave=false;_vnaPaint();const x=document.querySelector('#vna-dlg [data-focus],#vna-dlg [data-a=close]');if(x)x.focus();},save:()=>_vnaSave(),
  nofile:()=>{_vna.dlg.file=null;_vnaPaint();},method:id=>{const D=_vna.dlg;D.d.method=id;if(id==='cash')D.file=null;_vnaTouched();},kind:id=>{_vna.dlg.d.kind=id;_vnaTouched();},
  mode:id=>{const d=_vna.dlg.d;if(d.mode!==id)Object.assign(d,{mode:id,po:''});_vnaTouched();const x=document.querySelector('#vna-dlg [data-focus]');if(x)x.focus();},pick:id=>{_vna.dlg.d.po=id;_vnaTouched();}
};
['pay','mark','change','day','move','free','clash','adjust','void','proof','proofadd','add'].forEach(k=>{_VNA_DO[k]=(id,el)=>_vnaDlgOpen(k,id,el);});
function _vnaTouched(){const D=_vna.dlg;D.err=D.field=D.ask='';D.leave=false;_vnaPaint();}
function _vnaTyped(el){
  const [a,b,...c]=el.dataset.f.split('.'),v=el.value;
  if(a==='q'){_vna.q=v;_vna.n=_VNA_MORE;}
  else if(a==='price'){const id=[b,...c].join('.');_vna.price[id]=v;delete _vna.perr[id];}
  else if(a==='off')_vna.off[[b,...c].join('.')]=!el.checked;
  else if(a==='tick'){const id=[b,...c].join('.');if(el.checked)_vna.tick[id]=true;else delete _vna.tick[id];}
  else if(a==='d'){const d=_vna.dlg.d;d[b]=el.type==='checkbox'?el.checked:v;if(b==='job'&&d.mode==='app')d.po='';return _vnaTouched();}
  else if(a==='set'){const d=_vna.set.d[b],f=c.join('.');delete _vna.set.err[b];
    if(el.type==='checkbox'){d.stores=el.checked?d.stores.concat(f):d.stores.filter(x=>x!==f);if(!d.own)d.opening=String(_vna.set.plan.find(r=>r.job===b).stores.filter(s=>d.stores.includes(s.id)).reduce((n,s)=>n+s.balance,0));}
    else{d[f]=v;if(f==='opening')d.own=true;
      if(f==='day'){const p=_vna.set.plan.find(r=>r.job===b),same=v===p.day;d.opening=same?String(p.opening):'';d.own=!!p.vendor||!same;}}}   // what is offered is owed on that day only
  else _vnaPg.typed(el,a,b,c.join('.'));
  _vnaPaint();
}
function _vnaFile(f){const D=_vna.dlg;if(!f||!D||_vna.busy)return;D.err=D.field='';D.leave=false;
  if(!/^image\/|^application\/pdf$/.test(f.type)&&!/\.(heic|heif|pdf)$/i.test(f.name)||f.size>VAC_PROOF_MAX&&!/^image\//.test(f.type)||!f.size)D.err=_VAC_NOFILE;else D.file=f;_vnaPaint();}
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

/* ── the product page of the Product Library: the remembered prices of one product by its code (or its name, while a bill has no code), to look at, for the three only. Nothing of it is stored in the product, which every login can read.
   Nobody else causes a read; for them it reads the bills of this product, not the book ── */
function vnaLibHTML(it){
  if(typeof vacPrice!=='function'||!vnaCanSee()||!it||!it.name)return'';
  const k=vacArticle(it.code,it.name),n=vacArticle('',it.name);let b=vadData&&vadData.book||_vna.lib[k];
  if(!b){b=_vna.lib[k]=[];getDocs(query(collection(db,'vendor_book'),where('article','in',[...new Set([k,n])]))).then(_vadServer).then(s=>{_vna.lib[k]=s.docs.map(d=>d.data());if(s.docs.length)_plibPaint();}).catch(e=>console.warn('[vendor accounts] prices of a product',e));}
  const L=VGP_JOBS.map(j=>[j[1],vacPrice(b,k,j[0],it.name)]).filter(x=>x[1]);
  return L.length?`<h3>Vendor prices</h3><ul class="plib-ul">${L.map(([w,p])=>`<li><b>${w}</b><span>${_vnaRate(p.rate)} a piece</span><span class="plib-mute">from ${_vnaEsc(p.bill.replace(/-[a-z]+$/,''))}, ${_vnaEsc(_vnaWho(p.by))}, ${_vnaDay(vacToday(p.at))}</span><button type="button" data-vna-price="${_vnaEsc((b.find(d=>d.no===p.bill)||{}).vendor)}" data-q="${_vnaEsc(it.code||it.name)}">Open in Accounts</button></li>`).join('')}</ul><p class="plib-mute">The newest price from Accounts, Vendors. Only Afnan, Ammar and Mustafa see it.</p>`:'';
}
/* From there back to the row of the price. */
function _vnaFromLib(vendor,q){
  _vnaTurn(_VNA_PG);Object.assign(_vna,{view:'vendor',vendor,tab:'prices',q,n:_VNA_MORE,menu:''});
  history.pushState({vna:_vnaSnap(),p:VNA_PAGE,up:''},'',location.pathname+(location.search||''));window.showPage(VNA_PAGE);_vnaPaint();
}
