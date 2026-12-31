/* ph-mod-cutting.js: Cutting, the first tab of Production Ops and the one screen of the cutting floor: what has to be cut, what was cut, and one scan box that opens a PO.
   Prefix phk. An opened PO is drawn by js/po-entry.js in the same element: its sheet, the entry of the cut, the finished PO with its papers.
   phkRender(host) draws the whole screen into the element it is given. The lists come from allPOs (new-style POs only); Refresh reads the open POs and the marks again. */
const PHK_CUT=15;   // finished POs shown before "Show older"
const _phk={host:null,q:'',open:null,view:'',more:PHK_CUT,busy:false,msg:null,top:0,asked:false};

/* ── rules (pure) ── */
/* {todo, cut}: started, urgent, high, the rest, each with the oldest first; and the finished ones, the newest first. o: {q, now, settings, mark(id) -> the marks of a PO} */
function phkLists(pos,o){
  const words=String(o.q||'').toLowerCase().split(/\s+/).filter(Boolean),todo=[],cut=[],ms=v=>typeof v==='number'?v:Date.parse(v)||0;
  (pos||[]).forEach(po=>{
    if(!po||po.flow!==2)return;
    const text=[po.id,po.code,po.name,po.colour].join(' ').toLowerCase();if(!words.every(w=>text.includes(w)))return;
    const m=o.mark(po.id)||{},s=poFlowState(po,{passes:[],now:o.now,settings:o.settings});
    if(s.state==='live')cut.push({po,at:ms(po.liveAt)||ms(po.cutAt)});
    else if(s.state==='draft'||s.state==='in_progress')todo.push({po,started:s.state==='in_progress',late:s.overdue,urgent:po.priority==='urgent'||m.priority==='urgent',high:po.priority==='high'||m.priority==='high',hold:m.hold||null});
  });
  const rank=r=>r.started?0:r.urgent?1:r.high?2:3;todo.sort((a,b)=>rank(a)-rank(b)||ms(a.po.ts)-ms(b.po.ts));cut.sort((a,b)=>b.at-a.at);
  return{todo,cut};
}

/* ── opening ── */
const _phkDraw=()=>{if(_phk.host)phkRender(_phk.host);};
function phkOpen(id,view){
  const m=document.getElementById('main-content');if(!_phk.open)_phk.top=m?m.scrollTop:0;
  if(!(history.state&&history.state.phk))history.pushState({phk:1},'');   // the browser's Back comes back to the lists, it does not leave the app
  Object.assign(_phk,{open:id,view:view||'',msg:null,q:''});_phkDraw();if(m)m.scrollTop=0;
}
function _phkLists(){Object.assign(_phk,{open:null});_phkDraw();const m=document.getElementById('main-content');if(m)m.scrollTop=_phk.top;}
/* Back on the page: the lists, and the step that phkOpen put into the browser's history is taken out again. */
function _phkBack(){_phkLists();if(history.state&&history.state.phk)history.back();}
/* What the scanner or a hand put in the box: a PO number opens that PO, anything else opens the only PO it fits. */
async function phkGo(){
  const q=scbNormalise(_phk.q),id=phPoKey(q),say=(key,p,old)=>{_phk.msg={key,p,old};_phkPaint();};
  _phkScan.reset();if(!q)return;
  _phk.q=q;
  if(!id){
    const l=phkLists(allPOs,_phkNow()),all=l.todo.concat(l.cut);
    return all.length===1?phkOpen(all[0].po.id):say(all.length?'cutting.many':'cutting.none',{n:all.length,q});
  }
  let po=allPOs.find(p=>p.id===id);
  if(!po){   // made after this page loaded, or never
    try{po=await _ponLive(id);}catch(e){return say('cutting.offline',{po:id});}
    if(!po)return say('cutting.none',{q:id});
    _ponHold(po);
  }
  if(po.flow!==2)return say('cutting.old',{po:id},po.fbKey);
  const st=poeStageOf(po);
  if(st==='cancelled'||st==='other')return say('cutting.st_'+st,{po:id});
  phkOpen(id);
}
/* The open new-style POs and the marks again, nothing else. */
async function phkRefresh(){
  if(_phk.busy)return;
  _phk.busy=true;_phk.msg=null;_phkPaint();
  try{await Promise.all([_ponPosNow(),phLoadAll({only:['marks'],force:true})]);}catch(e){_phk.msg={key:'cutting.no_refresh'};}
  _phk.busy=false;_phkPaint();
}

