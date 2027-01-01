/* js/stitch-accounts.js: the tab "Accounts" of Stitching: the week's ledger, what each PO cost, the rates. Prefix: sta. Loaded after js/ph-mod-stitching.js, which draws it into its page (staDraw) and lends its
   small parts (phs...). The money rules are in js/stitch-money.js, the reads and saves in js/stitch-book.js. Only who stbSees() says gets it; nothing is read before somebody opens it. The scan box of Stitching
   is the search here, its date control the days. An amount is shown only when the book and every PO came from the server (stbMoney), with the time. Typed and not saved yet stays on this device (stcType). docs/claude/stitching-accounts.md. */
const _sta={tab:'week',form:'',ids:{},group:null,find:'',msg:null,busy:false,undo:'',pos:'all',rates:'all',rows:200};
const STA_TABS=['week','po','rates'],_STA='~accounts';

/* ── small parts ── */
const _staD=(k,p)=>phI18nD('sta.'+k,p);
const _staOp=k=>STM_ALL.includes(k)?_staD('op_'+k):k;
const _staBtn=(cls,key,fn,p)=>{const b=_phsBtn(cls,'close',fn);phI18nSet(b,_staD(key,p));b.disabled=_sta.busy;return b;};
const _staTyped=row=>stcTyped(_STA,'')[row];
const _staKeep=(row,v)=>stcType(_STA,'',row,v);
const _staArt=code=>{const a=(plibArticles().list||[]).find(x=>stmCode(x.code)===code),po=!a&&allPOs.find(p=>stmCode(p.code)===code)||{};return a||{code,name:po.name||'',images:[po.imgFront]};};
// A box with its name above it. on(value) gets every change.
function _staIn(id,label,value,on,x){
  const i=phEl('input','phs-in');Object.assign(i,{id:'phs-a-'+id,type:'text',autocomplete:'off',value:value||''},x);i.disabled=_sta.busy;i.oninput=()=>on(i.value);
  return phEl('label','phs-f',null,[phEl('span','',label),i]);
}
const _staMoney=i=>{i.lastChild.setAttribute('inputmode','decimal');i.lastChild.classList.add('n');return i;};
const _staPick=(list,now,say,on)=>phEl('div','phs-bar',null,list.map(k=>_phsToggle(now===k,say(k),()=>{on(k);_phsPaint();})));
/* A table that is a list of cards on a phone: every cell knows its heading. cols: [[heading, 'n' for a number]]; rows: [{cls, cells:[text or nodes]}] */
function _staTable(cls,cols,rows){
  return phEl('table','phs-table phs-cards '+cls,null,[phEl('thead','',null,[phEl('tr','',null,cols.map(c=>phEl('th',c[1],c[0])))]),phEl('tbody','',null,rows.map(r=>phEl('tr',r.cls,null,r.cells.map((c,i)=>{
    const td=Array.isArray(c)?phEl('td',cols[i][1],null,c):phEl('td',cols[i][1],c);if(i&&cols[i][0])td.setAttribute('data-h',phI18nAttr(cols[i][0]));return td;
  }))))]);
}
const _staRs=p=>phEl('span','',p===null?'':stmRs(p));
// The way to the rates of an article without one. say: what stands on it
const _staNo=(code,say)=>{const b=phEl('button','phs-tag warn phs-go',code?say:_staD('no_code'));if(code)b.setAttribute('aria-label',phI18nAttr(_staD('rate_for',{code})));b.setAttribute('type','button');if(code)b.addEventListener('click',()=>staRates(code));else b.disabled=true;return b;};
const _staLot=(po,lot)=>lot==='labels'?_phsTag('',_phsD('lot_labels')):null;
const _staPo=r=>phEl('span','phs-acc-po',null,[_phsNo(r.po),_staLot(r.po,r.lot),phEl('span','phs-mute',[r.po.name,r.po.code].filter(Boolean).join(' · '))]);
/* One save at a time. What was typed goes only when the server has it. */
async function _staSave(run,done){
  if(_sta.busy)return false;
  _sta.busy=true;_sta.msg=null;_phsPaint();
  const r=await run();_sta.busy=false;
  if(r.ok&&done)done();
  _sta.msg=r.ok?{kind:'ok',text:_staD('saved')}:{kind:'bad',text:phI18nD(r.key,r.p),code:r.code};
  _phsPaint();return r;
}

