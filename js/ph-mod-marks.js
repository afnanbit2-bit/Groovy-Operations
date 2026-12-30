/* ─────────────────────────────────────────────────────────────────────────
   Production Ops ▸ manager marks and comments on a PO (WP2, 18 Oct 2026)

   Managers (afnan, ammar, mustafa) place per-PO marks: priority (urgent / high), a hold with a reason, a highlight colour
   from a fixed palette and a short text mark, plus a comment thread. Kashif (login `uzaib`) SEES every mark, on the
   Cutting list, the draft sheet, the data entry screen and the Monitor attention rows, and can never create, edit or remove one:
   the controls are not drawn here (js/po-marks.js has them), and firestore.rules refuses the write.

   Reads: the 'marks' stage of js/ph-data.js (po_marks, one bounded read, never rejects). A failed read is NAMED
   (phMarksState) and prints no badge; it is never "no marks".
   Writes: none here; js/po-marks.js saves through js/ph-write.js. A hold is a NOTE for everyone: it does not change the delay or
   stuck counts (ph-core is untouched).

   Every mark is drawn with a colour AND a glyph AND a word (never colour alone). Every stored string reaches the page
   through textContent. Strings come from js/ph-i18n.js (marks.*; the Urdu is review:true). Globals are phmk / _phmk / PHMK_ prefixed.
   ───────────────────────────────────────────────────────────────────────── */

const PHMK_COLOURS=Object.freeze(['amber','red','green','blue','purple','teal']);
let _phmkNotes={};             // poId -> {state:'idle'|'loading'|'ok'|'error', rows, text}

function _phmkRow(poId){return typeof phMarkOf==='function'?phMarkOf(poId):null;}
function _phmkMarks(poId){const r=_phmkRow(poId);return r&&r.marks&&typeof r.marks==='object'?r.marks:null;}

/* ── what everybody sees ──────────────────────────────────────────────── */
// One badge: glyph (decorative) + word. The colour is the third cue, never the only one.
function _phmkBadge(b){
  const el=phEl('span','phmk-b phmk-c-'+b.colour+' phmk-k-'+b.kind);
  el.appendChild(phEl('span','phmk-g',b.glyph));
  el.lastChild.setAttribute('aria-hidden','true');
  if(b.kind==='label'){el.appendChild(phEl('span','phmk-w',null));el.lastChild.textContent=b.text;}
  else{
    el.appendChild(phEl('span','phmk-w',phI18nD(b.key)));
  }
  if(b.kind==='hold'&&b.text)el.setAttribute('title',phI18nAttr(phI18nD('marks.hold_reason_is',{why:b.text})));
  return el;
}
// The badges of a PO as a span, or null when it has no mark (or marks were not read: the caller says so once, phmkNoteNode).
function phmkBadgesNode(poId){
  if(typeof phMarkBadges!=='function')return null;
  const m=_phmkMarks(poId);
  if(!m)return null;
  const list=phMarkBadges(m);
  const row=_phmkRow(poId);
  const n=row&&typeof row.noteCount==='number'?row.noteCount:0;
  if(!list.length&&!n)return null;
  const wrap=phEl('span','phmk-badges');
  wrap.setAttribute('data-phmk-po',String(poId));
  list.forEach(function(b){wrap.appendChild(_phmkBadge(b));});
  if(n>0){
    const c=phEl('span','phmk-b phmk-c-blue phmk-k-comments');
    c.appendChild(phEl('span','phmk-g','\u{1F4AC}'));c.lastChild.setAttribute('aria-hidden','true');
    c.appendChild(phEl('span','phmk-w',phI18nD(n===1?'marks.n_comment':'marks.n_comments',{n:n})));
    wrap.appendChild(c);
  }
  return wrap;
}
// The marks of a PO as ONE plain sentence (English words; hold reason, text mark, comment count) for a title / aria-label. '' = no mark or marks not read.
function phmkTextOf(poId){
  if(typeof phMarkBadges!=='function')return'';
  const m=_phmkMarks(poId);if(!m)return'';
  const row=_phmkRow(poId),n=row&&typeof row.noteCount==='number'?row.noteCount:0;
  const bits=phMarkBadges(m).map(function(b){return b.kind==='label'?b.text:phI18nT(b.key,null,'en')+(b.kind==='hold'&&b.text?' ('+b.text+')':'');});
  if(n>0)bits.push(phI18nT(n===1?'marks.n_comment':'marks.n_comments',{n:n},'en'));
  return bits.join(', ');
}
// Tint a tile / chip / row for a highlight and a hold, and add its badges. Returns true when anything was added.
function phmkApply(node,poId){
  if(!node)return false;
  const m=_phmkMarks(poId);
  const b=phmkBadgesNode(poId);
  if(!m||!b)return false;
  if(PHMK_COLOURS.indexOf(m.highlight)>-1){node.classList.add('phmk-hl');node.classList.add('phmk-hl-'+m.highlight);}
  if(m.hold)node.classList.add('phmk-held');
  if(m.priority==='urgent')node.classList.add('phmk-urgent');
  node.appendChild(b);
  return true;
}
// The full read-only text of the marks (hold reason, text mark, last comment) for a bigger surface (the cutting card).
function phmkSummaryNode(poId,opts){
  const row=_phmkRow(poId),m=_phmkMarks(poId);
  if(!row)return null;
  const box=phEl('div','phmk-summary');
  box.setAttribute('data-phmk-po',String(poId));
  const b=phmkBadgesNode(poId);
  if(!b)return null;
  box.appendChild(b);
  if(m&&m.hold&&m.hold.reason){const p=phEl('p','phmk-line',null);p.textContent=phI18nStr(phI18nD('marks.hold_reason_is',{why:m.hold.reason}));box.appendChild(p);}
  if(row.lastNote&&!(opts&&opts.noComments)){   // a page that shows every comment asks for none here
    const p=phEl('p','phmk-line phmk-last',null);
    p.textContent=phI18nStr(phI18nD('marks.last_comment',{who:row.lastNoteBy||'',text:row.lastNote}));
    box.appendChild(p);
  }
  return box;
}
// One line when the marks could not be read (shown once per screen, never as "no marks").
function phmkNoteNode(){
  if(typeof phMarksState!=='function')return null;
  const st=phMarksState();
  if(!st.failed)return null;
  const p=phEl('p','phmk-unavail',null);
  p.setAttribute('role','status');
  p.textContent=phI18nStr(phI18nD('marks.unavailable',{why:st.text||'po_marks'}));
  return p;
}

