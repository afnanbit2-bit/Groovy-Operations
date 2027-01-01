/* ─────────────────────────────────────────────────────────────────────────
   Production Ops — Urdu / English strings and helpers (13 Oct 2026).

   English for everybody; the Urdu / English switch is per device and stays where somebody set it.
   Urdu is shown ON SCREEN only (the browser shapes it with the self-hosted Jameel Noori Nastaleeq
   @font-face). It must NEVER be routed to a PDF (jsPDF cannot draw it: see CLAUDE.md "Print design
   system > Fonts"). Nothing here builds HTML from a string: DOM nodes use createElement/textContent.

   The Urdu was written by Claude and has NOT been checked by an Urdu speaker. Strings marked
   review:true are the ones least sure of (technical words, long sentences).

   Public API (the only globals besides PH_I18N_*):
     phI18nT(key,params,lang)   string, never throws, falls back en then the key
     phI18nPair(key,params)     {ur,en}
     phI18nLangFor() / phI18nSetLang(lang) / phI18nOnChange(fn)
     phI18nNode(doc,key,params,opts)   Urdu-first block, or just English
     phI18nToggleNode(doc)    the Urdu / English switch
   ───────────────────────────────────────────────────────────────────────── */

const PH_I18N_LANG_KEY='groovy-ph-lang';
const PH_I18N_LANGS=['ur-first','en'];

const PH_I18N_STR={};
// _phI18nAdd(key, English, Urdu, review?) — one line per string
function _phI18nAdd(k,en,ur,review){PH_I18N_STR[k]=review?{en:en,ur:ur,review:true}:{en:en,ur:ur};}
(function(){
  const A=_phI18nAdd;

  /* ── shell chrome ─────────────────────────────────────────────── */
  A('shell.title','Production Ops','پروڈکشن آپس');
  A('shell.title_tab','Production Ops · {tab}','پروڈکشن آپس · {tab}');
  A('shell.exit','← Exit','← باہر');
  A('shell.menu_hide','Hide menu','مینو چھپائیں');
  A('shell.menu_show','Show menu','مینو دکھائیں');
  A('shell.rail_label','Production Ops sections','پروڈکشن آپس کے حصے');
  A('shell.view_only','View only','صرف دیکھ سکتے ہیں');
  A('shell.tab_cutting','Cutting','کٹنگ');
  A('shell.tab_registry','PO Registry','پی او رجسٹری',true);
  A('shell.tab_fabric','Fabric Inventory','کپڑے کا اسٹاک',true);
  A('classic.snapshot_note','This list is a snapshot until you press Refresh.','یہ فہرست تازہ کرنے تک پرانی رہتی ہے۔',true);
  A('shell.retry','Retry','دوبارہ کوشش');
  A('shell.refresh','Refresh','تازہ کریں');
  A('shell.refreshing','Refreshing…','تازہ ہو رہا ہے…');
  A('shell.loading','Loading Production Ops data','ڈیٹا آ رہا ہے');
  A('shell.loading_short','Loading','لوڈ ہو رہا ہے');
  A('shell.could_not_read_one','Could not read {n} collection','{n} کلیکشن نہیں پڑھ سکے');
  A('shell.could_not_read_many','Could not read {n} collections','{n} کلیکشنز نہیں پڑھ سکے');
  A('shell.not_shown_as_zero','Nothing below is shown as zero for a collection that failed: it reads "not loaded".','جو کلیکشن ناکام ہوئی اس کا کوئی نمبر زیرو نہیں دکھایا جاتا: وہاں "لوڈ نہیں ہوا" لکھا ہے۔');
  A('shell.no_access','No access','رسائی نہیں');
  A('shell.no_access_msg','Production Ops is for Afnan, Ammar, Mustafa and Kashif.','پروڈکشن آپس صرف عفنان، عمار، مصطفیٰ اور کاشف کے لیے ہے۔',true);
  A('shell.restricted','Production Ops is restricted to Afnan, Ammar, Mustafa and Kashif.','پروڈکشن آپس صرف عفنان، عمار، مصطفیٰ اور کاشف کے لیے ہے۔',true);
  A('shell.no_tabs','No tabs','کوئی ٹیب نہیں');
  A('shell.no_tabs_msg','Your account has no Production Ops tabs.','آپ کے اکاؤنٹ پر پروڈکشن آپس کا کوئی ٹیب نہیں۔');
  A('shell.tab_failed','This tab could not be drawn','یہ ٹیب کھل نہیں سکا');
  A('shell.tab_empty','This tab drew nothing.','اس ٹیب میں کچھ نہیں آیا۔');
  A('shell.data_layer_missing','js/ph-data.js did not load - refresh the page.','ڈیٹا فائل لوڈ نہیں ہوئی - پیج ریفریش کریں۔');

  /* ── generic read failures (pos / cut jobs) ───────────────────── */
  A('err.refused','{col}: could not be read - the signed-in account is refused. Retry; if it persists, check the published firestore.rules.','{col}: پڑھا نہیں جا سکا - اس اکاؤنٹ کو اجازت نہیں۔ دوبارہ کوشش کریں؛ پھر بھی نہ ہو تو rules چیک کروائیں۔',true);
  A('err.offline_copy','{col}: only this device\'s offline copy was available, so it was not read - get a connection and retry.','{col}: صرف اس فون/پی سی کی پرانی کاپی ملی، اصل ڈیٹا نہیں پڑھا - انٹرنیٹ ملا کر دوبارہ کوشش کریں۔');
  A('err.timeout','{col}: the read did not finish in {s}s - check the connection and retry.','{col}: {s} سیکنڈ میں پڑھا نہیں گیا - انٹرنیٹ چیک کریں اور دوبارہ کوشش کریں۔');
  A('err.quota','{col}: the Firestore read quota is used up - retry later.','{col}: پڑھنے کی روزانہ حد ختم ہو گئی - بعد میں کوشش کریں۔');
  A('err.failed','{col}: read failed ({why})','{col}: پڑھنے میں ناکامی ({why})');
  A('err.not_loaded','{col}: not loaded.','{col}: لوڈ نہیں ہوا۔');

  /* ── stages and counts ───────────────────────────────────────── */
  A('ov.lane_cutting','Cutting','کٹنگ');
  A('ov.lane_bundling','Bundling','بنڈلنگ');
  A('ov.lane_stitching','Stitching','سلائی');
  A('ov.lane_printing','Printing','پرنٹنگ');
  A('ov.lane_washing','Washing','واشنگ');
  A('ov.lane_washdye','Washing, garment dye','واشنگ، گارمنٹ ڈائی');
  A('ov.lane_qc','Final QC','فائنل کیو سی');
  A('ov.lane_completed','Completed','مکمل');
  A('ov.no_season','No season','سیزن نہیں');
  A('ov.pcs','{n} pcs','{n} عدد');
  A('ov.open_po','Open {po}','{po} کھولیں');

  /* ── the instructions tab ────────────────────────────────────── */
  A('instr.placeholder','Article code or name, for example GST073','آرٹیکل کوڈ یا نام، مثلاً GST073',true);
  A('instr.label','Article code','آرٹیکل کوڈ',true);
  A('instr.hint','Type a code or a name and pick the article, or type any code and press Open. Opens the saved instructions, or starts new ones for a code that has none.','کوڈ یا نام لکھ کر آرٹیکل چنیں، یا کوئی بھی کوڈ لکھ کر "کھولیں" دبائیں۔ محفوظ ہدایات کھلتی ہیں، یا جس کوڈ کی ہدایات نہیں اس کی نئی شروع ہوتی ہیں۔',true);
  A('instr.unavailable','Article list unavailable - type the article code and press Open.','آرٹیکل کی فہرست دستیاب نہیں - آرٹیکل کوڈ لکھ کر "کھولیں" دبائیں۔',true);
  A('instr.no_match','No article matches. You can still press Open to use this code.','کوئی آرٹیکل نہیں ملا۔ پھر بھی "کھولیں" دبا کر یہی کوڈ استعمال کر سکتے ہیں۔',true);
  A('instr.custom_loading','Loading the products added in the New PO form...','نئے پی او فارم میں شامل کی گئی مصنوعات لوڈ ہو رہی ہیں...',true);
  A('instr.custom_failed','Products added in the New PO form could not be loaded, so they are missing from this list.','نئے پی او فارم میں شامل کی گئی مصنوعات لوڈ نہیں ہو سکیں، اس لیے فہرست میں نہیں ہیں۔',true);
  A('instr.matches','Matching articles','مماثل آرٹیکل',true);

  /* ── Monitor tiles ───────────────────────────────────────────── */
  A('ov.refreshing_suffix',' · refreshing…',' · تازہ ہو رہا ہے…');
  A('ov.pos_failed','Could not read the purchase orders','پی اوز پڑھ نہیں سکے');
  A('ov.pos_failed_note','Every figure that needs the POs reads "unavailable — pos" below; none is shown as zero.','جس نمبر کو پی اوز چاہییں وہاں نیچے "دستیاب نہیں — pos" لکھا ہے؛ کوئی نمبر زیرو نہیں دکھایا گیا۔');
  A('ov.t_pipeline','POs in pipeline','پائپ لائن میں پی او');
  A('ov.t_pipeline_cap','Released POs from cutting to final QC. Completed, reserved and cancelled POs are not in this number.','کٹنگ سے فائنل کیو سی تک ریلیز پی او۔ مکمل، ریزرو اور کینسل پی او اس نمبر میں نہیں۔');
  A('ov.t_afloat','Units afloat','افلوٹ یونٹس');
  A('ov.t_afloat_sub','{po} at cutting','{po} کٹنگ پر');
  A('ov.t_afloat_cap','Afloat = the pieces ISSUED (ordered quantity) of released POs still at cutting, i.e. not yet cut done.','افلوٹ = ریلیز پی اوز کے جاری شدہ (آرڈر) پیس جو ابھی کٹنگ پر ہیں، یعنی کٹنگ مکمل نہیں ہوئی۔',true);
  A('ov.t_inprod','Units in production','پروڈکشن میں یونٹس');
  A('ov.t_inprod_sub','{po}, cutting to final QC','{po}، کٹنگ سے فائنل کیو سی');
  A('ov.t_inprod_cap','In production = cutting to final QC. It counts the ACTUAL cut quantity once a PO is past cutting, so it differs from units afloat.','پروڈکشن میں = کٹنگ سے فائنل کیو سی۔ کٹنگ کے بعد اصل کٹی ہوئی مقدار گنی جاتی ہے، اس لیے یہ افلوٹ سے مختلف ہے۔',true);
  A('ov.t_reserved','Reserved POs','ریزرو پی او');
  A('ov.t_reserved_sub','not released to production','پروڈکشن کو ریلیز نہیں');
  A('ov.t_reserved_cap','Reserved POs are kept apart: they are in no other figure on this page.','ریزرو پی او الگ رکھے گئے ہیں: اس پیج کے کسی اور نمبر میں شامل نہیں۔');
  A('ov.t_stuck','Stuck POs','رکے ہوئے پی او');
  A('ov.t_stuck_sub','at one stage for {n} days or more','ایک مرحلے پر {n} دن یا زیادہ');
  A('ov.t_attention','Needs attention','توجہ چاہیے');
  A('ov.attention_summary','{stuck} stuck · {delayed} delayed · {gate} over the cut gate','{stuck} رکے · {delayed} لیٹ · {gate} کٹ کی حد سے باہر');
  A('ov.attention_none','Nothing is stuck, delayed or over the cut gate.','کچھ رکا، لیٹ یا کٹ کی حد سے باہر نہیں۔');
  A('ov.attention_none_judged','Nothing is stuck, delayed or over the cut gate among the POs that can be judged.','جن پی اوز کو جانچا جا سکتا ہے ان میں کچھ رکا، لیٹ یا کٹ کی حد سے باہر نہیں۔');
  A('ov.show_all','Show all {n}','سب {n} دکھائیں');
  A('ov.jobs_unread_delays','Delays against a planned cut day are not checked: po_cut_jobs could not be read.','طے شدہ کٹنگ کے دن کے مقابلے میں تاخیر چیک نہیں ہوئی: po_cut_jobs پڑھا نہیں جا سکا۔');
  A('ov.reason_stuck','▲ Stuck','▲ رکا ہوا');
  A('ov.reason_delayed','◆ Delayed','◆ لیٹ');
  A('ov.reason_gate','■ Over the cut gate','■ کٹ کی حد سے باہر');
  A('ov.no_qty','no quantity','مقدار نہیں');
  A('ov.no_qty_on_po','no quantity on the PO','پی او پر مقدار نہیں');
  A('ov.pcs_ordered','{n} pcs ordered','{n} عدد آرڈر');
  A('ov.pcs_reserved','{n} pcs reserved','{n} عدد ریزرو');
  A('ov.pcs_actual_or_ordered','{n} pcs ({basis})','{n} عدد ({basis})');
  A('ov.basis_cut','actual cut','اصل کٹے');
  A('ov.basis_ordered','ordered','آرڈر');
  A('ov.at_stage','at {stage}','{stage} پر');
  A('ov.stage_unknown','Unknown stage','نامعلوم مرحلہ');
  A('ov.unrecognised_link','{po} in a stage this app does not recognise','{po} ایسے مرحلے پر جو ایپ نہیں پہچانتی');
  A('ov.sum_differs','The pieces in the list ({n}) differ from the number — please report this.','فہرست کے پیس ({n}) نمبر سے مختلف ہیں — براہ کرم بتائیں۔');
  A('ov.close_list','Close the list','فہرست بند کریں');
  A('ov.pos_behind','{title} — the POs behind this number','{title} — اس نمبر کے پیچھے پی او');
  A('ov.no_pos_behind','No POs behind this number.','اس نمبر کے پیچھے کوئی پی او نہیں۔');
  A('ov.q_unknown','{po} in an unrecognised stage (see POs in pipeline)','{po} نامعلوم مرحلے پر (پائپ لائن میں پی او دیکھیں)');
  A('ov.q_jobs_trunc','the cutting-job list was cut at its limit — some planned cut days may be missing','کٹنگ جاب فہرست حد پر کٹ گئی — کچھ طے شدہ دن غائب ہو سکتے ہیں');
  A('ov.po_one','{n} PO','{n} پی او');
  A('ov.po_many','{n} POs','{n} پی او');
  A('ov.right_now','Right now','ابھی');
  A('ov.in_range','In the selected range','منتخب مدت میں');
  A('ov.scope_in_range','In range','مدت میں');
})();

/* ── helpers ──────────────────────────────────────────────────────── */
function _phI18nLangOk(l){return l==='ur-first'||l==='en';}
function _phI18nStore(){
  try{return typeof localStorage!=='undefined'?localStorage:null;}catch(e){return null;}
}
function _phI18nStr(v){return v===undefined||v===null?'':String(v);}
// Fill {token}s. Unknown tokens are left as written; a hostile value is just text (callers use textContent).
function _phI18nFill(s,params,lang,iso){
  if(typeof s!=='string')return '';
  if(!params||typeof params!=='object')return s;
  return s.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g,function(m,k){
    if(!Object.prototype.hasOwnProperty.call(params,k))return m;
    const v=params[k];
    if(phI18nIsD(v))return phI18nT(v.key,v.params,lang);   // a descriptor inside a descriptor is filled in the same language
    return(iso===undefined?lang==='ur':iso)?_phI18nIsolate(_phI18nStr(v)):_phI18nStr(v);   // isolate only inside Urdu text (an English fallback line is left as it was)
  });
}
// BIDI (WP10): inside an Urdu (right-to-left) line a Latin or numeric value ('Sep 2026', 'PO-105', 'Alam22', '3') is a neutral-ish run that the
// bidi algorithm reorders against the Urdu around it ('2026 Sep', '105-PO'). Wrapping the VALUE in U+2066 (LRI) ... U+2069 (PDI) makes it an
// isolated left-to-right run that keeps its own order and cannot reorder its neighbours. Only values that hold a Latin letter or a digit are
// wrapped (pure Urdu or empty values are left alone); English output is never touched. The isolates are plain characters, so textContent,
// toasts and title attributes carry them with no extra element.
const PH_I18N_BIDI_LRI='\u2066',PH_I18N_BIDI_PDI='\u2069';
function _phI18nIsolate(v){
  if(typeof v!=='string'||!v||!/[A-Za-z0-9]/.test(v))return v;
  if(v.charAt(0)===PH_I18N_BIDI_LRI&&v.charAt(v.length-1)===PH_I18N_BIDI_PDI)return v;
  return PH_I18N_BIDI_LRI+v+PH_I18N_BIDI_PDI;
}
// lang: 'ur' | 'en' (or 'ur-first' meaning ur). Falls back en, then the key. Never throws.
function phI18nT(key,params,lang){
  try{
    const e=Object.prototype.hasOwnProperty.call(PH_I18N_STR,key)?PH_I18N_STR[key]:null;
    if(!e)return _phI18nStr(key);
    const want=(lang==='ur'||lang==='ur-first')?'ur':'en';
    const raw=(want==='ur'&&e.ur)?e.ur:(e.en||_phI18nStr(key));
    return _phI18nFill(raw,params,want,want==='ur'&&!!e.ur);
  }catch(x){return _phI18nStr(key);}
}
function phI18nPair(key,params){return{ur:phI18nT(key,params,'ur'),en:phI18nT(key,params,'en')};}