/* ── the page ── */
/* The same page as a part of the menu Accounts (js/accounts.js), for the owners and Mustafa; the stitching login has it in Stitching. staNow: this week, for its Overview; null: not read. */
const staInAccounts=()=>stbPays()||_phQaSelf();
function staNow(){const m=stbMoney(),book=stbBook();return m&&stmWeeks(stmLines(m.pos,book),book,Date.now()).find(w=>w.now);}
/* Opening the accounts reads them again when they are old. */
function staRead(again){stbRead(again).then(_phsPaint);}
function _staWait(box,key){
  const no=stbWhy()==='no';box.appendChild(_phsNote(no?'bad':'',_staD(no?key:'loading')));
  if(no)box.lastChild.appendChild(_staBtn('','retry',()=>{staRead(true);_phsPaint();}));
}
function staDraw(box){
  const book=stbBook(),money=stbMoney();
  if(!money&&!stbWhy())staRead();
  if(!book)return _staWait(box,'not_read');
  const wait=book.groups.filter(g=>g.codes.length&&g.state==='wait').length,bar=_staPick(STA_TABS,_sta.tab,k=>_staD('tab_'+k),k=>Object.assign(_sta,{tab:k,msg:null,undo:''}));
  if(wait)bar.lastChild.appendChild(phEl('b','phs-count',String(wait)));
  bar.classList.add('phs-acc-tabs');bar.appendChild(phEl('span','phs-mute',null,[money?phEl('b','',_staD('read_at',{day:_phsDay(money.at,true)})):null,phEl('span','',_staD('only_these'))]));box.appendChild(bar);
  if(stbFailed())box.appendChild(_phsNote('bad',_staD('old')));
  if(_sta.msg)box.appendChild(_phsNote(_sta.msg.kind,_sta.msg.text));
  if(!money&&_sta.tab!=='rates')return _staWait(box,'no_money');
  ({week:_staWeek,po:_staPos,rates:_staRates})[_sta.tab](box,book,stmLines(money?money.pos:[],book));   // entries that still wait on this device are not money yet
}
/* Escape closes the group that is open, then the form. */
function staEscape(){
  if(_phs.tab!=='accounts'||_phs.open||!_sta.group&&!_sta.form)return false;
  if(_sta.group)_sta.group=null;else _sta.form='';
  _sta.msg=null;_phsPaint();return true;
}