/* ── the comments ──────────────────────────────────────────────────────── */
async function _phmkLoadNotes(poId,repaint){
  if(typeof phMarkNotesOf!=='function')return;
  _phmkNotes[poId]={state:'loading',rows:null,text:''};
  const r=await phMarkNotesOf(poId);
  _phmkNotes[poId]=r.ok?{state:'ok',rows:r.rows,count:(_phmkRow(poId)||{}).noteCount,text:''}:{state:'error',rows:null,text:r.text||''};
  repaint();
}
// The comments of a PO as they stand (being read, failed, none, or the list), added to node. load() reads them again.
function _phmkRows(node,poId,load){
  const ns=_phmkNotes[poId]||{state:'idle'};
  if(ns.state==='loading')node.appendChild(phEl('p','phmk-note',phI18nD('marks.comments_loading')));
  else if(ns.state==='ok'&&!ns.rows.length)node.appendChild(phEl('p','phmk-note',phI18nD('marks.comments_none')));
  else if(ns.state==='ok'){
    const ul=phEl('ul','phmk-thread');
    ns.rows.forEach(function(r){
      const who=phEl('span','phmk-cmt-who',null),tx=phEl('span','phmk-cmt-text',null);
      who.textContent=(r.byName||r.by||'')+' · '+(typeof r.at==='number'?new Date(r.at).toLocaleString('en-GB'):'');tx.textContent=r.text||'';
      ul.appendChild(phEl('li','phmk-cmt',null,[who,tx]));
    });
    node.appendChild(ul);
  }else{
    if(ns.state==='error'){const p=phEl('p','phmk-unavail',null);p.setAttribute('role','alert');p.textContent=phI18nStr(phI18nD('marks.comments_failed',{why:ns.text||''}));node.appendChild(p);}
    const b=phEl('button','ph-btn phmk-load',phI18nD('marks.comments_load'));b.setAttribute('type','button');b.addEventListener('click',load);node.appendChild(b);
  }
}
/* Every comment on a PO, read only (the draft sheet and the data entry screen). null when there is none. It reads them by itself and fills its own box; a page that is drawn again uses the copy in memory. */
function phmkThreadNode(poId){
  const row=_phmkRow(poId);if(!row||!(row.noteCount>0))return null;
  const box=phEl('div','phmk-thread-ro',null,[phEl('div','phmk-lab',phI18nD('marks.comments'))]),body=phEl('div','');
  body.id='phmk-thread-body';body.setAttribute('data-po',String(poId));box.appendChild(body);
  const ns=_phmkNotes[poId],load=function(){_phmkLoadNotes(poId,function(){const b=document.getElementById('phmk-thread-body');if(b&&b.getAttribute('data-po')===String(poId))_phmkRows(phClear(b),poId,load);});};
  if(!ns||ns.state==='ok'&&ns.count!==row.noteCount)load();
  _phmkRows(body,poId,load);
  return box;
}