const _phI18nListeners=[];
function phI18nOnChange(fn){
  if(typeof fn!=='function')return function(){};
  _phI18nListeners.push(fn);
  return function(){const i=_phI18nListeners.indexOf(fn);if(i>-1)_phI18nListeners.splice(i,1);};
}
// Stores the choice (best effort: blocked storage still changes the in-memory choice) and tells listeners once.
let _phI18nMem=null;
function phI18nSetLang(lang){
  if(!_phI18nLangOk(lang))return false;
  _phI18nMem=lang;
  try{const st=_phI18nStore();if(st)st.setItem(PH_I18N_LANG_KEY,lang);}catch(e){}
  _phI18nListeners.slice().forEach(function(fn){try{fn(lang);}catch(e){}});
  return true;
}
// Used by the screens: the stored choice, else this session's choice when storage is blocked, else English.
function phI18nLangFor(){
  try{
    const st=_phI18nStore();
    const v=st?st.getItem(PH_I18N_LANG_KEY):null;
    if(_phI18nLangOk(v))return v;
  }catch(e){}
  if(_phI18nLangOk(_phI18nMem))return _phI18nMem;
  return'en';
}

function _phI18nSpan(doc,cls,lang,dir,text){
  const s=doc.createElement('span');
  s.className=cls;s.setAttribute('lang',lang);s.setAttribute('dir',dir);
  s.textContent=text;
  return s;
}
// opts: {lang:'ur-first'|'en', tag:'span'|'div'|'p'...}. Urdu-first = Urdu block above a small English line.
function phI18nNode(doc,key,params,opts){
  const o=opts||{};
  const lang=_phI18nLangOk(o.lang)?o.lang:phI18nLangFor();
  const pair=phI18nPair(key,params);
  if(lang!=='ur-first'){
    return _phI18nSpan(doc,'phi-en-only','en','ltr',pair.en);
  }
  // WP10: Urdu-first now SHOWS Urdu only. The English line stays in the node (CSS hides `.phi-pair > .phi-en`) and is the title of the pair, so a
  // hover (or a long press where the browser offers one) reads the English; the Urdu / English switch is the way to see English everywhere.
  const wrap=doc.createElement(o.tag||'span');
  wrap.className='phi-pair';
  wrap.setAttribute('title',pair.en);
  wrap.appendChild(_phI18nSpan(doc,'phi-ur','ur','rtl',pair.ur));
  wrap.appendChild(_phI18nSpan(doc,'phi-en','en','ltr',pair.en));
  return wrap;
}

// Two-button switch: اردو | English. Calls phI18nSetLang; the screens repaint through phI18nOnChange.
function phI18nToggleNode(doc){
  const cur=phI18nLangFor();
  const g=doc.createElement('div');
  g.className='phi-switch';
  g.setAttribute('role','group');
  g.setAttribute('aria-label','Language / زبان');
  [['ur-first','اردو','ur','rtl'],['en','English','en','ltr']].forEach(function(d){
    const b=doc.createElement('button');
    b.setAttribute('type','button');
    b.className='phi-switch-btn'+(cur===d[0]?' on':'');
    b.setAttribute('aria-pressed',cur===d[0]?'true':'false');
    b.setAttribute('lang',d[2]);b.setAttribute('dir',d[3]);
    b.setAttribute('data-lang',d[0]);
    b.textContent=d[1];
    b.addEventListener('click',function(){
      phI18nSetLang(d[0]);
      const kids=g.children;
      for(let i=0;i<kids.length;i++){
        const on=kids[i].getAttribute('data-lang')===d[0];
        kids[i].className='phi-switch-btn'+(on?' on':'');
        kids[i].setAttribute('aria-pressed',on?'true':'false');
      }
    });
    g.appendChild(b);
  });
  return g;
}

/* ── WP4 wiring helpers (14 Oct 2026) — section 4a ──────────────────────────
   A DESCRIPTOR is what a screen passes where it used to pass an English literal:
     phI18nD('cutting.open')  /  phI18nD('cutting.none',{q:text})
   Its toString() IS the English text with the tokens filled, so any code that was never taught about
   descriptors (a toast, a confirm, a title attribute, a concatenation) prints exactly what it printed before.
   A builder that IS taught (phEl, _phdEl) calls phI18nSet(node,x): in English the node holds that text directly
   (the DOM is byte-for-byte what it was); in Urdu-first it holds the Urdu block above the small English line.
   Urdu is ON SCREEN only (the browser shapes it); nothing here reaches a PDF. Textual content goes in with
   textContent only. */
function phI18nD(key,params){
  const p=params&&typeof params==='object'?params:null;
  return{__phi18n:1,key:String(key),params:p,toString:function(){return phI18nT(this.key,this.params,'en');},valueOf:function(){return phI18nT(this.key,this.params,'en');},toJSON:function(){return phI18nT(this.key,this.params,'en');}};
}
function phI18nIsD(x){return !!x&&typeof x==='object'&&x.__phi18n===1&&typeof x.key==='string';}
// A descriptor in a language ('ur'|'en'), or any other value as the string it already was.
function phI18nStr(x,lang){return phI18nIsD(x)?phI18nT(x.key,x.params,lang):_phI18nStr(x);}
// Is the Urdu-first view on for the signed-in person right now?
function phI18nUrduOn(){try{return phI18nLangFor()==='ur-first';}catch(e){return false;}}
// Put x into node. English view / a plain string: textContent (exactly today's DOM). Urdu-first descriptor: the pair block.
function phI18nSet(node,x){
  if(!node)return node;
  if(phI18nIsD(x)&&phI18nUrduOn()&&typeof document!=='undefined'&&!/^(OPTION|OPTGROUP|TEXTAREA|INPUT|TITLE)$/.test(String(node.tagName||''))){
    while(node.firstChild)node.removeChild(node.firstChild);
    node.appendChild(phI18nNode(document,x.key,x.params,{lang:'ur-first'}));
    return node;
  }
  node.textContent=_phI18nStr(x);
  return node;
}
// For title / aria-label / placeholder: one string. Urdu-first shows "اردو — English"; English view is today's text.
function phI18nAttr(x){
  if(!phI18nIsD(x))return _phI18nStr(x);
  return phI18nUrduOn()?phI18nT(x.key,x.params,'ur')+' — '+phI18nT(x.key,x.params,'en'):phI18nT(x.key,x.params,'en');
}
// Keys whose Urdu has not been read by an Urdu speaker (review:true in the table) — the screens show a visible chip while any
// Urdu-first text is on screen (urdu-review.md lists them).
function phI18nReviewKeys(){return Object.keys(PH_I18N_STR).filter(function(k){return PH_I18N_STR[k].review===true;});}
// Every key in the table that is missing an Urdu line, and the keys a screen asks for that do not exist (used by the test).
function phI18nHas(key){return Object.prototype.hasOwnProperty.call(PH_I18N_STR,key);}
// A read-error sentence written in English by a lower layer (js/ph-data.js phErrText, the PO read in queue/monitor) is matched against
// the err.* templates and returned as a descriptor; anything that does not match comes back as the plain string, unchanged.
let _phI18nErrRe=null;
function phI18nErr(text){
  if(typeof text!=='string'||!text)return text;
  try{
    if(!_phI18nErrRe){
      _phI18nErrRe=[];
      Object.keys(PH_I18N_STR).forEach(function(k){
        if(k.indexOf('err.')!==0)return;
        const names=[];
        const src=PH_I18N_STR[k].en.replace(/[.*+?^$()|[\]\\]/g,'\\$&').replace(/\{([A-Za-z_]\w*)\}/g,function(m,n){names.push(n);return '(.+?)';});
        _phI18nErrRe.push({k:k,names:names,re:new RegExp('^'+src+'$')});
      });
    }
    for(let i=0;i<_phI18nErrRe.length;i++){
      const m=_phI18nErrRe[i].re.exec(text);
      if(m){const p={};_phI18nErrRe[i].names.forEach(function(n,j){p[n]=m[j+1];});return phI18nD(_phI18nErrRe[i].k,p);}
    }
  }catch(e){}
  return text;
}

// The standing notice while any Urdu-first text is on screen: the wording was written by Claude and no Urdu speaker has read it yet
// (urdu-review.md lists the rows; the 26 least sure are marked review:true in the table).
const PH_I18N_NOTICE_KEY='groovy-ph-urdu-note';
let _phI18nNoticeState='';   // '' = not shown yet this page load | 'shown' = on screen until dismissed | 'dismissed'
// WP10: shown ONCE per device (the first time Urdu-first text is on screen; the flag is stored then) and dismissible. Within that first page load
// it stays across repaints until the person dismisses it. Storage may be blocked: then it is once per page load. Returns null when it is not due.
function phI18nReviewNotice(doc){
  if(_phI18nNoticeState==='dismissed')return null;
  if(_phI18nNoticeState===''){
    let seen=false;
    try{const st=_phI18nStore();seen=!!st&&st.getItem(PH_I18N_NOTICE_KEY)==='1';}catch(e){}
    if(seen)return null;
    try{const st=_phI18nStore();if(st)st.setItem(PH_I18N_NOTICE_KEY,'1');}catch(e){}
    _phI18nNoticeState='shown';
  }
  const d=doc.createElement('div');
  d.className='phi-review-row';
  d.setAttribute('role','note');
  const chip=_phI18nSpan(doc,'phi-review','ur','rtl',phI18nT('shell.review_chip',null,'ur'));
  const en=_phI18nSpan(doc,'phi-en','en','ltr',phI18nT('shell.review_note',null,'en'));
  const x=doc.createElement('button');
  x.setAttribute('type','button');x.className='phi-review-x';
  x.setAttribute('aria-label',phI18nT('shell.review_dismiss',null,'en')+' / '+phI18nT('shell.review_dismiss',null,'ur'));
  x.textContent='\u00d7';
  x.addEventListener('click',function(){
    _phI18nNoticeState='dismissed';
    if(d.parentNode)d.parentNode.removeChild(d);
  });
  d.appendChild(chip);d.appendChild(en);d.appendChild(x);
  return d;
}
function phI18nNoticeReset(){_phI18nNoticeState='';}

/* ── new keys added by the wiring (the original table had no string for these screens' later text) ──
   Urdu below was written by Claude; every row here is review:true. */
(function(){
  const A=function(k,en,ur){_phI18nAdd(k,en,ur,true);};
  A('shell.review_chip','اردو زیرِ نظرثانی','اردو زیرِ نظرثانی');
  A('shell.review_dismiss','Dismiss this notice','یہ نوٹس بند کریں');
  A('shell.review_note','Urdu wording not yet checked by an Urdu speaker','اردو الفاظ کو ابھی کسی اردو دان نے نہیں دیکھا');
  A('shell.chip_floor','Data entry & cutting','ڈیٹا انٹری اور کٹنگ');
  A('shell.chip_floor_tip','This account enters the cut and makes the PO live. The other tabs are for the managers.','یہ اکاؤنٹ کٹنگ درج کر کے پی او لائیو کرتا ہے۔ باقی ٹیب منیجرز کے لیے ہیں۔');
  A('shell.chip_view_tip','This account can only look.','یہ اکاؤنٹ صرف دیکھ سکتا ہے۔');
})();

/* ── WP4: keys for the strings the screens build (Urdu written by Claude, NOT read by an Urdu speaker: every row is review:true) ── */
(function(){
  const A=function(k,en,ur){_phI18nAdd(k,en,ur,true);};
  A('err.read_failed_dot','{col}: read failed ({why}).','{col}: پڑھنے میں ناکامی ({why})۔');
  A('ov.attention_no_start2','{po} with no start date cannot be judged (see Stuck POs).','{po} بغیر آغاز کی تاریخ کے جانچے نہیں جا سکتے (رکے ہوئے پی اوز دیکھیں)۔');
  A('ov.attn_cap2','Delayed (past the {n}-day target{def} or its planned cut day), stuck, and cuts outside the gate with no owner override on record. A PO can be on the list for more than one reason.','لیٹ ({n} دن کے ہدف{def} یا طے شدہ کٹنگ کے دن سے آگے)، رکے ہوئے، اور وہ کٹ جو حد سے باہر ہیں اور اونر کی منظوری درج نہیں۔ ایک پی او ایک سے زیادہ وجہ سے فہرست میں آ سکتا ہے۔');
  A('ov.attn_cap2_note','{cap} {note}','{cap} {note}');
  A('ov.btn_close','Close','بند کریں');
  A('ov.default_sp',' (default)',' (ڈیفالٹ)');
  A('ov.done_bundling','bundling done','بنڈلنگ مکمل');
  A('ov.done_cutting','cutting done','کٹنگ مکمل');
  A('ov.done_printing','printing done','پرنٹنگ مکمل');
  A('ov.done_qc','qc done','فائنل کیو سی مکمل');
  A('ov.done_stitching','stitching done','سلائی مکمل');
  A('ov.done_washing','washing done','واشنگ مکمل');
  A('ov.drawer_title_link','{t} — {l}','{t} — {l}');
  A('ov.join_dot','{a} · {b}','{a} · {b}');
  A('ov.join_semi','{a}; {b}','{a}؛ {b}');
  A('ov.list_mismatch','The list behind this number has {rows} rows but the number says {count} — please report this.','اس عدد کے پیچھے فہرست میں {rows} قطاریں ہیں مگر عدد {count} بتاتا ہے — براہِ کرم اطلاع دیں۔');
  A('ov.n_day_many','{n} days','{n} دن');
  A('ov.n_day_one','{n} day','{n} دن');
  A('ov.n_po_noqty','{po} with no quantity','{po} بغیر مقدار کے');
  A('ov.nostart_link','{po} with no start date — cannot be judged','{po} بغیر آغاز کی تاریخ کے — جانچا نہیں جا سکتا');
  A('ov.open_detail_aria','Open the detail page of {po}','{po} کا تفصیلی صفحہ کھولیں');
  A('ov.openpo_many','{n} open POs','{n} کھلے پی اوز');
  A('ov.openpo_one','{n} open PO','{n} کھلا پی او');
  A('ov.pieces','pieces','پیس');
  A('ov.pos_read_failed','pos: read failed.','pos: پڑھنے میں ناکامی۔');
  A('ov.q_cancelled2','{po} left out of every figure','{po} ہر عدد سے باہر');
  A('ov.q_cancelled_po_many','{n} cancelled POs','{n} منسوخ پی اوز');
  A('ov.q_cancelled_po_one','{n} cancelled PO','{n} منسوخ پی او');
  A('ov.q_junk_ignored','{x} ignored','{x} نظر انداز');
  A('ov.q_junk_many','{n} unreadable records','{n} ناقابلِ پڑھ ریکارڈ');
  A('ov.q_junk_one','{n} unreadable record','{n} ناقابلِ پڑھ ریکارڈ');
  A('ov.q_trunc2','the PO list was cut at {n} — figures may be incomplete','پی او فہرست {n} پر کٹ گئی — اعداد نامکمل ہو سکتے ہیں');
  A('ov.quality2','Data quality: {bits}.','ڈیٹا کا معیار: {bits}۔');
  A('ov.r_at_no_date','at {stage}, no release or stage date on the PO','{stage} پر، پی او پر ریلیز یا مرحلے کی تاریخ نہیں');
  A('ov.r_delayed','{days} since {since} (since {day}); the target is {tgt} days{def}','{since} سے {days} ({day} سے); ہدف {tgt} دن ہے{def}');
  A('ov.r_overgate','cut {u} pcs against {q} ordered ({pct}%); the gate is {lo}–{hi}% = {min}–{max} pcs{def}; no owner override on record','{q} آرڈر کے مقابلے {u} عدد کٹے ({pct}%); حد {lo}–{hi}% = {min}–{max} عدد{def}; اونر کی منظوری درج نہیں');
  A('ov.r_planned_passed','planned cut day {day} passed {days} ago','طے شدہ کٹنگ کا دن {day} {days} پہلے گزر گیا');
  A('ov.r_stuck','{days} at {stage} (since {day}, {since}); the limit is {lim} days{def}','{days} {stage} پر ({day} سے، {since}); حد {lim} دن ہے{def}');
  A('ov.scope_now','Now','ابھی');
  A('ov.show_pos_foot','Show the {po} ›','{po} دکھائیں ›');
  A('ov.since_issue','first fabric issue','پہلا فیبرک ایشو');
  A('ov.since_release','release','ریلیز');
  A('ov.stage_colon','stage: {v}','مرحلہ: {v}');
  A('ov.stage_n','{s} {n}','{s} {n}');
  A('ov.stage_reserved','Reserved','ریزرو');
  A('ov.stuck_cap_nopass','A PO at cutting is counted from its FIRST fabric-issue gate pass when it has one, else from its release date; a later stage from the date the previous stage was done. The gate passes could not be read, so every PO at cutting was counted from its release date. The limit is the setting stuckDays; ph-core calls a PO stuck at the limit or beyond.','کٹنگ پر پی او کو اس کے پہلے فیبرک ایشو گیٹ پاس سے گنا جاتا ہے، ورنہ ریلیز کی تاریخ سے؛ بعد کے مرحلے کو پچھلے مرحلے کی مکمل ہونے کی تاریخ سے۔ گیٹ پاس پڑھے نہیں جا سکے، اس لیے کٹنگ پر ہر پی او ریلیز کی تاریخ سے گنا گیا۔ حد stuckDays سیٹنگ ہے؛ حد پر یا اس سے آگے کا پی او رکا ہوا ہے۔');
  A('ov.stuck_cap_ok','A PO at cutting is counted from its FIRST fabric-issue gate pass when it has one, else from its release date; a later stage from the date the previous stage was done. Start used at cutting: {a} from the first fabric issue, {b} from the release date. The limit is the setting stuckDays; ph-core calls a PO stuck at the limit or beyond.','کٹنگ پر پی او کو اس کے پہلے فیبرک ایشو گیٹ پاس سے گنا جاتا ہے، ورنہ ریلیز کی تاریخ سے؛ بعد کے مرحلے کو پچھلے مرحلے کی مکمل ہونے کی تاریخ سے۔ کٹنگ پر استعمال شدہ آغاز: {a} پہلے فیبرک ایشو سے، {b} ریلیز کی تاریخ سے۔ حد stuckDays سیٹنگ ہے؛ حد پر یا اس سے آگے کا پی او رکا ہوا ہے۔');
  A('ov.stuck_sub_def','at one stage for {n} days or more (default)','ایک مرحلے پر {n} یا زیادہ دن سے (ڈیفالٹ)');
  A('ov.sub_afloat_noqty','{po} at cutting · {noq}','{po} کٹنگ پر · {noq}');
  A('ov.sub_inprod_noqty','{po}, cutting to final QC · {noq}','{po}، کٹنگ سے فائنل کیو سی تک · {noq}');
  A('ov.sublink','{label} ›','{label} ›');
  A('ov.sum_of_list2','Sum of the list: {n} {label}','فہرست کا مجموعہ: {n} {label}');
  A('ov.sum_pieces_actual','pieces (actual cut once cut)','پیس (کٹنے کے بعد اصل کٹ)');
  A('ov.sum_pieces_ordered','pieces ordered','پیس آرڈر');
  A('ov.tile_aria','{label}: {value}. Show the {po} behind this number.','{label}: {value}۔ اس عدد کے پیچھے {po} دکھائیں۔');
  A('ov.unavailable_needs_x','This figure needs {names}, which could not be read.','اس عدد کے لیے {names} چاہیے، جو پڑھا نہیں جا سکا۔');
  A('ov.unavailable_x','unavailable — {names}','دستیاب نہیں — {names}');
  A('err.perm_denied','{col}: could not be read - permission denied. Check the firestore.rules block for pos and that the published rules match the repo, then retry.','{col}: پڑھا نہیں جا سکا - اجازت نہیں۔ pos کے لیے firestore.rules کا بلاک اور شائع شدہ rules چیک کریں، پھر دوبارہ کوشش کریں۔');
})();

