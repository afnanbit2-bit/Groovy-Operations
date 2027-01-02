/* QC flow v1: the SHARED BASE of the new QC screens (Jan 2027). Names qcs / _qcs / QCS_, CSS .qcs- (css/qc-v1.css, all under a .qcs root). Classic script,
   loaded after js/qc-v1-pin.js. Screens live in js/qc-v1-checker.js, -manager.js, -packing.js, -po.js. Everything here is dead while the switch is off:
   js/qc-dept.js asks qcsOn() first (typeof-guarded), and off means today's department, with no extra read and no DOM.
   Urdu on these screens is copied from the approved design and has NOT been checked by a reader of Urdu yet.

   ── THE CONTRACT A SCREEN FILE USES ───────────────────────────────────────────────────────────────────────────────────────────────
   qcsOn()                         true = the new screens replace the department for this login (switch on + a role below).
   qcsRole(u?)                     'checker' | 'packer' (the Packing Team) | 'manager' | 'opsmgr' | 'owner' | 'viewer' (the test login: sees all, saves nothing) | null
   qcsRegister({id, render(host,arg), draft?, hosts?})
        id      one of QCS_SCREENS (title, Urdu, roles, parent and menu live there, not in the screen file). A screen nobody registered reads "not ready yet".
        render  fills `host` (an empty div that is NOT in the page yet: no getElementById on your own nodes; async code checks host.isConnected).
                Called again on every live update, so draw from qcsData()/qcsPo() and keep what people type in qcsDraft().
        draft   true = every typed value of this screen lives in a qcsDraft, so a live repaint waits only while a field has the focus.
                Without it a repaint also waits while any field holds a value that is not its default.
        hosts   'packing' | 'bstock' | 'qc-disposition' when the screen shows a classic screen through qcsClassic(host, page).
   qcsGo(id, arg?)                 open a screen. arg is a string ('PO-1042', 'PO-1042/B-05'); it is in the address, so a reload comes back to it.
   qcsBack()                       the previous screen, else the parent, else home.      qcsHere(id) true when that screen is open.
   qcsRepaint(force?)              draw the open screen again (force: even when something is typed). qcsRetry() reads everything again.
   qcsDraft(key, init)             an object kept in memory for this login (survives repaints and menu taps). qcsDraftClear(key) after the save.
   qcsData()                       {state:'loading'|'error'|'ok', error, rows, get(id)}; state is ok only when POs, counts and lots were all read.
        row {id, code, name, cut, recv, left, group ('ready'|'receiving'|'toReceive'|'out'|'short'|'closed'), closed, readable, chip, phase, po, recon, lots, rc, due}
   qcsPo(id)                       {state, error, po, recon, lots (all), live (not void), rc (phQcReconcile), gate, due, tickets:{state, error, rows:[{id,size,exp,recv,gap,status}]}}
   qcsEntries(id)                  {state, error, rows}: the entry log (sort, rework, asks) of ONE PO, oldest first. Ask for one PO per screen only.
   qcsDataGate(host, d)            draws loading / error + Retry for a d that is not ok and answers false; true = go on. NEVER show an unread figure as 0.
   qcsUnread(d) qcsUnreadAlert(rows)   the POs of qcsData() that could not be read, and the sentence that lists them.
   qcsClosed(rc, recon)   how a PO was closed: {word, by, off}.
   qcsNameNote(po, what)  '' or the sentence that an older PO keeps the login, not the person.
   qcsDueText(due)                 'Due Thu 7 Jan.' | 'Late: was due Thu 7 Jan.' | 'No due date until the first lot arrives.'
   qcsSave({btn, key, label, run(pin), check, lock?, saved(res)?, done(res)?, fail(res)?, toast?})   THE ONLY WAY A SCREEN SAVES. -> Promise<res>
        run    calls the writer and returns its {ok:true,...} | {ok:false, error, code}; pass `pin` on as opts.pin (undefined for a manager's own login).
        label  what the PIN box says it is for, e.g. 'To save bundle 5 of PO-1042'.   toast  text | (res)=>text, default 'Saved.'
        One save at a time in the whole app; refused offline and for the test login; the PIN is asked at EVERY save (rule: never reused).
        check  {kind, ...what to look for}: how to ask the server whether this save is there. Kinds are made with qcsCheck(kind, fn). Left out only when saving twice is harmless.
        Three ends. Saved: toast, saved(res) at once (empty the boxes here), data re-read, done(res), a forced repaint. Refused: the sentence stands beside the button, what was typed stays.
        NOT KNOWN (answer lost, or no answer within QCS_LIMIT_MS): the server is asked; while that gives no answer the save is locked (lock, default key) with a "Check again" button.
        An answer {already:true} is checked the same way. res.checked = the server was asked; res.gone = it was saved before and taken back.
   qcsCheck(kind, fn(data)->Promise)   fn answers {saved:true, res?} | {saved:false, text?} and THROWS when the server cannot be read. data = check + {since, local, u, name, emp}.
   qcsFresh(...path)               one document from the server, or null; throws on the device's own copy.   qcsOp(draft, contents) the id {now, rand} of a save, new when the contents change.
   qcsEar(call, {ok, already?, agreed?, after?})   runs a writer that only answers with a toast.   qcsMute(call)  runs one that answers a result, without its toast.
   qcsSaveRow(btn, key)            the row to put a Save button in: the button, "Saving as Haris. Not you?" when a PIN is needed, and the place for the refusal.
   qcsWho()                        {employeeId, name} working now on this login, or null.  qcsPeople() who may save on this login.
   qcsCanSave()                    false for the test login (draw the button disabled or leave it: qcsSave refuses anyway).
   qcsDialog({title, ur, text, body, actions, onClose})  -> {el, close()}: one modal (Escape closes, focus stays inside). A qcsSaveRow may sit inside it.
   Builders (text only, never HTML): qcsEl(tag, cls, text|node|[..]) qcsUr(text) qcsHead(title, ur, lead) qcsCard({title, desc, body, foot}) qcsTable(cols, rows, {empty})
        qcsBtn(text, {ur, kind, big, sm, on, disabled, label}) qcsBadge(kind, text) qcsAlert(kind, title, text, icon) qcsAct(...nodes) qcsField(label, control, {ur, hint, req})
        qcsInput({value, placeholder, mode, label, max, sm, on}) qcsSelect({options:[{v,label}], value, label, on}) qcsSeg({options:[{v,label,kind}], value, label, on})
        qcsStepper({value, label, on}) qcsEmpty(title, text) qcsNotReady(title, text) qcsTiles([{label, n, kind, go, arg}]) qcsWorkRow({title, text, btn}) qcsTabs(opts) qcsBar(part, all) qcsIcon(name)
        qcsFaultPicker({value, on}) -> {el, value() (canonical or null), check() (shows the message, answers true/false), focus()}
   Colour words: kind is 'ok' | 'warn' | 'bad' | 'mute' (badge, alert), 'outline' | 'secondary' | 'ghost' | 'link' | 'destructive' (button), 'pass' | 'rw' | 'bst' (segment).
   Class names: every class of the approved design exists with the prefix (qcs-sortrow, qcs-two2, qcs-pc-row, qcs-kv ...).                               */

const QCS_MANAGERS=Object.freeze(['manager','opsmgr','owner']);
// menu: the order in the strip for the roles that have it. A screen with a parent is reached from that parent and highlights it.
const QCS_SCREENS=Object.freeze([
  {id:'ck-home',  title:'Work for you now',ur:'آپ کا کام ابھی',roles:['checker'],menu:1,need:'qc'},
  {id:'mg-home',  title:'Needs you',ur:'آپ کی ضرورت',roles:QCS_MANAGERS,menu:1,need:'qc'},
  {id:'pk-home',  title:'Packing work',ur:'پیکنگ',roles:['packer'],menu:1},
  {id:'station',  title:'Station sign-in',ur:'اسٹیشن سائن ان',roles:['checker','packer'],menu:2},
  {id:'ck-recv',  title:'Bundles in',ur:'بنڈل وصول اور گنتی',roles:['checker'],menu:3,need:'qc'},
  {id:'ck-bundle',title:'Count a bundle',ur:'بنڈل کی گنتی',roles:['checker'],parent:'ck-recv',need:'qc'},
  {id:'ck-sort',  title:'Sort',ur:'چھانٹی',roles:['checker'],menu:4,need:'qc'},
  {id:'ck-rework',title:'Rework',ur:'دوبارہ کام',roles:['checker'],menu:5,need:'qc'},
  {id:'mg-short', title:'Short counts to close',ur:'کم گنتی',roles:QCS_MANAGERS,parent:'mg-home',need:'qc'},
  {id:'mg-bundles',title:'Missing or short bundles',ur:'کم بنڈل',roles:QCS_MANAGERS,parent:'mg-home',need:'qc'},
  {id:'mg-pins',  title:'PINs',ur:'پن',roles:QCS_MANAGERS,parent:'mg-home'},
  {id:'mg-hyg',   title:'Hygiene check',ur:'صفائی کا معائنہ',roles:QCS_MANAGERS,parent:'mg-home'},
  {id:'mg-policy-hyg',title:'Hygiene checklist',ur:'صفائی کی فہرست',roles:['opsmgr','owner'],parent:'mg-home'},
  {id:'pk-stn',   title:'STN draft',ur:'اسٹاک ٹرانسفر نوٹ',roles:['packer'],parent:'pk-home'},
  {id:'pk-bstock',title:'B-stock cartons',ur:'بی اسٹاک کارٹن',roles:['packer'],parent:'pk-home'},
  {id:'older',    title:'Older POs',ur:'پرانے پی او',roles:['checker'].concat(QCS_MANAGERS),menu:8},
  {id:'po',       title:'PO in QC',ur:'کیو سی میں پی او',roles:['checker'].concat(QCS_MANAGERS),menu:9,need:'qc'}
].map(Object.freeze));
const QCS_HOME=Object.freeze({checker:'ck-home',packer:'pk-home',manager:'mg-home',opsmgr:'mg-home',owner:'mg-home',viewer:'ck-home'});
// the old tabs and page names (saved links, bells) -> the new screens, first one this role may open
const QCS_OLD_TABS=Object.freeze({live:[],barcode:['pk-stn'],bstock:['pk-bstock'],disposition:['ck-sort'],older:['older']});
const QCS_FAULT_LABELS=Object.freeze({count:'Piece count wrong',size_article:'Wrong size or article',shade:'Shade',stitching:'Stitching',fabric:'Holes, stain or fabric',
  shape:'Shape',measured_pieces:'Measurement',print:'Print or embroidery',other:'Other'});
