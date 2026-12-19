/* pdv2-ui (Dec 2026, Project Denim v2 phase 1): the iOS-style UI primitives of the Project Denim page. UI only: no Firestore, no data, no business rule.
   Classic script in the one shared scope, so EVERY global here starts with pdv2 or _pdv2. Built with createElement and textContent only. CSS: the `.pdv2-` rules inside the
   `project-denim START/END` block of css/main.css (tokens only, so light and dark both work).
   - pdv2Nav: the tab control. A segmented control of icon-over-label tabs at the top of the page on a phone, a single row of labels on a tablet, a vertical icon + label side list
     from 1024px (CSS only: the same element). The sticky bar is blurred.
   - pdv2Fs*: the full-screen mode (Inventory Intelligence's takeover pattern, js/shopify.js): while the page is shown the app's top bar, sidebar and phone dock are hidden and the page fills
     the window; a Home bar (chevron, "Home", 44px) is mounted in <body> so a re-render of #main-content can never remove the way out. Leaving by ANY route passes through the showPage
     wrap at the foot of this file, so the classes cannot outlive the page. No history entry is added (Android Back behaves as it did).
   - pdv2SheetOpen / pdv2SheetClose: one bottom sheet (a right-hand panel on a desktop): drag the handle down or press Esc or tap the scrim to close, focus goes in and returns to what had it.
   - pdv2Icon: a small line icon (inline SVG built with createElementNS) for the side list and the search field.
   - pdv2Toast: a short status line (role=status).
   - pdv2Skel: loading skeleton blocks. */
