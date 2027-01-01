/* js/wh-urgent.js: the tab "Urgent units" of From QC (js/wh-receive.js draws the page and the tabs). Prefix whu. Loaded after js/wh-receive.js, js/urgent-core.js and js/urgent-save.js.
   The lines, the sharing out and the saves are js/urgent-core.js and js/urgent-save.js, shared with Stitching: their head comments are the manual. What was received: whiUrgent (js/wh-core.js).
   Words: urg.* (shared with Stitching) and whu.* in js/ph-i18n.js. A read that is refused or fails is said on this tab only; the rest of From QC never waits for it. docs/claude/warehouse-receiving.md, "Urgent units" */
const _whu={add:false,find:'',ask:null,why:'',saving:false,closed:null,asked:new Set()};
const _whuW=(key,p)=>phEl('span','',phI18nD(key,p));                                 // a word of js/ph-i18n.js, in the language of this login
const _whuSay=(kind,key,p)=>_whiSay(kind,_whuW(key,p));
const _whuOff=()=>/permission|insufficient/i.test(urgState().err||'');                 // the rule of urgent_units is not published yet

/* ── reading ── */
function whuLoad(force){return whiCanSee()?urgLoad(force).then(()=>_whu.closed?_whuClosed():null).then(_whiPaint):Promise.resolve();}
async function _whuClosed(){const r=await urgLoadClosed();if(_whu.closed)_whu.closed=r;}
/* Each open line with what was received (whiUrgent). Umair's page knows the POs of its own list only: before that is read, nothing is known. */
function whuPlan(){
  const ops=_whi.door==='ops',L=urgState().lines;if(!L||!L.length)return[];
  return whiUrgent(L,ops?_posLoadAt===null?null:allPOs:_whi.readAt?_whiPos():null,Math.max(porMs(WHI_FROM),ops?0:_whi.readAt-_WHI_DAYS*86400000));
}
const whuCount=()=>{const L=urgState().lines;return L?L.length+(urgState().more?'+':''):'?';};
const whuTag=x=>_whiTag('bad',_whuW(x.of>1?'urg.on_any':'urg.on_po',{n:_whiNum(x.n),of:x.of}));   // a mark on a batch (whiUrgMarks)
/* A save that did not go through. 'unsure': the connection broke on the way, so it may be saved; that stays so until a try gets an answer, also when the next one finds no internet.
   on: what remembers it, the rows of the form (kept on the device) or the question. The list is read again, it shows what is saved. */
function _whuNot(r,on){
  const u=r.code==='unsure'||r.key==='urg.no_net'&&on.some(x=>x.unsure);if(u)on.forEach(x=>{x.unsure=true;});
  _whuSay('bad',u?'whu.unsure':r.key,r.p);return u||r.code==='failed'?whuLoad(true):Promise.resolve();
}

