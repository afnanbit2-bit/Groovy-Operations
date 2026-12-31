/* ─────────────────────────────────────────────────────────────────────────
   Production Ops ▸ classic pages hosted as rail tabs (WP-15, Oct 2026).

   For the cutting FLOOR user only (Kashif, login uzaib: on the Production Ops audience, not a manager) two pages that used to
   be sidebar items live INSIDE Production Ops as rail tabs: PO Registry, Fabric Inventory. Managers keep their
   sidebar entries and get no new tabs. The classic pages are NOT rewritten and keep every write they have today: this file only
   asks the existing renderer for its markup and hosts it in the tab's panel. It writes nothing of its own.

   XSS convention: the ONE place this file turns a string into markup is _phclMount(), and the string always comes straight out
   of renderRegistry() / renderFabricPage() (existing code that escapes its own data). No literal, ctx value or
   stored text is ever interpolated here; everything else is built with createElement/textContent through the shell's phEl.

   Direct navigation: a page that is painted without showPage() would have the takeover (which only follows showPage) stay up over it.
   A PO stays inside (phOpenPO, js/ph-ui.js; the PO Registry draws into its own box). One capture-phase click listener on the hosted wrapper asks the shell to re-check the
   page after the click, so ANY direct navigation releases the takeover.
   ───────────────────────────────────────────────────────────────────────── */

const PHCL_NOTE_KEY='classic.snapshot_note';
let _phclSeq=0;

// The audience: on Production Ops but not a manager. Fails CLOSED (a missing data layer shows nobody the tabs).
function phclIsFloor(u){
  try{return typeof phCanSee==='function'&&typeof phCanManage==='function'&&phCanSee(u)===true&&phCanManage(u)!==true;}catch(e){return false;}
}
const PHCL_ROLE=function(u){return phclIsFloor(u);};

const PHCL_PAGES={
  registry:{
    lkey:'shell.tab_registry',label:'PO Registry',short:'PR',
    html:function(){
      if(typeof renderRegistry!=='function')throw new Error('the PO Registry page is not available');
      return renderRegistry();
    },
    reload:function(){return typeof loadData==='function'?loadData():null;}
  },
  fabric:{
    lkey:'shell.tab_fabric',label:'Fabric Inventory',short:'Fi',
    html:function(){
      if(typeof renderFabricPage!=='function')throw new Error('the Fabric Inventory page is not available');
      try{if(typeof _fabInvDrillKey!=='undefined')_fabInvDrillKey=null;}catch(e){}
      return renderFabricPage();
    },
    after:function(){try{if(typeof window!=='undefined'&&typeof window.switchFabTab==='function')window.switchFabTab('stock');}catch(e){console.warn('[prod-ops] fabric tab start failed:',e);}}
  }
};

// The single place a string becomes markup in this file. The string is a renderer's own output.
function _phclMount(body,rendererHtml){
  body.innerHTML=rendererHtml;
}

function _phclError(ctx,msg){
  return typeof _phUiError==='function'?_phUiError(phI18nD('shell.tab_failed'),String(msg)):ctx.el('div','empty',String(msg));
}

function _phclPaintBody(body,page,ctx){
  const seq=++_phclSeq;body.__phclSeq=seq;
  const stillMine=function(){
    if(body.__phclSeq!==seq)return false;
    try{if(typeof document!=='undefined'&&document.body&&typeof document.body.contains==='function'&&!document.body.contains(body))return false;}catch(e){}
    return true;
  };
  const paint=function(){
    if(!stillMine())return;
    try{
      const html=page.html();
      ctx.clear(body);
      _phclMount(body,html);
      if(page.after)page.after();
    }catch(e){
      ctx.clear(body);
      body.appendChild(_phclError(ctx,e&&e.message||e));
      if(typeof console!=='undefined')console.warn('[prod-ops] hosted page failed:',e);
    }
  };
  paint();
}

// A direct navigation out of the hosted page (one that skips showPage) must release the takeover.
function _phclWire(wrap){
  wrap.addEventListener('click',function(){
    setTimeout(function(){
      try{if(typeof currentPage!=='undefined'&&currentPage!=='prod-ops'&&typeof _phTkOnPage==='function')_phTkOnPage();}catch(e){}
    },0);
  },true);
}