const QCS_WHO_KEY='grvy_qcs_who';
const QCS_PARK_MS=1000;
const QCS_SLOW_MS=15000;
const QCS_BUSY_TEXT='Another save is still running. Wait a moment or press Cancel.';
const QCS_LIMIT_MS=30000,QCS_CHECK_MS=15000,QCS_GONE_MS=120000;   // a save; the question to the server; after this a try that never answered is given up
const QCS_UNSURE_KEY='grvy_qcs_unsure';

const _qcsDefs={};
let _qcs={login:'',id:'',arg:'',next:null,stack:[],drafts:{},errs:{},saving:false,pend:false,parkT:0,ptr:false,who:null,whoEls:[],dlg:null,seq:0,unsure:{},ending:false};
let _qcsPin=null;   // the open PIN box
// a reload starts on the login's landing page, which wipes the address: what it said is kept here for the first page shown
let _qcsBoot=(function(){try{const h=String(location.hash||'');return/^#qc\/./.test(h)?h:'';}catch(e){return'';}})();

/* ── who ─────────────────────────────────────────────────────────────── */
function _qcsUser(){return typeof session!=='undefined'&&session&&typeof session.u==='string'?session.u.trim().toLowerCase():'';}
function qcsPeople(u){
  const k=u===undefined?_qcsUser():u;
  if(typeof qcfEmployeeIds!=='function')return[];
  return qcfEmployeeIds().filter(function(id){return qcfMayActUnder(id,k);}).map(qcfPerson);
}
function qcsRole(u){
  const w=u===undefined?_qcsUser():u;
  const r=typeof qcfRoleOf==='function'?qcfRoleOf(w):null;
  if(r==='owner'||r==='viewer')return r;
  if(r==='ops_manager')return'opsmgr';
  if(r==='qc_manager')return'manager';
  if(r==='packing_station')return'packer';
  if(r==='qc_station')return'checker';
  if(r!=='qc_checker')return null;
  const p=qcsPeople(w);   // a personal login does the work of the person it belongs to, as the roster says
  return p.length&&p.every(function(x){return x.role!=='qc_checker'&&x.role!=='qc_manager';})?'packer':'checker';
}
function qcsOn(){
  const u=_qcsUser();
  return!!u&&typeof qcv1On==='function'&&qcv1On(u)===true&&qcsRole(u)!==null;
}
function qcsCanSave(){return qcsRole()!=='viewer'&&!(typeof qaCanLook==='function'&&qaCanLook()===true);}
function _qcsPinNeeded(){return typeof qcv1PinNeeded==='function'&&qcv1PinNeeded(_qcsUser())===true;}
function _qcsFresh(){   // another login on this page: nothing of the last one stays
  const u=_qcsUser();
  if(_qcs.login===u)return;
  _qcs.login=u;_qcs.id='';_qcs.arg='';_qcs.stack=[];_qcs.drafts={};_qcs.errs={};_qcs.who=null;_qcs.pend=false;_qcs.unsure={};Object.keys(_qcsLive).forEach(function(k){delete _qcsLive[k];});
}
function _qcsStore(){try{return typeof sessionStorage!=='undefined'?sessionStorage:null;}catch(e){return null;}}
function qcsWho(){
  _qcsFresh();
  const s=_qcsStore();let id=_qcs.who;
  if(s)try{const o=JSON.parse(s.getItem(QCS_WHO_KEY)||'null');id=o&&o.login===_qcsUser()?o.employeeId:null;}catch(e){id=null;}   // storage is emptied at sign-out, so it is the one that counts
  if(!id||typeof qcfMayActUnder!=='function'||!qcfMayActUnder(id,_qcsUser()))return null;
  const p=qcfPerson(id);
  return{employeeId:p.employeeId,name:p.name};
}
function _qcsSetWho(id){
  _qcsFresh();_qcs.who=id||null;
  const s=_qcsStore();
  if(s)try{if(id)s.setItem(QCS_WHO_KEY,JSON.stringify({login:_qcsUser(),employeeId:id}));else s.removeItem(QCS_WHO_KEY);}catch(e){}
  _qcs.whoEls=_qcs.whoEls.filter(function(x){return x.el.isConnected!==false;});
  _qcs.whoEls.forEach(function(x){x.paint();});
}

/* ── builders: text and nodes only ───────────────────────────────────── */
function _qcsPut(n,x){
  if(x===undefined||x===null||x===false)return;
  if(Array.isArray(x)){x.forEach(function(y){_qcsPut(n,y);});return;}
  n.appendChild(typeof x==='object'?x:document.createTextNode(String(x)));
}
function qcsEl(tag,cls,kids){
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  _qcsPut(n,kids);
  return n;
}
function _qcsClear(n){while(n.firstChild)n.removeChild(n.firstChild);}
function qcsUr(text){const n=qcsEl('span','qcs-ur',text);n.setAttribute('lang','ur');n.setAttribute('dir','rtl');return n;}
const _QCS_ICONS={info:['M12 16v-4','M12 8h.01','M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20'],lock:['M7 11V7a5 5 0 0 1 10 0v4','M5 11h14v10H5z'],x:['M18 6L6 18','M6 6l12 12'],check:['M20 6L9 17l-5-5'],
  warn:['M12 9v4','M12 17h.01','M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0'],plus:['M5 12h14','M12 5v14'],minus:['M5 12h14'],
  printer:['M6 9V2h12v7','M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2','M6 14h12v8H6z']};
function qcsIcon(name){
  const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg');
  s.setAttribute('class','qcs-ic');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');
  (_QCS_ICONS[name]||_QCS_ICONS.info).forEach(function(d){const p=document.createElementNS(ns,'path');p.setAttribute('d',d);s.appendChild(p);});
  return s;
}
function qcsHead(title,ur,lead){
  const h=qcsEl('h1','qcs-h1',[title,ur?' ':null,ur?qcsUr(ur):null]);
  return qcsEl('div','qcs-top',[h,lead?qcsEl('p','qcs-lead',lead):null]);
}
function qcsCard(o){
  const x=o||{},c=qcsEl('div','qcs-card');
  if(x.title||x.desc)c.appendChild(qcsEl('div','qcs-card-h',[x.title?qcsEl('div','qcs-card-t',x.title):null,x.desc?qcsEl('div','qcs-card-d',x.desc):null]));
  _qcsPut(c,x.body);
  if(x.foot)c.appendChild(qcsEl('div','qcs-card-f',x.foot));
  return c;
}
// cols [{k, label, num?, nolab?}], rows [{<k>: text|node, _bad?}]. On a phone each row is a card and each value carries its column name.
function qcsTable(cols,rows,o){
  if(!rows.length&&o&&o.empty)return qcsEl('p','qcs-ro',o.empty);
  const hr=qcsEl('tr','',cols.map(function(c){const h=qcsEl('th',c.num?'qcs-num':'',c.label||'');h.setAttribute('scope','col');return h;}));
  const tb=qcsEl('tbody','',rows.map(function(r){
    return qcsEl('tr',r._bad?'qcs-rowbad':'',cols.map(function(c){
      const d=qcsEl('td',(c.num?'qcs-num':'')+(c.nolab||!c.label?' qcs-nolab':''),r[c.k]);
      d.setAttribute('data-l',c.label||'');return d;
    }));
  }));
  return qcsEl('div','qcs-tw',qcsEl('table','qcs-t qcs-r',[qcsEl('thead','',hr),tb]));
}
function qcsBtn(text,o){
  const x=o||{},b=qcsEl('button','qcs-btn'+(x.kind?' qcs-'+x.kind:'')+(x.big?' qcs-big':'')+(x.sm?' qcs-sm':''),[x.icon?qcsIcon(x.icon):null,text,x.ur?' ':null,x.ur?qcsUr(x.ur):null]);
  b.type='button';
  if(x.disabled)b.disabled=true;
  if(x.label)b.setAttribute('aria-label',x.label);
  if(x.on)b.addEventListener('click',function(e){x.on(e,b);});
  return b;
}
function qcsBadge(kind,text){return qcsEl('span','qcs-badge qcs-'+(kind||'mute'),text);}
function qcsAlert(kind,title,text,icon){
  const a=qcsEl('div','qcs-alert'+(kind?' qcs-'+kind:''),[qcsIcon(icon||(kind==='ok'?'check':kind==='bad'||kind==='warn'?'warn':'info')),
    qcsEl('div','',[title?qcsEl('div','qcs-at',title):null,text?qcsEl('div','qcs-ad',text):null])]);
  if(kind==='bad')a.setAttribute('role','alert');
  return a;
}
function qcsAct(){return qcsEl('div','qcs-act',Array.prototype.slice.call(arguments));}
function qcsEmpty(title,text){return qcsEl('div','qcs-empty',[qcsEl('b','qcs-et',title),text?qcsEl('span','',text):null]);}
// a part whose writer does not exist yet: says so, offers nothing to press
function qcsNotReady(title,text){return qcsEl('div','qcs-empty',[qcsBadge('mute','Not ready yet'),qcsEl('b','qcs-et',title),qcsEl('span','',text||'This part is not built yet. Nothing can be saved here.')]);}
function qcsBar(part,all){
  const i=qcsEl('i'),b=qcsEl('div','qcs-bar',i);
  const p=all>0?Math.max(0,Math.min(100,Math.round(part*100/all))):0;
  i.style.width=p+'%';b.setAttribute('role','img');b.setAttribute('aria-label',part+' of '+all);
  return b;
}
function qcsField(label,control,o){
  const x=o||{},el=control&&control.el?control.el:control,f=qcsEl('div','qcs-field');
  const l=qcsEl('label','qcs-lbl',[label,x.req?' ':null,x.req?qcsEl('span','qcs-req',typeof x.req==='string'?x.req:'(required)'):null,x.ur?' ':null,x.ur?qcsUr(x.ur):null]);
  if(/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName||'')){if(!el.id)el.id='qcs-f'+(++_qcs.seq);l.setAttribute('for',el.id);}
  f.appendChild(l);f.appendChild(el);
  if(x.hint)f.appendChild(qcsEl('div','qcs-hint',x.hint));
  return f;
}
function qcsInput(o){
  const x=o||{},n=qcsEl(x.area?'textarea':'input',x.area?'qcs-textarea':'qcs-input'+(x.sm?' qcs-sm':''));
  if(!x.area)n.type='text';
  n.setAttribute('autocomplete','off');
  if(x.mode)n.setAttribute('inputmode',x.mode);
  if(x.placeholder)n.placeholder=x.placeholder;
  if(x.label)n.setAttribute('aria-label',x.label);
  if(x.max)n.maxLength=x.max;
  n.value=x.value===undefined||x.value===null?'':String(x.value);
  if(x.on)n.addEventListener('input',function(){x.on(n.value,n);});
  return n;
}
function qcsSelect(o){
  const n=qcsEl('select','qcs-select');
  o.options.forEach(function(p){const q=qcsEl('option','',p.label);q.value=p.v;if(String(p.v)===String(o.value===undefined||o.value===null?'':o.value))q.selected=true;n.appendChild(q);});
  n.value=o.value===undefined||o.value===null?'':String(o.value);
  if(o.label)n.setAttribute('aria-label',o.label);
  if(o.on)n.addEventListener('change',function(){o.on(n.value,n);});
  return n;
}
function qcsSeg(o){
  const g=qcsEl('div','qcs-seg3');let cur=o.value;
  g.setAttribute('role','group');if(o.label)g.setAttribute('aria-label',o.label);
  const bs=o.options.map(function(p){
    const b=qcsEl('button',p.kind?'qcs-'+p.kind:'',p.label);b.type='button';
    b.addEventListener('click',function(){if(cur===p.v)return;cur=p.v;paint();if(o.on)o.on(cur);});
    g.appendChild(b);return{b:b,v:p.v};
  });
  function paint(){bs.forEach(function(x){x.b.setAttribute('aria-pressed',x.v===cur?'true':'false');});}
  paint();
  return g;
}
// a count: typed, or -1 / +1. Empty until someone types. -> {el, input, value() whole number | null}
function qcsStepper(o){
  const inp=qcsInput({value:o.value,mode:'numeric',placeholder:'0',label:o.label||'counted pieces',max:5,on:function(){say();}});
  const val=function(){const s=String(inp.value).trim();return/^\d{1,5}$/.test(s)?Number(s):null;};
  function say(){if(o.on)o.on(inp.value,val());}
  const step=function(d){const v=val();inp.value=String(Math.max(0,(v===null?0:v)+d));say();};
  return{el:qcsEl('div','qcs-stepper',[qcsBtn('-1',{kind:'outline',label:'minus one',on:function(){step(-1);}}),inp,qcsBtn('+1',{kind:'outline',label:'plus one',on:function(){step(1);}})]),input:inp,value:val};
}
function qcsTiles(list){
  return qcsEl('div','qcs-tiles3',list.map(function(t){
    const n=t.n===undefined||t.n===null?'Not read':String(t.n),k=[qcsEl('small','',t.label),qcsEl('b',/^\d*$/.test(n)?'':'qcs-words',n)];
    if(!t.go)return qcsEl('div','qcs-tile',k);
    const b=qcsEl('button','qcs-tile qcs-btnlike'+(t.kind?' qcs-'+t.kind:''),k);b.type='button';
    b.addEventListener('click',function(){qcsGo(t.go,t.arg);});return b;
  }));
}
function qcsWorkRow(o){return qcsEl('div','qcs-wi',[qcsEl('div','qcs-w1',[qcsEl('b','',o.title),qcsEl('span','',o.text)]),o.btn]);}
function qcsTabs(o){
  const t=qcsEl('div','qcs-tabs');t.setAttribute('role','tablist');
  o.options.forEach(function(p){
    const b=qcsEl('button','qcs-tab',p.label);b.type='button';b.setAttribute('role','tab');b.setAttribute('aria-selected',p.v===o.value?'true':'false');
    b.addEventListener('click',function(){o.on(p.v);});t.appendChild(b);
  });
  return t;
}
// The fault of a piece. "Other" asks what it was; the rule and its sentence are qcfFaultNormalize's.
function qcsFaultPicker(o){
  const x=o||{},v0=x.value,isObj=v0!==null&&typeof v0==='object';
  let type=isObj?v0.type:(v0||''),text=isObj&&typeof v0.text==='string'?v0.text:'';
  const raw=function(){return type==='other'?{type:'other',text:text}:type;};
  const norm=function(){return qcfFaultNormalize(raw());};
  const plain=function(n){return n.ok?'':!type?'Choose the fault type.':type!=='other'?n.message:text.trim().length>QCF_FAULT_TEXT_MAX?n.message:'Write what the fault was before you save ('+QCF_FAULT_TEXT_MIN+' to '+QCF_FAULT_TEXT_MAX+' characters).';};
  const err=qcsEl('div','qcs-err');err.setAttribute('role','alert');err.hidden=true;
  const inp=qcsInput({value:text,placeholder:'What was it?',max:80,on:function(s){text=s;if(!err.hidden||s.trim().length>QCF_FAULT_TEXT_MAX)show();tell();}});
  const box=qcsEl('div','qcs-ofault',qcsField('What was it?',inp,{ur:'کیا خرابی تھی'}));
  const sel=qcsSelect({value:type,options:[{v:'',label:'Choose a fault'}].concat(QCF_FAULT_TYPES.map(function(t){return{v:t,label:QCS_FAULT_LABELS[t]||t};})),
    on:function(t){type=t;box.hidden=t!=='other';err.hidden=true;tell();if(t==='other'&&inp.focus)inp.focus();}});
  box.hidden=type!=='other';
  function tell(){if(x.on)x.on(raw(),norm().ok);}   // the raw value (also while it is not complete): keep it in the draft
  function show(){const m=plain(norm());err.textContent=m;err.hidden=!m;return!m;}
  const f=qcsField('Fault type',sel);f.appendChild(box);f.appendChild(err);
  return{el:f,value:function(){const n=norm();return n.ok?n.value:null;},check:show,focus:function(){(type==='other'?inp:sel).focus();}};
}

/* ── drafts ──────────────────────────────────────────────────────────── */
function qcsDraft(key,init){
  _qcsFresh();
  if(!Object.prototype.hasOwnProperty.call(_qcs.drafts,key))_qcs.drafts[key]=Object.assign({},typeof init==='function'?init():init);
  return _qcs.drafts[key];
}
function qcsDraftClear(key){delete _qcs.drafts[key];}

/* ── the data: what the department already reads (js/qc-dept.js, js/qc-shared.js, js/qc-live.js), nothing of its own ──────────────── */
function _qcsNow(){const t=typeof qcv1Now==='function'?qcv1Now(_qcsUser()):null;return t===null||t===undefined?Date.now():t;}
function _qcsDue(po,recon,lots){return typeof qcv1DueInfo==='function'?qcv1DueInfo(po,recon,lots,undefined,_qcsNow()):{due:null,status:null,daysLeft:null,from:''};}
function _qcsWant(){if(typeof qclWant==='function')qclWant('qc');if(typeof _qcdKick==='function')_qcdKick(false);}
function qcsRetry(){
  if(typeof _phqcBundles!=='undefined')Object.keys(_phqcBundles).forEach(function(k){if(_phqcBundles[k].state==='error')delete _phqcBundles[k];});
  if(typeof qcdRetry==='function')qcdRetry();
  qcsRepaint(true);
}
function _qcsReadState(){
  const p=typeof _qcd!=='undefined'?_qcd.pos:null,rc=_qcdStage('recon'),lt=_qcdStage('lots');
  if(p&&p.state==='error'&&!Array.isArray(p.rows))return{state:'error',error:'The POs could not be read: '+((p.err&&p.err.message)||'unknown reason')+'.'};
  if(rc.state==='error'||lt.state==='error')return{state:'error',error:'The QC counts could not be read: '+((rc.state==='error'?rc.text:lt.text)||'unknown reason')+'.'};
  return p&&Array.isArray(p.rows)&&rc.ok&&lt.ok?{state:'ok',error:'',p:p,rc:rc,lt:lt}:{state:'loading',error:''};
}
function qcsData(){
  const s=_qcsReadState(),out={state:s.state,error:s.error,rows:[],get:function(id){return out.rows.filter(function(r){return r.id===id;})[0]||null;}};
  if(s.state!=='ok')return out;
  const jobs=typeof phGet==='function'?phGet('jobs'):{ok:false};
  phqcModel(s.p.rows,s.rc.rows,s.lt.rows,{now:_qcsNow(),jobs:jobs&&jobs.ok?jobs.rows:null}).tiles.forEach(function(t){
    const r=qcdRowOf(t);
    if(!r)return;
    out.rows.push({id:r.id,code:r.code,name:r.name,cut:r.cut,recv:r.recv,left:r.cut-r.recv,group:r.group,closed:r.group==='closed',readable:r.readable,chip:r.chip,phase:r.phase,
      po:t.po,recon:t.recon,lots:t.lots||[],rc:t.rec,due:_qcsDue(t.po,t.recon,t.lots)});
  });
  return out;
}
function qcsPo(id){
  if(!/^PO-\d{3,}$/.test(String(id)))return{state:'error',error:'That is not a PO number.'};
  const s=_qcsReadState();
  if(s.state!=='ok')return s;
  const d=_qcdDetailData(id);
  if(d.err)return{state:'error',error:d.err};
  if(d.loading)return{state:'loading',error:''};
  if(!d.bundles&&typeof phqcLoadBundles==='function')phqcLoadBundles(id).then(function(){qcsRepaint();});
  const b=d.bundles||{state:'loading'};
  const live=d.lots.filter(function(l){return l&&l.status==='live';});
  return{state:'ok',error:'',po:d.po,recon:d.recon,lots:d.lots,live:live,rc:d.rc,gate:d.gate,due:_qcsDue(d.po,d.recon,d.lots),
    tickets:{state:b.state==='ok'?'ok':b.state==='error'?'error':'loading',error:b.state==='error'?'The bundle tickets could not be read: '+((b.err&&b.err.message)||'unknown reason')+'.':'',
      rows:b.state==='ok'?qcsTicketRows(b.rows,d.lots):[]}};
}
// The tickets against the lots. A lot may hold a bundle number in another spelling (B-05, 5): it is the same bundle by qcfBundleKey.
function qcsTicketRows(tickets,lots){
  const id={};
  tickets.forEach(function(t){if(!t)return;const n=t.bundleNumber!==undefined&&t.bundleNumber!==null?t.bundleNumber:t.bundleId!==undefined?t.bundleId:t.fbKey||'';id[qcfBundleKey(n)]=String(n);});
  return qcdBundleTable(tickets,(lots||[]).map(function(l){
    return l&&Array.isArray(l.bundles)?Object.assign({},l,{bundles:l.bundles.map(function(b){const k=b?qcfBundleKey(b.id):'';return k&&id[k]!==undefined?Object.assign({},b,{id:id[k]}):b;})}):l;
  })).rows;
}
// POs whose numbers could not be read: listed, never left out and never shown as 0
function qcsUnread(d){return d.rows.filter(function(r){return!r.readable;});}
function qcsUnreadAlert(rows){return qcsAlert('bad','Not read: '+rows.map(function(r){return r.id;}).join(', '),'The count of '+(rows.length===1?'this PO':'these POs')+' could not be worked out, so '+(rows.length===1?'it is':'they are')+' not in the numbers here. Tell the Operations Manager.');}
// the entry log of ONE PO (one listener, moved to the PO asked last): rows oldest first
function qcsEntries(id){
  const w=typeof qclWantEntries==='function'?qclWantEntries(id):null,rows=typeof qclEntriesOf==='function'?qclEntriesOf(id):null;
  if(Array.isArray(rows))return{state:'ok',error:'',rows:rows};
  return w?{state:'loading',error:'',rows:[]}:{state:'error',error:'The record of this PO needs live updates, which this device does not have right now.',rows:[]};
}
function qcsDataGate(host,d){
  if(d.state==='ok')return true;
  if(d.state==='error'){host.appendChild(qcsAlert('bad','Not read',d.error+' Nothing here is shown as zero.'));host.appendChild(qcsAct(qcsBtn('Try again',{big:true,on:qcsRetry})));return false;}
  const s=qcsEl('div','qcs-card',[qcsEl('p','qcs-ro','Reading…'),qcsEl('div','qcs-skel'),qcsEl('div','qcs-skel')]);s.setAttribute('role','status');
  host.appendChild(s);
  return false;
}
function qcsDayText(day){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day||''));if(!m)return'';
  return new Date(Date.UTC(+m[1],+m[2]-1,+m[3])).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).replace(',','');
}
function qcsDueText(due){
  if(!due||!due.due)return'No due date until the first lot arrives.';
  return due.status!=='closed'&&typeof due.daysLeft==='number'&&due.daysLeft<0?'Late: was due '+qcsDayText(due.due)+'.':'Due '+qcsDayText(due.due)+'.';
}