/* ── the page ── */
const _phkNow=()=>({q:_phk.q,now:Date.now(),settings:phSettingsNow(),mark:id=>{const r=phMarkOf(id);return r&&r.marks;}});
const _phkScan=typeof scbBox==='function'?scbBox({id:'phk-scan',get:()=>_phk.q,set:v=>{_phk.q=v;},on:()=>true,go:()=>phkGo()}):null;   // null only where node requires this file for its pure half
function _phkBtn(cls,key,fn,p){const b=phEl('button','wb-btn wb-press '+cls,phI18nD(key,p));b.setAttribute('type','button');b.addEventListener('click',fn);return b;}
const _phkDay=ms=>ms?new Date(ms).toLocaleDateString('en-GB',{timeZone:'Asia/Karachi',day:'numeric',month:'short'}):'';
function _phkRow(r){
  const po=r.po,li=phEl('li','phk-row'+(r.urgent?' urgent':'')),pic=phEl('span','wb-pic phk-pic'),src=_plibImg(po.imgFront,160),live=r.at!==undefined,kept=!live&&poeKept(po);
  if(src){const i=document.createElement('img');i.src=src;i.alt='';i.loading='lazy';pic.appendChild(i);}
  const no=phEl('button','phk-no',po.id),open=()=>phkOpen(po.id,live?'':'sheet');no.setAttribute('type','button');no.addEventListener('click',open);
  const head=phEl('span','phk-head',null,[no]);if(['draft','in_progress'].includes(poeStageOf(po)))head.appendChild(phEl('span','wb-tag line',phI18nD('poe.s_draft')));   // a draft until it is made live, also when a part is cut
  const tags=phEl('span','phk-tags');
  if(r.urgent)tags.appendChild(phEl('span','wb-tag urg',phI18nD('poe.p_urgent')));else if(r.high)tags.appendChild(phEl('span','wb-tag',phI18nD('poe.p_high')));
  const jobs=vgpJobs(po).map(j=>phEl('span','',phI18nD('poe.job_at',{job:phI18nD('poe.job_'+j.kind),vendor:j.vendor})));
  const state=phEl('span','phk-state');
  if(live)state.appendChild(phEl('b','',phI18nD('cutting.cut_on',{day:_phkDay(r.at)})));
  else{
    const n=povCut(po).cut,some=n>0&&n<Number(po.qty),k=r.late?'late':r.started?'started':'waiting';
    state.appendChild(phEl('b',r.late?'phk-late':'',phI18nD('cutting.'+k+(some&&k!=='waiting'?'_n':''),{a:n,b:po.qty})));
    if(kept)state.appendChild(phEl('span','phk-typed',phI18nD('cutting.typed')));
    if(r.hold)state.appendChild(phEl('span','phk-hold',phI18nD('cutting.hold',{why:r.hold.reason||'—'})));
  }
  const cell=(cls,kids)=>phEl('span','phk-c '+cls,null,kids),pcs=live?povCut(po).cut:Number(po.qty)||0;
  [pic,cell('phk-id',[head,tags]),cell('phk-name',[phEl('b','',po.name||'—'),phEl('span','wb-mute',[po.code,po.colour].filter(Boolean).join(' · '))]),cell('phk-pcs',[phEl('b','',String(pcs)),phEl('span','wb-mute',phI18nD('cutting.pieces'))]),
    cell('phk-jobs',jobs),state,
    live?_phkBtn('','cutting.open',open):(r.started||kept)&&poeCanEnter(session.u)?_phkBtn('key','poe.continue',()=>phkOpen(po.id,'entry')):_phkBtn(r.started?'':'key','cutting.sheet',open)].forEach(n=>li.appendChild(n));
  return li;
}
/* The two lists and the line under the box. The box itself is never drawn again while somebody types in it. */
function _phkPaint(){
  if(_pcuList){_pcuList.draw();return;}
  const box=document.getElementById('phk-lists');if(!box)return;
  const ref=document.getElementById('phk-refresh'),said=document.getElementById('phk-said'),l=phkLists(allPOs,_phkNow()),note=phmkNoteNode();
  phClear(box);phClear(said);
  if(ref){ref.disabled=_phk.busy;phI18nSet(ref,phI18nD(_phk.busy?'shell.refreshing':'cutting.refresh'));}
  if(_phk.msg){
    said.appendChild(phEl('p','wb-note warn',phI18nD(_phk.msg.key,_phk.msg.p)));
    if(_phk.msg.old)said.lastChild.appendChild(_phkBtn('','cutting.open_page',()=>window.openPODetail(_phk.msg.old)));
  }
  if(note)said.appendChild(note);
  if(!allPOs.length&&(_posLoadAt===null||(_posLoadFailed||[]).includes('pos'))){box.appendChild(phEl('p','wb-note'+(_posLoadAt===null?'':' bad'),phI18nD(_posLoadAt===null?'cutting.loading':'cutting.no_pos')));return;}
  const list=(key,rows,max,none)=>{
    const s=phEl('section','phk-list',null,[phEl('h2','',phI18nD(key,{n:rows.length}))]);
    if(rows.length)s.appendChild(phEl('ul','',null,rows.slice(0,max).map(_phkRow)));else s.appendChild(phEl('p','wb-mute',phI18nD(_phk.q?'cutting.no_match':none)));
    if(rows.length>max)s.appendChild(_phkBtn('phk-more','cutting.older',()=>{_phk.more+=30;_phkPaint();}));
    box.appendChild(s);
  };
  list('cutting.todo',l.todo,1/0,'cutting.todo_none');list('cutting.cut',l.cut,_phk.more,'cutting.cut_none');
}
const _phkTyping=()=>/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||'');
function phkRender(host){
  _phk.host=host;
  if(!_phk.asked){_phk.asked=true;phLoadAll({only:['marks','settings']}).then(()=>_phkPaint());}
  if(_phk.open){
    _pcuListDrop();
    const box=phClear(host).appendChild(phEl('div','phk-open'));
    if(_poe.active&&_poe.host&&(_poe.active===_phk.open||_poe.po&&_poe.po.id===_phk.open)?poeHost(box):poeOpen(_phk.open,{host:box,back:_phkBack,view:_phk.view||undefined}))return;
    _phk.open=null;
  }
  poeClose();
  if(_pcuListTry(host))return;
  const inp=phEl('input','wb-in');Object.assign(inp,{id:'phk-scan',type:'text',autocomplete:'off',value:_phk.q,placeholder:phI18nAttr(phI18nD('cutting.scan_ph'))});inp.setAttribute('aria-label',phI18nAttr(phI18nD('cutting.scan_ph')));
  inp.oninput=()=>{_phkScan.input(inp);_phk.msg=null;_phkPaint();};inp.onkeydown=ev=>_phkScan.key(ev,inp);inp.onblur=()=>_phkScan.cancel();
  const ref=_phkBtn('','cutting.refresh',phkRefresh);ref.id='phk-refresh';
  const said=phEl('div','phk-said'),lists=phEl('div','phk-lists');said.id='phk-said';said.setAttribute('role','status');lists.id='phk-lists';
  phClear(host).appendChild(phEl('div','wb phk',null,[phEl('div','phk-top',null,[inp,ref]),said,lists]));
  _phkPaint();
  if(poFlowIsPc()&&!_phkTyping())inp.focus();
}