function _phclRender(id){
  return function(host,ctx){
    const page=PHCL_PAGES[id];
    ctx.clear(host);
    const wrap=ctx.el('div','ph-cl-wrap');
    const bar=ctx.el('div','ph-cl-bar');
    const note=ctx.el('span','ph-cl-note',phI18nD(PHCL_NOTE_KEY));
    const btn=ctx.el('button','ph-btn ph-cl-refresh',phI18nD('shell.refresh'));
    btn.setAttribute('type','button');
    bar.appendChild(note);bar.appendChild(btn);
    const body=ctx.el('div','ph-cl-body');
    wrap.appendChild(bar);wrap.appendChild(body);host.appendChild(wrap);
    btn.addEventListener('click',function(){
      let p=null;
      try{p=page.reload?page.reload():null;}catch(e){p=null;}
      Promise.resolve(p).then(function(){ctx.repaint();},function(){ctx.repaint();});
    });
    _phclWire(wrap);
    _phclPaintBody(body,page,ctx);
  };
}

(function(){
  if(typeof phRegisterTab!=='function'){console.warn('[prod-ops] ph-mod-classic: the shell is not loaded, tabs not registered');return;}
  ['registry','fabric'].forEach(function(id){
    const p=PHCL_PAGES[id];
    phRegisterTab(id,{label:p.label,lkey:p.lkey,short:p.short,roles:PHCL_ROLE,render:_phclRender(id)});
  });
})();

/* ── New look (ui-kit/src/screens/ProdOps.tsx): Reports and Health ──────────────────────────────────────────────
   Behind the per-user flag in js/kit-mount.js (kitEnabled(), off for everyone). Flag off, Urdu-first on, not a manager, or the kit fails to load /
   throws: today's tab draws, untouched (the wrappers below call the very render function each tab registered). This block lives in this file because
   it is loaded after every other ph-mod-*.js and no open change touches it; it edits NO other ph file. READ-ONLY: every number is read from the
   model today's tab builds (phmBuildModel, phrBuild, phhBuildModel) on the same inputs; the kit's filters call the setters today's
   buttons call (the range, the report filters); Open PO, Open in QC Department, the exports and Refresh are today's functions.
   Cutting, Masters, Standards, Settings and Instructions are not part of this and stay as they are.
   Two views (Ammar, 30 Dec 2026): Reports, and Health, which is the Monitor tab: today's checks first, then today's Monitor figures. No tab is added to
   the rail; while the kit draws it, the Monitor tab is called Health there (its id stays 'monitor'). */