// The writers keep the person of the PIN on a new-style PO only. -> the sentence for an older one, or ''. what: 'the note', 'the void'
function qcsNameNote(po,what){return _qcsPinNeeded()&&(!po||po.flow!==2)?'This is an older PO: your PIN is checked, but '+what+' shows the login, not your name.':'';}
// How a PO was closed, from its receiving record: nothing is "to go" any more. -> {word:'Closed 13 short', by:'Closed on … by …. Cause: …. Reason: …', off:1 when not exact}
function qcsClosed(rc,recon){
  const m=qcdCloseMath(rc),r=recon||{},o=(Array.isArray(r.overrides)?r.overrides:[]).filter(function(x){return x&&x.kind==='close_short';}).slice(-1)[0],who=r.closedByName||r.closedBy;
  const own=o&&(typeof r.closedAt!=='number'||o.at===r.closedAt)?o:null,why=own?own.reason:(r.closeVerdict||{}).dropReason;   // an override of an earlier close does not explain this one
  return{off:!!m&&m.recv!==m.total,word:!m?'Closed':m.over>0?'Closed '+m.over+' over':m.missing>0?'Closed '+m.missing+' short':'Closed, exact count',
    by:['Closed'+(r.closedAt?' on '+_qcdStamp(r.closedAt):'')+(who?' by '+who:'')+'.',own&&own.cause?'Cause: '+(QCD_CLOSE_CAUSE_LABELS[own.cause]||own.cause)+'.':'',why?'Reason: '+String(why).replace(/\.?\s*$/,'.'):''].filter(Boolean).join(' ')};
}