function _pdv2El(tag,cls,text){
  const e=document.createElement(tag);
  if(cls)e.className=cls;
  if(text!==undefined&&text!==null)e.textContent=String(text);
  return e;
}
const _pdv2Icons={
  overview:'M4 20V10 M10 20V4 M16 20v-7 M22 20H2',
  parcels:'M21 8l-9-5-9 5v8l9 5 9-5V8z M3 8l9 5 9-5 M12 13v8',
  payments:'M4 7h15a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7z M4 7l11-3v3 M16 13.5h2',
  statement:'M7 3h7l5 5v13H7z M14 3v5h5 M10 13h6 M10 17h6',
  returns:'M9 14L4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3',
  ledger:'M4 5h16v14H4z M4 10h16 M9 10v9',
  costs:'M12 3v18 M16 7.5c-.8-1-2.2-1.5-4-1.5-2.4 0-3.8 1-3.8 2.6s1.5 2.3 3.8 2.9 3.8 1.2 3.8 2.9-1.5 2.6-3.9 2.6c-2 0-3.3-.5-4.2-1.5',
  stock:'M12 3l9 5-9 5-9-5 9-5z M3 13l9 5 9-5',
  restock:'M3 17l6-6 4 4 8-8 M15 7h6v6',
  search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M20 20l-4-4',
  chevron:'M15 5l-7 7 7 7',
  info:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5.5 M12 7.6h.01',
  dispatched:'M3 7h11v9H3z M14 10h4l3 3v3h-7 M7.5 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z M17.5 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  out:'M5 12h14 M13 6l6 6-6 6',
  delivered:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M8 12.5l2.8 2.8L16 9.5',
  other:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7.5V12l3 2',
  unmapped:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M9.6 9.6a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.2.9-1.2 1.7 M12 16.8h.01',
  norecord:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M8 12h8',
  alert:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7.5v5 M12 16.2h.01',
  partial:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 3a9 9 0 0 1 0 18z',
  circle:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  calendar:'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4',
  download:'M12 4v11 M7 11l5 5 5-5 M5 20h14',
  check:'M5 12.5l4.5 4.5L19 7',
  chat:'M4 5h16v11H9l-5 4z',
  comment:'M21 12a8 8 0 01-11.5 7.2L4 20l1-4.6A8 8 0 1121 12z',
  send:'M12 19V5 M6 11l6-6 6 6',
  print:'M7 9V4h10v5 M7 17H4v-7h16v7h-3 M7 14h10v6H7z'
};
function pdv2Icon(name,cls){
  const NS='http://www.w3.org/2000/svg';
  const s=document.createElementNS(NS,'svg');
  s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.setAttribute('focusable','false');
  s.setAttribute('class','pdv2-ic'+(cls?' '+cls:''));
  const p=document.createElementNS(NS,'path');p.setAttribute('d',_pdv2Icons[name]||'');s.appendChild(p);
  return s;
}
/* o = {items:[[id,label,icon name (default: the id)],..], active:id, onPick:fn(id), label:'aria label'} */
function pdv2Nav(o){
  const nav=_pdv2El('div','pdv2-nav');
  const seg=_pdv2El('div','pdv2-seg');
  seg.setAttribute('role','group');seg.setAttribute('aria-label',o.label||'View');
  let act=null;
  (o.items||[]).forEach(t=>{
    const on=t[0]===o.active;
    const b=_pdv2El('button','pdv2-seg-b'+(on?' on':''));
    if(_pdv2Icons[t[2]||t[0]])b.appendChild(pdv2Icon(t[2]||t[0])); // an item's id doubles as its icon name
    b.appendChild(_pdv2El('span','pdv2-seg-t',t[1]));
    b.setAttribute('type','button');b.setAttribute('aria-pressed',on?'true':'false');
    b.addEventListener('click',()=>{if(typeof o.onPick==='function')o.onPick(t[0]);});
    seg.appendChild(b);
    if(on)act=b;
  });
  nav.appendChild(seg);
  // a re-render rebuilds the nav: bring the active tab back into view when the row scrolls (phone, many tabs)
  if(act)Promise.resolve().then(()=>{try{if(seg.scrollWidth>seg.clientWidth+1&&typeof act.offsetLeft==='number')seg.scrollLeft=Math.max(0,act.offsetLeft-(seg.clientWidth-act.offsetWidth)/2);}catch(e){}});
  return nav;
}
let _pdv2Sh=null; // the one open sheet: {scrim, el, prev, key, ptr}
function pdv2SheetOpen(title,bodyNode,wide,onClose){
  pdv2SheetClose();
  const prev=document.activeElement;
  const scrim=_pdv2El('div','pdv2-scrim');
  const el=_pdv2El('div','pdv2-sheet'+(wide?' wide':''));
  el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-label',title||'Details');el.setAttribute('tabindex','-1');
  const grab=_pdv2El('div','pdv2-grab');grab.appendChild(_pdv2El('i'));
  const head=_pdv2El('div','pdv2-shh');
  head.appendChild(_pdv2El('h3','pdv2-sht',title||''));
  const x=_pdv2El('button','pdv2-shx','Close');x.setAttribute('type','button');x.addEventListener('click',pdv2SheetClose);
  head.appendChild(x);
  const body=_pdv2El('div','pdv2-shb');if(bodyNode)body.appendChild(bodyNode);
  el.appendChild(grab);el.appendChild(head);el.appendChild(body);
  scrim.addEventListener('click',pdv2SheetClose);
  const st={scrim,el,prev,key:null,ptr:null,onClose:typeof onClose==='function'?onClose:null};
  st.key=ev=>{
    if(ev.key==='Escape'){ev.preventDefault();pdv2SheetClose();return;}
    if(ev.key!=='Tab')return;
    const f=Array.prototype.filter.call(el.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])'),n=>!n.disabled);
    if(!f.length){ev.preventDefault();return;}
    const first=f[0],last=f[f.length-1];
    if(ev.shiftKey&&(document.activeElement===first||document.activeElement===el)){ev.preventDefault();last.focus();}
    else if(!ev.shiftKey&&document.activeElement===last){ev.preventDefault();first.focus();}
  };
  document.addEventListener('keydown',st.key);
  // drag the handle or the header down to close: past 90px (or a quick flick) it closes, else it springs back
  [grab,head].forEach(h=>{
    h.addEventListener('pointerdown',ev=>{if(ev.target===x)return;st.ptr={y:ev.clientY,t:Date.now(),dy:0};if(h.setPointerCapture&&ev.pointerId!==undefined){try{h.setPointerCapture(ev.pointerId);}catch(e){}}});
    h.addEventListener('pointermove',ev=>{if(!st.ptr)return;st.ptr.dy=Math.max(0,ev.clientY-st.ptr.y);el.style.transition='none';el.style.transform='translateY('+st.ptr.dy+'px)';});
    const end=()=>{
      if(!st.ptr)return;
      const dy=st.ptr.dy,fast=dy>30&&Date.now()-st.ptr.t<250;
      st.ptr=null;el.style.transition='';el.style.transform='';
      if(dy>90||fast)pdv2SheetClose();
    };
    h.addEventListener('pointerup',end);h.addEventListener('pointercancel',end);
  });
  document.body.appendChild(scrim);document.body.appendChild(el);
  _pdv2Sh=st;
  void el.offsetHeight; // commit the closed position so the slide-in transition runs
  scrim.classList.add('on');el.classList.add('on');
  el.focus();
  return el;
}
function pdv2SheetClose(){
  const st=_pdv2Sh;if(!st)return false;
  _pdv2Sh=null;
  document.removeEventListener('keydown',st.key);
  if(st.onClose){try{st.onClose();}catch(e){}}
  if(st.scrim.parentNode)st.scrim.parentNode.removeChild(st.scrim);
  if(st.el.parentNode)st.el.parentNode.removeChild(st.el);
  if(st.prev&&typeof st.prev.focus==='function'&&document.body.contains(st.prev))st.prev.focus();
  return true;
}
let _pdv2ToastTimer=null;
function pdv2Toast(text,ms){
  let t=document.getElementById('pdv2-toast');
  if(!t){t=_pdv2El('div','pdv2-toast');t.id='pdv2-toast';t.setAttribute('role','status');t.setAttribute('aria-live','polite');document.body.appendChild(t);}
  t.textContent=String(text);
  t.classList.add('on');
  if(_pdv2ToastTimer)clearTimeout(_pdv2ToastTimer);
  _pdv2ToastTimer=setTimeout(()=>{t.classList.remove('on');_pdv2ToastTimer=null;},ms||2600);
  return t;
}
function pdv2Skel(n){
  const s=_pdv2El('div','pdv2-skels');s.setAttribute('aria-hidden','true');
  for(let i=0;i<(n||3);i++)s.appendChild(_pdv2El('div','pdv2-skel'));
  return s;
}