/* ── a line ── */
function _whuPic(l){
  const po=_whiPos().find(p=>p&&p.imgFront&&String(p.code||'').trim().toUpperCase()===l.code);
  if(!po&&!_whu.asked.has(l.code)){_whu.asked.add(l.code);urgPics([l.code]).then(()=>{if(urgPic(l.code))_whiPaint();});}   // one read for an article, once
  return _whiPic({imgFront:po?po.imgFront:urgPic(l.code)});
}
function _whuRow(r){
  const l=r.line,today=porDay(Date.now()),end=l.done||l.back,tags=[],late=!end&&l.due&&l.due<today,wait=end?[]:_whiAll().flatMap(x=>x.S.open.filter(b=>whiUrgFill(r,x.po,b)).map(b=>({po:x.po,b:b})));
  if(end)tags.push(_whiTag(l.done?'ok':'',_whuW(l.done?'urg.was_done':'urg.was_back',{who:end.byName||end.by,day:_porMsDay(porMs(end.at)),why:end.why})));
  else{
    if(l.due)tags.push(_whiTag(late?'bad':l.due===today?'warn':'',_whuW(late?'urg.late':'urg.due_by',{day:_porDayShort(l.due)})));
    if(r.enough)tags.push(_whiTag('ok',_whuW('whu.enough')));
  }
  const num=(n,key)=>_whiCell(n,_whuW(key)),sizes=m=>whiSizes(Object.keys(m)).filter(z=>m[z]).map(z=>z+' '+m[z]).join(', ');
  const got=r.got===null?_whuW('whu.not_known'):!r.sure&&!r.enough?r.got?_whuW('whu.at_least',{n:_whiNum(r.got)}):_whuW('whu.not_known'):_whiNum(r.got);
  return _whiEl('li','whi-row whu-row'+(late?' urgent':''),[_whuPic(l),
    _whiEl('span','whi-id',[_whiEl('span','whi-name',[_whiEl('b','',l.name||l.code),_whiEl('span','whi-mute',[l.code,sizes(l.sizes||{})].filter(Boolean).join(' · '))]),_whiEl('span','whi-tags',tags)]),
    _whiEl('span','whi-nums',[num(_whiNum(l.units),'urg.asked')].concat(end?[]:[num(got,'whu.received'),num(r.left===null||!r.sure&&!r.enough?'-':_whiNum(r.left),'urg.left')])),
    _whiEl('span','whu-why',[l.note?_whiEl('b','',l.note):'',_whiEl('span','whi-mute',_whuW('urg.by',{who:l.byName||l.by,day:_whiTime(l.at)})),l.poId?_whuPo(l.poId):'']
      .concat(wait.map(x=>_whiBtn('quiet start',_whuW('whu.waits',{stn:x.b.stn,n:_whiNum(x.b.n)}),()=>_whiGo(x.po.fbKey,x.b.stn))),!end&&r.left&&!wait.length?_whiEl('span','whi-mute',_whuW('whu.none_here')):'')),
    end?'':_whuActs(l)]);
}
const _whuPo=id=>_whiBtn('quiet start',_whuW('whu.only_po',{po:id}),()=>{_whi.line=_whi.line.then(()=>_whiFind(id,false)).then(_whiPaint);});
/* Arrived cannot be undone, so it asks first and says what it will write. Take back wants a reason. */
function _whuActs(l){
  const a=_whu.ask,can=urgCanAdd(),shut=()=>{_whu.ask=null;_whiPaint();},open=what=>()=>{Object.assign(_whu,{ask:{id:l.id,what:what},why:''});_whi.msg=null;_whiPaint();const f=document.getElementById(what==='back'?'whu-why':'whu-yes');if(f)f.focus();};
  if(!a||a.id!==l.id)return can?_whiEl('span','whi-acts',[_whiBtn('',_whuW('urg.arrived'),open('done'),{disabled:_whu.saving}),urgCanBack(l)?_whiBtn('quiet',_whuW('urg.take_back'),open('back'),{disabled:_whu.saving}):'']):'';
  const back=a.what==='back',kids=[];
  if(back){
    const ph=phI18nAttr(phI18nD('urg.why_ph')),i=_whiInput('whu-why','',{maxlength:200,placeholder:ph,'aria-label':ph});i.value=_whu.why;
    i.oninput=()=>{_whu.why=i.value;};i.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();_whuClose(l,'back');}};kids.push(i);
  }else kids.push(_whiEl('b','',_whuW('whu.ask_done',{n:_whiNum(l.units),name:l.name||l.code,code:l.code})));
  kids.push(_whiBtn(back?'bad':'key',_whuW(back?'urg.take_back':'urg.yes_arrived',{n:_whiNum(l.units)}),()=>_whuClose(l,a.what),{id:'whu-yes',disabled:_whu.saving}),_whiBtn('',_whuW('urg.cancel'),shut,{disabled:_whu.saving}));
  return _whiEl('div','whi-bar whu-ask',kids);
}
async function _whuClose(l,what){
  if(_whu.saving)return;
  const a=_whu.ask;_whu.saving=true;_whiPaint();
  const r=await urgClose(l,what,_whu.why);_whu.saving=false;
  if(r.ok||r.code==='closed'){_whu.ask=null;if(_whu.closed)await _whuClosed();}
  if(r.ok)_whuSay('ok',what==='done'?'urg.said_done':'urg.said_back',{name:l.name||l.code});
  else _whuNot(r,[a]).then(()=>{const S=urgState();if(_whu.ask===a&&S.lines&&!S.err&&!S.more&&!S.lines.some(x=>x.id===l.id))_whuClose(l,what);});   // the line is closed after all: asking again writes nothing and says by whom
  _whiPaint();
}