/* ── screens and the way between them ────────────────────────────────── */
function _qcsMeta(id){return QCS_SCREENS.filter(function(s){return s.id===id;})[0]||null;}
function qcsRegister(def){
  if(!def||!_qcsMeta(def.id)||typeof def.render!=='function')throw new Error('qcsRegister: unknown screen or no render: '+(def&&def.id));
  _qcsDefs[def.id]=def;
}
function qcsCanOpen(id,u){
  const m=_qcsMeta(id),r=qcsRole(u);
  if(!m||!r)return false;
  if(r==='viewer')return true;
  if(id==='station'&&!qcfStampRequired(u===undefined?_qcsUser():u))return false;
  return m.roles.indexOf(r)>-1;
}
function qcsMenu(u){
  return QCS_SCREENS.filter(function(s){return qcsCanOpen(s.id,u)&&(s.menu||qcsRole(u)==='viewer');}).slice().sort(function(a,b){return(a.menu||99)-(b.menu||99);}).map(function(s){return s.id;});
}
function _qcsHome(){return QCS_HOME[qcsRole()]||'';}
function _qcsHashOf(id,arg){return id==='po'&&arg?'#qc/'+arg:'#qc/'+id+(arg?'/'+encodeURIComponent(arg):'');}
function _qcsParse(h){
  const m=/^#qc\/([^/]+)(?:\/(.+))?$/.exec(String(h||''));
  if(!m)return null;
  if(/^PO-\d{3,}$/.test(m[1]))return{id:'po',arg:m[1]};
  let a='';try{a=m[2]?decodeURIComponent(m[2]):'';}catch(e){a='';}
  return{id:m[1],arg:a};
}
function qcsHere(id){return typeof currentPage!=='undefined'&&currentPage==='qc-dept'&&_qcs.id===id;}
function qcsGo(id,arg){
  if(!qcsOn())return false;
  const a=arg===undefined||arg===null?'':String(arg);
  if(_qcs.saving&&!_qcs.ending&&!_qcsPin){if(typeof showToast==='function')showToast('Still saving. Wait a moment.','warn');return false;}
  _qcsFresh();
  if(typeof currentPage==='undefined'||currentPage!=='qc-dept'){_qcs.next={id:id,arg:a};window.showPage('qc-dept');return true;}
  if(_qcs.id&&(_qcs.id!==id||_qcs.arg!==a)){_qcs.stack.push({id:_qcs.id,arg:_qcs.arg});if(_qcs.stack.length>30)_qcs.stack.shift();}
  _qcsOpen(id,a);
  return true;
}
function _qcsOpen(id,a){
  _qcs.id=id;_qcs.arg=a;_qcs.errs={};
  _qcsCloseDialogs();
  if(typeof qclStopEntries==='function')qclStopEntries();
  if(typeof qclConflictClear==='function')qclConflictClear();
  _qcdSetHash(_qcsHashOf(id,a));
  const m=_qcsMeta(id);
  if(m&&m.need==='qc'&&qcsCanOpen(id))_qcsWant();
  _qcsPaintMenu();
  qcsRepaint(true);
  const mc=document.getElementById('main-content');if(mc)mc.scrollTop=0;
  const h=document.getElementById('qcs-host');if(h&&h.focus)h.focus({preventScroll:true});
}
function qcsBack(){
  const p=_qcs.stack.pop(),m=_qcsMeta(_qcs.id);
  if(p)_qcsOpen(p.id,p.arg);else _qcsOpen(m&&m.parent&&qcsCanOpen(m.parent)?m.parent:_qcsHome(),'');
}
// an old tab, page name or link of the department -> the new screen for this role
function qcsOldTab(tab){
  const l=(QCS_OLD_TABS[tab]||[]).filter(function(id){return qcsCanOpen(id);});
  _qcs.next={id:l[0]||_qcsHome(),arg:''};
}
function qcsOpenPO(id,opts){
  const close=opts&&opts.close&&qcsCanOpen('mg-short');
  return qcsGo(close?'mg-short':'po',id);
}
function _qcsPaintMenu(){
  const box=document.getElementById('qcs-menu');if(!box)return;
  _qcsClear(box);
  const m=_qcsMeta(_qcs.id),on=m&&!m.menu&&m.parent&&qcsRole()!=='viewer'?m.parent:_qcs.id;
  qcsMenu().forEach(function(id){
    const s=_qcsMeta(id),b=qcsEl('button','qcs-tab',[s.title]);b.type='button';
    if(id===on)b.setAttribute('aria-current','page');
    b.setAttribute('data-qcs-go',id);
    b.addEventListener('click',function(){qcsGo(id);});
    box.appendChild(b);
    if(id===on&&b.scrollIntoView)b.scrollIntoView({block:'nearest',inline:'center'});
  });
}
// the department page while the switch is on (js/qc-dept.js qcdRenderPage)
function qcsRenderPage(m){
  _qcsFresh();
  _qcsClear(m);
  const head=qcsEl('div','qcs-bar0',[qcsEl('b','qcs-dept','QC Department'),qcsEl('span','qcs-ro',session.name||'')]);
  if(typeof qclStatusEl==='function')head.appendChild(qclStatusEl());
  const menu=qcsEl('nav','qcs-tabs qcs-menu');menu.id='qcs-menu';menu.setAttribute('aria-label','QC screens');
  const wrap=qcsEl('div','qcs qcs-page',[head,menu]);
  if(typeof qclBannerEl==='function')wrap.appendChild(qclBannerEl());
  if(typeof qclConflictEl==='function')wrap.appendChild(qclConflictEl());
  if(!qcsCanSave())wrap.appendChild(qcsAlert('','Look only','This login sees every screen and saves nothing.','lock'));
  const host=qcsEl('div','qcs-host');host.id='qcs-host';host.tabIndex=-1;
  wrap.appendChild(host);
  wrap.addEventListener('pointerdown',function(){_qcs.ptr=true;});
  ['pointerup','pointercancel'].forEach(function(t){document.addEventListener(t,_qcsPtrUp);});
  m.appendChild(wrap);
  if(typeof qclStart==='function')qclStart();
  if(typeof qclPaintStatus==='function')qclPaintStatus();
  if(typeof qcv1ClockReady==='function')qcv1ClockReady(_qcsUser());   // the save clock is set before the first PIN, so the box opens at once
  const want=_qcs.next||_qcsParse(typeof location!=='undefined'?location.hash:'')||{id:_qcsHome(),arg:''};
  _qcs.next=null;_qcs.stack=[];
  _qcsOpen(want.id,want.arg);
}
function _qcsPtrUp(){if(_qcs.ptr)setTimeout(function(){_qcs.ptr=false;},60);}   // after the click it belongs to
function _qcsDraw(host){
  const m=_qcsMeta(_qcs.id),d=_qcsDefs[_qcs.id];
  const home=function(){return qcsAct(qcsBtn('Go to '+_qcsMeta(_qcsHome()).title,{big:true,on:function(){qcsGo(_qcsHome());}}));};
  if(!m){host.appendChild(qcsHead('This screen does not exist'));host.appendChild(qcsAlert('warn','','The link is old or was typed wrongly.'));host.appendChild(home());return;}
  if(!qcsCanOpen(m.id)){host.appendChild(qcsHead(m.title,m.ur));host.appendChild(qcsAlert('warn','This screen is not part of your work','Your login does not use it. Nothing was opened or changed.','lock'));host.appendChild(home());return;}
  if(!d){host.appendChild(qcsHead(m.title,m.ur));host.appendChild(qcsNotReady(m.title));if(m.id!==_qcsHome())host.appendChild(home());return;}
  const bad=function(e){
    if(typeof console!=='undefined')console.error('[qcs]',m.id,e);
    _qcsClear(host);host.appendChild(qcsHead(m.title,m.ur));host.appendChild(qcsAlert('bad','This screen could not be drawn',String(e&&e.message||e)));
    host.appendChild(qcsAct(qcsBtn('Try again',{big:true,on:qcsRetry})));
  };
  try{const r=d.render(host,_qcs.arg);if(r&&typeof r.then==='function')r.then(null,bad);}catch(e){bad(e);}
}
function _qcsBlocked(host){
  if(_qcs.saving||_qcs.dlg||_qcsPin||_qcs.ptr)return true;
  const d=_qcsDefs[_qcs.id];
  return d&&d.draft===true?_qcdFocused(host):_qcdDirty(host);
}
// -> false = waiting (something is being typed, pressed or saved); it is tried again by itself
function qcsRepaint(force){
  if(typeof currentPage==='undefined'||currentPage!=='qc-dept'||!qcsOn())return true;
  const old=document.getElementById('qcs-host');
  if(!old||!old.parentNode)return true;
  if(force!==true&&_qcsBlocked(old)){
    _qcs.pend=true;
    if(!_qcs.parkT)_qcs.parkT=setTimeout(function(){_qcs.parkT=0;if(_qcs.pend)qcsRepaint();},QCS_PARK_MS);
    return false;
  }
  _qcs.pend=false;
  const ae=document.activeElement,fid=ae&&ae.id&&ae!==old&&old.contains&&old.contains(ae)?ae.id:'';
  const mc=document.getElementById('main-content'),y=mc?mc.scrollTop:0;
  const box=qcsEl('div','qcs-in');
  _qcs.whoEls=_qcs.whoEls.filter(function(x){return x.el.isConnected===true;});
  _qcsDraw(box);
  _qcsClear(old);old.appendChild(box);
  if(mc)mc.scrollTop=y;
  if(fid){const f=document.getElementById(fid);if(f&&f.focus)f.focus({preventScroll:true});}
  return true;
}
function qcsLiveRepaint(){
  if(typeof currentPage==='undefined'||currentPage!=='qc-dept')return true;
  if(typeof qclReapply==='function')qclReapply();
  if(typeof phqcPosNow==='function')_qcd.pos=phqcPosNow();
  return qcsRepaint();
}
// a classic screen (js/production.js) inside a new one: it paints itself into #qcd-host, as in the department today
function qcsClassic(host,page){
  const h=qcsEl('div','qcs-classic');h.id='qcd-host';
  const fn=page==='bstock'?renderBstock:page==='qc-disposition'?renderQCDisposition:renderPacking;
  h.innerHTML=fn();
  host.appendChild(h);
  return h;
}
function qcsHostsPage(page){const d=_qcsDefs[_qcs.id];return typeof currentPage!=='undefined'&&currentPage==='qc-dept'&&!!d&&d.hosts===page&&qcsCanOpen(_qcs.id);}

