/* js/ph-mod-urgent.js: the tab "Urgent units" of Stitching (js/ph-mod-stitching.js draws the tabs and calls phuTab). Prefix: phu. The rules are in js/urgent-core.js, the reads and saves in js/urgent-save.js.
   Afnan, Ammar, Mustafa and the warehouse login add and close lines; everybody else who sees Stitching looks. docs/claude/po-flow.md, "Urgent units". */
const _phu={add:false,find:'',ask:null,why:'',saving:false,closed:null,pics:new Set()};
const _phuD=(key,p)=>phI18nD('urg.'+key,p);
function _phuBtn(cls,key,fn,p){const b=phEl('button','phs-btn '+cls,_phuD(key,p));b.setAttribute('type','button');b.disabled=_phu.saving;b.addEventListener('click',fn);return b;}
const phuPlan=lot=>urgPlan(urgState().lines,_phsPos(),lot?{lot}:{});
/* Read again, then drawn again. The rest of Stitching never waits for it. */
function phuLoad(force){return urgLoad(force).then(()=>{if(_phu.closed)return _phuClosed();}).then(_phsPaint);}
async function _phuClosed(){const r=await urgLoadClosed();if(_phu.closed)_phu.closed=r;}

/* ── a line ── */
const _phuSizes=m=>m?POR_SIZES.concat(Object.keys(m).filter(z=>!POR_SIZES.includes(z))).filter(z=>m[z]).map(z=>z+' '+m[z]).join(', '):'';
/* Where a PO is, for somebody at stitching: here as soon as its pieces can be received. */
function _phuPlace(po){
  if(stcState(po,stcLotNow(po,allPasses),allPasses).list==='here')return'stitching';
  const k=porKey(po.id),e=porEvents(po,null,allPasses.filter(g=>porJobOfPass(g)&&porKey(g.poId)===k)).pop();return e?e.id:porMs(po.cutAt)!==null?'cut':po.poStatus==='reserved'?'draft':'cutting';
}
function _phuPic(l,pos){
  const po=pos.find(p=>p.imgFront),src=po?po.imgFront:urgPic(l.code);
  if(!src&&!_phu.pics.has(l.code)){_phu.pics.add(l.code);urgPics([l.code]).then(()=>{if(urgPic(l.code))_phsPaint();});}
  return phEl('span','phs-pic',null,[_phsImg(src,160)]);
}
function _phuRow(r){
  const l=r.line,today=porDay(Date.now()),places=r.pos.map(po=>[po,_phuPlace(po)]),here=places.some(x=>x[1]==='stitching'),end=l.done||l.back,tags=[];
  if(end)tags.push(_phsTag(l.done?'ok':'',_phuD(l.done?'was_done':'was_back',{who:end.byName||end.by,day:_phsDay(end.at),why:end.why})));
  else{
    if(l.due)tags.push(_phsTag(l.due<today?'bad':l.due===today?'warn':'',_phuD(l.due<today?'late':'due_by',{day:_phsDate(l.due)})));
    if(r.enough)tags.push(_phsTag('ok',_phuD('enough')));
    else if(!r.pos.length)tags.push(_phsTag('bad',l.poId?_phuD('po_gone',{po:l.poId}):_phuD('no_po')));
    else if(!here)tags.push(_phsTag('warn',_phuD('not_here')));
  }
  const num=(key,n,cls)=>phEl('span','phs-num '+(cls||''),null,[phEl('b','',String(n)),phEl('span','',_phuD(key))]);
  return phEl('li','phs-row phs-u'+(!end&&l.due&&l.due<today?' urgent':''),null,[_phuPic(l,r.pos),
    phEl('span','phs-name',null,[phEl('b','',l.name||l.code),phEl('span','phs-mute',[l.code,_phuSizes(l.sizes)].filter(Boolean).join(' · ')),phEl('span','phs-tags',null,tags)]),
    phEl('span','phs-nums',null,[num('asked',l.units,'on')].concat(end?[]:[num('made',r.n.made),num('out',r.n.out),num('left',r.left,r.left?'on':'')])),
    phEl('span','phs-u-why',null,[l.note?phEl('b','',l.note):null,phEl('span','phs-mute',_phuD('by',{who:l.byName||l.by,day:_phsDay(l.at,true)}))]),
    phEl('span','phs-u-pos',null,end?[]:places.map(x=>phEl('span','',null,[_phsNo(x[0]),phEl('span','phs-mute',_phuD('pl_'+x[1]))]))),
    end?null:_phuActs(l)]);
}
/* Arrived, or taken back: one press, then one more to be sure. */
function _phuActs(l){
  const a=_phu.ask,done=phEl('span','phs-bar phs-u-acts'),shut=()=>{_phu.ask=null;_phsPaint();},open=what=>()=>{Object.assign(_phu,{ask:{id:l.id,what},why:''});_phsPaint();const f=document.getElementById(what==='back'?'phs-u-why':'phs-u-yes');if(f)f.focus();};
  if(!a||a.id!==l.id){
    if(urgCanAdd())done.appendChild(_phuBtn('','arrived',open('done')));
    if(urgCanBack(l))done.appendChild(_phuBtn('quiet','take_back',open('back')));
    return done;
  }
  const go=_phuBtn(a.what==='back'?'bad':'key',a.what==='back'?'take_back':'yes_arrived',()=>_phuClose(l,a.what),{n:l.units});go.id='phs-u-yes';
  if(a.what==='back'){
    const i=phEl('input','phs-in');Object.assign(i,{id:'phs-u-why',maxLength:200,value:_phu.why,placeholder:phI18nAttr(_phuD('why_ph'))});i.setAttribute('aria-label',i.placeholder);
    i.oninput=()=>{_phu.why=i.value;};i.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();_phuClose(l,'back');}};done.appendChild(i);
  }
  done.appendChild(go);done.appendChild(_phuBtn('quiet','cancel',shut));return done;
}
async function _phuClose(l,what){
  if(_phu.saving)return;
  _phu.saving=true;_phsPaint();
  const r=await urgClose(l,what,_phu.why);_phu.saving=false;
  if(r.ok||r.code==='closed'){_phu.ask=null;if(_phu.closed)await _phuClosed();}
  _phs.msg=r.ok?{kind:'ok',text:_phuD(what==='done'?'said_done':'said_back',{name:l.name||l.code})}:{kind:'bad',text:phI18nD(r.key,r.p)};_phsPaint();
}