/* ── adding. The form is urgDraft(): it stays on this device until it is saved ── */
const _whuArts=()=>plibArticles().list;
const whuTakes=()=>_whu.add&&_whi.view==='urg'&&!_whi.open&&urgCanAdd();              // the scan box belongs to the form now
function _whuPick(a,poId){   // a: {code, name}. The same article is there already: the cursor goes to it
  const d=urgDraft(),has=d.rows.find(r=>r.code===a.code&&(!poId||r.poId===poId)),r=has||urgRow(a);
  if(!has){r.poId=poId||'';d.rows.push(r);urgDraftSet(d);}
  _whu.find='';_whuSay(has?'':'ok',has?'whu.there':'whu.picked',{code:a.code});_whiPaint();
  const f=document.getElementById('whu-n-'+r.id);if(f)f.focus();
}
/* A scan while the form is open: a PO, a code like GT1 or GT1-M, a barcode. The product list is enough for most; the Shopify copy is read only for a barcode that is not in it. */
async function whuScan(code){
  const c=code.toUpperCase(),po=phPoKey(code),art=k=>(_whuArts()||[]).find(a=>String(a.code||a.id).trim().toUpperCase()===k),name=(k,n)=>({code:k,name:String(n||(art(k)||{}).name||'')});
  if(_whu.saving)return _whiLoud(_whuW('whu.saving',{code:c}));
  if(/^STN[-_ ]?\d+$/.test(c))return _whuSay('warn','whu.close_first',{code:c});
  const asPo=async()=>{
    let p=null;try{p=await _whuGet(po);}catch(e){_whuSay('bad','urg.no_net');return true;}
    if(p&&p.code)_whuPick(name(String(p.code).trim().toUpperCase(),p.name),p.id);return!!(p&&p.code);
  };
  if(po&&/^PO/.test(c))return await asPo()||_whiLoud(_whuW('whu.po_none',{po:po}));
  if(!_whuArts())await plibArticlesLoad();
  const k=[c,c.replace(/-[^-]+$/,'')].find(art);if(k)return _whuPick(name(k));
  const bars=()=>{const B=plibBars();return[...new Set((_whuArts()||[]).filter(a=>Object.values(a.bars||{}).some(b=>String(b).toUpperCase()===c)).map(a=>String(a.code||a.id).trim().toUpperCase()).concat(B?(B.bars[c]||[]).map(h=>h.it.code).filter(Boolean):[]))];};
  let l=bars();
  if(!l.length&&po&&!/^\d{6,}$/.test(c)&&await asPo())return;                          // a PO number typed without its letters
  if(!l.length&&urgFind(_whuArts(),code).length){_whu.find=code;_whi.msg=null;_whiPaint();const f=document.getElementById('whu-find');if(f)f.focus();return;}   // words typed into the scan box: the same as typing them into the form
  if(!l.length){await plibBarsLoad();l=bars();if(!l.length&&!plibBars())return _whiLoud(_whuW('whu.no_bars',{code:code}));}
  if(l.length===1)return _whuPick(name(l[0]));
  _whiLoud(_whuW(l.length?'whu.two':'whu.no_code',{code:code,list:l.join(', ')}));
}
const _whuGet=async id=>_whiPos().find(p=>p&&p.id===id)||await _whiGet(id);
function _whuForm(){
  const d=urgDraft(),box=_whiEl('section','whi-panel whu-form',[]),found=_whiEl('div','whu-found',[]),attr=(key,p)=>phI18nAttr(phI18nD(key,p));
  const keep=()=>{urgDraftSet(d);sum();},redraw=()=>{urgDraftSet(d);_whiPaint();};
  const input=(id,cls,val,label,on,at)=>{const i=_whiInput(id,cls,Object.assign({placeholder:label,'aria-label':label},at));i.value=val||'';i.disabled=_whu.saving;i.oninput=()=>on(i.value,i);return i;};
  const show=()=>{
    phClear(found);if(!_whu.find.trim())return;
    const A=plibArticles(),l=urgFind(A.list,_whu.find);
    if(!A.list)found.appendChild(_whiEl('p','whi-mute',_whuW(A.state==='failed'?'urg.no_list':'urg.loading_list')));
    else if(!l.length)found.appendChild(_whiEl('p','whi-mute',_whuW('urg.no_article')));
    l.forEach(a=>found.appendChild(_whiBtn('whu-pick',[_whiEl('b','',a.code),_whiEl('span','',[a.name,a.colour].filter(Boolean).join(' · '))],()=>_whuPick(a))));
  };
  const find=input('whu-find','',_whu.find,attr('urg.find_ph'),v=>{_whu.find=v;show();});
  find.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();const l=urgFind(_whuArts(),_whu.find);if(l.length===1||l[0]&&l[0].code.toLowerCase()===_whu.find.trim().toLowerCase())_whuPick(l[0]);}};
  const num=(r,id,val,set,label)=>input(id,'n',val,attr('urg.units_of',{code:label}),(v,i)=>{set(v);i.classList.toggle('whu-wrong',!urgRead({units:v}));keep();},{inputmode:'numeric',maxlength:5,placeholder:''});
  const row=r=>{
    const a=(_whuArts()||[]).find(x=>String(x.code||x.id).trim().toUpperCase()===r.code),z=whiSizes((a&&a.sizes&&a.sizes.length?a.sizes:POR_SIZES).map(_plibSize).concat(Object.keys(r.sizes||{})));
    return _whiEl('li','',[_whiEl('span','whi-name',[_whiEl('b','',r.name||r.code),_whiEl('span','whi-mute',r.code)]),
      _whiEl('span','whu-units',r.sizes?z.map((k,i)=>_whiEl('label','whi-box',[k,num(r,'whu-n-'+r.id+(i?'-'+k:''),r.sizes[k],v=>{r.sizes[k]=v;},r.code+' '+k)])):_whiEl('label','whi-box',[_whuW('urg.units'),num(r,'whu-n-'+r.id,r.units,v=>{r.units=v;},r.code)])),
      input('whu-po-'+r.id,'whu-po',r.poId,attr('urg.any_po'),v=>{r.poId=v.trim();keep();},{maxlength:20,'aria-label':attr('urg.which_po')}),
      _whiEl('span','whi-acts',[_whiBtn('quiet',_whuW(r.sizes?'urg.one_number':'urg.by_size'),()=>{if(r.sizes)delete r.sizes;else{r.sizes={};r.units='';}redraw();},{disabled:_whu.saving}),_whiBtn('quiet',_whuW('urg.remove'),()=>{d.rows.splice(d.rows.indexOf(r),1);redraw();},{disabled:_whu.saving})])]);
  };
  const due=_whiEl('input','whi-in',[],{type:'date',id:'whu-due',min:porDay(Date.now())});due.value=d.due;due.disabled=_whu.saving;due.onchange=()=>{d.due=due.value;keep();};
  const save=_whiBtn('key go','',_whuSave,{id:'whu-save'});
  const sum=()=>{const l=d.rows.map(urgRead);phClear(save).appendChild(_whuW('urg.save',{a:d.rows.length,n:l.includes(null)?'?':_whiNum(l.reduce((t,x)=>t+x.units,0))}));save.disabled=_whu.saving||!d.rows.length;};
  [_whiEl('div','whu-head',[_whiEl('h2','',_whuW('urg.add')),_whiBtn('quiet',_whuW('urg.close_form'),()=>{_whu.add=false;_whi.msg=null;_whiPaint();})]),find,_whiEl('p','whi-mute',_whuW('whu.scan_hint')),found].forEach(x=>box.appendChild(x));show();
  if(d.rows.length){
    box.appendChild(_whiEl('ul','whu-rows',d.rows.map(row)));
    box.appendChild(_whiEl('div','whu-end',[_whiEl('label','whi-date',[_whuW('urg.due'),due]),_whiEl('label','whi-date',[_whuW('urg.note'),input('whu-note','',d.note,attr('urg.note_ph'),v=>{d.note=v;keep();},{maxlength:300})]),save]));sum();
  }
  return box;
}
function _whuAdd(){
  _whu.add=true;_whi.msg=null;_whiPaint();const f=document.getElementById('whu-find');if(f&&_whiPc())f.focus();
  plibArticlesLoad().catch(e=>console.warn('[warehouse] product list:',e)).then(()=>{if(_whu.add)_whiPaint();});
}
/* The PO numbers that were typed are looked up first: a line that names a PO of another article could never be filled. -> null, or what is wrong, like an answer of urgAdd */
async function _whuPos(d){
  for(const r of d.rows.filter(x=>x.poId)){
    const id=phPoKey(r.poId);let po=null;
    if(id)try{po=await _whuGet(id);}catch(e){return{key:'urg.no_net'};}
    if(!po)return{key:'whu.po_none',p:{po:r.poId}};
    const c=String(po.code||'').trim().toUpperCase();if(c!==r.code)return{key:'whu.po_other',p:{po:po.id,other:c||'?',code:r.code}};
    r.poId=po.id;
  }
  urgDraftSet(d);return null;
}
async function _whuSave(){
  if(_whu.saving)return;
  _whu.saving=true;_whi.msg=null;_whiPaint();
  const d=urgDraft(),r=await _whuPos(d)||await urgAdd();_whu.saving=false;
  if(r.ok){_whu.add=false;if(r.was.length)_whuSay('warn','urg.was_saved',{what:r.was.map(l=>l.code+' '+l.units).join(', ')});else _whuSay('ok',r.n===1?'urg.saved_one':'urg.saved',{n:r.n});}
  else{_whuNot(r,d.rows);urgDraftSet(d);}   // kept with the ids of its lines (js/urgent-save.js): saving again finds the lines that are there and adds none twice
  _whiPaint();
}

