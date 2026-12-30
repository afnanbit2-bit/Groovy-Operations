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
  const box=document.getElementById('phk-lists');if(!box)return;
  const ref=document.getElementById('phk-refresh'),said=document.getElementById('phk-said'),l=phkLists(allPOs,_phkNow()),note=phmkNoteNode();
  if(typeof opuDraw==='function')opuDraw(box);   // js/older-pos.js, for once: this line goes with that file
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
    const box=phClear(host).appendChild(phEl('div','phk-open'));
    if(_poe.active&&_poe.host&&(_poe.active===_phk.open||_poe.po&&_poe.po.id===_phk.open)?poeHost(box):poeOpen(_phk.open,{host:box,back:_phkBack,view:_phk.view||undefined}))return;
    _phk.open=null;
  }
  poeClose();
  const inp=phEl('input','wb-in');Object.assign(inp,{id:'phk-scan',type:'text',autocomplete:'off',value:_phk.q,placeholder:phI18nAttr(phI18nD('cutting.scan_ph'))});inp.setAttribute('aria-label',phI18nAttr(phI18nD('cutting.scan_ph')));
  inp.oninput=()=>{_phkScan.input(inp);_phk.msg=null;_phkPaint();};inp.onkeydown=ev=>_phkScan.key(ev,inp);inp.onblur=()=>_phkScan.cancel();
  const ref=_phkBtn('','cutting.refresh',phkRefresh);ref.id='phk-refresh';
  const said=phEl('div','phk-said'),lists=phEl('div','phk-lists');said.id='phk-said';said.setAttribute('role','status');lists.id='phk-lists';
  phClear(host).appendChild(phEl('div','wb phk',null,[phEl('div','phk-top',null,[inp,ref]),said,lists]));
  _phkPaint();
  if(poFlowIsPc()&&!_phkTyping())inp.focus();
}
let _phkCatch=null;
if(typeof phRegisterTab==='function'){
  phRegisterTab('cutting',{render:phkRender});
  window.addEventListener('popstate',()=>{if(currentPage===PH_PAGE_ID&&_phk.open&&document.querySelector('.phk-open'))_phkLists();});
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