/* ── the week ── */
function _staNone(box,none){
  if(!none.n)return;
  const p=_phsNote('warn',_staD('none_n',{n:none.n}));none.codes.slice(0,12).forEach(c=>p.appendChild(_staNo(c,c)));box.appendChild(p);
}
const _staBal=p=>_staD(p>0?'to_pay':p<0?'ahead':'all_paid');
const _staTile=(label,p,cls)=>phEl('span','phs-num '+(cls||''),null,[phEl('b','',stmRs(p)),phEl('span','',label)]);
const _staWeekSay=w=>_phsDate(w.from)+' - '+_phsDate(w.to);
function _staWeek(box,book,lines){
  const now=Date.now(),weeks=stmWeeks(lines,book,now),span=_phsSpanOf('acc_week')||[weeks[weeks.length-1].from,weeks[0].to],r=_phs.range.acc_week,can={pay:stbPays(),adj:stbOwns()},corr=weeks.some(w=>w.corr);
  const list=phEl('section','phs-acc-weeks',null,[phEl('h2','',_staD('weeks')),_staTable('',[[_staD('week')],[_staD('earned'),'n'],[_staD('paid'),'n'],...corr?[[_staD('corr'),'n']]:[],[_staD('balance'),'n']],weeks.slice(0,_sta.rows).map(w=>{
    const b=phEl('button','phs-no',_staWeekSay(w)),on=w.from===span[0]&&w.to===span[1];b.setAttribute('type','button');if(on)b.setAttribute('aria-current','true');
    b.addEventListener('click',()=>{_phs.range.acc_week={p:'dates',from:w.from,to:w.to};_sta.msg=null;_phsPaint();});
    return{cls:on?'sum':'',cells:[[b,w.now&&!on?phEl('span','phs-mute',_staD('now')):null,w.none?_phsTag('warn',_staD('no_rate')):null],stmRs(w.earned),stmRs(w.paid),...corr?[stmRs(w.corr)]:[],stmRs(w.bal)]};
  }).concat(weeks.slice(0,_sta.rows).filter(w=>w.open).map(w=>({cls:'',cells:[_staD('opening'),'','',...corr?['']:[],stmRs(w.open)]}))))]);
  if(span[0]>span[1]){box.appendChild(_phsNote('bad',_phsD('dates_wrong')));box.appendChild(list);return;}
  const L=stmLedger(lines,book,span),main=phEl('section','phs-acc-main'),acts=phEl('div','phs-bar',null,[
    can.pay?_staBtn(_sta.form==='pay'?'':'key','pay',()=>_staOpen('pay')):null,can.adj?_staBtn('','adj',()=>_staOpen('adj')):null,_staBtn('','print',()=>_staPrint(L)),_staBtn('','excel',()=>_staExcel(L))]);
  main.appendChild(phEl('div','phs-ph',null,[phEl('h2','',_staWeekSay(L)),acts]));
  if(can[_sta.form])main.appendChild(_staForm(weeks.find(w=>w.now).bal));
  main.appendChild(phEl('div','phs-nums phs-acc-sum',null,[_staTile(_staD('opening'),L.opening),_staTile(_staD('earned'),L.earned),_staTile(_staD('paid'),L.paid),_staTile(_staD('corr'),L.corr),_staTile(_staBal(L.closing),Math.abs(L.closing),'on')]));
  _staNone(main,L.none);
  const line=(cls,day,what,cols,bal)=>({cls,cells:[_phsDate(day),what,...cols,stmRs(bal)]}),rows=[line('sum',L.from,[phEl('b','',_staD('opening'))],['','',''],L.opening)];
  L.rows.forEach(x=>rows.push(line('',x.day,_staWhat(x),x.paisa===null?[[_staNo(stmCode(x.po.code),_staD('no_rate'))],'','']:_staCols(x).map(p=>p===null?'':stmRs(p)),x.bal)));
  rows.push(line('sum',L.to,[phEl('b','',_staBal(L.closing))],[L.earned,L.paid,L.corr].map(stmRs),L.closing));
  main.appendChild(_staTable('phs-acc-ledger',[[_staD('date')],[_staD('what')],[_staD('earned'),'n'],[_staD('paid'),'n'],[_staD('corr'),'n'],[_staD('balance'),'n']],rows));
  if(!L.rows.length)main.appendChild(_phsNote('',_staD('nothing')));
  if(L.late.length)main.appendChild(phEl('section','phs-panel',null,[phEl('h2','',_staD('late')),phEl('ul','',null,L.late.map(x=>phEl('li','phs-log',null,[phEl('span','',null,[phEl('b','',_staLateSay(x)),_staLot(x.po,x.lot)]),phEl('b','',(x.paisa>0?'+ ':'')+stmRs(x.paisa))]))),phEl('p','phs-mute',_staD('late_note',{was:stmRs(L.known)}))]));
  if(book.before.length)main.appendChild(phEl('section','phs-panel',null,[phEl('h2','',_staD('before',{day:_phsDate(book.start)})),phEl('ul','',null,book.before.map(x=>phEl('li','phs-log','',[phEl('span','phs-mute',_staD('before_row',{day:_phsDate(x.day),rs:stmRs(x.paisa),what:_staKind({k:x.t,x})}))])))]));
  const gone=book.pays.concat(book.adjs).filter(x=>x.back&&x.day>=L.from&&x.day<=L.to);
  if(gone.length)main.appendChild(phEl('section','phs-panel',null,[phEl('h2','',_staD('taken_back')),phEl('ul','',null,gone.map(x=>phEl('li','phs-log','',[phEl('span','phs-mute',_staD('back_row',{day:_phsDate(x.day),rs:stmRs(x.paisa),who:x.back.byName||x.back.by,why:x.back.why}))])))]));
  box.appendChild(phEl('div','phs-acc',null,[main,list]));
}
// The amount of a line in its own column: earned, paid, corrections
const _staCols=x=>[x.k==='work'?x.paisa:null,x.k==='pay'?-x.paisa:null,x.k==='adj'?x.paisa:null];
const _staLateSay=x=>x.k==='work'?_staD(x.n?'late_work':'late_rate',{po:x.po.id,n:x.n,day:_phsDate(x.week)}):_staD('late_row',{what:_staKind(x),day:_phsDate(x.x.day)});
const _staKind=x=>_staD(x.k==='pay'?'pay_'+x.x.how:x.x.open?'opening':'corr_row');
/* The middle cell of a line: the work of a PO, or a payment or correction with the way to take it back. */
function _staWhat(x){
  if(x.k==='work')return[_staPo(x),phEl('span','phs-mute',x.v?_staD('pieces_at',{n:x.n,rate:stmRs(stmSum(x.v.ops,x.lot))}):_staD('n_pieces',{n:x.n})),x.bad?phEl('span','phs-mute',_staD('bad_in',{n:x.bad})):null];
  const r=x.x,out=[phEl('b','',_staKind(x)),phEl('span','phs-mute',[r.note,String(_staD('by',{who:r.byName||r.by}))].filter(Boolean).join(' · '))];
  return(r.t==='pay'?stbPays():stbOwns())?out.concat(_staUndo(r)):out;
}
function _staUndo(r){
  if(_sta.undo!==r.id)return[_staUndoBtn(r)];
  const i=phEl('input','phs-in'),go=()=>_staSave(()=>stbBack(r,i.value),()=>{_sta.undo='';});
  i.id='phs-undo';i.maxLength=300;i.disabled=_sta.busy;i.placeholder=phI18nAttr(_phsD('undo_ph'));i.setAttribute('aria-label',i.placeholder);i.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();go();}};
  return[phEl('span','phs-bar',null,[i,_phsBtn('bad','take_back',go),_phsBtn('quiet','cancel',()=>{_sta.undo='';_phsPaint();})])];
}
const _staUndoBtn=r=>_phsBtn('quiet','take_back',()=>{_sta.undo=r.id;_phsPaint();document.getElementById('phs-undo').focus();});

