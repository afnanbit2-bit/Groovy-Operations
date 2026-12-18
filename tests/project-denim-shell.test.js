/* Project Denim v2 phase 1 (Dec 2026): the UI shell in js/pdv2-ui.js (tab control, bottom sheet, toast, skeleton) and its wiring into js/project-denim.js,
   over the harness and tests/ph-dom.js. Held: the five tabs and which one is pressed, a tap switches the view, the sheet opens as a dialog, closes by Esc / scrim / Close /
   a drag past 90px (and springs back on a short drag), focus returns to the opener, only ONE sheet at a time, the Esc listener is removed on close, the toast is a status
   line, no innerHTML / no browser dialog in the new file, the dead PD_STAGES is gone, the CSS block holds only tokens, and the script tag + precache entry exist.
   NOT proved: how it looks or feels (tests/smoke-layout.js fragments and a real browser), touch dragging on a real phone. */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const domkit=require('./ph-dom');
const {suite,ROOT}=harness;
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const UI=read('js/pdv2-ui.js'),PD=read('js/project-denim.js'),CSS=read('css/main.css').replace(/\r/g,'');
function env(){
  const a=harness.loadApp({files:[],currentPage:'project-denim',globals:{}});
  const dom=domkit.install(a.ctx);
  const docLs={};
  const d=a.ctx.document;
  d.addEventListener=(t,f)=>{(docLs[t]=docLs[t]||[]).push(f);};
  d.removeEventListener=(t,f)=>{docLs[t]=(docLs[t]||[]).filter(x=>x!==f);};
  const all=(root,sel)=>dom.all(root,n=>sel.split(',').some(s=>s.trim()===n.tagName.toLowerCase()));
  dom.mk=dom.mk;
  const origMk=d.createElement;
  d.createElement=t=>{const n=origMk(t);n.querySelectorAll=sel=>all(n,sel);return n;};
  d.body.contains=n=>{for(let p=n;p;p=p.parentNode)if(p===d.body)return true;return false;};
  a.ctx.console={warn(){},log(){},error(){}};
  a.ctx.setTimeout=(f)=>{a.ctx.__t=f;return 1;};a.ctx.clearTimeout=()=>{};
  require('vm').runInContext(UI,a.ctx,{filename:'pdv2-ui.js'});
  return{a,dom,R:c=>a.run(c),fire:(t,ev)=>(docLs[t]||[]).slice().forEach(f=>f(Object.assign({preventDefault(){},key:''},ev))),docLs};
}
module.exports=async function(){
  const s=suite('project-denim-shell');
  s.section('tab control');
  {const E=env();let picked=null;
    const nav=E.a.ctx.pdv2Nav({items:[['parcels','Parcels'],['payments','Payments'],['statement','Statement'],['returns','Returns'],['stock','Stock and products']],active:'statement',onPick:id=>{picked=id;},label:'Project Denim view',title:'Project Denim'});
    const bs=E.dom.byClass(nav,'pdv2-seg-b');
    s.ok('five buttons in order',bs.map(b=>b.textContent).join('|')==='Parcels|Payments|Statement|Returns|Stock and products');
    s.ok('only the active one is on and aria-pressed',bs.filter(b=>b.classList.contains('on')).length===1&&bs[2].getAttribute('aria-pressed')==='true'&&bs[0].getAttribute('aria-pressed')==='false');
    s.ok('the group is labelled',E.dom.byClass(nav,'pdv2-seg')[0].getAttribute('aria-label')==='Project Denim view'&&E.dom.byClass(nav,'pdv2-seg')[0].getAttribute('role')==='group');
    E.dom.click(bs[3]);s.ok('a tap calls onPick with the id',picked==='returns');
    s.ok('the small title is present for the collapsed bar',E.dom.byClass(nav,'pdv2-mini')[0].textContent==='Project Denim');}
  {const E=env();
    E.a.ctx.document.getElementById('main-content');
    let cb=null;E.a.ctx.IntersectionObserver=function(f){cb=f;this.observe=()=>{};};
    const h=E.a.ctx.document.createElement('h1');
    const nav=E.a.ctx.pdv2Nav({items:[['a','A']],active:'a',watch:h});
    cb([{isIntersecting:false}]);const on=nav.classList.contains('sc');
    cb([{isIntersecting:true}]);
    s.ok('collapses when the large title leaves the view, and expands when it returns',on&&!nav.classList.contains('sc'));}
  s.section('page wiring (js/project-denim.js)');
  s.ok('the page builds its tabs with pdv2Nav, and still switches through pdSetView',/pdv2Nav\(\{items:\[\['parcels','Parcels'\],\['payments','Payments'\],\['statement','Statement'\],\['returns','Returns'\],\['stock','Stock and products'\]\],active:_pdView,onPick:pdSetView/.test(PD));
  s.ok('loading skeletons come from pdv2Skel',/pdv2Skel\(3\)/.test(PD));
  s.ok('dead PD_STAGES, the Coming-next strip and its CSS are gone',!/PD_STAGES|pd-stages|pd-stage\b/.test(PD)&&!/\.pd-stages|\.pd-stage\{/.test(CSS));
  s.section('sheet');
  {const E=env();const d=E.a.ctx.document,C=E.a.ctx;
    const opener=d.createElement('button');d.body.appendChild(opener);opener.focus();
    const body=d.createElement('p');body.textContent='hello';
    const sh=C.pdv2SheetOpen('Parcel 5001',body);
    s.ok('opens as a modal dialog with its title and body',sh.getAttribute('role')==='dialog'&&sh.getAttribute('aria-modal')==='true'&&sh.getAttribute('aria-label')==='Parcel 5001'&&/hello/.test(sh.textContent));
    s.ok('the scrim and sheet are on, focus moved into the sheet',sh.classList.contains('on')&&E.dom.byClass(d.body,'pdv2-scrim')[0].classList.contains('on')&&d.activeElement===sh);
    s.ok('one Esc listener is registered',(E.docLs.keydown||[]).length===1);
    E.fire('keydown',{key:'Escape'});
    s.ok('Esc closes it, removes the listener and returns focus to the opener',E.dom.byClass(d.body,'pdv2-sheet').length===0&&E.dom.byClass(d.body,'pdv2-scrim').length===0&&(E.docLs.keydown||[]).length===0&&d.activeElement===opener);
    C.pdv2SheetOpen('A',null);C.pdv2SheetOpen('B',null);
    s.ok('opening a second sheet replaces the first (never two)',E.dom.byClass(d.body,'pdv2-sheet').length===1&&(E.docLs.keydown||[]).length===1);
    E.dom.click(E.dom.byClass(d.body,'pdv2-scrim')[0]);
    s.ok('the scrim closes it',E.dom.byClass(d.body,'pdv2-sheet').length===0);
    C.pdv2SheetOpen('C',null);E.dom.click(E.dom.byClass(d.body,'pdv2-shx')[0]);
    s.ok('the Close button closes it',E.dom.byClass(d.body,'pdv2-sheet').length===0);
    s.ok('closing with nothing open is a safe no-op',C.pdv2SheetClose()===false);
    const drag=(dy,ms)=>{if(ms)C.Date={now:(n=>()=>n+=ms)(0)};const el=C.pdv2SheetOpen('D',null);const g=E.dom.byClass(el,'pdv2-grab')[0];
      E.dom.dispatch(g,'pointerdown',{clientY:100,pointerId:1});E.dom.dispatch(g,'pointermove',{clientY:100+dy});const mid=el.style.transform;
      E.dom.dispatch(g,'pointerup',{});return{el,mid};};
    {const r=drag(40,500);s.ok('a short slow drag follows the finger, then springs back and stays open',r.mid==='translateY(40px)'&&E.dom.byClass(E.a.ctx.document.body,'pdv2-sheet').length===1&&r.el.style.transform==='');C.pdv2SheetClose();}
    {const r=drag(120);s.ok('a drag past 90px closes it',E.dom.byClass(E.a.ctx.document.body,'pdv2-sheet').length===0);}}
  s.section('toast and skeleton');
  {const E=env();const d=E.a.ctx.document,C=E.a.ctx;
    const t=C.pdv2Toast('Saved <b>x</b>');
    s.ok('the toast is a polite status line, text only',t.getAttribute('role')==='status'&&t.classList.contains('on')&&t.textContent==='Saved <b>x</b>'&&t.children.length===0);
    C.pdv2Toast('Again');s.ok('a second toast reuses the one element',E.dom.byClass(d.body,'pdv2-toast').length===1&&t.textContent==='Again');
    C.__t();s.ok('it hides after its time',!t.classList.contains('on'));
    const sk=C.pdv2Skel(4);s.ok('skeleton: n blocks, hidden from screen readers',E.dom.byClass(sk,'pdv2-skel').length===4&&sk.getAttribute('aria-hidden')==='true');}
  s.section('source rules');
  s.ok('pdv2-ui.js: no innerHTML, no browser dialog, every top-level name is pdv2/_pdv2',!/innerHTML|outerHTML|insertAdjacentHTML|\balert\(|\bconfirm\(|\bprompt\(/.test(UI)&&(UI.match(/^(?:function|let|const)\s+([A-Za-z0-9_]+)/gm)||[]).every(l=>/\s_?pdv2/.test(l)));
  const blk=(/\/\* project-denim START[\s\S]*?project-denim END \*\//.exec(CSS)||[''])[0];
  s.ok('the pdv2 rules are inside the project-denim block and use tokens only',/\.pdv2-seg-b\.on/.test(blk)&&/\.pdv2-sheet\.on/.test(blk)&&!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(blk));
  s.ok('the phone keeps the segmented control on top: no fixed bottom bar rule for it',!/\.pdv2-(nav|seg)[^{]*\{[^}]*position:fixed/.test(blk)&&/\.pdv2-nav\{position:sticky;top:0/.test(blk));
  const idx=read('index.html'),sw=read('sw.js');
  s.ok('script tag sits before project-denim.js and is precached',/pdv2-ui\.js\?v=[^"]*"><\/script>\s*<script src="\/js\/project-denim\.js/.test(idx)&&/'\/js\/pdv2-ui\.js'/.test(sw));
  s.ok('the page makes no data call of its own in pdv2-ui.js',!/getDocs?|setDoc|updateDoc|writeBatch|runTransaction|fetch\(/.test(UI));
  return s;
};