/* ── adding ── */
function _phuForm(){
  const d=urgDraft(),keep=()=>{urgDraftSet(d);sum();},redraw=()=>{urgDraftSet(d);_phsPaint();},box=phEl('section','phs-panel phs-u-form'),found=phEl('div','phs-u-found');
  const input=(id,key,val,on,p)=>{const i=phEl('input','phs-in');Object.assign(i,{id,value:val,autocomplete:'off',placeholder:phI18nAttr(_phuD(key,p))});i.disabled=_phu.saving;i.setAttribute('aria-label',i.placeholder);i.oninput=()=>on(i.value);return i;};
  const pick=a=>{const r=urgRow(a);d.rows.push(r);_phu.find='';redraw();const f=document.getElementById('phs-u-n-'+r.id);if(f)f.focus();};
  const show=()=>{
    phClear(found);const A=plibArticles(),l=urgFind(A.list,_phu.find);
    if(!_phu.find.trim())return;
    if(!A.list)found.appendChild(phEl('p','phs-mute',_phuD(A.state==='failed'?'no_list':'loading_list')));
    else if(!l.length)found.appendChild(phEl('p','phs-mute',_phuD('no_article')));
    l.forEach(a=>{const b=phEl('button','phs-btn phs-u-pick',null,[phEl('b','',a.code),phEl('span','',[a.name,a.colour].filter(Boolean).join(' · '))]);b.setAttribute('type','button');b.addEventListener('click',()=>pick(a));found.appendChild(b);});
  };
  const find=input('phs-u-find','find_ph',_phu.find,v=>{_phu.find=v;show();});find.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();const l=urgFind(plibArticles().list,_phu.find);if(l.length===1||l[0]&&l[0].code.toLowerCase()===_phu.find.trim().toLowerCase())pick(l[0]);}};
  const num=(r,id,val,set,label)=>{const i=phEl('input','phs-in n');Object.assign(i,{id,value:val||'',autocomplete:'off'});i.disabled=_phu.saving;i.setAttribute('inputmode','numeric');i.setAttribute('aria-label',phI18nAttr(label));i.oninput=()=>{set(i.value);i.classList.toggle('wrong',!urgRead({units:i.value}));keep();};return i;};
  const row=r=>{
    const art=(plibArticles().list||[]).find(a=>(a.code||a.id)===r.code),sizes=art&&art.sizes&&art.sizes.length?art.sizes:POR_SIZES,pos=_phsPos().filter(po=>po.code===r.code&&!stcWhyNot(po)),li=phEl('li','');
    li.appendChild(phEl('span','phs-name',null,[phEl('b','',r.name||r.code),phEl('span','phs-mute',r.code)]));
    li.appendChild(r.sizes?phEl('span','phs-boxes',null,sizes.map(z=>phEl('label','phs-box',null,[phEl('span','',z),num(r,'phs-u-n-'+r.id+(z===sizes[0]?'':'-'+z),r.sizes[z],v=>{r.sizes[z]=v;},_phuD('units_of',{code:r.code+' '+z}))])))
      :phEl('label','phs-box',null,[phEl('span','',_phuD('units')),num(r,'phs-u-n-'+r.id,r.units,v=>{r.units=v;},_phuD('units_of',{code:r.code}))]));
    const acts=phEl('span','phs-bar');
    if(pos.length){
      const s=phEl('select','phs-in');s.id='phs-u-po-'+r.id;s.disabled=_phu.saving;s.setAttribute('aria-label',phI18nAttr(_phuD('which_po')));
      [['',phI18nAttr(_phuD('any_po'))]].concat(pos.map(po=>[po.id,po.id])).forEach(x=>{const o=document.createElement('option');o.value=x[0];o.textContent=x[1];s.appendChild(o);});
      s.value=r.poId;s.onchange=()=>{r.poId=s.value;keep();};acts.appendChild(s);
    }
    acts.appendChild(_phuBtn('quiet',r.sizes?'one_number':'by_size',()=>{if(r.sizes)delete r.sizes;else{r.sizes={};r.units='';}redraw();}));
    acts.appendChild(_phuBtn('quiet','remove',()=>{d.rows.splice(d.rows.indexOf(r),1);redraw();}));
    li.appendChild(acts);return li;
  };
  const due=phEl('input','phs-in');Object.assign(due,{type:'date',id:'phs-u-due',value:d.due,min:porDay(Date.now())});due.disabled=_phu.saving;due.onchange=()=>{d.due=due.value;keep();};
  const note=input('phs-u-note','note_ph',d.note,v=>{d.note=v;keep();});note.maxLength=300;
  const save=_phuBtn('key','save',_phuSave);save.id='phs-u-save';
  const sum=()=>{const l=d.rows.map(urgRead);phI18nSet(save,_phuD('save',{a:d.rows.length,n:l.includes(null)?'?':l.reduce((t,x)=>t+x.units,0)}));save.disabled=_phu.saving||!d.rows.length;};
  box.appendChild(phEl('div','phs-ph',null,[phEl('h2','',_phuD('add')),_phuBtn('quiet','close_form',()=>{_phu.add=false;_phsPaint();})]));
  box.appendChild(find);box.appendChild(found);show();
  if(d.rows.length){
    box.appendChild(phEl('ul','phs-u-rows',null,d.rows.map(row)));
    box.appendChild(phEl('div','phs-u-end',null,[phEl('label','',null,[phEl('span','phs-mute',_phuD('due')),due]),phEl('label','',null,[phEl('span','phs-mute',_phuD('note')),note]),save]));sum();
  }
  return box;
}
async function _phuSave(){
  if(_phu.saving)return;
  _phu.saving=true;_phs.msg=null;_phsPaint();
  const r=await urgAdd();_phu.saving=false;
  if(r.ok){_phu.add=false;_phs.msg=r.was.length?{kind:'warn',text:_phuD('was_saved',{what:r.was.map(l=>l.code+' '+l.units).join(', ')})}:{kind:'ok',text:_phuD(r.n===1?'saved_one':'saved',{n:r.n})};}
  else{_phs.msg={kind:'bad',text:phI18nD(r.key,r.p)};if(r.code==='failed'||r.code==='unsure')urgLoad(true).then(_phsPaint);}           // it may have been stored: the list shows it
  _phsPaint();
}
function _phuAdd(){
  _phu.add=true;_phs.msg=null;_phsPaint();const f=document.getElementById('phs-u-find');if(f)f.focus();
  plibArticlesLoad().catch(e=>console.warn('[urgent units] product list:',e)).then(()=>{if(_phu.add)_phsPaint();});
}