/* ── Full-screen mode ─────────────────────────────────────────────────────────────────────────────────────────────── */
let _pdv2FsOn=false;
function _pdv2FsWanted(){   // the PAGE decides: the Denim page is current, a person is signed in, and the page's own audience check passes
  try{return typeof currentPage!=='undefined'&&currentPage==='project-denim'&&typeof session!=='undefined'&&!!session&&typeof pdCanSee==='function'&&pdCanSee();}catch(e){return false;}
}
function _pdv2FsMount(){
  if(document.getElementById('pdv2-bar'))return;
  const bar=_pdv2El('div','pdv2-bar');bar.id='pdv2-bar';
  const home=_pdv2El('button','pdv2-home');home.id='pdv2-home';home.setAttribute('type','button');
  home.appendChild(pdv2Icon('chevron'));home.appendChild(_pdv2El('span','pdv2-home-t','Home'));
  home.addEventListener('click',pdv2FsExit);
  const ext=typeof session!=='undefined'&&!!session&&session.role==='denim_partner';   // an external login has no dashboard: showPage sends every page back to Denim, so Home would only flicker
  if(ext){home.hidden=true;home.style.display='none';}
  bar.appendChild(home);
  bar.appendChild(_pdv2El('h1','pdv2-bar-t','Project Denim'));
  const acc=_pdv2El('div','pdv2-acct');
  acc.appendChild(_pdv2El('span','pdv2-acct-n',_pdv2FsWho()));
  const out=_pdv2El('button','pdv2-out','Log out');out.id='pdv2-out';out.setAttribute('type','button');
  out.addEventListener('click',pdv2FsLogout);
  acc.appendChild(out);bar.appendChild(acc);
  document.body.appendChild(bar);
}
function _pdv2FsWho(){
  try{const u=session||{};return String(u.name||u.displayName||(u.email?String(u.email).split('@')[0]:'')||u.u||'');}catch(e){return '';}
}
function _pdv2FsClasses(on){
  const b=document.body,h=document.documentElement,m=document.getElementById('main-content');
  b.classList.toggle('pd-fullscreen',!!on);h.classList.toggle('pd-fullscreen',!!on);
  if(m)m.classList.toggle('pd-takeover',!!on);
}
function pdv2FsEnter(){
  if(_pdv2FsOn||typeof document==='undefined'||!document.body)return;
  try{_pdv2FsMount();_pdv2FsOn=true;_pdv2FsClasses(true);}
  catch(e){_pdv2FsOn=true;pdv2FsLeave();if(typeof console!=='undefined')console.warn('[project-denim] full screen failed, left:',e);}
}
function pdv2FsLeave(){
  _pdv2FsOn=false;
  try{
    _pdv2FsClasses(false);
    const bar=document.getElementById('pdv2-bar');if(bar&&bar.parentNode)bar.parentNode.removeChild(bar);
  }catch(e){}
}
function pdv2FsOnPage(){   // after every showPage (and when the page paints)
  const want=_pdv2FsWanted();
  if(want&&!_pdv2FsOn)pdv2FsEnter();else if(!want&&_pdv2FsOn)pdv2FsLeave();
}
function pdv2FsExit(){   // never strands: the full screen comes down FIRST, then the navigation is attempted
  pdv2FsLeave();
  try{if(typeof window.showPage==='function')window.showPage('dashboard');}catch(e){if(typeof console!=='undefined')console.warn('[project-denim] Home navigation failed:',e);}
}
function pdv2FsLogout(){   // the full screen comes down FIRST (so the shell and the login screen are not hidden behind it), then the app's own sign-out runs
  pdv2FsLeave();
  try{if(typeof window.doLogout==='function')return window.doLogout();}catch(e){if(typeof console!=='undefined')console.warn('[project-denim] sign out failed:',e);}
}
(function(){   // wired once at load, like Inventory Intelligence: every route out of the page passes through showPage
  if(typeof window==='undefined')return;
  if(typeof window.showPage==='function'&&!window.showPage.__pdv2Fs){
    const o=window.showPage;
    const w=function(){const r=o.apply(this,arguments);try{pdv2FsOnPage();}catch(e){}
      try{Promise.resolve(r).then(()=>{try{pdv2FsOnPage();}catch(e){}},()=>{try{pdv2FsOnPage();}catch(e){}});}catch(e){}
      return r;};
    w.__pdv2Fs=true;window.showPage=w;
  }
})();