/* ── dialogs ─────────────────────────────────────────────────────────── */
function _qcsFocusables(root){
  const out=[];
  (function w(n){for(let i=0;i<(n.children||[]).length;i++){const c=n.children[i];if(c.hidden)continue;if(/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(c.tagName||'')&&!c.disabled)out.push(c);w(c);}})(root);
  return out;
}
function _qcsTrap(e,root){
  const f=_qcsFocusables(root),i=f.indexOf(document.activeElement);
  e.preventDefault();
  if(f.length)f[e.shiftKey?(i<=0?f.length-1:i-1):(i<0||i===f.length-1?0:i+1)].focus();
}
function _qcsOverlay(cls,box,label){
  const o=qcsEl('div','qcs qcs-ov qcs-open'+cls,box);
  box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label',label);box.tabIndex=-1;
  document.body.appendChild(o);
  return o;
}
function _qcsFocusBack(el){if(el&&el.focus&&el.isConnected!==false)try{el.focus({preventScroll:true});}catch(e){}}
function _qcsX(on){const b=qcsBtn('',{kind:'ghost',icon:'x',label:'Close',on:on});b.className+=' qcs-icon';return b;}
function qcsDialog(o){
  if(_qcs.dlg)_qcs.dlg.close();
  const from=document.activeElement;
  const box=qcsEl('div','qcs-dlg'+(o.wide?' qcs-wide':''));
  const d={el:box,close:function(){
    if(_qcs.dlg!==d||(_qcs.saving&&!_qcs.ending))return;
    _qcs.dlg=null;document.removeEventListener('keydown',key,true);
    if(ov.parentNode)ov.parentNode.removeChild(ov);
    _qcsFocusBack(from);
    if(o.onClose)o.onClose();
  }};
  const key=function(e){
    if(_qcsPin)return;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();d.close();}
    else if(e.key==='Tab')_qcsTrap(e,box);
  };
  box.appendChild(qcsEl('div','qcs-hd',[qcsEl('div','',[qcsEl('h2','',[o.title,o.ur?' ':null,o.ur?qcsUr(o.ur):null]),o.text?qcsEl('p','qcs-dd',o.text):null]),_qcsX(d.close)]));
  box.appendChild(qcsEl('div','qcs-body',o.body));
  if(o.actions)box.appendChild(qcsEl('div','qcs-df',o.actions));
  const ov=_qcsOverlay('',box,o.title);
  _qcs.dlg=d;
  document.addEventListener('keydown',key,true);
  const f=_qcsFocusables(box);(f[1]||box).focus();
  return d;
}
function _qcsCloseDialogs(){_qcsPinClose();if(_qcs.dlg){const s=_qcs.saving;_qcs.saving=false;_qcs.dlg.close();_qcs.saving=s;}}

/* ── the PIN box ─────────────────────────────────────────────────────── */
/* qcsAskPin is the askPin of qcv1GetPin (js/qc-v1-pin.js): it answers {employeeId, pin} or null. The box stays open while the server answers, and is used again when the
   answer is no. The digits live in one variable of the open box only: never in the page, in storage or in a log. */