/* ── Manager marks and comments on a PO (WP2, 18 Oct 2026). Urdu written by Claude; every row is review:true. ── */
(function(){
  const A=function(k,en,ur){_phI18nAdd(k,en,ur,true);};
  A('marks.b_hold','On hold','روکا ہوا');
  A('marks.b_urgent','Urgent','ارجنٹ');
  A('marks.b_high','High priority','اہم ترجیح');
  A('marks.hl_amber','Amber highlight','زرد نشان');
  A('marks.hl_red','Red highlight','سرخ نشان');
  A('marks.hl_green','Green highlight','سبز نشان');
  A('marks.hl_blue','Blue highlight','نیلا نشان');
  A('marks.hl_purple','Purple highlight','جامنی نشان');
  A('marks.hl_teal','Teal highlight','فیروزی نشان');
  A('marks.hold_reason_is','On hold: {why}','روکا ہوا: {why}');
  A('marks.comments','Comments','تبصرے');
  A('marks.comments_none','No comments yet.','ابھی کوئی تبصرہ نہیں۔');
  A('marks.comments_loading','Loading comments…','تبصرے آ رہے ہیں…');
  A('marks.comments_failed','Comments could not be read: {why}','تبصرے نہیں پڑھ سکے: {why}');
  A('marks.comments_load','Show comments','تبصرے دکھائیں');
  A('marks.n_comments','{n} comments','{n} تبصرے');
  A('marks.n_comment','{n} comment','{n} تبصرہ');
  A('marks.last_comment','Last comment · {who}: {text}','آخری تبصرہ · {who}: {text}');
  A('marks.unavailable','Marks unavailable: {why}','نشان دستیاب نہیں: {why}');
  /* the product instructions card of a PO */
  A('instr.title','Product instructions','پروڈکٹ ہدایات',true);
  A('instr.none','No saved instructions for this product.','اس پروڈکٹ کی کوئی محفوظ ہدایات نہیں۔',true);
  A('instr.placement','Placement','جگہ',true);
  A('instr.pantone','Pantone colours','پینٹون رنگ',true);
  A('instr.embroidery','Embroidery','کڑھائی',true);
  A('instr.notes','Notes','نوٹس',true);
  A('instr.rev','Instructions revision {n} (as issued on this PO)','ہدایات ریویژن {n} (اس پی او کے اجراء کے وقت)',true);
  A('instr.malformed','The saved instructions on this PO are malformed (the "instructions" field is not a map), so they cannot be shown.','اس پی او پر محفوظ ہدایات خراب ہیں ("instructions" فیلڈ درست نہیں)، اس لیے دکھائی نہیں جا سکتیں۔',true);
})();
/* ── WP10: keys for the UI-fix round (Urdu written by Claude, NOT read by an Urdu speaker: every row is review:true) ── */
(function(){
  const A=function(k,en,ur){_phI18nAdd(k,en,ur,true);};
  A('ov.hold_age_today','marked today','آج نشان لگایا گیا');
  A('ov.hold_age_day','marked 1 day ago','1 دن پہلے نشان لگایا گیا');
  A('ov.hold_age_days','marked {n} days ago','{n} دن پہلے نشان لگایا گیا');
  A('ov.hold_no_reason','no reason given','وجہ نہیں بتائی گئی');
  A('ov.r_hold','On hold: {why} ({age})','روکا ہوا: {why} ({age})');
  A('ov.r_hold_pri','On hold, {pri}: {why} ({age})','روکا ہوا، {pri}: {why} ({age})');
  A('ov.r_marked','Marked {pri} ({age})','نشان: {pri} ({age})');
  A('ov.k_hold','On hold','روکا ہوا');
  A('ov.t_on_hold','On hold ({n})','روکے ہوئے ({n})');
  A('ov.t_marked','Marked urgent or high ({n})','ارجنٹ یا ہائی نشان زد ({n})');
  A('ov.group_more','+{n} more - open Monitor to see them all','+{n} مزید - سب دیکھنے کے لیے مانیٹر کھولیں');
  A('instr.refresh','Refresh instructions…','ہدایات تازہ کریں…');
})();
/* ── QC5 (15 Oct 2026): the words the QC reconciliation model and the QC Department share (js/qc-shared.js, js/qc-dept.js; the Afloat POs tab that
   first used them was removed 26 Dec 2026). English-first for Faizan (the switch is in the bar for everyone). The Urdu was written by Claude and has NOT been read by an Urdu speaker: every row is review:true. ── */
(function(){
  const A=function(k,en,ur){_phI18nAdd(k,en,ur,true);};
  A('afloat.g_cutting','Cutting (units afloat)','کٹنگ (جاری یونٹس)');
  A('afloat.g_line','In the line','لائن میں');
  A('afloat.g_finishing','Finishing','فنشنگ');
  A('afloat.g_ready','Ready to close','بند ہونے کو تیار');
  A('afloat.g_unknown','Stage not recognised','نامعلوم مرحلہ');
  A('afloat.g_closed','Closed (last 7 days)','بند (پچھلے 7 دن)');
  A('afloat.v_awaiting_cut','awaiting cut','کٹنگ کا انتظار');
  A('afloat.v_awaiting_qc','awaiting QC','کیو سی کا انتظار');
  A('afloat.v_receiving','receiving','وصول ہو رہا ہے');
  A('afloat.v_exact','exact','بالکل پورا');
  A('afloat.v_within','within 2 %','2 فیصد کے اندر');
  A('afloat.v_over','over (+{n})','زیادہ (+{n})');
  A('afloat.v_short','SHORT','کم');
  A('afloat.v_closed','closed','بند');
  A('afloat.v_unread','not read — {collection}','پڑھا نہیں گیا — {collection}');
  A('afloat.v_bad','cannot be judged — {why}','فیصلہ نہیں ہو سکتا — {why}');
  A('afloat.v_unknown','unknown','نامعلوم');
  A('afloat.still_expected','{list} still expected','{list} ابھی متوقع');
  A('afloat.size_short','{size} is {n} short, allowance {a}','{size} میں {n} کم، گنجائش {a}');
  A('afloat.size_over_refused','{size} is {n} over, allowance {a}','{size} میں {n} زیادہ، گنجائش {a}');
  A('afloat.size_unexpected','{size}: {n} received but none was cut','{size}: {n} وصول مگر کٹا کچھ نہیں تھا');
  A('afloat.total_short','the total is {n} short, allowance {a}','کل میں {n} کم، گنجائش {a}');
  A('afloat.band_drift','The PO\'s cut was changed after it was locked ({list}). The reconciliation still uses the locked cut. An owner can replace the lock.','لاک کے بعد پی او کی کٹنگ بدلی ({list})۔ ملان اب بھی لاک شدہ کٹنگ استعمال کرتا ہے۔ مالک لاک بدل سکتا ہے۔');
  A('afloat.t_size','Size','سائز');
  A('afloat.t_cut','Cut (final)','کٹنگ (حتمی)');
  A('afloat.t_recv','QC received','کیو سی وصول');
  A('afloat.t_diff','Difference','فرق');
  A('afloat.t_total','Total','کل');
  A('afloat.legacy','{n} units were received through the old Packing page before this tab existed. They are not counted here.','{n} یونٹس اس ٹیب سے پہلے پرانے پیکنگ پیج سے وصول ہوئے۔ یہاں گنے نہیں گئے۔');
  A('afloat.lots_none','No lot received yet.','ابھی کوئی لاٹ وصول نہیں ہوئی۔');
  A('afloat.lot_legacy','adopted from the old Packing page','پرانے پیکنگ پیج سے لیا گیا');
  A('afloat.a_lock','Lock cut now','ابھی کٹنگ لاک کریں');
})();
/* ── QC6 (15 Oct 2026): the lot stamps, the day-and-time stamps, the
   immutable-entry rule, the classic Final QC refusal and the old Packing ▸ Receiving pointer. The Urdu was written by Claude and has NOT
   been read by an Urdu speaker: every row is review:true. ── */
(function(){
  const A=function(k,en,ur){_phI18nAdd(k,en,ur,true);};
  A('afloat.stamp_by','{stamp} by {who}','{stamp}، {who}');
  A('afloat.lot_head','Lot #{n} · {when}','لاٹ #{n} · {when}');
  A('afloat.lot_body','{n} pcs delivered to QC: {list}','{n} پیس کیو سی کو دیے: {list}');
  A('afloat.lot_day','delivered on {day}','{day} کو دیے');
  A('afloat.lot_voided','void · {when} · {why}','منسوخ · {when} · {why}');
  A('afloat.rx_saving','Saving…','محفوظ ہو رہا ہے…');
  A('afloat.rx_gone','This PO cannot receive units now (it was closed, or its data could not be read). Nothing was saved.','یہ پی او ابھی یونٹس وصول نہیں کر سکتا (بند ہو گیا یا ڈیٹا نہیں پڑھا جا سکا)۔ کچھ محفوظ نہیں ہوا۔');
  A('afloat.rx_offline','No connection. A lot is saved with a transaction, which cannot be queued — nothing was saved. Try again when the connection is back.','کنکشن نہیں۔ لاٹ ٹرانزیکشن سے محفوظ ہوتی ہے جو قطار میں نہیں رکھی جا سکتی — کچھ محفوظ نہیں ہوا۔ کنکشن واپس آنے پر دوبارہ کوشش کریں۔');
  A('afloat.no_writer','The QC writers are not loaded, so nothing can be saved. Reload the app.','کیو سی لکھنے والے لوڈ نہیں، اس لیے کچھ محفوظ نہیں ہو سکتا۔ ایپ دوبارہ لوڈ کریں۔');
  A('afloat.now_exact','is now exact: {n} of {cut}. It can be closed.','اب پورا ہے: {cut} میں سے {n}۔ بند ہو سکتا ہے۔');
  A('afloat.now_within','is now within 2 %: {n} of {cut}. It can be closed.','اب 2 فیصد کے اندر ہے: {cut} میں سے {n}۔ بند ہو سکتا ہے۔');
  A('afloat.now_over','is now over inside the allowance: {n} of {cut}. It can be closed.','اب گنجائش کے اندر زیادہ ہے: {cut} میں سے {n}۔ بند ہو سکتا ہے۔');
  A('afloat.now_recv','has {n} of {cut}; still expected {list}.','{cut} میں سے {n}؛ ابھی باقی {list}۔');
  A('afloat.now_short','has {n} of {cut} and is SHORT on a size beyond its allowance.','{cut} میں سے {n} اور کسی سائز پر گنجائش سے زیادہ کمی ہے۔');
  A('afloat.now_closed','is closed with {n} of {cut}.','{cut} میں سے {n} کے ساتھ بند ہے۔');
  A('afloat.now_unknown','could not be judged — reload.','جانچا نہیں جا سکا — دوبارہ لوڈ کریں۔');
  A('afloat.err_unknown','Could not save. Nothing was changed. Retry.','محفوظ نہیں ہو سکا۔ کچھ نہیں بدلا۔ دوبارہ کوشش کریں۔');
  A('afloat.err_permission_v','{why} Nothing was saved.','{why} کچھ محفوظ نہیں ہوا۔');
  A('afloat.err_permission','Refused by the database rules: republish firestore.rules from the repo file, then retry. Nothing was saved.','ڈیٹا بیس قوانین نے روک دیا: ریپو فائل سے firestore.rules دوبارہ شائع کریں، پھر کوشش کریں۔ کچھ محفوظ نہیں ہوا۔');
  A('afloat.dl_lock_t','Lock the cut of {po}?','{po} کی کٹنگ لاک کریں؟');
  A('afloat.dl_lock_q','Lock the cut of {po} as final ({n} pcs: {list})? QC will be held to these numbers.','{po} کی کٹنگ حتمی لاک کریں ({n} پیس: {list})؟ کیو سی انہی تعداد پر پرکھا جائے گا۔');
  A('afloat.dl_lock_final','A lock cannot be edited afterwards; only an owner can replace the cut snapshot.','لاک بعد میں بدلا نہیں جا سکتا؛ صرف مالک کٹنگ کی تصویر بدل سکتا ہے۔');
  A('afloat.dl_lock_go','Lock the cut','کٹنگ لاک کریں');
  A('afloat.dl_no','Not yet','ابھی نہیں');
  A('afloat.dl_stale','Someone else changed the reconciliation of {po} just now. The latest copy is loaded below — check it and try again. Nothing was changed.','ابھی کسی اور نے {po} کا ملان بدلا۔ تازہ ترین کاپی نیچے لوڈ ہے — دیکھ کر دوبارہ کوشش کریں۔ کچھ نہیں بدلا۔');
  A('afloat.ok_lock','The cut of {po} is final — locked {when}.','{po} کی کٹنگ حتمی ہے — لاک {when}۔');
  A('afloat.pc_title','QC reconciliation (read-only)','کیو سی ملان (صرف دیکھنے کے لیے)');
  A('afloat.pc_unread','QC reconciliation could not be read — {collection} ({why}). Nothing is shown rather than a guess.','کیو سی ملان پڑھا نہیں جا سکا — {collection} ({why})۔ اندازے کے بجائے کچھ نہیں دکھایا گیا۔');
  A('afloat.pc_st_locked','Open — QC is receiving. Cut locked {when}.','کھلا — کیو سی وصول کر رہا ہے۔ کٹنگ {when} کو حتمی ہوئی۔');
  A('afloat.pc_st_reopened','Reopened — QC is receiving again.','دوبارہ کھولا گیا — کیو سی دوبارہ وصول کر رہا ہے۔');
  A('afloat.pc_st_closed','Closed {when}.','{when} کو بند ہوا۔');
  A('afloat.pc_st_none','No reconciliation record yet.','ابھی ملان کا ریکارڈ نہیں۔');
  A('afloat.pc_lost','Cut {cut}. Lost at a vendor {lost}. Expected {want}.','کٹے {cut}۔ وینڈر پر ضائع {lost}۔ متوقع {want}۔');
  A('afloat.pc_nocut','No cut is recorded for this PO yet.','اس پی او کی کٹنگ ابھی درج نہیں۔');
  A('afloat.pc_capped','Only the first {n} lots were read.','صرف پہلی {n} لاٹس پڑھی گئیں۔');
  A('afloat.pc_readonly','Read-only. Lots are received and the PO is closed in the QC Department.','صرف دیکھنے کے لیے۔ لاٹس کیو سی ڈیپارٹمنٹ میں وصول اور بند ہوتی ہیں۔');
  A('afloat.cqc_open','Final QC cannot be completed here: {po} has a QC reconciliation that is not closed. QC (Faizan) or a manager closes it in the QC Department once QC has received the cut quantity.','فائنل کیو سی یہاں مکمل نہیں ہو سکتا: {po} کا کیو سی ملان کھلا ہے۔ کیو سی (فیضان) یا منیجر اسے کیو سی ڈیپارٹمنٹ میں کٹنگ وصول ہونے پر بند کرتا ہے۔');
  A('afloat.cqc_skipped','Warning: the QC check for {po} was SKIPPED. po_qc_recon could not be read (the published firestore.rules refused it), so Final QC goes ahead without checking for an open QC reconciliation. Ask Afnan or Ammar to republish firestore.rules from the repo file.','انتباہ: {po} کی کیو سی جانچ چھوڑ دی گئی۔ po_qc_recon پڑھا نہیں جا سکا (شائع شدہ firestore.rules نے روک دیا)، اس لیے فائنل کیو سی کھلے کیو سی ملان کی جانچ کے بغیر ہو رہا ہے۔ عفنان یا عمار سے کہیں کہ firestore.rules ریپو کی فائل سے دوبارہ شائع کریں۔');
  A('afloat.cqc_unknown','Final QC was not completed: the QC reconciliation of {po} could not be checked (no connection?). Retry when online.','فائنل کیو سی مکمل نہیں ہوا: {po} کا کیو سی ملان جانچا نہیں جا سکا (کنکشن؟)۔ آن لائن ہو کر دوبارہ کوشش کریں۔');
  A('afloat.pack_title','Receiving moved to the QC Department','وصولی کیو سی ڈیپارٹمنٹ میں منتقل ہو گئی',true);
  A('afloat.pack_body','Units handed to QC are now received in the QC Department ▸ Live POs, one lot per delivery, against each PO\'s final cut (2 % tolerance). This page no longer takes receipts for you.','کیو سی کو دیے گئے یونٹس اب کیو سی ڈیپارٹمنٹ ▸ لائیو پی او میں، ہر ترسیل ایک لاٹ، ہر پی او کی حتمی کٹنگ کے مقابلے میں (2 فیصد گنجائش) وصول ہوتے ہیں۔ یہ صفحہ اب آپ کے لیے وصولی نہیں لیتا۔');
  A('afloat.pack_btn','Open QC Department ▸ Live POs','کیو سی ڈیپارٹمنٹ ▸ لائیو پی او کھولیں',true);
})();
/* ── QC7 (15 Oct 2026): the manager overrides the QC Department offers -- Replace the cut snapshot…, Adopt old receipts. The Urdu was written by Claude and has NOT been read by an Urdu
   speaker: every row is review:true. ── */