/* ── a payment, a correction, the opening balance ── */
function _staOpen(kind){
  _sta.form=_sta.form===kind?'':kind;_sta.msg=null;
  if(_sta.form&&!_staTyped(kind))_staKeep(kind,{day:'',rs:'',how:'cash',sign:'plus',note:''});
  _sta.ids[kind]=_sta.ids[kind]||(_staTyped(kind)||{}).tried||stbId(kind);              // there before the first try, so pressed twice is saved once; of this page alone, but one whose answer was lost is kept
  staRead();_phsPaint();const f=document.getElementById('phs-a-rs');if(f)f.focus();
}
function _staForm(bal){
  const kind=_sta.form,t=_staTyped(kind),today=porDay(Date.now()),pay=kind==='pay',open=!pay&&t.sign==='open',put=(k,v)=>{t[k]=v;_staKeep(kind,t);},after=phEl('p','phs-mute'),row=()=>{
    const p=stmPaisa(t.rs);
    return Object.assign({id:_sta.ids[kind],t:kind,day:t.day||today,paisa:p===null?null:t.sign==='minus'||open&&t.ahead?-p:p,note:String(t.note||'').trim()},pay?{how:t.how}:open?{open:true}:{});
  },left=()=>{const r=row(),b=bal+(pay?-1:1)*(r.paisa||0);phI18nSet(after,r.paisa&&!open?b<0?_staD('ahead_by',{rs:stmRs(-b)}):_staD('after',{rs:stmRs(b)}):'');};
  const say=k=>_staD(pay?k:k==='open'?'open':k),shut=()=>{_staKeep(kind,null);delete _sta.ids[kind];_sta.form='';},go=async()=>{
    const r=await _staSave(()=>stbEntry(row()),shut);
    if(r.code==='unsure')put('tried',_sta.ids[kind]);
    if(r.code==='was'){_sta.ids[kind]=stbId(kind);put('tried','');}                     // told what is saved: the next press is one more entry
  };
  const money=_staMoney(_staIn('rs',_staD('amount'),t.rs,v=>{put('rs',v);left();},{maxLength:14})),day=_staIn('day',_staD('day'),t.day||today,v=>put('day',v),{type:'date',max:today}),note=_staIn('note',_staD(pay||open?'note':'reason'),t.note,v=>put('note',v),{maxLength:300});
  note.lastChild.onkeydown=money.lastChild.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();go();}};left();
  const ahead=open?phEl('label','phs-tick',null,[Object.assign(phEl('input',''),{type:'checkbox',id:'phs-a-ahead',checked:!!t.ahead,onchange:ev=>put('ahead',ev.target.checked)}),phEl('span','',_staD('open_ahead'))]):null;
  return phEl('section','phs-panel phs-acc-form',null,[phEl('h2','',_staD(kind)),_staPick(pay?['cash','bank']:['plus','minus','open'],pay?t.how:t.sign,say,k=>put(pay?'how':'sign',k)),open?phEl('p','phs-mute',_staD('open_note')):null,
    phEl('div','phs-fields',null,[day,money,note]),ahead,after,phEl('div','phs-bar',null,[_staBtn('key',_sta.busy?'saving':'save',go),_phsBtn('quiet','cancel',()=>{shut();_sta.msg=null;_phsPaint();})])]);
}

/* ── paper and Excel ── */
// The ledger as plain English text, for both: [date, what, earned, paid, corrections, balance], the amounts in paisa or null.
function _staSheet(L){
  const day=d=>_phsDate(d)+' '+d.slice(0,4);
  return{range:day(L.from)+' to '+day(L.to),rows:[[day(L.from),'Opening balance',null,null,null,L.opening],...L.rows.map(x=>{
    const r=x.x||{},what=x.k==='work'?[x.po.id,x.lot==='labels'&&'labels',x.po.name,x.n+' pcs'+(x.v?' at '+stmRs(stmSum(x.v.ops,x.lot)):', no rate yet')+(x.bad?', '+x.bad+' damaged':'')]:[String(_staKind(x)),r.note];
    return[day(x.day),what.filter(Boolean).join(', '),..._staCols(x),x.bal];
  })],late:L.late.map(x=>[String(_staLateSay(x)),x.paisa])};
}
function _staPrint(L){
  const s=_staSheet(L);
  window.printDocument({type:'stitch-statement',filename:`stitching-${L.from}-to-${L.to}.pdf`,data:{range:s.range,rows:s.rows,late:s.late,known:L.known,opening:L.opening,earned:L.earned,paid:L.paid,corr:L.corr,closing:L.closing,closingSay:String(_staBal(L.closing)),none:L.none,printedOn:porDay(Date.now()),printedBy:_phActor().name}});
}
function _staExcel(L){
  const s=_staSheet(L),rs=p=>p===null?'':p/100;
  return _fabXlsx([['Stitching account',s.range],[],['Date','What','Earned (Rs)','Paid (Rs)','Corrections (Rs)','Balance (Rs)'],...s.rows.map(r=>[r[0],r[1],...r.slice(2).map(rs)]),['','Total',rs(L.earned),rs(L.paid),rs(L.corr),rs(L.closing)],[],['',String(_staBal(L.closing)),'','','',rs(Math.abs(L.closing))],...L.none.n?[['',L.none.n+' pieces have no rate yet: '+L.none.codes.join(', ')]]:[]],'Stitching',`stitching-${L.from}-to-${L.to}`);
}