/* ── the tab ── */
function phuTab(box,plan){
  const S=urgState(),can=urgCanAdd(),kept=can?urgDraft().rows.length:0,hit=r=>_stcFits({id:r.pos.map(p=>p.id).join(' '),code:r.line.code,name:r.line.name,colour:r.line.note},_phs.q);
  const say=(kind,key,p)=>{const n=box.appendChild(_phsNote(kind,_phuD(key,p)));return n;},group=(key,l)=>box.appendChild(_phsGroup(_phuD(key,{n:l.length}),l.map(_phuRow)));
  if(can&&_phu.add)box.appendChild(_phuForm());
  const closed=_phuBtn('quiet',_phu.closed?'hide_closed':'show_closed',()=>{_phu.closed=_phu.closed?null:{ok:true,lines:null};_phsPaint();if(_phu.closed)_phuClosed().then(_phsPaint);});
  box.appendChild(phEl('div','phs-bar',null,[can&&!_phu.add?_phuBtn('key','add',_phuAdd):null,can&&!_phu.add&&kept?_phsTag('warn',_phuD('kept',{n:kept})):null,S.lines?closed:null]));
  if(S.err)say('bad',S.lines?'old_list':'no_read').appendChild(_phuBtn('','try_again',()=>phuLoad(true)));
  else if(!S.lines)say('','loading');
  if(S.more)say('warn','more',{n:URG_MAX});
  const open=plan.filter(hit);
  if(open.length)group('open_n',open);
  else if(S.lines)box.appendChild(_phsNote('',plan.length?phI18nD('cutting.no_match'):_phuD('none')));
  if(!_phu.closed)return;
  const C=_phu.closed,old=(C.lines||[]).map(line=>({line,pos:[],n:{}})).filter(hit);
  if(!C.ok)say('bad','no_read');else if(!C.lines)say('','loading');else if(old.length)group('closed_n',old);else say('','none_closed',{n:URG_DAYS});
}