(function(){
  const A=function(k,en,ur){_phI18nAdd(k,en,ur,true);};
  A('afloat.legacy_adopted','{n} units from the old Packing page were adopted into the QC lots (they are counted here once).','پرانے پیکنگ پیج کے {n} یونٹس کیو سی لاٹس میں لے لیے گئے (یہاں ایک بار گنے جاتے ہیں)۔');
  A('afloat.a_relock','Replace the cut snapshot…','کٹنگ کی تصویر بدلیں…');
  A('afloat.a_adopt','Adopt old receipts as lot #{n}','پرانی وصولیاں لاٹ #{n} کے طور پر لیں');
  A('afloat.why_ov_full','This reconciliation already holds the most overrides it can keep; no more can be recorded.','اس ملان میں تبدیلیوں کی حد پوری ہو چکی؛ مزید درج نہیں ہو سکتیں۔');
  A('afloat.why_relock_owner','The PO\'s recorded cut differs from the lock. Only an owner (Afnan or Ammar) can replace the cut snapshot.','پی او کی درج کٹنگ لاک سے مختلف ہے۔ کٹنگ کی تصویر صرف مالک (افنان یا عمار) بدل سکتا ہے۔');
  A('afloat.cause_cutting_miscount','Cutting miscount','کٹنگ میں غلط گنتی');
  A('afloat.cause_lost_in_line','Lost in the line','لائن میں گم');
  A('afloat.cause_damaged_before_qc','Damaged before QC','کیو سی سے پہلے خراب');
  A('afloat.cause_other','Other','دیگر');
  A('afloat.cause_unknown','{c}','{c}');
  A('afloat.now_awaiting','has nothing received yet (cut {cut}).','ابھی کچھ وصول نہیں ہوا (کٹنگ {cut})۔');
  A('afloat.ov_relock_t','Replace the cut snapshot of {po}?','{po} کی کٹنگ کی تصویر بدلیں؟');
  A('afloat.ov_adopt_t','Adopt the old Packing receipts of {po}?','{po} کی پرانی پیکنگ وصولیاں لیں؟');
  A('afloat.ov_step_one','Step 1 of 2 · read what is being accepted, then give the cause and the reason','مرحلہ 1 از 2 · دیکھیں کیا قبول ہو رہا ہے، پھر وجہ کی قسم اور وجہ لکھیں');
  A('afloat.ov_step_one_reason','Step 1 of 2 · read what is being accepted, then give the reason','مرحلہ 1 از 2 · دیکھیں کیا قبول ہو رہا ہے، پھر وجہ لکھیں');
  A('afloat.ov_step_two','Step 2 of 2 · confirm — nothing is saved until you press the button below','مرحلہ 2 از 2 · تصدیق — نیچے کا بٹن دبانے تک کچھ محفوظ نہیں ہوتا');
  A('afloat.ov_relock_lead','Replace the locked cut of {po} with the cut now recorded on the PO:','{po} کی لاک شدہ کٹنگ کو پی او پر اب درج کٹنگ سے بدلیں:');
  A('afloat.ov_c_locked','Locked now','ابھی لاک');
  A('afloat.ov_c_recorded','Recorded on the PO','پی او پر درج');
  A('afloat.ov_c_change','Change','فرق');
  A('afloat.ov_c_adopt','Units adopted','لیے گئے یونٹس');
  A('afloat.ov_relock_before','Now: {po} {txt}','ابھی: {po} {txt}');
  A('afloat.ov_relock_after','After the replacement: {po} {txt}','بدلنے کے بعد: {po} {txt}');
  A('afloat.ov_relock_lots','The lots already received are NOT changed: {n} lots, {pcs} pcs stay exactly as saved — only the figure they are compared with changes.','پہلے سے وصول لاٹس نہیں بدلتیں: {n} لاٹس، {pcs} پیس جیسے محفوظ تھے ویسے ہی رہیں گے — صرف وہ عدد بدلے گا جس سے ان کا موازنہ ہوتا ہے۔');
  A('afloat.ov_relock_how','The new figures are the cut recorded on the PO itself; nothing on this screen types a cut.','نئے عدد خود پی او پر درج کٹنگ ہیں؛ اس اسکرین پر کٹنگ نہیں لکھی جاتی۔');
  A('afloat.ov_relock_effect','The old and the new cut are kept in the overrides list and in the PO\'s history, and {told} are told on their bell.','پرانی اور نئی کٹنگ تبدیلیوں کی فہرست اور پی او کی تاریخ میں رہیں گی، اور {told} کو گھنٹی پر بتایا جائے گا۔');
  A('afloat.ov_relock_reason','Cause: {cause}. {why}','وجہ کی قسم: {cause}۔ {why}');
  A('afloat.ov_adopt_lead','Adopt the {n} units received through the old Packing page on {po} as lot #{seq}:','{po} پر پرانے پیکنگ پیج سے وصول {n} یونٹس کو لاٹ #{seq} کے طور پر لیں:');
  A('afloat.ov_adopt_receipts','From {k} old receipts. Only receipts not adopted before are taken; none is ever counted twice.','{k} پرانی وصولیوں سے۔ صرف وہی لی جاتی ہیں جو پہلے نہیں لی گئیں؛ کوئی دو بار نہیں گنی جاتی۔');
  A('afloat.ov_adopt_lock','This is the first lot of {po}: it also locks the cut as final ({list}).','یہ {po} کی پہلی لاٹ ہے: اس سے کٹنگ بھی حتمی لاک ہو جائے گی ({list})۔');
  A('afloat.ov_adopt_after','After the adoption: {po} {txt}','لینے کے بعد: {po} {txt}');
  A('afloat.ov_adopt_final','This is permanent: the lot is saved as “from the old Packing page” and cannot be edited; a manager can only void it, with a reason. The old receipts stay on the PO.','یہ مستقل ہے: لاٹ “پرانے پیکنگ پیج سے” کے طور پر محفوظ ہوگی اور بدلی نہیں جا سکتی؛ منیجر صرف وجہ کے ساتھ منسوخ کر سکتا ہے۔ پرانی وصولیاں پی او پر رہیں گی۔');
  A('afloat.ov_continue','Continue','آگے');
  A('afloat.ov_back','Back','واپس');
  A('afloat.ov_relock_go','Yes, replace the cut snapshot','ہاں، کٹنگ کی تصویر بدلیں');
  A('afloat.ov_adopt_go','Yes, adopt them','ہاں، انہیں لیں');
  A('afloat.ov_cause','Cause','وجہ کی قسم');
  A('afloat.ov_cause_pick','Choose a cause…','وجہ کی قسم چنیں…');
  A('afloat.ov_reason','Reason (at least {n} characters)','وجہ (کم از کم {n} حروف)');
  A('afloat.ov_sum_cause','Cause: {cause}','وجہ کی قسم: {cause}');
  A('afloat.ov_sum_final','This is recorded with your name and the time, and cannot be edited afterwards.','یہ آپ کے نام اور وقت کے ساتھ درج ہوگا اور بعد میں بدلا نہیں جا سکتا۔');
  A('afloat.ov_cause_missing','Choose a cause from the list.','فہرست سے وجہ کی قسم چنیں۔');
  A('afloat.ov_reason_short','A reason of at least {n} characters is needed.','کم از کم {n} حروف کی وجہ ضروری ہے۔');
  A('afloat.ov_gone','This cannot be done on this PO now (it changed, or you may not do it). Nothing was changed.','یہ اس پی او پر ابھی نہیں ہو سکتا (یہ بدل گیا، یا آپ کو اجازت نہیں)۔ کچھ نہیں بدلا۔');
  A('afloat.ov_offline','No connection. This is saved with a transaction, which cannot be queued — nothing was changed. Try again when the connection is back.','کنکشن نہیں۔ یہ ٹرانزیکشن سے محفوظ ہوتا ہے جو قطار میں نہیں رکھی جا سکتی — کچھ نہیں بدلا۔ کنکشن واپس آنے پر دوبارہ کوشش کریں۔');
  A('afloat.ok_relock','The cut snapshot of {po} was replaced — {when}. The locked cut is now {list} ({n} pcs); {po} {after} {told} were told.','{po} کی کٹنگ کی تصویر بدل دی گئی — {when}۔ لاک کٹنگ اب {list} ({n} پیس)؛ {po} {after} {told} کو بتایا گیا۔');
  A('afloat.ok_adopt','{n} units from the old Packing page are now lot #{seq} — {when}. {po} {after}','پرانے پیکنگ پیج کے {n} یونٹس اب لاٹ #{seq} ہیں — {when}۔ {po} {after}');
})();

/* ── PO flow redesign, Phase 2: flow:2 words (the PO data-entry model). The Urdu below was written by Claude and has NOT been read
   by an Urdu speaker: every row is review:true. ── */
(function(){
  const A=function(k,en,ur){_phI18nAdd(k,en,ur,true);};
  A('ov.t_not_started','Not started (drafts / reserved)','شروع نہیں ہوئے (ڈرافٹ / ریزرو)');
  A('ov.t_not_started_sub','drafts waiting for data entry, and reserve orders not released','ڈیٹا انٹری کے منتظر ڈرافٹ اور ریلیز نہ ہوئے ریزرو پی او');
})();

/* ── PO flow redesign, Phase 3: the data-entry screen (js/po-entry.js). The Urdu below was written by Claude and has NOT been read by an
   Urdu speaker: every row is review:true. ── */