function qcsAskPin(req){
  return new Promise(function(ok){
    const r=req||{};
    if(!_qcsPin)_qcsPinOpen(r);
    const D=_qcsPin;
    if(D.gone){ok(null);return;}
    D.answer=ok;D.checking=false;_qcsPinPaint();
  });
}
function _qcsPinOpen(r){
  const D={emp:r.employeeId||'',n:'',checking:false,answer:null,gone:false,msg:'',bad:false,user:_qcsUser(),from:document.activeElement,reason:r.reason||''};
  const people=qcsPeople();
  if(!D.emp&&people.length===1)D.emp=people[0].employeeId;
  D.box=qcsEl('div','qcs-dlg');
  D.body=qcsEl('div','qcs-pinbody');
  D.x=_qcsX(_qcsPinClose);
  D.box.appendChild(qcsEl('div','qcs-hd',[qcsEl('div','',[qcsEl('h2','',['Enter your PIN ',qcsUr('اپنا پن لکھیں')]),qcsEl('p','qcs-dd',D.reason||'To save')]),D.x]));
  D.box.appendChild(D.body);
  D.ov=_qcsOverlay(' qcs-pin',D.box,'Enter your PIN');
  D.key=function(e){
    e.stopPropagation();
    if(e.key==='Escape'){e.preventDefault();_qcsPinClose();return;}
    if(e.key==='Tab'){_qcsTrap(e,D.box);return;}
    if(!D.emp||D.checking||e.ctrlKey||e.metaKey||e.altKey)return;
    if(/^[0-9]$/.test(e.key)){e.preventDefault();_qcsPinKey(e.key);}
    else if(e.key==='Backspace'){e.preventDefault();_qcsPinKey('B');}
    else if(e.key==='Enter'&&!(D.plain||[]).some(function(b){return b===document.activeElement;})){e.preventDefault();_qcsPinSend();}   // Enter on "Not you?" or Cancel presses that button
  };
  document.addEventListener('keydown',D.key,true);
  // the second half of a double tap on Save lands on this box: it must not type a digit or choose a name
  D.young=true;setTimeout(function(){D.young=false;},600);
  D.ov.addEventListener('click',function(e){if(D.young&&e.detail>1){e.stopPropagation();e.preventDefault();}},true);
  // the login changed or the page was left under the box: nothing is saved
  D.watch=setInterval(function(){if(_qcsUser()!==D.user)_qcsPinClose();},500);
  _qcsPin=D;
}
function _qcsPinPaint(){
  const D=_qcsPin;if(!D)return;
  const had=document.activeElement,hadKey=had&&had.getAttribute?had.getAttribute('data-qcs-k'):'';
  _qcsClear(D.body);D.plain=[];
  const cancel=qcsBtn('Cancel',{kind:'outline',big:true,on:function(){_qcsPinClose();}});
  const me=D.emp?qcfPerson(D.emp):null;
  if(!me){
    D.body.appendChild(qcsEl('p','qcs-lbl','Who is saving?'));
    if(D.msg){const m=qcsEl('div','qcs-err qcs-pinmsg',D.msg);m.setAttribute('role','alert');D.body.appendChild(m);}   // a refusal (wrong PIN...) is read here, on the names
    const ps=qcsPeople();
    const bs=ps.map(function(p){return qcsBtn(p.name,{kind:'outline',big:true,on:function(){D.emp=p.employeeId;D.n='';D.msg='';D.bad=false;_qcsPinPaint();}});});
    D.body.appendChild(qcsEl('div','qcs-names',bs));
    D.body.appendChild(qcsEl('p','qcs-ro',!ps.length?'Nobody on the QC list saves on this login. Ask the QC manager.':ps.length===1?'Only '+ps[0].name+' saves on this login. Anyone else signs in on their own or on the station.':'Not in the list? Ask the QC manager.'));
    D.body.appendChild(qcsEl('div','qcs-df',cancel));
    (bs[0]||cancel).focus();
    return;
  }
  const not=qcsBtn('Not you?',{kind:'link',on:function(){if(D.checking)return;D.emp='';D.n='';D.msg='';_qcsPinPaint();},disabled:D.checking});
  D.body.appendChild(qcsEl('div','qcs-pinwho',[me.name,not]));
  const dots=qcsEl('div','qcs-dots'+(D.n?'':' qcs-empty-d'));
  for(let i=0;i<D.n.length;i++)dots.appendChild(qcsEl('i'));
  dots.setAttribute('role','img');dots.setAttribute('aria-label',D.n.length+' digits typed');
  D.body.appendChild(dots);
  const msg=qcsEl('div',D.bad?'qcs-err qcs-pinmsg':'qcs-ro qcs-pinmsg',D.checking?'Checking…':D.msg||'4 to 6 digits.');
  msg.setAttribute('role',D.bad&&!D.checking?'alert':'status');
  D.body.appendChild(msg);
  const pad=qcsEl('div','qcs-pinpad');
  ['1','2','3','4','5','6','7','8','9','C','0','B'].forEach(function(k){
    const b=qcsEl('button',k==='C'||k==='B'?'qcs-ctl':'',k==='C'?'Clear':k==='B'?'Back':k);b.type='button';b.disabled=D.checking;b.setAttribute('data-qcs-k',k);
    b.addEventListener('click',function(){_qcsPinKey(k);});
    pad.appendChild(b);
    if(hadKey===k)D.again=b;
  });
  D.body.appendChild(pad);
  const go=qcsBtn('Check PIN',{big:true,disabled:D.checking||D.n.length<4,on:_qcsPinSend});
  D.plain=[not,cancel,D.x];
  D.body.appendChild(qcsEl('p','qcs-ro','PIN forgotten: ask the '+(me.role==='qc_manager'?'Operations Manager':'QC manager')+' to reset it.'));
  D.body.appendChild(qcsEl('div','qcs-df',[cancel,go]));
  (D.again&&!D.again.disabled?D.again:D.box).focus();D.again=null;
}
function _qcsPinKey(k){
  const D=_qcsPin;if(!D||D.checking||!D.emp)return;
  if(k==='C')D.n='';else if(k==='B')D.n=D.n.slice(0,-1);else if(D.n.length<6)D.n+=k;
  if(D.n&&D.bad){D.bad=false;D.msg='';}
  _qcsPinPaint();
}
function _qcsPinSend(){
  const D=_qcsPin;if(!D||D.checking||!D.emp||D.n.length<4||!D.answer)return;
  const a={employeeId:D.emp,pin:D.n},f=D.answer;
  D.n='';D.answer=null;D.checking=true;D.msg='';D.bad=false;
  _qcsPinPaint();
  f(a);
}
function _qcsPinSay(r){
  const D=_qcsPin;if(!D)return;
  const boss=(qcfPerson(D.emp)||{}).role==='qc_manager';   // nobody resets their own PIN
  const next={wrong:typeof r.triesLeft==='number'?' A right PIN in between does not give a try back.':' '+QCF_POLICY_DEFAULTS.pinLockAfter+' wrong tries in 15 minutes lock it for 15 minutes, also with right ones in between.',locked:_qcsPinUntil(r)+' Someone else can save: choose their name.',no_pin:' Someone else can save: choose their name.',network:' Check the network, then type your PIN again.'}[r.code]||'';
  D.checking=false;D.bad=true;D.msg=(boss?String(r.error||'').replace('the QC manager','the Operations Manager'):r.error||'The PIN check failed. Try again.')+next;
  // review 7, C3: on a shared station a refused PIN sends the box back to the names, so the next person's PIN is never tried against this one
  if(r.code!=='network'&&qcsPeople().length>1){D.emp='';D.n='';}
  _qcsPinPaint();
}
// When a timed lock ends: the PIN service's own end time when the answer carries it (r.lockedUntil, ms epoch); an older server does not send it, and then it is the latest it can be (a lock lasts 15 minutes and it is there now). '' for a lock a manager must open.
function _qcsPinUntil(r){
  if(!/locked for 15 minutes/.test(String(r.error||'')))return'';
  const at=n=>new Date(n).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Karachi'});
  if(typeof r.lockedUntil==='number'&&r.lockedUntil>_qcsNow())return' It opens by itself at '+at(r.lockedUntil)+'.';
  return' It opens by itself at '+at(_qcsNow()+QCF_PIN_LOCK_MS)+' at the latest.';
}
function _qcsPinClose(){
  const D=_qcsPin;if(!D)return;
  if(_qcsPinAbort){try{_qcsPinAbort.abort();}catch(e){}}
  _qcsPin=null;D.gone=true;D.n='';
  clearInterval(D.watch);document.removeEventListener('keydown',D.key,true);
  if(D.ov.parentNode)D.ov.parentNode.removeChild(D.ov);
  _qcsFocusBack(D.from);
  if(D.answer){const f=D.answer;D.answer=null;f(null);}
}
// Ask until the PIN is right or the person gives up. Every ask starts with no stamp kept (Ammar's rule: the PIN is typed at every save).
let _qcsPinAbort=null;   // Cancel, Escape or a changed login aborts the PIN request that is on its way (review 7, C1)
async function _qcsPinLoop(reason){
  const u=_qcsUser(),no={ok:false,code:'cancelled',error:''};
  // Every save starts from the name buttons: the last person is NOT kept (review 7, C3). A login with one person goes straight to the keypad.
  let D=null;
  const ac=typeof AbortController==='function'?new AbortController():null;_qcsPinAbort=ac;
  try{
    for(;;){
      qcv1ForgetPins();
      const r=await qcv1GetPin({employeeId:'',reason:reason,signal:ac?ac.signal:undefined,askPin:function(q){if(D&&D.gone)return null;const p=qcsAskPin(q);D=_qcsPin;return p;}});   // a box closed between two tries is not opened again
      if(!D)return r.ok?{ok:false,code:'failed',error:'The PIN was not asked. Nothing was saved.'}:r;   // refused before the box opened (signed out)
      if(D.gone||_qcsUser()!==u){qcv1ForgetPins();_qcsPinClose();return no;}   // Escape, Cancel, or another login meanwhile, also while the server was answering
      if(r.ok){_qcsPinClose();_qcsSetWho(r.pin.employeeId);return r;}
      if(r.code==='cancelled'){_qcsPinClose();return no;}
      if(r.code==='timeout'){_qcsPinClose();return r;}   // the server did not answer: the box goes, Save is free, the sentence shows next to the button
      _qcsPinSay(r);
    }
  }finally{if(_qcsPinAbort===ac)_qcsPinAbort=null;}
}

// The PIN for a save that is made OUTSIDE qcsSave (the old page's Start receiving and Lock cut buttons, review 7, C4). -> {ok:true, pin} | {ok:true} (this login needs none)
// | {ok:false, code, error} ('cancelled' has no error). One at a time: the page is busy while the box is open.
async function qcsPinFor(reason){
  if(!_qcsPinNeeded())return{ok:true};
  if(_qcs.saving)return{ok:false,code:'busy',error:QCS_BUSY_TEXT};
  _qcs.saving=true;
  try{const r=await _qcsPinLoop(reason||'To save');return r.ok?{ok:true,pin:r.pin}:r;}
  finally{_qcs.saving=false;}
}

/* ── saving ──────────────────────────────────────────────────────────── */
function _qcsSlot(btn,key){
  let s=btn._qcsSlot;
  if(!s){s=btn._qcsSlot=qcsEl('div','qcs-say');s.hidden=true;if(btn.parentNode)btn.parentNode.appendChild(s);}
  s._key=key;
  return s;
}
function _qcsSay(slot,key,text,role){
  _qcsClear(slot);slot.hidden=!text;
  if(role==='alert')_qcs.errs[key]=text||'';
  if(!text)return;
  slot.appendChild(role==='alert'?qcsAlert('bad','',text):qcsEl('p','qcs-ro',text));
}
// lock: the save this row belongs to, when two buttons share one (the default is the key)
function qcsSaveRow(btn,key,lock){
  const row=qcsEl('div','qcs-act qcs-saverow',btn);
  if(_qcsPinNeeded()&&qcsCanSave()){
    const el=qcsEl('span','qcs-saveas');
    const paint=function(){
      _qcsClear(el);const w=qcsWho();
      if(!w){el.appendChild(document.createTextNode('You type your PIN when you save.'));return;}
      _qcsPut(el,[qcsEl('span','',['Saving as ',qcsEl('b','',w.name),'.']),qcsBtn('Not you?',{kind:'link',on:function(){if(!_qcs.saving)_qcsSetWho('');}})]);
    };
    paint();_qcs.whoEls.push({el:el,paint:paint});row.appendChild(el);
  }
  const slot=btn._qcsSlot=qcsEl('div','qcs-say');slot.hidden=true;row.appendChild(slot);
  if(key&&_qcsUnsure(lock||key))_qcsSayUnsure(slot,key,lock||key);
  else if(key&&_qcs.errs[key])_qcsSay(slot,key,_qcs.errs[key],'alert');
  return row;
}
function _qcsOffline(){return typeof navigator!=='undefined'&&!!navigator&&navigator.onLine===false;}

/* A save ends in one of three ways: saved, refused (nothing saved), or NOT KNOWN (the answer was lost). Not known is never told as "Not saved": the server is asked, and until it has answered
   that save is locked. What the question needs is kept in this tab's storage (no PIN, no stamp), so a reload in the middle still asks it. */