/* ── what each PO cost ── */
function _staPos(box,book,lines){
  const q=_phs.q,rows=stmByPo(lines,_phsSpanOf('acc_po')).filter(r=>_stcFits(r.po,q)).map(r=>Object.assign(r,{s:stcState(r.po,r.lot,allPasses)})).filter(r=>_sta.pos==='all'||(_sta.pos==='done')===!!r.s.last);
  box.appendChild(_staPick(['all','open','done'],_sta.pos,k=>_staD(k==='all'?'all_pos':'pos_'+k),k=>{_sta.pos=k;}));
  if(!rows.length){box.appendChild(_phsNote('',q?phI18nD('cutting.no_match'):_staD('none_po')));return;}
  const sum=(l,f)=>l.reduce((a,r)=>a+f(r),0),none=rows.filter(r=>!r.v);
  _staNone(box,{n:sum(none,r=>r.n),codes:[...new Set(none.map(r=>stmCode(r.po.code)))]});
  const keys=stmKeys(rows.map(r=>r.ops)).concat(rows.some(r=>r.ops.labels)?['labels']:[]).filter(k=>rows.some(r=>r.ops[k])),rated=rows.filter(r=>r.v),total=sum(rated,r=>r.paisa);
  box.appendChild(_staTable('phs-acc-pos',[['PO'],[_staD('pieces'),'n'],[_staD('damaged'),'n'],...keys.map(k=>[_staOp(k),'n']),[_staD('cost'),'n'],[_staD('per_piece'),'n'],[_staD('state')]],[{cls:'sum',cells:[[phEl('b','',_staD('total'))],String(sum(rows,r=>r.n)),String(sum(rows,r=>r.bad)),...keys.map(k=>stmRs(sum(rows,r=>r.ops[k]||0))),stmRs(total),'','']},
    ...rows.slice(0,_sta.rows).map(r=>({cells:[[_staPo(r)],String(r.n),r.bad?String(r.bad):'',...keys.map(k=>r.ops[k]?stmRs(r.ops[k]):''),r.v?stmRs(r.paisa):[_staNo(stmCode(r.po.code),_staD('no_rate'))],r.v?stmRs(r.per):'',_staD(r.s.last?'finished':'going',{day:_phsDate(r.s.last)})]}))]));
  if(rows.length>_sta.rows)box.appendChild(_phsNote('',_phsD('first_n',{n:_sta.rows,all:rows.length})));
}