(function(){
  const A=function(k,en,ur){_phI18nAdd(k,en,ur,true);};
  A('poe.add','Add','شامل کریں');
  A('poe.add_selected','Add the ticked rolls','نشان زدہ رولز شامل کریں');
  A('poe.approve_variance','Approve this cut quantity','کٹنگ کی کمی بیشی منظور کریں');
  A('poe.ask_variance','Ask a manager to approve this cut','منیجر سے اس کٹنگ کی منظوری مانگیں');
  A('poe.back','← PO page','← پی او پیج');
  A('poe.back_edit','Back to editing','واپس ترمیم پر');
  A('poe.c_hold','On hold','ہولڈ پر');
  A('poe.c_overdue','Overdue','تاخیر');
  A('poe.chk_bad','Not a bundle list','بنڈل فہرست درست نہیں');
  A('poe.chk_need_pieces','Type the pieces first','پہلے پیس لکھیں');
  A('poe.chk_need_split','Bundles needed','بنڈل درکار');
  A('poe.chk_none','—','—');
  A('poe.chk_left','{a} of {b} in bundles, {d} left','{b} میں سے {a} بنڈلوں میں، {d} باقی');
  A('poe.chk_ok','{a} of {b} in bundles ({n})','{b} میں سے {a} بنڈلوں میں ({n})');
  A('poe.chk_over','{a} in bundles, {d} more than were cut','{a} بنڈلوں میں، کٹے ہوئے سے {d} زیادہ');
  A('poe.confirm_make','Make it live','لائیو کریں');
  A('poe.odd_weight','{g} g a piece. Is that right?','فی پیس {g} گرام۔ کیا یہ درست ہے؟');
  A('poe.odd_avg','Earlier cuts of this article used about {g} g a piece. Check the weight used ({kg} kg) and the pieces ({n}).','اس آرٹیکل کی پہلی کٹنگ میں فی پیس تقریباً {g} گرام لگا۔ استعمال شدہ وزن ({kg} کلو) اور پیس ({n}) دیکھ لیں۔');
  A('poe.odd_first','Check the weight used ({kg} kg) and the pieces ({n}).','استعمال شدہ وزن ({kg} کلو) اور پیس ({n}) دیکھ لیں۔');
  A('poe.odd_yes','Yes, it is right. Make it live','جی ہاں، درست ہے۔ لائیو کریں');
  A('poe.confirm_text','Yes, make {po} live. This cannot be undone.','جی ہاں، {po} کو لائیو کریں۔ یہ واپس نہیں ہو سکتا۔');
  A('poe.cut_aria','Pieces cut, size {size}','کٹے ہوئے پیس، سائز {size}');
  A('poe.cut_head','ACTUAL CUT - RECORDED IN THE SYSTEM BY {by}','اصل کٹنگ - {by} نے سسٹم میں درج کی');
  A('poe.done','done','مکمل');
  A('poe.due','Due {when}','آخری وقت {when}');
  A('poe.fabric_used','FABRIC USED','استعمال شدہ کپڑا');
  A('poe.g_bundles','Bundles','بنڈل');
  A('poe.g_fabric','Fabric','کپڑا');
  A('poe.g_master','Cutting master','کٹنگ ماسٹر');
  A('poe.g_pieces','Pieces','پیس');
  A('poe.g_sizes','Sizes','سائز');
  A('poe.g_weight','Weight used','استعمال شدہ وزن');
  A('poe.gate_in','{pct}% of the order, inside {min}-{max}.','آرڈر کا {pct}%، حد {min}-{max} کے اندر۔');
  A('poe.gate_open','A manager approved any quantity for this PO.','منیجر نے اس پی او کے لیے کوئی بھی مقدار منظور کی ہے۔');
  A('poe.part',"{a} of {b} cut, {n} to go. Add the next day's cut, or ask for approval to finish short.",'{b} میں سے {a} کٹ گئے، {n} باقی۔ اگلے دن کی کٹنگ شامل کریں، یا کم پر ختم کرنے کی منظوری مانگیں۔');
  A('poe.togo','{n} to go','{n} باقی');
  A('poe.ask_short','Ask for approval to finish short','کم پر ختم کرنے کی منظوری مانگیں');
  A('poe.gate_out','{pct}% of the order: outside {min}-{max}. A manager must approve a variance.','آرڈر کا {pct}%: حد {min}-{max} سے باہر۔ منیجر کی منظوری ضروری ہے۔');
  A('poe.guide','Guide','رہنما');
  A('poe.k_article','Article name','آرٹیکل کا نام');
  A('poe.k_avg','Average per unit','فی پیس اوسط');
  A('poe.k_code','Article code','آرٹیکل کوڈ');
  A('poe.k_colour','Fabric colour','کپڑے کا رنگ');
  A('poe.k_fabric2','Second fabric','دوسرا کپڑا');
  A('poe.k_finished','Finished colour','تیار رنگ');
  A('poe.k_layers','Layers','تہیں');
  A('poe.k_notes','Notes','ہدایات');
  A('poe.k_prio','Priority','ترجیح');
  A('poe.k_work','Extra work','اضافی کام');
  A('poe.k_fabric','Fabric name','کپڑے کا نام');
  A('poe.k_issuedby','Issued by','جاری کنندہ');
  A('poe.k_pattern','Pattern / name','پیٹرن / نام');
  A('poe.k_po','PO number','پی او نمبر');
  A('poe.k_qty','Total quantity','کل مقدار');
  A('poe.k_ratio','Ratio','تناسب');
  A('poe.k_sizes','Sizes','سائز');
  A('poe.k_weight','Total weight','کل وزن');
  A('poe.live_help','Opens a summary first. Nothing goes live yet.','پہلے خلاصہ کھلے گا۔ ابھی کچھ لائیو نہیں ہوتا۔');
  A('poe.job_printing','Printing','پرنٹنگ');
  A('poe.job_embroidery','Embroidery','کڑھائی');
  A('poe.job_sublimation','Sublimation','سبلیمیشن');
  A('poe.job_dye','Garment dye','گارمنٹ ڈائی');
  A('poe.job_dye_after','{vendor} ({job}): after stitching. QC makes the gate pass.','{vendor} ({job}): سلائی کے بعد۔ گیٹ پاس کیو سی بنائے گا۔');
  A('poe.job_after_dye','{vendor} ({job}): after the garment dye.','{vendor} ({job}): گارمنٹ ڈائی کے بعد۔');
  A('poe.job_will','A gate pass for {vendor} ({job}) will be made.','{vendor} ({job}) کے لیے گیٹ پاس بنے گا۔');
  A('poe.job_next','{vendor} ({job}): next, after these come back.','{vendor} ({job}): اگلا، جب یہ مال واپس آ جائے۔');
  A('poe.m_scan_po','{po} is a PO sheet, not a roll. Scan the label on the roll.','{po} پی او کا کاغذ ہے، رول نہیں۔ رول کا لیبل اسکین کریں۔');
  A('poe.m_changed','{by} changed {po} after you opened it. It is version {v} now, {n} pieces. Nothing was saved, and what you typed is still here. Print the new sheet, check the sizes, then press Save again.','آپ کے کھولنے کے بعد {by} نے {po} بدل دیا۔ اب یہ ورژن {v} ہے، {n} پیس۔ کچھ محفوظ نہیں ہوا، اور جو آپ نے لکھا وہ یہیں ہے۔ نئی شیٹ پرنٹ کریں، سائز دیکھیں، پھر دوبارہ محفوظ کریں۔');
  A('poe.m_dropped','The bundles for {sizes} do not add up to the pieces cut yet. Save leaves them out until they do.','{sizes} کے بنڈل ابھی کٹے ہوئے پیس کے برابر نہیں۔ برابر ہونے تک وہ محفوظ نہیں ہوتے۔');
  A('poe.m_going_live','Making it live...','لائیو ہو رہا ہے...');
  A('poe.m_live','Live. Gate pass {gp}. The bundles are made.','لائیو ہو گیا۔ گیٹ پاس {gp}۔ بنڈل بن گئے۔');
  A('poe.m_saved','Saved. The rolls are held for this PO.','محفوظ ہوا۔ رولز اس پی او کے لیے روکے گئے۔');
  A('poe.m_saved_norolls','Saved. No roll is held for this PO.','محفوظ ہوا۔ اس پی او کے لیے کوئی رول نہیں روکا گیا۔');
  A('poe.m_saved_dropped','Saved, but not the bundles for {sizes}: they do not add up yet.','محفوظ ہوا، مگر {sizes} کے بنڈل نہیں: وہ ابھی برابر نہیں۔');
  A('poe.m_saving','Saving...','محفوظ ہو رہا ہے...');
  A('poe.m_scan_dup','Roll {code} is already on the list.','رول {code} پہلے سے فہرست میں ہے۔');
  A('poe.m_scan_ambig','{code} matches {n} rolls once spaces and dashes are ignored. Type the full roll code.','{code} خالی جگہ اور ڈیش نظر انداز کرنے پر {n} رولز سے ملتا ہے۔ پورا رول کوڈ لکھیں۔');
  A('poe.m_scan_none','No roll {code} in stock.','اسٹاک میں رول {code} نہیں۔');
  A('poe.m_scan_ok','Roll {code} added.','رول {code} شامل ہوا۔');
  A('poe.m_scan_unavail','Roll {code} is not available (issued or held for another PO).','رول {code} دستیاب نہیں (جاری ہو چکا یا دوسرے پی او کے لیے روکا ہوا)۔');
  A('poe.m_variance_sent','The managers were told.','منیجرز کو بتا دیا گیا۔');
  A('poe.make_live','Data complete: make PO live','ڈیٹا مکمل: پی او لائیو کریں');
  A('poe.master','CUTTING MASTER','کٹنگ ماسٹر');
  A('poe.master_label','Cutting master','کٹنگ ماسٹر');
  A('poe.master_pick','Choose the cutting master','کٹنگ ماسٹر چنیں');
  A('poe.mgr_note','Managers do not type the data. You can put a hold on the PO page; the hold stops it going live.','منیجر ڈیٹا نہیں لکھتے۔ آپ پی او پیج پر ہولڈ لگا سکتے ہیں؛ ہولڈ لائیو ہونے سے روکتا ہے۔');
  A('poe.missing','missing','کمی');
  A('poe.no_rolls','No rolls yet. Scan a roll code or pick from stock below.','ابھی کوئی رول نہیں۔ رول کوڈ اسکین کریں یا نیچے اسٹاک سے چنیں۔');
  A('poe.p_high','High','زیادہ');
  A('poe.p_normal','Normal','عام');
  A('poe.p_urgent','Urgent','فوری');
  A('poe.print_sheet','Print sheet','شیٹ پرنٹ کریں');
  A('poe.w_dye','Garment dye','گارمنٹ ڈائی');
  A('poe.w_none','None','کوئی نہیں');
  A('poe.pick_fabric','...or pick from stock','...یا اسٹاک سے چنیں');
  A('poe.pick_none','Choose a fabric','کپڑا چنیں');
  A('poe.pieces_by_size','PIECES CUT BY SIZE','سائز کے مطابق کٹے پیس');
  A('poe.remove_roll','Remove roll {code}','رول {code} ہٹائیں');
  A('poe.ro_manager','You are looking at this PO. Only Kashif types the data.','آپ یہ پی او دیکھ رہے ہیں۔ ڈیٹا صرف کاشف لکھتے ہیں۔');
  A('poe.ro_phone','Data entry is done on a PC. On a phone this PO is read-only.','ڈیٹا انٹری پی سی پر ہوتی ہے۔ فون پر یہ پی او صرف پڑھنے کے لیے ہے۔');
  A('poe.ro_viewer','Read-only. Only Kashif types the data.','صرف پڑھنے کے لیے۔ ڈیٹا صرف کاشف لکھتے ہیں۔');
  A('poe.roll_gone','Not available','دستیاب نہیں');
  A('poe.roll_held','Held','روکا ہوا');
  A('poe.roll_other_po','Held for another PO','دوسرے پی او کے لیے روکا');
  A('poe.roll_unknown','Not in stock','اسٹاک میں نہیں');
  A('poe.roll_will_hold','Held when saved','محفوظ کرنے پر روکا جائے گا');
  A('poe.s_cancelled','Cancelled','منسوخ');
  A('poe.s_draft','Draft PO','ڈرافٹ پی او');
  A('poe.s_live','Live','لائیو');
  A('poe.s_progress','In progress','جاری');
  A('poe.save','Save','محفوظ کریں');
  A('poe.saved','Saved','محفوظ');
  A('poe.scan_label','Scan a roll code, then press Enter','رول کوڈ اسکین کریں، پھر Enter دبائیں');
  A('poe.scan_ph','Roll code','رول کوڈ');
  A('poe.split_aria','Bundles, size {size}','بنڈل، سائز {size}');
  A('poe.last_off','Remove last','آخری ہٹائیں');
  A('poe.last_off_aria','Remove the last bundle of size {size}','سائز {size} کا آخری بنڈل ہٹائیں');
  A('poe.split_hint','Bundles: type the pieces in each one. Enter starts the next bundle.','بنڈل: ہر بنڈل کے پیس لکھیں۔ Enter سے اگلا بنڈل شروع ہوتا ہے۔');
  A('poe.sum_bundles','Bundles','بنڈل');
  A('poe.sum_master','Cutting master','کٹنگ ماسٹر');
  A('poe.sum_pieces','Total pieces','کل پیس');
  A('poe.sum_rolls','Rolls and weight','رولز اور وزن');
  A('poe.sum_title','Summary: check before going live','خلاصہ: لائیو سے پہلے دیکھیں');
  A('poe.t_avg','Average / piece','اوسط / پیس');
  A('poe.t_cut','Cut','کٹے');
  A('poe.t_ordered','Ordered','آرڈر');
  A('poe.t_used','Fabric used','استعمال شدہ کپڑا');
  A('poe.th_bundles','Pieces in each bundle','ہر بنڈل کے پیس');
  A('poe.th_check','Sum check','جمع کی جانچ');
  A('poe.th_code','Roll code','رول کوڈ');
  A('poe.th_cut','Pieces cut','کٹے پیس');
  A('poe.th_fabric','Fabric','کپڑا');
  A('poe.th_full','Full weight','پورا وزن');
  A('poe.th_left','Left','باقی');
  A('poe.th_ordered','Ordered','آرڈر');
  A('poe.th_size','Size','سائز');
  A('poe.th_status','Status','حالت');
  A('poe.th_used','Used','استعمال');
  A('poe.total','Total','کل');
  A('poe.unsaved','Unsaved changes','غیر محفوظ تبدیلیاں');
  A('poe.var_reason_ph','Reason for the variance','کمی بیشی کی وجہ');
  A('poe.why_gate','The cut is outside the allowed range. A manager must approve a variance.','کٹنگ مقررہ حد سے باہر ہے۔ منیجر کی منظوری ضروری ہے۔');
  A('poe.why_hold','A manager has put this PO on hold. It cannot go live until the hold is lifted.','منیجر نے اس پی او پر ہولڈ لگایا ہے۔ ہولڈ ہٹنے تک یہ لائیو نہیں ہو سکتا۔');
  A('poe.why_incomplete','Something is still missing. See the guide.','ابھی کچھ باقی ہے۔ رہنما دیکھیں۔');
  A('poe.why_unsaved','Save your changes first.','پہلے تبدیلیاں محفوظ کریں۔');
  A('poe.yes_live','Yes, make it live','جی ہاں، لائیو کریں');
})();

/* ── Cutting, the sheet of a PO and the finished PO (js/ph-mod-cutting.js, js/po-sheet.js, js/po-entry.js). The Urdu was written by Claude and has NOT
   been read by an Urdu speaker: every row is review:true. ── */
(function(){
  const A=function(k,en,ur){_phI18nAdd(k,en,ur,true);};
  A('cutting.scan_ph','Scan a PO, or type its number, article or name','پی او اسکین کریں، یا نمبر، آرٹیکل یا نام لکھیں');
  A('cutting.refresh','Refresh','تازہ کریں');
  A('cutting.todo','To cut · {n}','کاٹنے ہیں · {n}');
  A('cutting.todo_none','Nothing is waiting to be cut.','کاٹنے کے لیے کچھ نہیں۔');
  A('cutting.cut','Cut · {n}','کٹ چکے · {n}');
  A('cutting.cut_none','Nothing has been cut yet.','ابھی کچھ نہیں کٹا۔');
  A('cutting.no_match','Nothing here fits what is typed.','لکھے ہوئے سے کچھ نہیں ملتا۔');
  A('cutting.older','Show older','پرانے دکھائیں');
  A('cutting.pieces','pieces','پیس');
  A('cutting.waiting','Waiting','انتظار میں');
  A('cutting.started','Started','شروع ہو چکا');
  A('cutting.started_n','Started, {a} of {b}','شروع، {b} میں سے {a}');
  A('cutting.late_n','Late, {a} of {b}','تاخیر، {b} میں سے {a}');
  A('cutting.late','Late','تاخیر');
  A('cutting.hold','On hold: {why}','روکا ہوا: {why}');
  A('cutting.cut_on','Cut {day}','کٹا {day}');
  A('cutting.open','Open','کھولیں');
  A('cutting.sheet','Open sheet','شیٹ کھولیں');
  A('cutting.many','{n} POs fit. Type a little more, or pick one below.','{n} پی او ملتے ہیں۔ کچھ اور لکھیں، یا نیچے سے چنیں۔');
  A('cutting.none','No PO fits {q}.','{q} سے کوئی پی او نہیں ملا۔');
  A('cutting.offline','{po} is not on this screen and could not be read. Check the internet, then scan again.','{po} اس اسکرین پر نہیں اور پڑھا نہیں جا سکا۔ انٹرنیٹ دیکھیں، پھر دوبارہ اسکین کریں۔');
  A('cutting.old','{po} was made the old way. Its cut is on the PO page.','{po} پرانے طریقے سے بنا تھا۔ اس کی کٹنگ پی او پیج پر ہے۔');
  A('cutting.open_page','Open the PO page','پی او پیج کھولیں');
  A('cutting.st_cancelled','{po} is cancelled.','{po} منسوخ ہے۔');
  A('cutting.st_other','{po} cannot be cut from here.','{po} یہاں سے نہیں کاٹا جا سکتا۔');
  A('cutting.no_refresh','The new list could not be read. This is the list from before.','نئی فہرست پڑھی نہیں جا سکی۔ یہ پہلے والی فہرست ہے۔');
  A('cutting.loading','Loading the POs...','پی اوز لوڈ ہو رہے ہیں...');
  A('cutting.no_pos','The POs could not be read. Reload the page.','پی اوز پڑھے نہیں جا سکے۔ صفحہ دوبارہ کھولیں۔');
  A('poe.back_list','← All POs','← تمام پی او');
  A('poe.start','Start entering the cut','کٹنگ درج کرنا شروع کریں');
  A('poe.continue','Continue','جاری رکھیں');
  A('poe.see_entry','See the entry','اندراج دیکھیں');
  A('poe.see_sheet','See the sheet','شیٹ دیکھیں');
  A('poe.show_newest','Show the newest','تازہ ترین دکھائیں');
  A('poe.m_newer','Somebody saved this PO after you opened it.','آپ کے کھولنے کے بعد کسی نے یہ پی او محفوظ کیا۔');
  A('poe.m_keep_old','This computer still has numbers typed on {when} that were never saved. The PO was saved again after that.','اس کمپیوٹر پر {when} کو لکھے ہوئے نمبر ہیں جو محفوظ نہیں ہوئے تھے۔ اس کے بعد پی او دوبارہ محفوظ ہو چکا ہے۔');
  A('poe.keep_use','Use the typed numbers','لکھے ہوئے نمبر استعمال کریں');
  A('poe.keep_drop','Throw them away','انہیں ہٹا دیں');
  A('poe.m_kept','These numbers were typed on {when} and are not saved yet. Press Save.','یہ نمبر {when} کو لکھے گئے تھے اور ابھی محفوظ نہیں۔ محفوظ کریں دبائیں۔');
  A('poe.m_old_copy','The newest copy could not be read. Check the internet before you save.','تازہ ترین کاپی پڑھی نہیں جا سکی۔ محفوظ کرنے سے پہلے انٹرنیٹ دیکھیں۔');
  A('poe.m_gone','This PO is no longer there.','یہ پی او اب موجود نہیں۔');
  A('poe.m_saved_more','Saved. What you typed while it was saving is not saved yet: press Save again.','محفوظ ہوا۔ محفوظ ہوتے وقت جو لکھا وہ ابھی محفوظ نہیں: دوبارہ محفوظ کریں دبائیں۔');
  A('poe.late_activity','The PO is live. Only its line in the activity list was not written.','پی او لائیو ہے۔ صرف سرگرمی کی فہرست میں اس کی لائن نہیں لکھی گئی۔');
  A('poe.late_embellishment','The PO is live, but the embellishment board was not told. Tell the printing side. ({why})','پی او لائیو ہے، مگر ایمبیلشمنٹ بورڈ کو نہیں بتایا گیا۔ پرنٹنگ والوں کو بتائیں۔ ({why})');
  A('poe.late_vendor','The PO is live, but the date the vendor should bring it back was not noted.','پی او لائیو ہے، مگر وینڈر کی واپسی کی تاریخ درج نہیں ہوئی۔');
  A('poe.late_passes','The PO is live. Its gate passes could not be read: press Refresh.','پی او لائیو ہے۔ اس کے گیٹ پاس پڑھے نہیں جا سکے: تازہ کریں دبائیں۔');
  A('poe.job_at','{job} · {vendor}','{job} · {vendor}');
  A('poe.odd_fabric','Not the fabric of this PO','اس پی او کا کپڑا نہیں');
  A('poe.odd_colour','Not the colour of this PO','اس پی او کا رنگ نہیں');
  A('poe.k_master','Cutting master','کٹنگ ماسٹر');
  A('pov.drawing','Drawing the sheet...','شیٹ بن رہی ہے...');
  A('pov.no_draw','The sheet could not be drawn here. These are its facts. Print sheet still works.','شیٹ یہاں نہیں بن سکی۔ یہ اس کی معلومات ہیں۔ شیٹ پرنٹ اب بھی کام کرتا ہے۔');
  A('pov.no_sheet','This PO was made before sheets had versions. These are its facts.','یہ پی او شیٹ کے ورژن سے پہلے بنا تھا۔ یہ اس کی معلومات ہیں۔');
  A('pov.print_never','This sheet has not been printed yet.','یہ شیٹ ابھی پرنٹ نہیں ہوئی۔');
  A('pov.print_old','The PO changed after the last print ({when}, {by}). The paper on the floor is old: print the sheet again.','آخری پرنٹ ({when}، {by}) کے بعد پی او بدل گیا۔ فلور پر کاغذ پرانا ہے: شیٹ دوبارہ پرنٹ کریں۔');
  A('pov.print_ok','Printed {when} by {by}. The paper is up to date.','{when} کو {by} نے پرنٹ کی۔ کاغذ تازہ ہے۔');
  A('pov.cut_on','Cut on','کٹنگ کی تاریخ');
  A('pov.by','Entered by','درج کرنے والا');
  A('pov.th_diff','Difference','فرق');
  A('pov.n_bundles','{n} bundles','{n} بنڈل');
  A('pov.each','{n} a piece','{n} فی پیس');
  A('pov.no_rolls','No rolls were written on this PO.','اس پی او پر کوئی رول درج نہیں۔');
  A('pov.papers','Papers','کاغذات');
  A('pov.print','Print','پرنٹ کریں');
  A('pov.final_po','Final PO','حتمی پی او');
  A('pov.fabric_pass','Fabric gate pass','کپڑے کا گیٹ پاس');
  A('pov.job_pass','{job} gate pass · {vendor}','{job} گیٹ پاس · {vendor}');
  A('pov.reading','Reading...','پڑھا جا رہا ہے...');
  A('pov.not_read','Could not be read','پڑھا نہیں جا سکا');
  A('pov.passes_failed','The gate passes could not be read.','گیٹ پاس پڑھے نہیں جا سکے۔');
  A('pov.after','After these come back from {vendor}','جب یہ {vendor} سے واپس آئیں');
  A('pov.dye_next','Next: garment dye, after stitching','اگلا: گارمنٹ ڈائی، سلائی کے بعد');
  A('pov.dye_ready','QC received {n} pieces and they can go','کیو سی کو {n} پیس مل گئے اور جا سکتے ہیں');
  A('pov.before_out','Sent before, not back yet{pass}','پہلے بھیجا گیا، ابھی واپس نہیں آیا{pass}');
  A('pov.before_back','Sent before, back{pass}','پہلے بھیجا گیا، واپس آ گیا{pass}');
  A('pov.not_made','Not made yet','ابھی نہیں بنا');
  A('pov.ask_qc','Ready to go. QC or a manager makes this pass.','جانے کے لیے تیار۔ یہ پاس کیو سی یا منیجر بناتے ہیں۔');
  A('pov.more','{n} more pieces came back and can go','مزید {n} پیس واپس آ گئے اور جا سکتے ہیں');
  A('pov.back','{n} pieces came back and can go','{n} پیس واپس آ گئے اور جا سکتے ہیں');
  A('pov.print_all','Print all in one PDF','سب ایک پی ڈی ایف میں پرنٹ کریں');
  A('pov.you','You','آپ');
  A('pov.old_v','{who} printed version {a}. It is now version {v}. Print again.','{who} نے ورژن {a} پرنٹ کیا تھا۔ اب ورژن {v} ہے۔ دوبارہ پرنٹ کریں۔');
  A('pov.old_qty','{who} printed version {a}. It is now version {v}: {p} to {n} pieces. Print again.','{who} نے ورژن {a} پرنٹ کیا تھا۔ اب ورژن {v} ہے: {p} کی جگہ {n} پیس۔ دوبارہ پرنٹ کریں۔');
  A('pov.odd','Roll {code}: {why}','رول {code}: {why}');
  A('pov.by_day','CUT DAY BY DAY','روزانہ کی کٹنگ');
  A('cutting.typed','Typed, not saved','لکھا ہوا، محفوظ نہیں');
  A('poe.day','Day','دن');
  A('poe.day_by','By','از');
  A('poe.day_add',"Add today's cut",'آج کی کٹنگ شامل کریں');
  A('poe.day_remove','Remove the cut of {day}','{day} کی کٹنگ ہٹائیں');
  A('poe.roll_1','1 roll','1 رول');
  A('poe.roll_n','{n} rolls','{n} رولز');
  A('poe.pct','{pct}% of the order','آرڈر کا {pct}%');
  A('poe.pct_range','{pct}% of the order ({min}-{max} allowed)','آرڈر کا {pct}% ({min}-{max} تک اجازت)');
  A('poe.use_bad','Type a weight above 0','0 سے زیادہ وزن لکھیں');
  A('poe.use_big','The roll has only {w} {unit}','رول میں صرف {w} {unit} ہے');
  A('poe.var_n','{a} of {b} pieces are cut ({pct}%)','{b} میں سے {a} پیس کٹے ({pct}%)');
  A('pov.make','Make gate pass','گیٹ پاس بنائیں');
})();