const _qcsChecks={},_qcsLive={};   // kind -> the question to the server; lock -> {o, job}: the save whose answer is missing, as long as the page lives
function qcsCheck(kind,fn){_qcsChecks[kind]=fn;}
// One document from the SERVER: its data, or null when it is not there. Throws when only the device's own copy answers.
async function qcsFresh(){
  const s=await getDoc(doc.apply(null,[db].concat(Array.prototype.slice.call(arguments))));
  if(!s||typeof s.exists!=='function'||(s.metadata&&s.metadata.fromCache))throw new Error('not read from the server');
  return s.exists()?s.data()||{}:null;
}
// two checks more than one screen uses
qcsCheck('voidlot',async function(d){const l=await qcsFresh('po_qc_lots',d.id);return{saved:!!l&&l.status==='void'&&(!d.u||!l.voidedBy||l.voidedBy===d.u)};});   // voided by THIS login
qcsCheck('undo',async function(d){return{saved:!!await qcsFresh('po_qc_entries',qcfReworkUndoId(d.id))};});
// The id of one save, fixed while its contents (sig) stay the same: a retry finds the first save, a changed form is a new save.
function qcsOp(d,sig){
  const t=JSON.stringify(sig);
  if(!d.op||d.op.sig!==t){
    const k=_qcsKept(t);   // the server said "not there" for this very save a short while ago: a write that is still on its way is then found, not doubled (review 8, B7)
    if(k)d.op={sig:t,now:k.now,rand:k.rnd};
    else{let r='';while(r.length<4)r+='0123456789abcdefghijklmnopqrstuvwxyz'.charAt(Math.floor(Math.random()*36));d.op={sig:t,now:_qcsNow(),rand:r};}
  }
  return d.op;
}
// the press id of a save that was asked about and was "not there", per contents (sig), for QCS_KEEP_MS; kept in this tab's storage with the markers (no PIN, no stamp)
const QCS_KEEP_KEY='grvy_qcs_keep',QCS_KEEP_MS=10*60*1000;
function _qcsKeepAll(){try{const j=JSON.parse(_qcsStore().getItem(QCS_KEEP_KEY)||'{}'),o={},n=Date.now();if(!j||j.u!==_qcsUser()||!j.m)return{};Object.keys(j.m).forEach(function(k){if(j.m[k]&&n-j.m[k].at<QCS_KEEP_MS)o[k]=j.m[k];});return o;}catch(e){return{};}}
function _qcsKept(sig){const k=_qcsKeepAll()[sig];return k&&/^\d{13}$/.test(String(k.now))&&/^[A-Za-z0-9]{4}$/.test(String(k.rnd))?k:null;}
function _qcsKeepSet(sig,op){
  if(typeof sig!=='string'||!op)return;
  const all=_qcsKeepAll();all[sig]={now:op.now,rnd:op.rnd,at:Date.now()};
  try{_qcsStore().setItem(QCS_KEEP_KEY,JSON.stringify({u:_qcsUser(),m:all}));}catch(e){}
}
function _qcsUnsureAll(){try{const j=JSON.parse(_qcsStore().getItem(QCS_UNSURE_KEY)||'{}');return j&&j.u===_qcsUser()&&j.m?j.m:{};}catch(e){return{};}}
function _qcsUnsure(lock){const m=_qcs.unsure[lock]||_qcsUnsureAll()[lock];return m&&_qcsChecks[m.kind]?m:null;}
function _qcsUnsureSet(lock,m){
  const all=_qcsUnsureAll();
  if(m){all[lock]=m;_qcs.unsure[lock]=m;}else{delete all[lock];delete _qcs.unsure[lock];delete _qcsLive[lock];}
  try{_qcsStore().setItem(QCS_UNSURE_KEY,JSON.stringify({u:_qcsUser(),m:all}));}catch(e){}
}
const QCS_UNSURE_TEXT='The answer got lost on the way. Do not save it again yet. When the network is back, press Check again.';
function _qcsSayUnsure(slot,key,lock){
  _qcsClear(slot);slot.hidden=false;
  const b=qcsBtn('Check again',{kind:'outline',big:true,on:function(){_qcsCheckAgain(slot,key,lock,b);}});
  const a=qcsAlert('warn','It is not known if this was saved',QCS_UNSURE_TEXT);a.setAttribute('role','alert');
  slot.appendChild(a);slot.appendChild(qcsAct(b));
}
// fn against a time limit. -> its answer, or null when the limit came first
function _qcsWithin(p,ms){
  let t=0;
  return Promise.race([p,new Promise(function(ok){t=setTimeout(function(){ok(null);},ms);})]).finally(function(){clearTimeout(t);});
}
// may this answer still have been saved?
function _qcsMaybe(r){return!r.ok&&['failed','offline','unclear'].indexOf(r.code)>-1&&!/nothing (was|is) (saved|changed|checked|booked)|nobody was asked/i.test(String(r.error||''));}
// Ask the server about a save whose answer is missing. -> {ok:true, already, checked} | {ok:false, code:'failed'} (it is not there) | {ok:false, code:'unknown'}
async function _qcsAsk(lock,why){
  const m=_qcsUnsure(lock),L=_qcsLive[lock],u=_qcsUser(),w=m&&m.idem&&typeof _qcIdem!=='undefined'?_qcIdem[m.idem]:null;
  if(w&&!m.op){m.op={now:w.now,rnd:w.rnd};_qcsUnsureSet(lock,m);}   // the writer's own id of this press: the same pieces saved on another PC are not ours
  let r=null;
  try{r=m?await _qcsWithin(_qcsChecks[m.kind](m),QCS_CHECK_MS):null;}catch(e){r=null;}
  if(_qcsUser()!==u)return{ok:false,code:'unknown',error:QCS_UNSURE_TEXT};
  // Found: that press is over. The writer still keeps its id (it ended in an error there), and the next save of the same numbers would be taken for this one and not be written.
  if(r&&r.saved){if(w&&_qcIdem[m.idem]===w)delete _qcIdem[m.idem];_qcsUnsureSet(lock,null);return Object.assign({ok:true,already:true,checked:true},r.res);}
  const late=!!L&&!!L.job&&!L.job.over&&Date.now()-m.local<QCS_GONE_MS;   // the first try is still running: it may arrive yet
  if(!r||late)return{ok:false,code:'unknown',error:QCS_UNSURE_TEXT};
  _qcsUnsureSet(lock,null);
  if(m&&m.op&&typeof m.sig==='string'&&!(r&&r.text))_qcsKeepSet(m.sig,m.op);
  if(r.text)return{ok:false,code:'refused',gone:true,error:'Nothing was saved now. '+r.text};
  return{ok:false,code:'failed',error:'Not saved. The server was asked and it is not there. What you typed is kept: save again.'+(why?' ('+why+')':'')};
}
function _qcsFail(slot,key,r){
  const e=String(r.error||'No reason was given.').trim();
  _qcsSay(slot,key,/nothing (was|is) (saved|changed|checked)|^not saved/i.test(e)?e:'Not saved. '+e,'alert');
  return r;
}
// It is saved: the toast, the emptied boxes, the fresh read, then done. `saving` is held until done() has run.
async function _qcsGood(o,res,slot,key){
  const Q=_qcs,u=_qcsUser();
  delete Q.errs[key];if(slot)_qcsSay(slot,key,'');
  if(typeof showToast==='function')showToast(typeof o.toast==='function'?o.toast(res):o.toast||(res.checked?'The server was asked: it is saved.':'Saved.'));
  if(o.saved)o.saved(res);
  try{if(typeof _qcdAfterSave==='function'&&typeof currentPage!=='undefined'&&currentPage==='qc-dept'){await _qcsWithin(Promise.resolve(_qcdAfterSave()),QCS_CHECK_MS);if(typeof _qcdReloadQc==='function')_qcdReloadQc();}}catch(e){if(typeof console!=='undefined')console.warn('[qcs] re-read after a save',e);}
  if(_qcsUser()!==u)return;
  Q.ending=true;   // done may close its dialog and open another screen; nobody can start a save yet
  try{
    if(o.done)o.done(res);
    for(let n=slot;n&&Q.dlg;n=n.parentNode)if(n===Q.dlg.el){Q.dlg.close();break;}   // a dialog opened again after its save got lost
  }finally{Q.ending=false;}
}
async function _qcsCheckAgain(slot,key,lock,b){
  if(_qcs.saving)return;
  if(_qcsOffline()){if(typeof showToast==='function')showToast('No connection yet. Check again when the network is back.','warn');return;}
  const Q=_qcs,u=_qcsUser(),o=_qcsLive[lock]&&_qcsLive[lock].o||{};
  Q.saving=true;b.disabled=true;
  let r;
  try{
    r=await _qcsAsk(lock,'');
    if(_qcsUser()!==u)return;
    if(r.ok)await _qcsGood(o,r,slot,key);
  }finally{Q.saving=false;b.disabled=false;}
  if(!r.ok&&o.fail)o.fail(r);
  if(r.ok)qcsRepaint(true);
  else if(r.code==='unknown'){_qcsSayUnsure(slot,key,lock);if(typeof showToast==='function')showToast('Still not known. Check again in a minute.','warn');}
  else _qcsFail(slot,key,r);
}
// The first try answered after its time was up.
function _qcsLate(lock,key,job){
  job.then(async function(r){
    const L=_qcsLive[lock];
    if(!L||L.job!==job||!_qcsUnsure(lock))return;   // checked meanwhile
    if(_qcs.saving){setTimeout(function(){_qcsLate(lock,key,job);},500);return;}
    if(r.ok||_qcsMaybe(r)){if(r.ok)_qcsUnsureSet(lock,null);else r=await _qcsAsk(lock,'');}else _qcsUnsureSet(lock,null);
    if(r.code==='unknown')return;
    if(r.ok){if(typeof showToast==='function')showToast(typeof L.o.toast==='function'?L.o.toast(r):L.o.toast||'Saved.');if(L.o.saved)L.o.saved(r);if(L.o.done)L.o.done(r);}
    else _qcs.errs[key]='Not saved. '+String(r.error||'').replace(/^not saved\.? */i,'');
    qcsRepaint();
  });
}
async function qcsSave(o){
  if(_qcs.saving){   // never a silent dead Save (review 7, C1)
    if(o&&o.btn)_qcsSay(_qcsSlot(o.btn,o.key||o.label||'save'),o.key||o.label||'save',QCS_BUSY_TEXT,'status');
    else if(typeof showToast==='function')showToast(QCS_BUSY_TEXT,'warn');
    return{ok:false,code:'busy',error:QCS_BUSY_TEXT};
  }
  const btn=o.btn,key=o.key||o.label||'save',lock=o.lock||key,slot=_qcsSlot(btn,key),u=_qcsUser(),Q=_qcs;
  const fail=function(r){return _qcsFail(slot,key,r);};
  if(_qcsUnsure(lock)){_qcsSayUnsure(slot,key,lock);return{ok:false,code:'unknown',error:QCS_UNSURE_TEXT};}
  _qcsSay(slot,key,'','alert');
  if(!qcsCanSave())return fail({ok:false,code:'forbidden',error:'This login looks only. Nothing was saved.'});
  if(_qcsOffline())return fail({ok:false,code:'offline',error:'No connection. Nothing was saved. What you typed is kept: save again when the network is back.'});
  Q.saving=true;
  const kids=Array.prototype.slice.call(btn.childNodes);
  btn.disabled=true;
  let res,slow=0;
  try{
    let pin;
    if(_qcsPinNeeded()){
      const p=await _qcsPinLoop(o.label||'To save');
      if(!p.ok)return p.code==='cancelled'?p:fail(p);
      pin=p.pin;
    }
    if(_qcsUser()!==u)return fail({ok:false,code:'cancelled',error:'The login changed. Nothing was saved.'});
    _qcsClear(btn);btn.appendChild(document.createTextNode('Saving…'));
    slow=setTimeout(function(){_qcsSay(slot,key,'Still saving. Keep this page open.','status');},QCS_SLOW_MS);
    let begun=false,dead=false;
    const job=(async function(){
      try{
        const c=typeof qcv1ClockReady==='function'?qcv1ClockReady(u):null;if(c)await c;
        if(dead)return{ok:false,code:'cancelled',error:'Nothing was saved.'};
        begun=true;
        if(o.check){
          const k=o.check,i=k.idem&&typeof _qcIdem!=='undefined'?_qcIdem[k.idem]:null;   // pressed again after an error: the writer keeps the time of the first press
          _qcsUnsureSet(lock,Object.assign({since:i?i.now:_qcsNow(),local:Date.now(),u:u,name:session.name||'',emp:pin?pin.employeeId:''},k));
        }
        const r=await o.run(pin);
        return r&&typeof r==='object'&&typeof r.ok==='boolean'?r:{ok:false,code:'unclear',error:'The save gave no clear answer.'};
      }catch(e){return{ok:false,code:'unclear',error:'The save stopped: '+String(e&&e.message||e)};}
    })();
    job.over=false;job.then(function(){job.over=true;});
    if(o.check)_qcsLive[lock]={o:o,job:job};
    res=await _qcsWithin(job,QCS_LIMIT_MS);
    const late=!res;
    if(late){
      dead=true;if(_qcsEar)_qcsEar.off();   // the page is the person's again
      res=begun?{ok:false,code:'unclear',error:'The save gave no answer.'}:{ok:false,code:'offline',error:'The server does not answer. Nothing was saved. Try again when the network is better.'};
    }
    if(_qcsUser()!==u)return res;   // another login now: nothing of this save is shown there
    clearTimeout(slow);
    if(_qcsMaybe(res)){
      if(!o.check)res={ok:false,code:'unknown',error:'It is not known if this was saved. '+String(res.error||'').replace(/([^.])$/,'$1.')+' Saving it again is safe.'};
      else{
        _qcsClear(btn);btn.appendChild(document.createTextNode('Asking the server…'));
        res=await _qcsAsk(lock,res.error);
        if(res.code==='unknown'&&late)_qcsLate(lock,key,job);
      }
    }else if(res.ok&&res.already&&o.check){   // "already saved" counts only when that save still stands and is what was typed
      const r=await _qcsAsk(lock,'');
      res=r.ok?Object.assign(r,res):r.code==='unknown'?r:Object.assign(r,{code:'refused',gone:true});
    }else if(!res.ok&&res.code==='refused'&&o.check&&/\balready (void|closed)\b/i.test(String(res.error||''))){
      // A save whose answer was lost and that the SDK ran again finds its own result ("already void", "already closed"): the server is asked before "Not saved" is said (review 8, B5).
      // Found = it stands; not there = the writer's own refusal stays; not known = locked as for any lost answer.
      const r=await _qcsAsk(lock,'');
      if(r.ok)res=Object.assign(r,{already:true});
      else if(r.code==='unknown')res=r;
    }else if(o.check)_qcsUnsureSet(lock,null);
    if(_qcsUser()!==u)return res;
    if(res.ok)await _qcsGood(o,res,slot,key);
  }finally{
    clearTimeout(slow);
    if(typeof qcv1ForgetPins==='function')qcv1ForgetPins();
    Q.saving=false;
    btn.disabled=false;_qcsClear(btn);kids.forEach(function(k){btn.appendChild(k);});
  }
  if(_qcsUser()!==u)return res;
  if(!res.ok){
    if(res.code==='unknown'&&o.check)_qcsSayUnsure(slot,key,lock);
    else if(res.code==='unknown')_qcsSay(slot,key,res.error,'alert');
    else fail(res);
    if(res.code==='stale'&&typeof _qcdReloadQc==='function')_qcdReloadQc();
    if(o.fail)o.fail(res);
    return res;
  }
  qcsRepaint(true);
  return res;
}

