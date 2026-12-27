/* js/po-marks.js: Urgent, High, Hold with a reason, and notes, on the PO itself (the PO page and the rows of the PO Registry). Prefix: pom. Loaded after js/po-registry.js.
   Storage and writers are the ones of Production Ops: po_marks/{PO-nnn} and its notes, phMarksSave and phMarkComment (js/ph-write.js). Nothing here writes by itself.
   Who: afnan, ammar, mustafa (phCanManage; the rules hold the same). A save keeps every mark it does not change (an old colour or text mark stays).
   What is typed and not saved yet stays in this list until it is saved, also when the page is left. Look: css/workbench.css. docs/claude/po-flow.md. */
let _pom={};            // {PO id: {hold: text or null (form closed), note: text, notes: null | 'reading' | rows | {bad: text}, msg, bad}}
let _pomBusy=false;
const _pomOf=id=>_pom[id]||(_pom[id]={hold:null,note:'',notes:null,msg:'',bad:false});
const _pomPri=[['normal','Normal'],['high','High'],['urgent','Urgent']];
const _pomWhen=n=>[n.byName||n.by,_porMsTime(n.at)].filter(Boolean).join(', ');
function pomCan(f){return typeof phCanManage==='function'&&phCanManage()===true&&/^PO-\d{3,}$/.test(f.id);}
const _pomMarks=f=>f.mark.row&&f.mark.row.marks||{};