/* ── the tab ── */
function whuView(){
  const S=urgState(),can=urgCanAdd()&&!_whuOff(),kept=can?urgDraft().rows.length:0,out=[],note=(kind,key,p,more)=>out.push(_whiEl('div','whi-note '+kind,[_whuW(key,p),more])),again=()=>_whiBtn('',_whuW('urg.try_again'),()=>whuLoad(true),{disabled:S.busy});
  const group=(key,l)=>{const n=_whiList('',l.map(_whuRow));phClear(n.children[0]).appendChild(_whuW(key,{n:l.length}));out.push(n);};
  if(can&&_whu.add)out.push(_whuForm());
  if(S.lines||can&&!_whu.add)out.push(_whiEl('div','whi-bar',[can&&!_whu.add?_whiBtn('key',_whuW('urg.add'),_whuAdd):'',can&&!_whu.add&&kept?_whiTag('warn',_whuW('urg.kept',{n:kept})):'',
    S.lines?_whiBtn('quiet',_whuW(_whu.closed?'urg.hide_closed':'urg.show_closed'),()=>{_whu.closed=_whu.closed?null:{ok:true,lines:null};_whiPaint();if(_whu.closed)_whuClosed().then(_whiPaint);}):'']));
  if(_whuOff())note('','whu.not_on',null,again());
  else if(S.err)note('warn',S.lines?'urg.old_list':'urg.no_read',null,again());
  else if(!S.lines)note('','urg.loading');
  if(S.more)note('warn','urg.more',{n:URG_MAX});
  const plan=whuPlan();if(plan.length)group('urg.open_n',plan);else if(S.lines)note('','urg.none');
  if(!_whu.closed)return out;
  const C=_whu.closed;if(!C.ok)note('warn','urg.no_read');else if(!C.lines)note('','urg.loading');else if(C.lines.length)group('urg.closed_n',C.lines.map(line=>({line:line})));else note('','urg.none_closed',{n:URG_DAYS});
  return out;
}