/* ── the rates ── */
/* From anywhere: the rates of this article. Without a group: the list, with the article in the search. */
function staRates(code){
  const g=stbBook()&&stmGroupOf(stbBook(),code);
  Object.assign(_sta,{tab:'rates',group:g?g.id:null,rates:'all',msg:null,find:''});_phs.tab='accounts';_phs.q=g?'':code;phsRender(_phs.host,_phs.only);
}
/* From the Product Library. */
async function staGo(code){_phs.open=null;window.showPage(PH_PAGE_ID);phGoTab('stitching');await stbLoad();staRates(code);}
const _staMark=state=>_phsTag({none:'bad',wait:'warn',locked:'ok'}[state],_staD('f_'+state));
function _staArts(book,lines){
  const A=plibArticles(),o=new Map();
  if(A.state==='loading'&&!_sta.arts){_sta.arts=true;plibArticlesLoad().then(_phsPaint);}
  (A.list||[]).forEach(a=>{const c=stmCode(a.code);if(c&&(a.active!==false||book.of[c]))o.set(c,Object.assign({},a,{code:c}));});
  Object.keys(book.of).concat(lines.filter(l=>!l.off).map(l=>stmCode(l.po.code))).forEach(c=>{if(c&&!o.has(c))o.set(c,_staArt(c));});
  return{list:[...o.values()],state:A.state};
}
const _staRateSay=p=>p==null?'?':p?stmRs(p):_staD('not_used');
function _staRates(box,book,lines){
  const A=_staArts(book,lines);
  if(_sta.group){if(book.groups.some(g=>g.id===_sta.group)||_staTyped(_sta.group))return _staGroup(box,book,A.list);_sta.group=null;}
  if(A.state==='loading')box.appendChild(_phsNote('',_staD('arts_loading')));else if(A.state==='failed')box.appendChild(_phsNote('bad',_staD('arts_failed')));
  const q=_phs.q.toLowerCase().split(/\s+/).filter(Boolean),fits=a=>{const t=[a.code,a.name,a.colour,a.group,a.kind].join(' ').toLowerCase();return q.every(w=>t.includes(w));},by=new Map(A.list.map(a=>[a.code,a])),states=A.list.map(a=>stmStateOf(book,a.code)),n=k=>states.filter(s=>s===k).length;
  const pick=_staPick(['all','none','wait','locked'],_sta.rates,k=>_staD('f_'+k),k=>{_sta.rates=k;});[...pick.children].forEach((b,i)=>b.appendChild(phEl('b','phs-count',String(i?n(['none','wait','locked'][i-1]):states.length))));box.appendChild(pick);
  const on=s=>_sta.rates==='all'||_sta.rates===s,groups=book.groups.filter(g=>g.codes.length&&(on(g.state)||g.codes.some(c=>on(stmStateOf(book,c))))&&(!q.length||q.every(w=>g.name.toLowerCase().includes(w))||g.codes.some(c=>fits(by.get(c)))));
  const rank={wait:0,none:1,locked:2};groups.sort((a,b)=>rank[a.state]-rank[b.state]||a.name.localeCompare(b.name));
  const free=on('none')?stmSuggest(A.list.filter(fits),book):[],left=free.reduce((a,s)=>a+s.codes.length,0),extra=groups.some(g=>stmKeys([g.ops]).length>STM_OPS.length);
  const all=stcTyped(_STA,''),fresh=Object.keys(all).filter(k=>/^g-/.test(k)&&!book.groups.some(g=>g.id===k));
  if(fresh.length)box.appendChild(phEl('section','phs-group',null,[phEl('h2','',_staD('unsaved')),phEl('ul','',null,fresh.map(k=>phEl('li','phs-row phs-acc-free',null,[
    phEl('span','phs-name',null,[phEl('b','',all[k].name||_staD('new_group')),phEl('span','phs-mute',_staN(Object.keys(all[k].add).length))]),phEl('span','phs-mute',Object.keys(all[k].add).join(', ')),
    phEl('span','phs-bar',null,[_staBtn('key','open_group',()=>_staInto(k)),_staBtn('quiet','undo_typed',()=>{_staKeep(k,null);_phsPaint();})])])))]));
  if(groups.length)box.appendChild(phEl('section','phs-group',null,[phEl('h2','',_staD('groups',{n:groups.length})),_staTable('phs-acc-groups',[[_staD('group')],...STM_OPS.map(k=>[_staOp(k),'n']),...extra?[['+','n']]:[],[_staD('sewing_total'),'n'],[_staOp('labels'),'n'],[_staD('state')],['']],groups.map(g=>({cells:[
    [_staGroupName(g)],...STM_OPS.map(k=>_staRateSay(g.ops[k])),...extra?[stmKeys([g.ops]).slice(STM_OPS.length).map(k=>phEl('span','phs-mute',k+' '+_staRateSay(g.ops[k])))]:[],stmRs(stmSum(g.ops,'sew')),_staRateSay(g.ops.labels),[_staMark(g.state)],[_staBtn(g.state==='locked'?'':'key','open_group',()=>_staInto(g.id))]]})))]));
  if(left)box.appendChild(phEl('section','phs-group',null,[phEl('h2','',_staD('ungrouped',{n:left})),phEl('p','phs-mute',_staD('ungrouped_note')),phEl('ul','',null,free.map(s=>phEl('li','phs-row phs-acc-free',null,[
    phEl('span','phs-name',null,[phEl('b','',s.name||_staD('no_kind')),phEl('span','phs-mute',_staN(s.codes.length))]),phEl('span','phs-mute',s.codes.slice(0,8).map(c=>c+' '+by.get(c).name).join(', ')+(s.codes.length>8?' ...':'')),phCanStitch()?_staBtn('','make_group',()=>_staNew(s.name,s.codes)):null])))]));
  if(!groups.length&&!left&&A.state!=='loading')box.appendChild(_phsNote('',_staD('no_match')));
}
const _staN=n=>_staD(n===1?'one_article':'articles_n',{n});
function _staGroupName(g){
  const b=phEl('button','phs-no',g.name);b.setAttribute('type','button');b.addEventListener('click',()=>_staInto(g.id));
  return phEl('span','phs-acc-po',null,[b,phEl('span','phs-mute',_staN(g.codes.length)),phEl('span','phs-mute',g.codes.slice(0,6).join(', ')+(g.codes.length>6?' ...':''))]);
}
function _staInto(id){Object.assign(_sta,{group:id,find:'',msg:null});_phsPaint();const m=_phsScroll();if(m)m.scrollTop=0;}
/* A group that is not saved yet: typed from the start. was: the group its articles are in now, for "Own rate". */
function _staNew(name,codes,was){
  const id=stbId('g');_staKeep(id,{rev:0,name:name||'',q:was?_staQ(was.ops):{},add:Object.fromEntries(codes.map(c=>[c,was?was.id:''])),drop:[],show:codes});_staInto(id);
}
const _staQ=ops=>Object.fromEntries(Object.keys(ops).map(k=>[k,ops[k]?stmNum(ops[k]):ops[k]===0?0:'']));
/* One group: its rates on the left, its articles on the right. */
function _staGroup(box,book,arts){
  const id=_sta.group,g=book.groups.find(x=>x.id===id)||{id,name:'',rev:0,ops:{},codes:[],locked:[],last:null,draft:null,state:'none'},can=phCanStitch(),t=Object.assign({rev:g.rev,name:g.name,q:_staQ(g.ops),add:{},drop:[]},_staTyped(id));
  const put=x=>{Object.assign(t,x);_staKeep(id,t);},set=(k,v)=>put({q:Object.assign({},t.q,{[k]:v})}),rates=phEl('section','phs-panel phs-acc-rates'),total=phEl('b',''),labels=phEl('b','');
  const sums=()=>{const o=stmReadOps(t.q).ops;total.textContent=stmRs(stmSum(o,'sew'));labels.textContent=stmRs(stmSum(o,'labels'));};
  const back=()=>{Object.assign(_sta,{group:null,msg:null});_phsPaint();},ticked=c=>c in t.add||g.codes.includes(c)&&!t.drop.includes(c),codes=[...new Set(g.codes.concat(t.show||[],Object.keys(t.add)))],now=codes.filter(ticked);
  const save=lock=>_staSave(async()=>{
    const r=stmReadOps(t.q);if(r.bad.length)return{ok:false,key:'sta.no_rate_num',p:{op:_staOp(r.bad[0])}};
    if(lock&&r.empty.length)return{ok:false,key:'sta.no_rate_row',p:{op:_staOp(r.empty[0])}};
    if(!now.length)return{ok:false,key:'sta.no_codes'};
    if(_staTyped(id)){
      const s=await stbSaveGroup({id,rev:t.rev,name:t.name,ops:r.ops,add:t.add,drop:t.drop});
      if(s.code==='stale'){const b=stbBook(),n=b.groups.find(x=>x.id===id);put({rev:n?n.rev:0,add:Object.fromEntries(Object.keys(t.add).map(c=>[c,b.of[c]||'']))});}   // told now: the next press is meant
      if(!s.ok)return s;
      _staKeep(id,null);
    }
    return lock?stbLock(stbBook().groups.find(x=>x.id===id)):{ok:true};
  });
  box.appendChild(phEl('div','phs-bar',null,[_phsBtn('','back',back),_staMark(g.state),phEl('span','phs-mute',_staD(g.state==='wait'&&g.last?'wait_note_old':g.state+'_note'))]));
  /* the rates */
  const keys=stmKeys([t.q]).concat('labels'),name=_staIn('name',_staD('name'),t.name,v=>put({name:v}),{maxLength:80});name.lastChild.disabled=!can||_sta.busy;rates.appendChild(name);
  rates.appendChild(phEl('h2','',_staD('rates_head')));
  keys.forEach(k=>{
    const off=t.q[k]===0,label=k==='labels'?_staD('labels_after'):_staOp(k),i=phEl('input','phs-in n'),saved=g.ops[k],was=g.last?g.last.ops[k]:undefined,typed=stmReadOps({[k]:t.q[k]}).ops[k];
    Object.assign(i,{id:'phs-a-op-'+k,type:'text',autocomplete:'off',maxLength:10,value:off||t.q[k]===undefined?'':t.q[k]});i.setAttribute('inputmode','decimal');i.disabled=!can||off||_sta.busy;i.setAttribute('aria-label',phI18nAttr(_staD('rate_box',{op:label})));
    i.oninput=()=>{set(k,i.value);i.classList.toggle('wrong',!!stmReadOps({x:i.value}).bad.length);sums();};
    i.onkeydown=ev=>{if(ev.key!=='Enter')return;ev.preventDefault();const all=[...rates.querySelectorAll('.phs-in.n')].filter(x=>!x.disabled),n=all[all.indexOf(i)+1];if(n){n.focus();n.select();}else save(false);};
    rates.appendChild(phEl('div','phs-acc-op'+(k==='labels'?' apart':''),null,[phEl('span','',label),i,can?_phsToggle(off,_staD('not_used'),()=>{set(k,off?'':0);_phsPaint();}):off?phEl('span','phs-mute',_staD('not_used')):null,
      saved!==undefined&&typed!==saved?phEl('span','phs-mute',_staD('saved_was',{rs:_staRateSay(saved)})):g.draft&&was!==undefined&&was!==saved?phEl('span','phs-mute',_staD('was_locked',{rs:_staRateSay(was)})):null]));
  });
  sums();rates.appendChild(phEl('div','phs-acc-op total',null,[phEl('span','',_staD('sewing_total')),total]));rates.appendChild(phEl('div','phs-acc-op total',null,[phEl('span','',_staD('labels_after')),labels]));
  if(can){
    const op=_staIn('opname',_staD('add_op'),_sta.op,v=>{_sta.op=v;},{maxLength:30,placeholder:phI18nAttr(_staD('op_name'))}),from=_staIn('copy',_staD('copy'),_sta.from,v=>{_sta.from=v;},{maxLength:80,placeholder:phI18nAttr(_staD('copy_ph'))}),list=document.createElement('datalist');
    list.id='phs-a-copies';book.groups.filter(x=>x.id!==id&&Object.keys(x.ops).length).forEach(x=>{[x.name].concat(x.codes.map(c=>c+' '+_staArt(c).name)).forEach(v=>{const o=document.createElement('option');o.value=v;list.appendChild(o);});});from.lastChild.setAttribute('list',list.id);
    const addOp=()=>{const v=String(_sta.op||'').trim(),no=stmOpWhy(v,keys);if(no)_sta.msg={kind:'bad',text:phI18nD(no)};else{_sta.op='';_sta.msg=null;set(v,'');}_phsPaint();},copy=()=>{const x=_staFrom(book,_sta.from,id);_sta.msg=x?{kind:'ok',text:_staD('copied',{name:x.name})}:{kind:'bad',text:_staD('copy_none',{q:_sta.from||'?'})};if(x){put({q:_staQ(x.ops)});_sta.from='';}_phsPaint();};
    rates.appendChild(phEl('div','phs-acc-more',null,[from,list,_staBtn('','copy_do',copy),op,_staBtn('','add',addOp)]));
    const typed=!!_staTyped(id);
    rates.appendChild(phEl('div','phs-bar',null,[_staBtn(typed?'key':'',_sta.busy?'saving':'save',()=>save(false)),stbOwns()?_staBtn(typed?'':'key',typed?'save_lock':'lock',()=>save(true)):null,typed?_staBtn('quiet','undo_typed',()=>{_staKeep(id,null);_sta.msg=null;if(!g.rev)_sta.group=null;_phsPaint();}):null]));
    if(stbOwns()&&!typed&&g.state!=='wait')rates.lastChild.lastChild.disabled=true;
  }
  if(g.locked.length)rates.appendChild(phEl('section','',null,[phEl('h3','',_staD('history')),phEl('ul','',null,g.locked.slice().reverse().map(v=>phEl('li','phs-log',null,[phEl('span','',null,[phEl('b','',Object.keys(v.ops).filter(k=>v.ops[k]).map(k=>_staOp(k)+' '+stmNum(v.ops[k])).join(', ')),phEl('span','phs-mute',_staD('version',{day:_phsDay(v.at,true),who:v.byName||v.by,n:v.codes.length}))])])))]));
  /* the articles */
  const by=new Map(arts.map(a=>[a.code,a])),q=_sta.find.toLowerCase().split(/\s+/).filter(Boolean),hits=q.length?arts.filter(a=>!codes.includes(a.code)&&q.every(w=>[a.code,a.name,a.colour].join(' ').toLowerCase().includes(w))).slice(0,30):[];
  const tick=c=>{
    const a=by.get(c)||_staArt(c),on=ticked(c),i=phEl('input',''),other=stmGroupOf(book,c);i.type='checkbox';i.id='phs-a-c-'+c;i.checked=on;i.disabled=!can||_sta.busy;
    i.onchange=()=>{const add=Object.assign({},t.add);if(g.codes.includes(c))put({drop:on?t.drop.concat(c):t.drop.filter(x=>x!==c)});else{if(on)delete add[c];else add[c]=book.of[c]||'';put({add,show:[...new Set((t.show||[]).concat(c))]});}_phsPaint();};
    return phEl('li','phs-acc-art',null,[phEl('label','phs-tick',null,[i,phEl('span','phs-pic',null,[_phsImg((a.images||[])[0],160)]),phEl('span','phs-name',null,[phEl('b','',c),phEl('span','phs-mute',[a.name,a.colour].filter(Boolean).join(' · ')),other&&other.id!==id?_phsTag('warn',_staD('in_group',{group:other.name})):other&&g.last&&!g.last.codes.includes(c)?_staMark('wait'):null])]),
      can&&g.codes.includes(c)&&g.codes.length>1&&!_staTyped(id)?_staBtn('quiet','own_rate',()=>_staNew((a.name?a.name+' ':'')+c,[c],g)):null]);
  };
  const right=phEl('section','phs-panel phs-acc-arts',null,[phEl('h2','',_staD('articles',{n:now.length}))]);
  if(can){right.appendChild(_staIn('find',_staD('find'),_sta.find,v=>{_sta.find=v;_phsPaint();}));if(q.length&&!hits.length)right.appendChild(phEl('p','phs-mute',_staD('no_match')));}
  right.appendChild(phEl('ul','',null,hits.map(a=>tick(a.code)).concat(codes.map(tick))));
  box.appendChild(phEl('div','phs-acc-group',null,[rates,right]));
}
/* The group somebody means with a code, "GP001 Black Hoodie" or the name of a group. */
function _staFrom(book,text,not){
  const q=String(text||'').trim(),g=q&&(book.groups.find(x=>x.name.toLowerCase()===q.toLowerCase())||stmGroupOf(book,q.split(/\s+/)[0]));
  return g&&g.id!==not&&Object.keys(g.ops).length?g:null;
}

/* ── the Product Library: the rates of one product, as HTML for its page, for the same people ── */
function staLibHTML(code){
  if(!stbSees()||!code)return'';
  const book=stbBook(),box=(text,more)=>`<div class="plib-note"><b>${_staD('lib_head')}:</b> ${text} ${more||''}</div>`;
  if(!book){if(!stbFailed())stbLoad().then(_plibPaint);return box(_staD(stbFailed()?'not_read':'loading'));}
  const g=stmGroupOf(book,code),ops=g?g.ops:{};
  return box(Object.keys(ops).length?_plibEsc(stmKeys([ops]).concat('labels').map(k=>_staOp(k)+' '+_staRateSay(ops[k])).join(', ')+'. '+_staD('f_'+stmStateOf(book,code))+'.'):_staD('no_rate')+'.',`<button type="button" data-code="${_plibEsc(code)}" onclick="staGo(this.dataset.code)">${_staD('lib_change')}</button>`);
}