/* ── Stitching (js/ph-mod-stitching.js, js/stitch-core.js, js/stitch-save.js). The Urdu was written by Claude and has NOT been read by an Urdu speaker: every row is review:true. ── */
(function(){
  const A=function(k,en,ur){_phI18nAdd(k,en,ur,true);};
  A('shell.tab_stitching','Stitching','سلائی');
  A('stc.tab_urgent','Urgent units','فوری پیس');
  A('stc.tab_sew','To sew','سلائی');
  A('stc.tab_labels','Labels','لیبل');
  A('stc.tab_repairs','Repairs','مرمت');
  A('stc.tab_qc','At QC','کیو سی کے پاس');
  A('stc.tab_output','Output','روزانہ کام');
  A('stc.lot_sew','Sewing','سلائی');
  A('stc.lot_labels','Labels','لیبل');
  A('stc.here','Here now ({n})','ابھی یہاں ({n})');
  A('stc.coming','Not here yet ({n})','ابھی نہیں آئے ({n})');
  A('stc.none_sew','No PO is waiting to be sewn.','سلائی کے لیے کوئی پی او نہیں۔');
  A('stc.none_labels','No PO is waiting for labels. A garment dye PO comes here when it is back.','لیبل کے لیے کوئی پی او نہیں۔ گارمنٹ ڈائی والا پی او واپس آنے پر یہاں آتا ہے۔');
  A('stc.none_repairs','QC has marked no pieces for repair.','کیو سی نے مرمت کے لیے کوئی پیس نہیں لکھا۔');
  A('stc.none_output','Nothing was written on these days.','ان دنوں میں کچھ نہیں لکھا گیا۔');
  A('stc.none_dates','No PO for these days. Choose other dates.','ان تاریخوں کا کوئی پی او نہیں۔ دوسری تاریخ چنیں۔');
  A('stc.hidden_n','{n} not received yet have no start date: choose All to see them.','{n} ابھی وصول نہیں ہوئے، ان کی شروع کی تاریخ نہیں: دیکھنے کے لیے «سب» چنیں۔');
  A('stc.at_qc_n','All handed over to QC ({n})','سب کیو سی کو دے دیے ({n})');
  A('stc.first_n','The first {n} of {all} are shown. Choose fewer days to see the rest.','{all} میں سے پہلے {n} نظر آ رہے ہیں۔ باقی کے لیے کم دن چنیں۔');
  A('stc.repairs_note','QC marked these pieces for repair. Give them back to QC when they are done; QC writes that they are back.','کیو سی نے یہ پیس مرمت کے لیے لکھے ہیں۔ ٹھیک کر کے کیو سی کو واپس دیں؛ واپسی کیو سی لکھتا ہے۔');
  A('stc.repairs_n','To repair: {n} pieces','مرمت کے لیے: {n} پیس');
  A('stc.k_rafu','Rafu','رفو');
  A('stc.k_alteration','Alteration','آلٹریشن');
  A('stc.came','Sent here','یہاں بھیجے');
  A('stc.received','Received','وصول');
  A('stc.stitched','Stitched','سلے ہوئے');
  A('stc.labels_on','Labels on','لیبل لگ گئے');
  A('stc.waiting','Stitched, waiting','سل گئے، رکھے ہیں');
  A('stc.handed','Handed to QC','کیو سی کو دیے');
  A('stc.damaged','Damaged','خراب');
  A('stc.sewing','Still sewing','سلائی میں');
  A('stc.still_here','Still here','ابھی یہاں');
  A('stc.pieces','Pieces','پیس');
  A('stc.total','Total','کل');
  A('stc.size','Size','سائز');
  A('stc.day','Day','دن');
  A('stc.po','PO','پی او');
  A('stc.start','Start','شروع');
  A('stc.last_drop','Last to QC','آخری کیو سی کو');
  A('stc.days','Work days','کام کے دن');
  A('stc.pace','Pieces a day','روزانہ پیس');
  A('stc.one_day','1 work day','کام کا 1 دن');
  A('stc.n_days','{n} work days','کام کے {n} دن');
  A('stc.day_n','Work day {n}','کام کا دن {n}');
  A('stc.stitched_n','{n} stitched','{n} سل گئے');
  A('stc.a_day','{n} pieces a day','روزانہ {n} پیس');
  A('stc.more_day','about 1 work day more at this pace','اس رفتار سے کام کا تقریباً 1 دن اور');
  A('stc.more_days','about {n} work days more at this pace','اس رفتار سے کام کے تقریباً {n} دن اور');
  A('stc.t_start','Received {day}','{day} کو وصول');
  A('stc.t_first','First to QC {day}','{day} کو پہلی بار کیو سی');
  A('stc.t_last','All to QC {day}','{day} کو سب کیو سی');
  A('stc.k_colour','Colour','رنگ');
  A('stc.k_fabric','Fabric','کپڑا');
  A('stc.k_pieces','Pieces','پیس');
  A('stc.k_cut','Cut','کٹائی');
  A('stc.k_outside','Outside work','باہر کا کام');
  A('stc.k_made','Made by','بنایا');
  A('stc.k_due','Due','آخری تاریخ');
  A('stc.k_notes','Notes','نوٹ');
  A('stc.ordered_cut','{a} ordered, {b} cut','{a} آرڈر، {b} کٹے');
  A('stc.cut_n','{b} cut','{b} کٹے');
  A('stc.job_back','{job}, {vendor}: back {day}','{job}، {vendor}: واپس {day}');
  A('stc.job_out','{job}, {vendor}: still there {day}','{job}، {vendor}: ابھی وہیں {day}');
  A('stc.job_next','{job}, {vendor}: not sent yet','{job}، {vendor}: ابھی نہیں بھیجا');
  A('stc.pics_large','Show the pictures large','تصویریں بڑی دیکھیں');
  A('stc.close','Close','بند کریں');
  A('stc.bundles','Bundles','بنڈل');
  A('stc.bundles_of','Bundles of {po}','{po} کے بنڈل');
  A('stc.one_bundle','1 bundle','1 بنڈل');
  A('stc.all_bundles','All {n} bundles','سب {n} بنڈل');
  A('stc.more_n','{n} more','{n} اور');
  A('stc.bundles_short','{n} did not come back from outside, so there are fewer pieces than these bundles say.','باہر سے {n} واپس نہیں آئے، اس لیے پیس ان بنڈلوں سے کم ہیں۔');
  A('stc.today_in','Since today','آج سے');
  A('stc.day_in','{n} day here','{n} دن سے یہاں');
  A('stc.days_in','{n} days here','{n} دن سے یہاں');
  A('stc.stopped','Stopped: {why}','کام رکا ہے: {why}');
  A('stc.short','{n} short','{n} کم');
  A('stc.damaged_n','{n} damaged','{n} خراب');
  A('stc.over','{n} more than sent here','یہاں بھیجے ہوئے سے {n} زیادہ');
  A('stc.also','Also to do: {job}, {vendor}','یہ بھی باقی: {job}، {vendor}');
  A('stc.qc_counted','QC counted {n}','کیو سی نے {n} گنے');
  A('stc.at_vendor','Not back yet: {job}, {vendor}','ابھی واپس نہیں آیا: {job}، {vendor}');
  A('stc.left_at','{n} still at {vendor} ({job})','{n} ابھی {vendor} کے پاس ({job})');
  A('stc.part_not_sent','{n} not sent yet: {job}, {vendor}','{n} ابھی نہیں بھیجے: {job}، {vendor}');
  A('stc.not_sent','Not sent yet: {job}, {vendor}','ابھی نہیں بھیجا: {job}، {vendor}');
  A('stc.receive','Receive','وصول کریں');
  A('stc.open','Open','کھولیں');
  A('stc.menu','Menu','مینو');
  A('stc.back','Back to the list','فہرست پر واپس');
  A('stc.print','Print final PO','حتمی پی او پرنٹ کریں');
  A('stc.stop','Work stopped','کام رک گیا');
  A('stc.go_on','Work goes on','کام پھر شروع');
  A('stc.in_n','Received: {n}','وصول ہوئے: {n}');
  A('stc.made_n','Stitched: {n}','سل گئے: {n}');
  A('stc.hand_over','Hand over to QC','کیو سی کو دیں');
  A('stc.out_n','Hand over to QC: {n}','کیو سی کو دیں: {n}');
  A('stc.day_of','The day it was done','کس دن ہوا');
  A('stc.fill_yes','{n} sent here, not received yet. Correct a size that is different.','{n} یہاں بھیجے گئے، ابھی وصول نہیں۔ سائز میں فرق ہو تو درست کریں۔');
  A('stc.fill_no','{n} sent here. The sizes that came back are not known: count each size.','{n} یہاں بھیجے گئے۔ واپس آئے سائز معلوم نہیں: ہر سائز گن کر لکھیں۔');
  A('stc.all_received','All that was sent here is received.','جو یہاں بھیجا گیا سب وصول ہو گیا۔');
  A('stc.none_came','Nothing was sent here yet.','ابھی یہاں کچھ نہیں بھیجا گیا۔');
  A('stc.made_note','{n} still to do. Write only what is new.','{n} باقی ہیں۔ صرف نئے لکھیں۔');
  A('stc.out_note','{n} are ready. Write fewer if some stay here.','{n} تیار ہیں۔ کچھ یہاں رہیں تو کم لکھیں۔');
  A('stc.stitch_first','As soon as 1 piece is stitched it can go.','1 پیس بھی سل جائے تو جا سکتا ہے۔');
  A('stc.nothing_waiting','All stitched pieces went to QC.','سلے ہوئے سب پیس کیو سی کو جا چکے۔');
  A('stc.nothing_sewing','All received pieces are done.','وصول ہوئے سب پیس ہو چکے۔');
  A('stc.receive_first','First write what you received.','پہلے لکھیں کتنے وصول ہوئے۔');
  A('stc.box','{what}, size {size}','{what}، سائز {size}');
  A('stc.why_stop','Why did the work stop?','کام کیوں رکا؟');
  A('stc.why_trims','Trims missing','ٹرمز نہیں ہیں');
  A('stc.why_machine','Machine down','مشین خراب');
  A('stc.why_power','Power cut','بجلی بند');
  A('stc.why_bundles','Waiting for bundles','بنڈل کا انتظار');
  A('stc.why_ph','Another reason','کوئی اور وجہ');
  A('stc.save_reason','Save this reason','یہ وجہ محفوظ کریں');
  A('stc.cancel','Cancel','رہنے دیں');
  A('stc.log','What was written','کیا لکھا گیا');
  A('stc.log_none','Nothing yet.','ابھی کچھ نہیں۔');
  A('stc.log_in','Received {n}: {sz}','{n} وصول: {sz}');
  A('stc.log_extra','Received {n}, more than sent here: {sz}','{n} وصول، یہاں بھیجے ہوئے سے زیادہ: {sz}');
  A('stc.log_made','Stitched {n}: {sz}','{n} سل گئے: {sz}');
  A('stc.log_made_both','Stitched {n}: {sz}. Damaged {b}: {bz}','{n} سل گئے: {sz}۔ {b} خراب: {bz}');
  A('stc.log_made_bad','Damaged {b}: {bz}','{b} خراب: {bz}');
  A('stc.log_out','Handed to QC {n}: {sz}','کیو سی کو {n} دیے: {sz}');
  A('stc.log_out_both','Handed to QC {n}: {sz}. Damaged {b}: {bz}','کیو سی کو {n} دیے: {sz}۔ {b} خراب: {bz}');
  A('stc.log_out_bad','Handed to QC, damaged {b}: {bz}','کیو سی کو {b} خراب دیے: {bz}');
  A('stc.log_stop','Work stopped: {why}','کام رکا: {why}');
  A('stc.log_go','Work goes on','کام پھر شروع');
  A('stc.log_undo','Took an entry back: {why}','ایک اندراج واپس لیا: {why}');
  A('stc.take_back','Take back','واپس لیں');
  A('stc.taken_back','Taken back','واپس لیا گیا');
  A('stc.for_day','For {day}','{day} کا');
  A('stc.undo_ph','Why is it wrong?','غلطی کیا ہے؟');
  A('stc.waits','Not sent yet','ابھی نہیں بھیجا');
  A('stc.saved','Saved.','محفوظ ہو گیا۔');
  A('stc.kept','No internet. It waits on this device and is not saved yet. It is sent when the internet is back.','انٹرنیٹ نہیں ہے۔ یہ اسی فون یا کمپیوٹر پر ہے، ابھی محفوظ نہیں ہوا۔ انٹرنیٹ آنے پر خود چلا جائے گا۔');
  A('stc.kept_passes','The gate passes are not read yet, so this is not saved yet. It waits on this device and is sent when they are read.','گیٹ پاس ابھی پڑھے نہیں گئے، اس لیے یہ ابھی محفوظ نہیں ہوا۔ یہ اسی فون یا کمپیوٹر پر ہے اور گیٹ پاس پڑھے جانے پر خود چلا جائے گا۔');
  A('stc.passes_wait','The gate passes are still being read. What came back from outside may be missing here.','گیٹ پاس ابھی پڑھے جا رہے ہیں۔ باہر سے واپس آیا مال یہاں کم نظر آ سکتا ہے۔');
  A('stc.first','An entry of this PO was not saved. First decide about that one: save it again or forget it.','اس پی او کا ایک اندراج محفوظ نہیں ہوا۔ پہلے اس کا فیصلہ کریں: دوبارہ محفوظ کریں یا چھوڑ دیں۔');
  A('stc.waiting_n','Not saved yet, waiting on this device: {n}','ابھی محفوظ نہیں، اسی فون یا کمپیوٹر پر ہے: {n}');
  A('stc.send_now','Send now','ابھی بھیجیں');
  A('stc.refused','{po} was not saved. {what}','{po} محفوظ نہیں ہوا۔ {what}');
  A('stc.again','Save it again','دوبارہ محفوظ کریں');
  A('stc.forget','Forget mine','میرا چھوڑ دیں');
  A('stc.yes_save','Yes, save it','جی، محفوظ کریں');
  A('stc.no_check','No, I will count again','نہیں، دوبارہ گنوں گا');
  A('stc.no_number','Write whole numbers only.','صرف پورے نمبر لکھیں۔');
  A('stc.no_passes','The gate passes could not be read. What came back from outside may be missing here. Reload the page.','گیٹ پاس پڑھے نہیں جا سکے۔ باہر سے واپس آیا مال یہاں کم نظر آ سکتا ہے۔ صفحہ دوبارہ کھولیں۔');
  A('stc.p_today','Today','آج');
  A('stc.p_week','7 days','7 دن');
  A('stc.p_month','This month','یہ مہینہ');
  A('stc.p_all','All','سب');
  A('stc.p_dates','Choose dates','تاریخ چنیں');
  A('stc.when_sew','Days: by start date','دن: شروع کی تاریخ سے');
  A('stc.when_labels','Days: by start date','دن: شروع کی تاریخ سے');
  A('stc.when_qc','Days: by last day to QC','دن: کیو سی کو آخری دن سے');
  A('stc.when_output','Days: by day of work','دن: کام کے دن سے');
  A('stc.from','From','سے');
  A('stc.to','To','تک');
  A('stc.dates_wrong','The first date is after the last date.','پہلی تاریخ آخری تاریخ کے بعد ہے۔');
  A('stc.no_po','This PO is not on file.','یہ پی او نہیں ملا۔');
  A('stc.no_old','{po} was made the old way. It is not counted here.','{po} پرانے طریقے سے بنا تھا۔ اس کی گنتی یہاں نہیں ہوتی۔');
  A('stc.no_cancelled','{po} is cancelled.','{po} منسوخ ہے۔');
  A('stc.no_closed','{po} is closed.','{po} بند ہو چکا ہے۔');
  A('stc.no_cut','{po} is not cut yet.','{po} ابھی کٹا نہیں۔');
  A('stc.no_full','This PO has {n} entries. No more fit.','اس پی او میں {n} اندراج ہیں۔ مزید نہیں آ سکتے۔');
  A('stc.no_undo','This entry was taken back already.','یہ اندراج پہلے ہی واپس لیا جا چکا ہے۔');
  A('stc.no_why','Write the reason first.','پہلے وجہ لکھیں۔');
  A('stc.no_undo_in','This cannot be taken back: size {size} would have more stitched than received. Take back the stitched pieces first.','یہ واپس نہیں ہو سکتا: سائز {size} میں سلے ہوئے، وصول سے زیادہ ہو جائیں گے۔ پہلے سلے ہوئے پیس واپس لیں۔');
  A('stc.no_undo_made','This cannot be taken back: size {size} would have more handed to QC than stitched. Take back the hand-over first.','یہ واپس نہیں ہو سکتا: سائز {size} میں کیو سی کو دیے، سلے ہوئے سے زیادہ ہو جائیں گے۔ پہلے کیو سی کو دیے ہوئے واپس لیں۔');
  A('stc.no_undo_out','This cannot be taken back: QC has already counted {n} pieces.','یہ واپس نہیں ہو سکتا: کیو سی {n} پیس گن چکا ہے۔');
  A('stc.no_labels','{po} has no garment dye, so there is no second round for labels.','{po} میں گارمنٹ ڈائی نہیں، اس لیے لیبل کا الگ کام نہیں۔');
  A('stc.no_pieces','Write at least one piece.','کم از کم ایک پیس لکھیں۔');
  A('stc.no_more','Size {size}: only {n} are still here.','سائز {size}: صرف {n} ابھی یہاں ہیں۔');
  A('stc.no_more_out','Size {size}: only {n} stitched pieces wait here. Write them as stitched first.','سائز {size}: صرف {n} سلے ہوئے پیس رکھے ہیں۔ پہلے انہیں سلا ہوا لکھیں۔');
  A('stc.no_more_bad','Size {size}: only {n} damaged pieces wait here.','سائز {size}: صرف {n} خراب پیس رکھے ہیں۔');
  A('stc.day_future','That day has not come yet.','یہ دن ابھی آیا نہیں۔');
  A('stc.day_old','Only the last {n} days can be written in late.','صرف پچھلے {n} دن کا کام بعد میں لکھا جا سکتا ہے۔');
  A('stc.day_before_in','The PO was cut on {day}. It cannot be received before that.','پی او {day} کو کٹا۔ اس سے پہلے وصول نہیں ہو سکتا۔');
  A('stc.day_before_made','The first pieces were received on {day}. They cannot be stitched before that.','پہلے پیس {day} کو وصول ہوئے۔ اس سے پہلے سل نہیں سکتے۔');
  A('stc.day_before_out','The first pieces were stitched on {day}. They cannot go to QC before that.','پہلے پیس {day} کو سلے۔ اس سے پہلے کیو سی کو نہیں جا سکتے۔');
  A('stc.ask_none','The app does not know that any piece was sent here. Save {n} received pieces anyway?','ایپ کے مطابق ابھی یہاں کچھ نہیں بھیجا گیا۔ پھر بھی {n} پیس وصول لکھیں؟');
  A('stc.ask_more','That makes {a} received, but only {b} were sent here. Is the count right?','یہ {a} وصول ہو جائیں گے، مگر یہاں بھیجے صرف {b} گئے ہیں۔ گنتی ٹھیک ہے؟');
  A('stc.ask_size','Size {size}: that makes {a} received, but only {b} were sent here. Is the count right?','سائز {size}: یہ {a} وصول ہو جائیں گے، مگر یہاں بھیجے صرف {b} گئے ہیں۔ گنتی ٹھیک ہے؟');
  A('stc.no_right','This login can look, but cannot save here.','یہ لاگ ان صرف دیکھ سکتا ہے، یہاں محفوظ نہیں کر سکتا۔');
  A('stc.no_net','No internet.','انٹرنیٹ نہیں ہے۔');
  A('stc.no_keep','No internet, and this device keeps nothing. It is not saved. Try again when the internet is back.','انٹرنیٹ نہیں ہے اور یہ فون یا کمپیوٹر کچھ رکھ نہیں سکتا۔ محفوظ نہیں ہوا۔ انٹرنیٹ آنے پر دوبارہ کریں۔');
  A('stc.stale','{who} wrote something on this PO a moment ago. Look at the new numbers, then save again.','{who} نے ابھی اس پی او پر کچھ لکھا ہے۔ نئے نمبر دیکھیں، پھر دوبارہ محفوظ کریں۔');
  /* ── Stitching, Accounts (js/stitch-accounts.js, js/stitch-book.js, js/stitch-money.js) ── */
  A('stc.tab_accounts','Accounts','حساب');
  A('stc.p_wk','This week','یہ ہفتہ');
  A('sta.when_week','Days of the account','حساب کے دن');
  A('sta.when_po','Days: by day stitched','دن: سلائی کے دن سے');
  A('sta.tab_week','Week','ہفتہ');
  A('sta.tab_po','By PO','پی او کے حساب سے');
  A('sta.tab_rates','Rates','ریٹ');
  A('sta.loading','Reading the accounts...','حساب پڑھا جا رہا ہے...');
  A('sta.not_read','The accounts could not be read. Stitching itself works as always.','حساب پڑھا نہیں جا سکا۔ سلائی کا کام ویسے ہی چلتا رہے گا۔');
  A('sta.old','The accounts could not be read again just now. These figures may be old.','حساب ابھی دوبارہ نہیں پڑھا جا سکا۔ یہ رقمیں پرانی ہو سکتی ہیں۔');
  A('sta.no_money','The accounts could not be read from the server just now, so no amounts are shown. Stitching itself works as always.','حساب ابھی سرور سے پڑھا نہیں جا سکا، اس لیے کوئی رقم نہیں دکھائی جا رہی۔ سلائی کا کام ویسے ہی چلتا رہے گا۔');
  A('sta.read_at','Read at {day}','{day} کو پڑھا گیا');
  A('sta.retry','Try again','دوبارہ کوشش کریں');
  A('sta.only_these','Only the stitching incharge, Mustafa and the owners see this page.','یہ صفحہ صرف سلائی انچارج، مصطفیٰ اور مالکان دیکھتے ہیں۔');
  /* the week */
  A('sta.opening','Opening balance','پچھلا بقایا');
  A('sta.earned','Earned','کمائی');
  A('sta.paid','Paid','ادا ہوا');
  A('sta.corr','Corrections','درستیاں');
  A('sta.to_pay','Still to pay','ابھی دینا ہے');
  A('sta.ahead','Paid ahead','پیشگی دیا ہوا');
  A('sta.all_paid','All paid','سب ادا ہو گیا');
  A('sta.date','Date','تاریخ');
  A('sta.what','What','کیا');
  A('sta.balance','Balance','بقایا');
  A('sta.total','Total','کل');
  A('sta.weeks','Weeks','ہفتے');
  A('sta.week','Week','ہفتہ');
  A('sta.now','This week','یہ ہفتہ');
  A('sta.pieces_at','{n} pcs at {rate}','{n} پیس، فی پیس {rate}');
  A('sta.n_pieces','{n} pcs','{n} پیس');
  A('sta.unsaved','New groups, not saved yet','نئے گروپ، ابھی محفوظ نہیں');
  A('sta.bad_in','{n} of them damaged','ان میں {n} خراب');
  A('sta.no_rate','No rate yet','ابھی ریٹ نہیں');
  A('sta.none_n','{n} pieces have no rate yet, so they are not in the amounts.','{n} پیس کا ابھی ریٹ نہیں، اس لیے رقم میں شامل نہیں۔');
  A('sta.pay_cash','Paid in cash','نقد ادا کیا');
  A('sta.pay_bank','Paid by bank','بینک سے ادا کیا');
  A('sta.corr_row','Correction','درستی');
  A('sta.by','by {who}','{who} نے');
  A('sta.nothing','Nothing was stitched, paid or corrected on these days.','ان دنوں میں نہ سلائی ہوئی، نہ ادائیگی، نہ درستی۔');
  A('sta.late','Came in later, for earlier weeks','بعد میں آیا، پچھلے ہفتوں کا');
  A('sta.late_note','Without these the opening balance was {was}.','ان کے بغیر پچھلا بقایا {was} تھا۔');
  A('sta.late_work','{po}: {n} pieces, belong to the week of {day}','{po}: {n} پیس، {day} والے ہفتے کے');
  A('sta.late_rate','{po}: belongs to the week of {day}','{po}: {day} والے ہفتے کا');
  A('sta.late_row','{what} of {day}','{what}، {day}');
  A('sta.taken_back','Taken back','واپس لیا گیا');
  A('sta.back_row','{day}, {rs}, taken back by {who}: {why}','{day}، {rs}، {who} نے واپس لیا: {why}');
  A('sta.before','Not counted, from before {day}','{day} سے پہلے کا، نہیں گنا گیا');
  A('sta.before_row','{day}, {rs}, {what}','{day}، {rs}، {what}');
  A('sta.print','Print','پرنٹ');
  A('sta.excel','Excel','ایکسل');
  /* payment, correction */
  A('sta.pay','Record a payment','ادائیگی لکھیں');
  A('sta.adj','Correct the balance','بقایا درست کریں');
  A('sta.day','Day','دن');
  A('sta.amount','Amount in rupees','رقم روپے میں');
  A('sta.how','How','کیسے');
  A('sta.cash','Cash','نقد');
  A('sta.bank','Bank','بینک');
  A('sta.note','Note','نوٹ');
  A('sta.reason','Reason','وجہ');
  A('sta.plus','Add to what we owe','ہمارے ذمے بڑھائیں');
  A('sta.minus','Take off what we owe','ہمارے ذمے سے گھٹائیں');
  A('sta.open','Opening balance','پچھلا بقایا');
  A('sta.open_note','What was owed on the morning of this day. Work and payments before it are not counted again.','اس دن کی صبح تک جتنا دینا تھا۔ اس سے پہلے کا کام اور ادائیگی دوبارہ نہیں گنی جاتی۔');
  A('sta.open_ahead','It was paid ahead (the amount is a minus)','پیشگی دیا ہوا تھا (رقم منفی ہے)');
  A('sta.save','Save','محفوظ کریں');
  A('sta.saving','Saving...','محفوظ ہو رہا ہے...');
  A('sta.saved','Saved.','محفوظ ہو گیا۔');
  A('sta.ahead_by','After this, {rs} is paid ahead.','اس کے بعد {rs} پیشگی ہو گا۔');
  A('sta.after','After this, {rs} is still to pay.','اس کے بعد {rs} دینا باقی رہے گا۔');
  /* by PO */
  A('sta.all_pos','All POs','سب پی او');
  A('sta.pos_open','Open','چل رہے ہیں');
  A('sta.pos_done','Finished','مکمل');
  A('sta.pieces','Pieces','پیس');
  A('sta.damaged','Damaged','خراب');
  A('sta.per_piece','Per piece','فی پیس');
  A('sta.cost','Cost','لاگت');
  A('sta.finished','All to QC {day}','سب کیو سی کو {day}');
  A('sta.going','Still open','ابھی چل رہا ہے');
  A('sta.none_po','No piece was stitched on these days.','ان دنوں میں کوئی پیس نہیں سلا۔');
  A('sta.rate_for','{code} has no rate yet','{code} کا ابھی ریٹ نہیں');
  A('sta.no_code','This PO has no article code','اس پی او پر آرٹیکل کوڈ نہیں');
  /* rates */
  A('sta.op_overlock','Overlock','اوورلاک');
  A('sta.op_singer','Singer','سنگر');
  A('sta.op_kansai','Kansai','کنسائی');
  A('sta.op_flatlock','Flat lock','فلیٹ لاک');
  A('sta.op_labels','Labels','لیبل');
  A('sta.labels_after','Labels after garment dye','گارمنٹ ڈائی کے بعد لیبل');
  A('sta.f_all','All','سب');
  A('sta.f_none','No rate','ریٹ نہیں');
  A('sta.f_wait','Waiting for lock','لاک ہونا باقی');
  A('sta.f_locked','Locked','لاک');
  A('sta.groups','Groups ({n})','گروپ ({n})');
  A('sta.group','Group','گروپ');
  A('sta.articles_n','{n} articles','{n} آرٹیکل');
  A('sta.one_article','1 article','1 آرٹیکل');
  A('sta.state','State','حالت');
  A('sta.not_used','Not used','نہیں لگتا');
  A('sta.open_group','Open','کھولیں');
  A('sta.ungrouped','Not in a group yet ({n})','ابھی کسی گروپ میں نہیں ({n})');
  A('sta.ungrouped_note','Articles of one kind usually have the same rates. Make a group, take out the ones that differ, write the rates once.','ایک قسم کے آرٹیکل کے ریٹ اکثر ایک جیسے ہوتے ہیں۔ گروپ بنائیں، جو الگ ہیں انہیں نکال دیں، ریٹ ایک بار لکھیں۔');
  A('sta.no_kind','No category yet','ابھی قسم نہیں لکھی');
  A('sta.make_group','Make group','گروپ بنائیں');
  A('sta.new_group','New group','نیا گروپ');
  A('sta.arts_loading','Loading the products...','پروڈکٹ لوڈ ہو رہے ہیں...');
  A('sta.arts_failed','The Product Library could not be read. Only articles with rates or POs are shown.','پروڈکٹ لائبریری پڑھی نہیں جا سکی۔ صرف ریٹ یا پی او والے آرٹیکل نظر آ رہے ہیں۔');
  A('sta.no_match','No article fits. Change the search or the filter.','کوئی آرٹیکل نہیں ملا۔ تلاش یا فلٹر بدلیں۔');
  A('sta.name','Name of the group','گروپ کا نام');
  A('sta.rate_box','{op}, rupees for one piece','{op}، ایک پیس کے روپے');
  A('sta.rates_head','Rates for one piece','ایک پیس کے ریٹ');
  A('sta.sewing_total','Sewing, one piece','سلائی، ایک پیس');
  A('sta.was_locked','Locked: {rs}','لاک: {rs}');
  A('sta.saved_was','Saved: {rs}','محفوظ: {rs}');
  A('sta.add_op','Add another operation','ایک اور کام شامل کریں');
  A('sta.op_name','Its name','اس کا نام');
  A('sta.add','Add','شامل کریں');
  A('sta.copy','Copy rates from','ریٹ یہاں سے لیں');
  A('sta.copy_ph','Article code or group','آرٹیکل کوڈ یا گروپ');
  A('sta.copy_do','Copy','کاپی کریں');
  A('sta.copied','Copied from {name}. Check them, then save.','{name} سے کاپی ہو گئے۔ دیکھ لیں، پھر محفوظ کریں۔');
  A('sta.copy_none','Nothing with rates fits {q}.','{q} سے ریٹ والا کچھ نہیں ملا۔');
  A('sta.articles','Articles in this group ({n})','اس گروپ کے آرٹیکل ({n})');
  A('sta.find','Add an article: code or name','آرٹیکل شامل کریں: کوڈ یا نام');
  A('sta.in_group','Now in {group}','ابھی {group} میں');
  A('sta.own_rate','Own rate','اپنا ریٹ');
  A('sta.lock','Lock','لاک کریں');
  A('sta.save_lock','Save and lock','محفوظ کر کے لاک کریں');
  A('sta.wait_note','Afnan or Ammar locks them. Only locked rates count.','عفنان یا عمار کے لاک کرنے کا انتظار ہے۔ صرف لاک ریٹ گنے جاتے ہیں۔');
  A('sta.wait_note_old','Afnan or Ammar locks them. Until then the rates of the last lock count, for the articles that were in it.','عفنان یا عمار انہیں لاک کریں گے۔ تب تک پچھلے لاک کے ریٹ گنے جاتے ہیں، ان آرٹیکل کے لیے جو اس میں تھے۔');
  A('sta.none_note','Write a rate for every operation, or press Not used. Then it can be locked.','ہر کام کا ریٹ لکھیں یا "نہیں لگتا" دبائیں۔ پھر لاک ہو سکتا ہے۔');
  A('sta.locked_note','These rates count for POs received from the day they were locked. A PO that had no rate before gets them too.','یہ ریٹ لاک ہونے کے دن سے وصول ہونے والے پی او پر لگتے ہیں۔ جس پی او کا پہلے ریٹ نہیں تھا اسے بھی یہی ملتے ہیں۔');
  A('sta.history','Locked before','پہلے لاک ہوئے');
  A('sta.version','{day}, by {who}, articles: {n}','{day}، {who} نے، {n} آرٹیکل');
  A('sta.undo_typed','Forget what I typed','میرا لکھا ہوا چھوڑ دیں');
  A('sta.lib_head','Stitching rates','سلائی کے ریٹ');
  A('sta.lib_change','Change in Stitching','سلائی میں بدلیں');
  /* why not */
  A('sta.no_right','This login cannot save this.','یہ لاگ ان یہ محفوظ نہیں کر سکتا۔');
  A('sta.no_net','No internet. It is not saved. What you typed is still here; save it again when the internet is back.','انٹرنیٹ نہیں ہے۔ یہ محفوظ نہیں ہوا۔ آپ کا لکھا ہوا یہیں ہے؛ انٹرنیٹ آنے پر دوبارہ محفوظ کریں۔');
  A('sta.no_rule','The database did not allow it. Nothing was saved. Look if the date and time of this device are right, then try again. If they are right, this login may not save it.','ڈیٹا بیس نے اجازت نہیں دی۔ کچھ محفوظ نہیں ہوا۔ دیکھیں کہ اس فون یا کمپیوٹر کی تاریخ اور وقت ٹھیک ہیں، پھر دوبارہ کوشش کریں۔ اگر ٹھیک ہیں تو یہ لاگ ان اسے محفوظ نہیں کر سکتا۔');
  A('sta.unsure','The internet broke while saving. It is not sure if it was saved. Press Refresh and look first. What you typed is still here.','محفوظ کرتے وقت انٹرنیٹ ٹوٹ گیا۔ معلوم نہیں محفوظ ہوا یا نہیں۔ پہلے ریفریش دبا کر دیکھ لیں۔ آپ کا لکھا ہوا یہیں ہے۔');
  A('sta.was','Saved already: {rs} for {day}. What is typed now is not saved. Press Save again only if it is one more entry. If the saved one is wrong, take it back.','پہلے سے محفوظ ہے: {rs}، {day}۔ جو ابھی لکھا ہے وہ محفوظ نہیں ہوا۔ دوبارہ محفوظ صرف تب دبائیں جب یہ ایک اور اندراج ہو۔ جو محفوظ ہے وہ غلط ہو تو اسے واپس لیں۔');
  A('sta.stale','Not saved: {who} changed this group a moment ago. The saved rates stand beside yours now. Look at them, then save again.','محفوظ نہیں ہوا: {who} نے ابھی یہ گروپ بدلا ہے۔ محفوظ ریٹ اب آپ کے ریٹ کے ساتھ لکھے ہیں۔ دیکھ لیں، پھر دوبارہ محفوظ کریں۔');
  A('sta.in_other','Not saved: {code} was put into the group {group} a moment ago. Take it out here, or save again to move it.','محفوظ نہیں ہوا: {code} ابھی گروپ {group} میں ڈالا گیا ہے۔ اسے یہاں سے نکالیں، یا منتقل کرنے کے لیے دوبارہ محفوظ کریں۔');
  A('sta.moved','Not saved: {code} was moved a moment ago. Look again, then save.','محفوظ نہیں ہوا: {code} ابھی منتقل ہوا ہے۔ دوبارہ دیکھیں، پھر محفوظ کریں۔');
  A('sta.no_name','Give the group a name.','گروپ کا نام لکھیں۔');
  A('sta.no_codes','Tick at least one article.','کم از کم ایک آرٹیکل چنیں۔');
  A('sta.no_rate_num','{op}: write rupees, like 12 or 12.50. For nothing, press Not used.','{op}: روپے لکھیں، جیسے 12 یا 12.50۔ اگر کچھ نہیں تو "نہیں لگتا" دبائیں۔');
  A('sta.no_full','A rate is missing, so it cannot be locked yet.','ایک ریٹ باقی ہے، اس لیے ابھی لاک نہیں ہو سکتا۔');
  A('sta.no_rate_row','{op} has no rate. Write one, or press Not used. Then it can be locked.','{op} کا ریٹ نہیں لکھا۔ ریٹ لکھیں یا "نہیں لگتا" دبائیں۔ پھر لاک ہو سکتا ہے۔');
  A('sta.no_op_name','Write the name of the operation.','کام کا نام لکھیں۔');
  A('sta.no_op_twice','This operation is there already.','یہ کام پہلے سے ہے۔');
  A('sta.no_amount','Write an amount in rupees, like 5000 or 5000.50.','رقم روپے میں لکھیں، جیسے 5000 یا 5000.50۔');
  A('sta.no_day','Choose a day, today or before.','آج کا یا پہلے کا دن چنیں۔');
  A('sta.no_how','Choose cash or bank.','نقد یا بینک چنیں۔');
  A('sta.no_note','Write the reason.','وجہ لکھیں۔');
  A('sta.no_open_twice','There is an opening balance already. Take it back first.','پچھلا بقایا پہلے سے لکھا ہے۔ پہلے اسے واپس لیں۔');
  A('sta.no_before_open','The account starts on {day} with the opening balance. Choose that day or later.','حساب {day} کو پچھلے بقایا سے شروع ہوتا ہے۔ وہ دن یا بعد کا دن چنیں۔');
  A('sta.back_already','{who} took it back already.','{who} اسے پہلے ہی واپس لے چکا ہے۔');
})();