let _phkDown=false;            // the kit failed to load or threw once in this page: today's tabs for the rest of the visit
const _phkHosts={};            // view -> its host element (kept between repaints so the kit updates in place and keeps its own choices)
function _phkS(x){return typeof phI18nStr==='function'?phI18nStr(x,'en'):String(x==null?'':x);}
function _phkFlag(view){
  try{return typeof kitEnabled==='function'&&kitEnabled('ProdOps:'+(view||''))===true&&!_phkDown&&!(typeof phI18nUrduOn==='function'&&phI18nUrduOn());}catch(e){return false;}
}
function _phkOn(ctx,view){return _phkFlag(view)&&!!ctx&&ctx.canManage===true;}
function _phkRowOf(r){
  const k=r.fbKey||r.id;
  return{id:_phkS(r.id),fbKey:_phkS(k),title:_phkS(r.title),stage:_phkS(_phmStageLabel(r.stage)),stageKey:_phkS(r.stage),units:typeof r.units==='number'&&isFinite(r.units)?r.units:null,
    detail:_phkS(r.detail),kind:r.kind||'',kindLabel:_phkS(r.kindLabel||''),mark:typeof phmkTextOf==='function'?phmkTextOf(k):''};
}
function _phkTileOf(t){
  return{id:t.id,label:_phkS(t.label),scope:t.scope,state:t.state,value:_phkS(t.value),sub:_phkS(t.sub),cap:_phkS(t.cap),count:t.count,over:!!t.over,warn:_phkS(t.warn),
    lines:(t.lines||[]).map(function(l){return{text:_phkS(l.text),flag:l.flag?_phkS(l.flag):''};}),sum:t.sum===undefined?null:t.sum,sumLabel:_phkS(t.sumLabel||''),
    rows:(t.rows||[]).map(_phkRowOf),links:(t.links||[]).map(function(l){return{label:_phkS(l.label),rows:(l.rows||[]).map(_phkRowOf)};})};
}
function _phkAttentionOf(M){
  const a=M.attention;
  if(a.unavailable)return{unavailable:a.unavailable.slice(),rows:[],held:[],marked:[],note:'',noStart:0,none:'',cap:''};
  return{unavailable:null,rows:a.rows.map(_phkRowOf),held:(a.held||[]).map(_phkRowOf),marked:(a.marked||[]).map(_phkRowOf),note:_phkS(a.note||''),noStart:a.noStart||0,
    noStartText:a.noStart?_phkS(phI18nD('ov.attention_no_start2',{po:_phmPoD(a.noStart,'openpo')})):'',
    none:_phkS(a.noStart?phI18nD('ov.attention_none_judged'):phI18nD('ov.attention_none')),cap:M.tiles.attention?_phkS(M.tiles.attention.cap):''};
}
function _phkQcOf(M,ctx){
  const Q=M.qc,plain=function(k){return PHM_QC_LABEL[k].replace(/^\S+\s/,'');};
  const lack=function(k){   // why a count is missing: its source could not be read, or is still being read
    const miss=Q.unavail[k];if(Q.counts[k]!==null||!miss||!miss.length)return'';
    const failed=miss.filter(function(n){return Q.failed.indexOf(n)>-1;});
    return failed.length?'unavailable — '+failed.join(', '):'reading QC receipts…';
  };
  const notes=[];
  const failed=Q.failed.map(function(n){return Q.errors[n]?Q.errors[n]:n+': could not be read.';});
  if(failed.length)notes.push({bad:true,text:failed.join(' ')});
  else if(Q.pending.length)notes.push({bad:false,text:'Reading QC receipts…'});
  if(Q.truncated.length)notes.push({bad:false,text:Q.truncated.join(', ')+' hit '+(Q.truncated.length===1?'its':'their')+' read limit, so these counts may be incomplete.'});
  if(Q.notJudged.length)notes.push({bad:false,text:_phmPlural(Q.notJudged.length,'PO')+' could not be judged by QC reconciliation: '+Q.notJudged.slice(0,5).map(function(r){return r.id;}).join(', ')+(Q.notJudged.length>5?', …':'')+' (open the QC Department for the reason).'});
  if(Q.idleNoDate)notes.push({bad:false,text:_phmPlural(Q.idleNoDate,'PO')+' at QC with no lot could not be dated (the washing stage has no finish date), so "no new lot" does not judge '+(Q.idleNoDate===1?'it':'them')+'.'});
  return{tol:typeof PHQC_TOL_PCT==='number'?PHQC_TOL_PCT:2,lotsVoided:Q.lotsVoided,notes:notes,canRetry:Q.failed.some(function(n){return n!=='pos';}),
    lines:PHM_QC_KEYS.map(function(k){
      return{key:k,label:plain(k),count:Q.counts[k],lack:lack(k),attention:PHM_QC_ATTENTION.indexOf(k)>-1,rows:(Q.lists[k]||[]).map(_phkRowOf)};
    })};
}
function _phkQualityOf(M){
  const bits=[];
  if(M.quality.cancelled)bits.push(phI18nD('ov.q_cancelled2',{po:phI18nD(M.quality.cancelled===1?'ov.q_cancelled_po_one':'ov.q_cancelled_po_many',{n:_phmN(M.quality.cancelled)})}));
  if(M.quality.unknown)bits.push(phI18nD('ov.q_unknown',{po:_phmPoD(M.quality.unknown,'po')}));
  if(M.quality.junk)bits.push(phI18nD('ov.q_junk_ignored',{x:phI18nD(M.quality.junk===1?'ov.q_junk_one':'ov.q_junk_many',{n:_phmN(M.quality.junk)})}));
  if(M.quality.truncated)bits.push(phI18nD('ov.q_trunc2',{n:PHM_MAX_POS}));
  if(M.quality.jobsTruncated)bits.push(phI18nD('ov.q_jobs_trunc'));
  return bits.length?_phkS(phI18nD('ov.quality2',{bits:_phmJoinD(bits,'ov.join_dot')})):'';
}
function _phkNeedOf(id){const c=PHH_CHECKS.filter(function(x){return x.id===id;})[0];return c?c.need:[];}
// When the lists behind a check were read: the OLDEST of them. '' = not known (a list the app had already loaded carries no read time).
function _phkReadText(ctx,names){
  const ats=names.map(function(n){
    if(n==='pos'||n==='gatepasses')return _phhSrc[n].from==='app'?null:_phhSrc[n].at;
    if(n==='bundles')return _phhBun?_phhBun.at:null;
    const st={po_cut_jobs:'jobs',po_qc_recon:'recon',po_qc_lots:'lots'}[n],g=st&&typeof phGet==='function'?phGet(st):null;
    return g&&g.ok?g.at:null;
  });
  if(!ats.length||ats.some(function(a){return typeof a!=='number'||!isFinite(a);}))return'';
  const old=Math.min.apply(null,ats),day=phDay(old);
  return _phmTime(old)+(day===phDay(Date.now())?'':', '+day);
}
// Data health: the same model and notes today's Monitor section uses. `loading` = still reading; `bad` = a source could not be read.
function _phkHealthOf(ctx){
  _phhKick(ctx);
  if(_phhLoading())return{loading:true,bad:[],notes:[],checks:[],total:0,anyUnavailable:false};
  const notes=[];
  ['pos','gatepasses'].forEach(function(n){
    const s=_phhSrc[n];
    if(s.state==='error')notes.push({bad:true,text:s.text});
    else if(s.truncated)notes.push({bad:false,text:n+': the list was cut at '+PHH_LIMITS[n]+' newest records - older ones are not checked.'});
  });
  if(_phhIsManager(ctx)&&typeof phGet==='function'){
    PHH_QC_STAGES.forEach(function(s){
      const g=phGet(s);
      if(!g.ok&&g.state==='error')notes.push({bad:true,text:g.text||(s+': not loaded')});
      else if(g.ok&&g.truncated)notes.push({bad:false,text:(s==='recon'?'po_qc_recon':'po_qc_lots')+': the list was cut at its limit, so the QC checks that need it cannot run.'});
    });
    if(_phhBun&&_phhBun.state==='error')notes.push({bad:true,text:_phhBun.text});
    else if(_phhBun&&_phhBun.truncated)notes.push({bad:false,text:'bundles: the list was cut at '+PHH_LIMITS.bundles+' records, so the bundle check cannot run.'});
  }
  const bad=['pos','gatepasses'].filter(function(n){return _phhSrc[n].state!=='ok';});   // the checks that need one say so themselves (today's model)
  const H=phhModel(ctx);
  return{loading:false,bad:bad,notes:notes,total:H.total,anyUnavailable:!!H.anyUnavailable,read:_phkReadText(ctx,['pos','gatepasses']),
    checks:H.checks.map(function(c){
      return{id:c.id,label:_phkS(c.label),hint:_phkS(c.hint),note:c.note&&c.state==='ok'?_phkS(c.note):'',state:c.state,count:c.state==='ok'?c.count:null,
        unavailable:c.state==='unavailable'?c.unavailable.slice():[],read:_phkReadText(ctx,_phkNeedOf(c.id)),
        items:c.state==='ok'?c.items.map(function(it){return{id:_phkS(it.id),text:_phkS(it.text),kind:it.kind,fbKey:it.fbKey||it.id};}):[]};
    })};
}
function _phkBase(view,ctx){
  const tabs=[['reports','Reports'],['health','Health']];
  let hc=null;   // how many checks found something; null = not known yet
  try{if(typeof _phhSrc!=='undefined'&&_phhSrc.pos.state==='ok'&&_phhSrc.gatepasses.state==='ok'&&!_phhLoading())hc=phhModel(ctx).checks.filter(function(c){return c.state==='ok'&&c.count>0;}).length;}catch(e){hc=null;}
  return{view:view,
    tabs:tabs.map(function(t){return{id:t[0],label:t[1]};}),healthCount:hc,loading:false,error:null,canOpenPO:phmCanOpenPO(),canOpenQc:phmQcCanOpen()};
}
function _phkPosErr(){return{title:_phkS(phI18nD('ov.pos_failed')),text:_phmPos.errText?_phkS(phI18nErr(_phmPos.errText)):_phkS(phI18nD('ov.pos_read_failed')),note:_phkS(phI18nD('ov.pos_failed_note'))};}
// On hold = the held rows of today's Needs attention. Marks that were not read = unavailable, never 0.
function _phkHoldTile(M){
  const st=typeof phMarksState==='function'?phMarksState():{ok:false},t={id:'hold',label:'On hold',scope:'now',state:'ok',value:'',sub:'',cap:'POs a manager put on hold. They are left out of Stuck.',count:0,over:false,warn:'',lines:[],sum:null,sumLabel:'',rows:[],links:[]};
  if(M.attention.unavailable||!st.ok)return Object.assign(t,{state:'unavailable',value:'unavailable',sub:M.attention.unavailable?M.attention.unavailable.join(', '):'the hold marks were not read'});
  t.rows=(M.attention.held||[]).map(_phkRowOf);t.count=t.rows.length;t.value=_phmN(t.count);
  return t;
}
// Health: today's checks, then today's Monitor figures. The two are read apart, so each has its own loading state.
function _phkHealthVm(ctx){
  _phmEnsure(ctx,false);
  const vm=_phkBase('health',ctx);
  vm.health=_phkHealthOf(ctx);
  if(_phmPos.state==='idle'||_phmPos.state==='loading'){vm.loading=true;return vm;}
  const rgv=phmRangeFor(_phmRange.preset,{from:_phmRange.from,to:_phmRange.to},phDay(Date.now()));
  const M=phmBuildModel(_phmInputs(ctx,rgv.bad?{from:'invalid',to:'invalid'}:{from:rgv.from,to:rgv.to}));
  vm.range={preset:_phmRange.preset,from:_phmRange.from,to:_phmRange.to,bad:!!rgv.bad,label:_phkS(rgv.label||''),error:_phkS(rgv.error||''),
    presets:PHM_RANGES.map(function(r){return{key:r[0],label:r[1]};})};
  vm.posError=_phmPos.state==='error'?_phkPosErr():null;
  vm.asOf=_phmPos.state==='ok'?'Purchase orders read at '+_phmTime(_phmPos.at)+' (PKT)'+(_phmPos.refreshing?_phkS(phI18nD('ov.refreshing_suffix')):'')+'.':'';
  vm.now=PHM_NOW_TILES.filter(function(id){return M.tiles[id];}).map(function(id){return _phkTileOf(M.tiles[id]);});
  vm.inRange=PHM_RANGE_TILES.filter(function(id){return M.tiles[id];}).map(function(id){return _phkTileOf(M.tiles[id]);});
  const pt=M.tiles.pipeline;
  vm.stages=!pt||pt.state==='unavailable'?null:PH_REAL_STAGE_ORDER.map(function(s){return{key:s,label:_phkS(_phmStageLabel(s)),n:pt.rows.filter(function(r){return r.stage===s;}).length};});
  vm.stagesNote=!pt||pt.state==='unavailable'?_phkS(pt?pt.value:'unavailable — pos'):'';
  vm.hold=_phkHoldTile(M);
  vm.attention=_phkAttentionOf(M);
  vm.qc=_phkQcOf(M,ctx);
  const sv=M.settings,S=sv.S,def=function(k){return sv.isDefault[k]?' (default)':'';};
  vm.settings=[['Source',sv.source],['Daily capacity',_phmN(S.dailyCapacity)+' pcs a day'+def('dailyCapacity')],['Delay target',S.delayTargetDays+' days, issue to cut'+def('delayTargetDays')],
    ['Stuck after',S.stuckDays+' days at one stage'+def('stuckDays')],['Cut gate',S.cutGate[0]+'–'+S.cutGate[1]+'% of the ordered quantity'+def('cutGate')],
    ['Weekly off days',S.offWeekdays.length?S.offWeekdays.map(function(d){return['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d];}).join(', '):'none'+def('offWeekdays')]]
    .map(function(p){return{k:p[0],v:_phkS(p[1])};});
  vm.quality=_phkQualityOf(M);
  return vm;
}
function _phkReportsVm(ctx){
  _phrCtx=ctx;
  const vm=_phkBase('reports',ctx);
  const ensure=_phrEnsure(false);
  if(_phrSrc.pos.state==='loading'||_phrSrc.gatepasses.state==='loading'||_phrSrc.pos.state==='idle'||_phrSrc.gatepasses.state==='idle'){
    vm.loading=true;ensure.then(function(){_phrRepaint();});return vm;
  }
  const model=_phrModelFor(ctx),F=model.filters;
  vm.reports={mode:F.mode,day:phIsDay(F.day)?F.day:'',from:F.from,to:F.to,master:F.master,season:F.season,article:F.article,rangeText:model.rangeText,filterText:_phrFilterText(F,model.masterNames),
    masters:_phrMasterOptions(model).map(function(o){return{key:o[0],label:o[1]};}),
    seasons:[['','All seasons'],['winter','Winter'],['summer','Summer'],['all','All-season'],['none','No season set']].map(function(o){return{key:o[0],label:o[1]};}),
    sourceFailed:['pos','gatepasses'].some(function(k){return _phrSrc[k].state==='error';}),
    notices:model.notices.map(function(n){return{level:n.level,text:n.text};}),
    sections:model.sections.map(function(sec){
      const sel=_phrSel&&_phrSel.sec===sec.id?_phrSel.key:null;
      const cellOf=function(col,v){
        const key=col.f==='verdict'?(v&&typeof v==='object'?v.key:v):'';
        return{t:col.bar?'':_phrCellText(col,v),bar:col.bar?(typeof v==='number'&&isFinite(v)?Math.max(0,Math.min(100,Math.round(v*100))):0):null,verdict:key||'',nodata:typeof v==='string'&&v===PHR_NO_DATA};
      };
      return{id:sec.id,title:sec.title,state:sec.state||'ok',message:sec.message||'',notes:(sec.notes||[]).slice(),
        columns:(sec.columns||[]).map(function(c){return{k:c.k,l:c.bar?'':c.l,n:!!c.n,bar:!!c.bar};}),
        rows:(sec.rows||[]).map(function(r){
          return{key:r.key,flag:!!r.flag,cells:sec.columns.map(function(c,i){return cellOf(c,r.cells[i]);}),pos:(r.pos||[]).length,
            poRows:sel===r.key?(r.pos||[]).map(function(fb){const info=model.poIndex[fb],mm=model.members[fb];if(!info)return null;const q=phWhole(info.po.qty);
              return{fb:info.fb,id:info.id,code:info.code||'—',name:phStr(info.po.name),qty:q===null?'—':_phrN(q,0),stage:info.stage,master:info.master||'Unassigned',cutDay:mm&&mm.cutDay?mm.cutDay:'—',cutUnits:mm&&mm.cutUnits!=null?_phrN(mm.cutUnits,0):'—'};}).filter(Boolean):null};
        }),
        foot:sec.foot?sec.columns.map(function(c,i){return cellOf(c,sec.foot.cells[i]);}):null,selected:sel};
    })};
  vm.model=model;
  return vm;
}
// Every action is the function today's button calls (or a setter of the state today's tab keeps), then today's repaint.
function _phkActions(ctx){
  const repaint=function(){try{ctx.repaint();}catch(e){}};
  const refresh=function(){phmCloseDrawer(false);_phmEnsure(ctx,true);ctx.repaint();Promise.resolve(ctx.reload()).then(function(){try{if(_phmCurrent(ctx))ctx.repaint();}catch(e){}});};
  return{
    goTab:function(id){return typeof phGoTab==='function'?phGoTab(id==='health'?'monitor':id):false;},   // Health is the Monitor tab
    openPO:function(k){return phmOpenPO(k);},
    openQc:function(k){return phmQcOpen(k);},
    openQcDept:function(){if(typeof qcdCan==='function'&&qcdCan('tab:live')===true&&typeof window!=='undefined'&&typeof window.showPage==='function'){window.showPage('qc-dept');return true;}return false;},
    openPass:function(id){return phhOpenPass(id);},
    refresh:refresh,
    retryPos:function(){_phmEnsure(ctx,true);repaint();},
    retryQc:function(){['recon','lots'].forEach(function(s){if(typeof phLoadFailed==='function'&&phLoadFailed(s))phLoadStage(s,{force:true}).then(function(){try{if(_phmCurrent(ctx))ctx.repaint();}catch(e){}});});if(_phmPos.state==='error')_phmEnsure(ctx,true);repaint();},
    setRange:function(p){_phmRange.preset=p;_phmRange.error='';repaint();},
    applyRange:function(f,t){_phmRange.from=f||'';_phmRange.to=t||'';repaint();},
    healthReload:function(){phhEnsure(true,{qc:_phhIsManager(ctx)}).then(function(){repaint();});refresh();},   // the whole page: the checks and the figures under them, so the two never tell a different story
    rptMode:function(m){phrSetMode(m);},rptStep:function(d){phrStep(d);},rptFilter:function(k,v){phrSetFilter(k,v);},rptReset:function(){phrResetFilters();},
    rptReload:function(){phrReload();},rptRetry:function(){phrRetrySources();},rptSelect:function(s,k){phrSelect(s,k);},rptOpenPo:function(fb){phrOpenPo(fb);},
    rptXlsx:function(){return phrExportXlsx(_phrModelFor(ctx));},rptPdf:function(){return phrExportPdf(_phrModelFor(ctx));},rptWa:function(){return phrSharePdf(_phrModelFor(ctx));}
  };
}
function _phkWrap(view,oldRender,build){
  return function(host,ctx){
    if(!_phkOn(ctx,view))return oldRender(host,ctx);
    let h=_phkHosts[view];
    if(!h){h=document.createElement('div');h.setAttribute('data-ph-kit',view);if(view==='reports')h.id='phr-root';_phkHosts[view]=h;}
    ctx.clear(host);host.appendChild(h);
    let vm;
    try{vm=build(ctx);}catch(e){
      console.warn('[prod-ops] kit '+view+' model failed, showing today\'s tab:',e);
      _phkDown=true;kitUnmount(h);ctx.clear(host);return oldRender(host,ctx);
    }
    kitMount(h,'ProdOps',{vm:vm,actions:_phkActions(ctx)},function(){
      _phkDown=true;
      if(h.isConnected!==false){ctx.clear(host);oldRender(host,ctx);}
    },'ProdOps:'+view);
  };
}
(function(){
  if(typeof phRegisterTab!=='function'||typeof PH_TABS==='undefined')return;
  const old={};
  PH_TABS.forEach(function(t){old[t.id]=t.render;});
  // a tab is wrapped only when the module that owns it has registered (its render is that module's function): a missing module stays missing
  const wraps={monitor:['_phmRenderMonitor',_phkHealthVm],
    reports:['phrRender',_phkReportsVm]};
  Object.keys(wraps).forEach(function(id){
    if(typeof old[id]!=='function'||old[id].name!==wraps[id][0])return;
    phRegisterTab(id,{render:_phkWrap(id,old[id],wraps[id][1])});
  });
  // the rail and the page title say Health while the kit draws the Monitor tab, and Monitor in every other case
  const mt=PH_TABS.filter(function(t){return t.id==='monitor';})[0];
  if(mt){
    const on=function(){try{return _phkFlag('monitor')&&typeof _phUiCanManage==='function'&&_phUiCanManage()===true;}catch(e){return false;}};
    [['label','Health'],['short','He']].forEach(function(k){
      let own=mt[k[0]];
      Object.defineProperty(mt,k[0],{configurable:true,enumerable:true,set:function(v){own=v;},get:function(){return on()?k[1]:own;}});
    });
  }
})();