/* ── the classic writers of js/production.js ─────────────────────────── */
/* They say what happened in a toast and return nothing. qcsEar(call, x) runs one and turns its toast into {ok:true, m, already} | {ok:false, code, error}.
   x.ok: the pattern of its success toast. x.already: the pattern of "it was saved before". x.agreed: its own question, answered yes already in our dialog. x.after: puts the page back.
   "Error: ..." and "... not certain this was saved ..." are not a refusal: the save may have arrived (code failed). When an earlier writer is still running, a toast may be that one's, so nothing heard is trusted. */
let _qcsEar=null,_qcsRunning=0;
async function qcsEar(call,x){
  const say=showToast,ask=typeof poAsk==='function'?poAsk:null,errs=[],mixed=_qcsRunning>0;
  let ok=null;
  const E={off:function(){if(_qcsEar!==E)return;_qcsEar=null;showToast=say;if(ask)poAsk=ask;if(x.after)x.after();}};
  _qcsEar=E;_qcsRunning++;
  showToast=function(m,e){
    const t=String(m),k=e===true?null:x.ok.exec(t);
    if(e===true)errs.push(t);else if(k&&!ok)ok=k;else say(m,e);
  };
  if(x.agreed&&ask)poAsk=function(q,a){return x.agreed.test(String(q))?Promise.resolve({ok:true,value:''}):ask(q,a);};
  try{await call();}finally{_qcsRunning--;E.off();}
  if(mixed)return{ok:false,code:'unclear',error:'Two saves ran at the same time.'};
  if(ok){errs.forEach(function(t){say(t,true);});return{ok:true,m:ok,already:!!x.already&&x.already.test(ok.input)};}   // saved: anything else that went wrong (the PDF) is still told
  if(typeof qclConflictClear==='function')qclConflictClear();   // the refusal is written beside the button
  const lost=errs.filter(function(t){return/^Error: |not certain this was saved/.test(t);})[0];
  if(lost)return{ok:false,code:'failed',error:lost.replace(/^Error: /,'')};
  return errs.length?{ok:false,code:/^Not allowed/.test(errs[errs.length-1])?'permission':'refused',error:errs[errs.length-1]}:{ok:false,code:'unclear',error:'The save gave no clear answer.'};
}

// A writer that answers a result of its own still shows a toast: it is held back, because the screen says it in its own words. -> the writer's result
async function qcsMute(call){
  const say=showToast,M={off:function(){if(_qcsEar!==M)return;_qcsEar=null;showToast=say;}};
  _qcsEar=M;_qcsRunning++;showToast=function(){};
  try{const r=await call();if(r&&!r.ok&&typeof qclConflictClear==='function')qclConflictClear();return r;}finally{_qcsRunning--;M.off();}
}

/* ── Station sign-in: who is working now. It opens no right and keeps no stamp: every save asks again ──────────────────────────────── */
function _qcsStation(host){
  const u=_qcsUser(),lab=(typeof QCF_STATION_LABELS!=='undefined'&&QCF_STATION_LABELS[u])||'',w=qcsWho();
  const place=lab?lab+' station':(session.name||u)+"'s own login";
  host.appendChild(qcsHead('Station sign-in','اسٹیشن سائن ان',lab?'The station is one shared PC with one account. The PIN says who is working.':'This is your own login. You still type your PIN at every save.'));
  const kv=function(k,v){return qcsEl('div','',[qcsEl('div','qcs-k',k),qcsEl('div','qcs-v',v)]);};
  const body=[qcsEl('div','qcs-kv qcs-kv2',[kv('Station',place),kv('Working now',qcsEl('b','',w?w.name:'Nobody yet'))]),
    w?qcsEl('div','qcs-pinwho',w.name+' is working now'):qcsEmpty(lab?'Nobody is working on this station':'Nobody is signed in with a PIN','Type your PIN below. Until then you can read every screen, but a save asks for the PIN.')];
  const b=qcsBtn(w?'Change person':'Type your PIN',{ur:w?'بندہ بدلیں':'اپنا پن لکھیں',big:true,kind:w?'outline':''});
  const row=qcsEl('div','qcs-act',b);
  b.addEventListener('click',function(){
    if(qcsWho()){_qcsSetWho('');if(typeof showToast==='function')showToast('Person cleared. The next person types their PIN.');qcsRepaint(true);return;}
    _qcsSignIn(b);
  });
  body.push(row);
  host.appendChild(qcsCard({title:lab?[place,' · shared PC']:place,desc:lab?['Signed in as the ',qcsEl('b','',lab+' account'),'. Nobody signs in personally on this PC. Each person shows who they are with their own PIN.']:null,body:body}));
  host.appendChild(qcsCard({title:'PIN forgotten?',body:qcsEl('p','','Ask the QC manager. They reset it on the PINs screen and tell you a new one. The Operations Manager resets the QC manager\'s PIN.')}));
  if(lab&&qcsPeople().some(function(p){return p.role==='qc_manager';}))host.appendChild(qcsCard({title:'Does the QC manager use a PIN?',body:qcsEl('p','','Yes, for counting or sorting on this station. Closing a short count and resetting a PIN use the manager\'s own login, never a PIN.')}));
  host.appendChild(qcsEl('p','qcs-ro','Every save still asks for the PIN, so the name on the work is the person who typed it. Signing in here only shows who is working now.'));
}
async function _qcsSignIn(btn){
  if(_qcs.saving)return;
  const slot=_qcsSlot(btn,'station');
  _qcsSay(slot,'station','','alert');
  if(!qcsCanSave()){_qcsSay(slot,'station','This login looks only. It has no PIN.','alert');return;}
  if(_qcsOffline()){_qcsSay(slot,'station','No connection. The PIN cannot be checked now. Try again when the network is back.','alert');return;}
  _qcs.saving=true;
  let r;
  try{r=await _qcsPinLoop('To show who is working now. Nothing is saved.');}finally{_qcs.saving=false;qcv1ForgetPins();}
  if(r.ok){if(typeof showToast==='function')showToast(qcsWho().name+' is working now on this station.');qcsRepaint(true);}
  else if(r.code!=='cancelled')_qcsSay(slot,'station',r.error,'alert');
}
qcsRegister({id:'station',render:_qcsStation});

/* ── a reload comes back to the same screen; leaving the department closes its boxes ───────────────────────────────────────────────── */
(function(){
  const prev=window.showPage;
  if(typeof prev!=='function'||prev.__qcs)return;
  const w=function(id){
    const h=_qcsBoot;_qcsBoot='';
    if(qcsOn()){
      const want=h?_qcsParse(h):null;
      if(want){_qcs.next=want;return prev.call(this,'qc-dept');}
      if(id!=='qc-dept'&&!(typeof qcdAliasTab==='function'&&qcdAliasTab(id)))_qcsCloseDialogs();
    }
    return prev.apply(this,arguments);
  };
  w.__qcs=true;w.__qcd=prev.__qcd;
  window.showPage=w;
})();