/* ── Urgent units (js/urgent-core.js, js/urgent-save.js, js/ph-mod-urgent.js). The Urdu was written by Claude and has NOT been read by an Urdu speaker: every string is flagged review. ── */
(function(){
  const A=function(k,en,ur){_phI18nAdd(k,en,ur,true);};
  A('urg.on_po','Urgent units: {n}','فوری پیس: {n}');
  A('urg.on_any','{n} urgent units, any of {of} POs','{n} فوری پیس، {of} میں سے کسی بھی پی او سے');
  A('urg.add','Add urgent units','فوری پیس شامل کریں');
  A('urg.close_form','Close','بند کریں');
  A('urg.kept','{n} typed, not saved yet','{n} لکھے ہوئے، ابھی محفوظ نہیں');
  A('urg.find_ph','Article: code or name','آرٹیکل: کوڈ یا نام');
  A('urg.loading_list','Loading the product list...','پروڈکٹ لسٹ لوڈ ہو رہی ہے...');
  A('urg.no_list','The product list could not be read. Close this and try again.','پروڈکٹ لسٹ پڑھی نہیں جا سکی۔ بند کر کے دوبارہ کوشش کریں۔');
  A('urg.no_article','No article fits this.','اس سے کوئی آرٹیکل نہیں ملتا۔');
  A('urg.units','Units','پیس');
  A('urg.units_of','Units of {code}','{code} کے پیس');
  A('urg.by_size','By size','سائز کے حساب سے');
  A('urg.one_number','One number','ایک ہی نمبر');
  A('urg.which_po','From which PO','کس پی او سے');
  A('urg.any_po','Any PO','کوئی بھی پی او');
  A('urg.remove','Remove','ہٹائیں');
  A('urg.due','Needed by','کب تک چاہیے');
  A('urg.note','Note','نوٹ');
  A('urg.note_ph','Note, for example the customer or the shop','نوٹ، مثلاً گاہک یا دکان');
  A('urg.save','Save {a} articles, {n} units','{a} آرٹیکل، {n} پیس محفوظ کریں');
  A('urg.saved','Saved: {n} articles.','محفوظ ہو گئے: {n} آرٹیکل۔');
  A('urg.saved_one','Saved: 1 article.','محفوظ ہو گیا: 1 آرٹیکل۔');
  A('urg.was_saved','Saved before with these numbers: {what}. They stay so. If that is wrong, take the line back and add it again.','یہ پہلے ہی ان نمبروں کے ساتھ محفوظ ہے: {what}۔ یہ ایسے ہی رہے گا۔ غلط ہو تو لائن واپس لیں اور دوبارہ شامل کریں۔');
  A('urg.open_n','Needed now ({n})','ابھی چاہیے ({n})');
  A('urg.closed_n','Arrived or taken back ({n})','پہنچ گئے یا واپس لیے گئے ({n})');
  A('urg.show_closed','Show closed lines','بند لائنیں دکھائیں');
  A('urg.hide_closed','Hide closed lines','بند لائنیں چھپائیں');
  A('urg.none','No urgent units are asked for.','کوئی فوری پیس نہیں مانگے گئے۔');
  A('urg.none_closed','No closed lines from the last {n} days.','پچھلے {n} دن کی کوئی بند لائن نہیں۔');
  A('urg.loading','Loading...','لوڈ ہو رہا ہے...');
  A('urg.no_read','The urgent units could not be read.','فوری پیس پڑھے نہیں جا سکے۔');
  A('urg.old_list','The urgent units could not be read again. This list may be old.','فوری پیس دوبارہ پڑھے نہیں جا سکے۔ یہ فہرست پرانی ہو سکتی ہے۔');
  A('urg.try_again','Try again','دوبارہ کوشش کریں');
  A('urg.more','Only the {n} oldest open lines are shown.','صرف سب سے پرانی {n} کھلی لائنیں دکھائی گئی ہیں۔');
  A('urg.asked','Asked','مانگے');
  A('urg.made','Stitched','سل گئے');
  A('urg.out','Handed to QC','کیو سی کو دیے');
  A('urg.left','Left','باقی');
  A('urg.by','{who}, {day}','{who}، {day}');
  A('urg.due_by','Needed by {day}','{day} تک چاہیے');
  A('urg.late','Late, needed by {day}','دیر ہو گئی، {day} تک چاہیے تھے');
  A('urg.enough','Enough handed to QC','کیو سی کو پورے دے دیے');
  A('urg.no_po','No open PO of this article','اس آرٹیکل کا کوئی کھلا پی او نہیں');
  A('urg.po_gone','{po} is closed or not found','{po} بند ہے یا نہیں ملا');
  A('urg.not_here','No PO of this article at stitching','اس آرٹیکل کا کوئی پی او سلائی پر نہیں');
  A('urg.pl_draft','Draft, not cut','ڈرافٹ، ابھی کٹا نہیں');
  A('urg.pl_cutting','At Cutting','کٹنگ پر');
  A('urg.pl_cut','After the cut','کٹنگ کے بعد');
  A('urg.pl_printing','At Printing','پرنٹنگ پر');
  A('urg.pl_embroidery','At Embroidery','کڑھائی پر');
  A('urg.pl_sublimation','At Sublimation','سبلیمیشن پر');
  A('urg.pl_stitching','At Stitching','سلائی پر');
  A('urg.pl_dye','At Garment dye','گارمنٹ ڈائی پر');
  A('urg.pl_qc','At QC','کیو سی کے پاس');
  A('urg.pl_done','Finished','مکمل');
  A('urg.arrived','Arrived','پہنچ گئے');
  A('urg.yes_arrived','Yes, {n} units arrived','جی، {n} پیس پہنچ گئے');
  A('urg.take_back','Take back','واپس لیں');
  A('urg.why_ph','Why is it taken back?','واپس کیوں لے رہے ہیں؟');
  A('urg.cancel','Cancel','رہنے دیں');
  A('urg.said_done','{name}: arrived.','{name}: پہنچ گئے۔');
  A('urg.said_back','{name}: taken back.','{name}: واپس لے لیا۔');
  A('urg.was_done','Arrived {day}, {who}','{day} کو پہنچ گئے، {who}');
  A('urg.was_back','Taken back {day}, {who}: {why}','{day} کو واپس لیا، {who}: {why}');
  A('urg.no_rows','Pick an article first.','پہلے آرٹیکل چنیں۔');
  A('urg.no_many','At most {n} articles in one save.','ایک بار میں زیادہ سے زیادہ {n} آرٹیکل۔');
  A('urg.no_due','The day it is needed by is over. Choose today or later.','یہ دن گزر چکا ہے۔ آج یا بعد کا دن چنیں۔');
  A('urg.no_units','{code}: write how many units.','{code}: لکھیں کتنے پیس۔');
  A('urg.no_number','{code}: write whole numbers only.','{code}: صرف پورے نمبر لکھیں۔');
  A('urg.no_right','This login can look, but cannot save here.','یہ لاگ ان صرف دیکھ سکتا ہے، یہاں محفوظ نہیں کر سکتا۔');
  A('urg.no_net','No internet. It is not saved. What you typed stays here; try again when the internet is back.','انٹرنیٹ نہیں ہے۔ محفوظ نہیں ہوا۔ لکھا ہوا یہیں رہے گا؛ انٹرنیٹ آنے پر دوبارہ کوشش کریں۔');
  A('urg.no_rule','The database did not allow it. It is not saved. Tell Afnan.','ڈیٹا بیس نے اجازت نہیں دی۔ محفوظ نہیں ہوا۔ افنان کو بتائیں۔');
  A('urg.failed','It is not clear if it was saved ({why}). Press save again: nothing is counted twice.','معلوم نہیں محفوظ ہوا یا نہیں ({why})۔ دوبارہ محفوظ دبائیں: کچھ بھی دو بار نہیں گنا جائے گا۔');
  A('urg.no_back','Only the person who added it, or a manager, can take it back.','صرف شامل کرنے والا یا منیجر اسے واپس لے سکتا ہے۔');
  A('urg.no_why','Write the reason first.','پہلے وجہ لکھیں۔');
  A('urg.gone','This line is not on file.','یہ لائن نہیں ملی۔');
  A('urg.closed','{who} closed this line already.','{who} یہ لائن پہلے ہی بند کر چکے ہیں۔');
})();