/* ── the new look (ui-kit, screen 'CuttingList') ──
   Off for everyone: kitEnabled('CuttingList'), js/kit-mount.js (and never with the Urdu-first view on). The two lists and the scan box are then a kit screen; phkLists, phkGo, phkOpen, phkRefresh and every
   rule above stay as they are, and a PO opens the same way (phkOpen). When the kit is off, slow or fails, today's page above is drawn. Names: _pcuList*. */
let _pcuList=null,_pcuListFell=false;
const _pcuListWant=()=>!_pcuListFell&&typeof kitEnabled==='function'&&typeof kitMount==='function'&&kitEnabled('CuttingList')===true&&!(typeof phI18nUrduOn==='function'&&phI18nUrduOn());
function _pcuListDrop(){if(_pcuList){if(typeof kitUnmount==='function')kitUnmount(_pcuList.host);}_pcuList=null;}
function _pcuListTry(host){
  if(!_pcuListWant()){_pcuListDrop();return false;}
  let K=_pcuList;
  if(!K){
    K=_pcuList={host:document.createElement('div'),subs:new Set(),snap:null,draw:function(){if(!_phk.host||_phk.open)return;K.snap=_pcuListVm();K.subs.forEach(f=>f());setTimeout(()=>{const n=document.getElementById('pcu-note');if(n&&_pcuList===K){phClear(n);const x=phmkNoteNode();if(x)n.appendChild(x);}},0);}};
    K.host.textContent='Opening the list.';
    phClear(host).appendChild(K.host);
    kitMount(K.host,'CuttingList',{store:{get:()=>K.snap,subscribe:f=>{K.subs.add(f);return()=>K.subs.delete(f);}},actions:_pcuListActs},()=>{_pcuListDrop();_pcuListFell=true;if(_phk.host&&!_phk.open)phkRender(_phk.host);},'CuttingList');
  }else if(K.host.parentNode!==host){phClear(host).appendChild(K.host);}
  K.draw();
  if(poFlowIsPc()&&!_phkTyping())setTimeout(()=>{const n=document.getElementById('phk-scan');if(n&&!_phkTyping())n.focus();},0);
  return true;
}
function _pcuListRow(r){
  const po=r.po,live=r.at!==undefined,kept=!live&&poeKept(po),src=_plibImg(po.imgFront,160),n=povCut(po).cut,some=n>0&&n<Number(po.qty),k=r.late?'late':r.started?'started':'waiting';
  const btn=live?{key:'cutting.open',primary:false,view:''}:(r.started||kept)&&poeCanEnter(session.u)?{key:'poe.continue',primary:true,view:'entry'}:{key:'cutting.sheet',primary:!r.started,view:'sheet'};
  return{id:po.id,img:src||'',name:po.name||'—',meta:[po.code,po.colour].filter(Boolean).join(' · '),pcs:live?povCut(po).cut:Number(po.qty)||0,pcsText:phI18nD('cutting.pieces').toString(),
    draft:['draft','in_progress'].includes(poeStageOf(po))?phI18nD('poe.s_draft').toString():'',urgent:r.urgent?phI18nD('poe.p_urgent').toString():'',high:!r.urgent&&r.high?phI18nD('poe.p_high').toString():'',
    jobs:vgpJobs(po).map(j=>phI18nD('poe.job_at',{job:phI18nD('poe.job_'+j.kind),vendor:j.vendor}).toString()),
    live:live,late:!!r.late,started:!!r.started,
    state:live?phI18nD('cutting.cut_on',{day:_phkDay(r.at)}).toString():phI18nD('cutting.'+k+(some&&k!=='waiting'?'_n':''),{a:n,b:po.qty}).toString(),
    typed:!live&&kept?phI18nD('cutting.typed').toString():'',hold:!live&&r.hold?phI18nD('cutting.hold',{why:r.hold.reason||'—'}).toString():'',
    btn:{text:phI18nD(btn.key).toString(),primary:btn.primary,view:btn.view},noView:live?'':'sheet'};
}
function _pcuListVm(){
  const l=phkLists(allPOs,_phkNow()),A=(k,p)=>phI18nD(k,p).toString();
  const wait=!allPOs.length&&(_posLoadAt===null||(_posLoadFailed||[]).includes('pos'));
  return{q:_phk.q,busy:_phk.busy,refresh:A(_phk.busy?'shell.refreshing':'cutting.refresh'),ph:A('cutting.scan_ph'),
    msg:_phk.msg?{text:A(_phk.msg.key,_phk.msg.p),old:_phk.msg.old||'',open:A('cutting.open_page')}:null,
    wait:wait?{text:A(_posLoadAt===null?'cutting.loading':'cutting.no_pos'),bad:_posLoadAt!==null}:null,
    todo:{title:A('cutting.todo',{n:l.todo.length}),rows:l.todo.map(_pcuListRow),none:A(_phk.q?'cutting.no_match':'cutting.todo_none')},
    cut:{title:A('cutting.cut',{n:l.cut.length}),rows:l.cut.slice(0,_phk.more).map(_pcuListRow),none:A(_phk.q?'cutting.no_match':'cutting.cut_none'),older:l.cut.length>_phk.more?A('cutting.older'):''}};
}
const _pcuListActs={
  open:(id,view)=>phkOpen(id,view),
  scanInput:el=>{_phkScan.input(el);_phk.msg=null;_pcuList.draw();},
  scanKey:(ev,el)=>_phkScan.key(ev,el),
  scanBlur:()=>_phkScan.cancel(),
  refresh:()=>phkRefresh(),
  older:()=>{_phk.more+=30;_phkPaint();},
  openOld:id=>window.openPODetail(id)
};
let _phkCatch=null;
if(typeof phRegisterTab==='function'){
  phRegisterTab('cutting',{render:phkRender});
  window.addEventListener('popstate',()=>{if(currentPage===PH_PAGE_ID&&_phk.open)_phkLists();});
  phAddEscapeGuard(()=>{if(!_phk.open||!document.querySelector('.phk-open'))return false;_poeBack();return true;});
  /* A scanner types wherever the page is: a key pressed while no field has the focus goes to the box. */
  document.addEventListener('keydown',ev=>{
    const box=document.getElementById('phk-scan');
    if(box&&!_phkTyping()&&ev.key&&ev.key.length===1&&ev.key!==' '&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey)box.focus();
  });
  /* The same with a PO open. In the entry a roll goes on its list (also when it was scanned into a box); on the sheet and the finished PO the next PO opens. */
  _phkCatch={
    takes:(code,el)=>!!document.querySelector('.phk-open')&&(!/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)||_poeEditable()&&/^poe-(cut|day|split|use|master|fabsel)/.test(el.id)&&(!/^[\d\s.-]+$/.test(code)||!!_poeScanFind(code).hit)),
    go:code=>{if(_poe.view==='entry'&&_poeEditable()){_poe.scan=code;_poeAddScanned();}else if(phPoKey(code)){_phk.q=code;phkGo().then(()=>{if(_phk.msg)_phkBack();});}}
  };
  if(_phkScan)scbCatch(_phkCatch);
}
if(typeof module!=='undefined'&&module.exports)module.exports={phkLists};