// The last note, one quiet line on a row of the list.
function pomLastHTML(f){
  const r=f.mark.row;if(!r||!r.lastNote)return'';
  return'<small class="pom-last">Note: '+_porEsc(r.lastNote)+' <span>('+_porEsc(_pomWhen({byName:r.lastNoteBy,at:r.lastNoteAt}))+(r.noteCount>1?', '+_porCount(r.noteCount,'note'):'')+')</span></small>';
}
// The row on the PO page.
function pomHTML(f){
  if(!pomCan(f))return pomLastHTML(f);
  if(f.mark.state==='unread')return'<p class="wb-mute">Urgent, hold and notes: '+(_porSide.state==='done'?'could not be read. Reload the page to try again.':'reading')+'</p>';
  const E=_porEsc,D=_pomOf(f.id),row=f.mark.row,n=row&&row.noteCount||0,off=_pomBusy?' disabled':'',id=' data-id="'+E(f.id)+'"',P=f.priority||'normal';
  const btn=(k,label,x)=>'<button type="button" class="wb-btn wb-press" id="pom-'+k+'"'+id+(x||'')+off+'>'+label+'</button>';
  let h='<div class="pom" onclick="window.pomClick(event)"><div class="pom-row"><span class="pom-pri" role="group" aria-label="Priority">'+_pomPri.map(p=>btn(p[0],p[1],' data-pri="'+p[0]+'" aria-pressed="'+(P===p[0])+'"')).join('')+'</span>'
    +(f.held?btn('off','Take off hold'):btn('hold','Hold',' aria-expanded="'+(D.hold!==null)+'"'))+btn('notes',n?_porCount(n,'note'):'Add a note',' aria-expanded="'+(D.notes!==null)+'"')+'</div>';
  if(D.hold!==null&&!f.held)h+='<div class="pom-form"><label class="wb-lab" for="pom-why">Why is it on hold?</label><input id="pom-why" class="wb-in" type="text" maxlength="200"'+id+' value="'+E(D.hold)+'" oninput="window.pomType(this,\'hold\')" onkeydown="if(event.key===\'Enter\')document.getElementById(\'pom-hold-go\').click()">'+btn('hold-go','Put on hold')+'</div>';
  if(D.notes!==null)h+='<div class="pom-form"><label class="wb-lab" for="pom-note">New note</label><textarea id="pom-note" class="wb-in" maxlength="500"'+id+' oninput="window.pomType(this,\'note\')">'+E(D.note)+'</textarea>'+btn('note-go','Save note')+'</div>'
    +(D.notes==='reading'?'<p class="wb-mute">Reading the notes</p>':D.notes.bad?'<p class="wb-err">'+E(D.notes.bad)+'</p>':'<ul class="pom-notes">'+D.notes.map(x=>'<li>'+E(x.text)+'<small>'+E(_pomWhen(x))+'</small></li>').join('')+'</ul>');
  else h+=pomLastHTML(f);
  return h+(D.msg?'<p class="'+(D.bad?'wb-err':'wb-mute')+'" role="'+(D.bad?'alert':'status')+'">'+E(D.msg)+'</p>':'')+'</div>';
}
function _pomPaint(){_porDetailRepaint();}
async function _pomRun(id,fn){
  if(_pomBusy)return;const D=_pomOf(id);
  _pomBusy=true;D.msg='';D.bad=false;_pomPaint();
  let r;try{r=await fn(D);}catch(e){r={ok:false,error:String(e&&e.message||e)};}
  if(!r.ok){
    D.bad=true;D.msg='Not saved. '+(r.code==='stale'?'Somebody changed it a moment ago. Look again.':r.error||'');
    if(r.code==='stale')await phLoadStage('marks',{force:true});
  }
  _pomBusy=false;_pomPaint();
}
// ch: {priority} or {hold}. The other marks of the PO go along unchanged.
function pomSave(id,ch){
  return _pomRun(id,async D=>{
    const row=phMarkOf(id),r=await phMarksSave(id,Object.assign({},row&&row.marks,ch),row?{expectedRev:row.rev}:{});
    if(r.ok){D.msg='Saved';if(ch.hold)D.hold=null;}
    return r;
  });
}
function pomNote(id){
  return _pomRun(id,async D=>{
    const text=D.note,r=await phMarkComment(id,text);
    if(r.ok){if(D.note===text)D.note='';D.msg='Note saved';await _pomRead(id);}
    return r;
  });
}
async function _pomRead(id){const D=_pomOf(id),r=await phMarkNotesOf(id);D.notes=r.ok?r.rows:{bad:'The notes could not be read. Press the button again.'};}
if(typeof window!=='undefined'){
  window.pomType=(el,k)=>{_pomOf(el.getAttribute('data-id'))[k]=el.value;};
  window.pomClick=function(e){
    const b=e.target.closest('button'),id=b&&b.getAttribute('data-id'),k=b&&b.id.slice(4);if(!id||_pomBusy)return;
    const D=_pomOf(id),f=_porOf(allPOs.find(p=>p.id===id)),pri=b.getAttribute('data-pri'),focus=x=>{const el=document.getElementById(x);if(el)el.focus();};
    D.msg='';D.bad=false;
    if(pri){
      if(pri===(f.priority||'normal'))return;
      if(pri==='normal'&&!f.mark.priority){D.bad=true;D.msg=f.priority==='urgent'?'It was made as Urgent on the New PO form, so it cannot be Normal here. High can be set.':'It was made as High on the New PO form, so it cannot be Normal here.';return _pomPaint();}
      return pomSave(id,{priority:pri});
    }
    if(k==='off')return pomSave(id,{hold:null});
    if(k==='hold'){D.hold=D.hold===null?'':null;_pomPaint();return focus('pom-why');}
    if(k==='hold-go'){
      if(!(D.hold||'').trim()){D.bad=true;D.msg='Write why it is on hold.';_pomPaint();return focus('pom-why');}
      return pomSave(id,{hold:{reason:D.hold}});
    }
    if(k==='note-go'){if(!D.note.trim()){D.bad=true;D.msg='Write the note first.';_pomPaint();return focus('pom-note');}return pomNote(id);}
    if(k==='notes'){
      if(D.notes!==null&&!D.notes.bad){D.notes=null;return _pomPaint();}
      D.notes='reading';_pomPaint();focus('pom-note');return _pomRead(id).then(_pomPaint);
    }
  };
}
