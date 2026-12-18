/* pdv2-ui (Dec 2026, Project Denim v2 phase 1): the iOS-style UI primitives of the Project Denim page. UI only: no Firestore, no data, no business rule.
   Classic script in the one shared scope, so EVERY global here starts with pdv2 or _pdv2. Built with createElement and textContent only. CSS: the `.pdv2-` rules inside the
   `project-denim START/END` block of css/main.css (tokens only, so light and dark both work).
   - pdv2Nav: the tab control. A horizontally scrollable segmented control UNDER the page title on a phone (the app's own bottom dock is left alone), a vertical side list on a
     desktop (CSS only: the same element). The sticky bar is blurred; its small title fades in once the large title has scrolled away (IntersectionObserver, so no scroll listener piles up
     when the page is rebuilt).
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
  parcels:'M21 8l-9-5-9 5v8l9 5 9-5V8z M3 8l9 5 9-5 M12 13v8',
  payments:'M4 7h15a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7z M4 7l11-3v3 M16 13.5h2',
  statement:'M7 3h7l5 5v13H7z M14 3v5h5 M10 13h6 M10 17h6',
  returns:'M9 14L4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3',
  stock:'M12 3l9 5-9 5-9-5 9-5z M3 13l9 5 9-5',
  search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M20 20l-4-4'
};
function pdv2Icon(name,cls){
  const NS='http://www.w3.org/2000/svg';
  const s=document.createElementNS(NS,'svg');
  s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.setAttribute('focusable','false');
  s.setAttribute('class','pdv2-ic'+(cls?' '+cls:''));
  const p=document.createElementNS(NS,'path');p.setAttribute('d',_pdv2Icons[name]||'');s.appendChild(p);
  return s;
}
/* o = {items:[[id,label,icon name (default: the id)],..], active:id, onPick:fn(id), label:'aria label', title:'small title', watch:node (the large title to watch)} */
function pdv2Nav(o){
  const nav=_pdv2El('div','pdv2-nav');
  nav.appendChild(_pdv2El('div','pdv2-mini',o.title||''));
  const seg=_pdv2El('div','pdv2-seg');
  seg.setAttribute('role','group');seg.setAttribute('aria-label',o.label||'View');
  (o.items||[]).forEach(t=>{
    const on=t[0]===o.active;
    const b=_pdv2El('button','pdv2-seg-b'+(on?' on':''));
    if(_pdv2Icons[t[2]||t[0]])b.appendChild(pdv2Icon(t[2]||t[0])); // an item's id doubles as its icon name
    b.appendChild(_pdv2El('span','pdv2-seg-t',t[1]));
    b.setAttribute('type','button');b.setAttribute('aria-pressed',on?'true':'false');
    b.addEventListener('click',()=>{if(typeof o.onPick==='function')o.onPick(t[0]);});
    seg.appendChild(b);
  });
  nav.appendChild(seg);
  if(o.watch&&typeof IntersectionObserver==='function'){
    const io=new IntersectionObserver(es=>{const e=es[es.length-1];if(e)nav.classList.toggle('sc',!e.isIntersecting);},{threshold:0,rootMargin:'-52px 0px 0px 0px'});
    io.observe(o.watch);
  }
  return nav;
}
let _pdv2Sh=null; // the one open sheet: {scrim, el, prev, key, ptr}
function pdv2SheetOpen(title,bodyNode,wide){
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
  const st={scrim,el,prev,key:null,ptr:null};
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
