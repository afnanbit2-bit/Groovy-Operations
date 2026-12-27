/* po-sheet.js: the two views around data entry (js/po-entry.js draws them, _poe.view): the sheet of a PO that is not cut yet, exactly as it prints, and the finished PO with
   every paper of it, to look at and to print again. Prefix pov. Nothing here writes; printing the sheet is ponPrint (js/po-new.js), which notes the print on the PO.
   The sheet is the print engine's own drawing (printDocument, deliver 'svg'), so the screen and the paper cannot differ. */

/* ── rules (pure) ── */
/* Is the paper on the floor still the newest sheet? {state:'never'|'old'|'ok', at, by} from the print log, the last change and the added notes. */
function povPrinted(po){
  const ms=v=>typeof v==='number'?v:Date.parse(v)||0,last=(po.printLog||[]).filter(l=>l.stage==='draft').pop();
  if(!last)return{state:'never'};
  const changed=Math.max(ms(po.editedAt),...(po.addNotes||[]).map(n=>ms(n.at)));
  return{state:changed>ms(last.at)?'old':'ok',at:ms(last.at),by:last.byName||last.by||''};
}
/* Ordered against cut, by size. */
function povCut(po){
  const e=po.cutEntry||{},cut=po.cutQty&&typeof po.cutQty==='object'?po.cutQty:e.sizes||{},n=v=>Number(v)||0,own=po.sizes||{};
  const rows=POE_SIZES.filter(z=>n(own[z])||n(cut[z])).map(z=>({z,ordered:n(own[z]),cut:n(cut[z]),bundles:e.split&&e.split[z]||[]})),sum=k=>rows.reduce((a,r)=>a+r[k],0);
  return{rows,ordered:sum('ordered'),cut:sum('cut'),bundles:rows.reduce((a,r)=>a+r.bundles.length,0)};
}
/* The gate passes a finished PO has or still needs: [{pass} | {make:true} | {after:job}] with `job` for a vendor's. The first job always has one; the next one follows when the pieces are back. */
function povPapers(po,passes){
  const ok=p=>p&&p.poId===po.id&&!p.voided&&!p.cancelled,id=po.cutEntry&&po.cutEntry.passId,jobs=vgpJobs(po);
  const out=[{pass:passes.find(p=>ok(p)&&p.id===id)||passes.find(p=>ok(p)&&p.gpType==='fabric')||null}];
  jobs.forEach((job,i)=>{
    const pass=vgpPassOf(po,job.kind,passes),before=i&&vgpPassOf(po,jobs[i-1].kind,passes),next=before&&vgpAfter(before,po,passes);
    out.push(pass?{job,pass}:!i||next&&next.job.kind===job.kind?{job,make:true}:{job,after:jobs[i-1]});
  });
  return out;
}

/* ── on the page ── */
let _pov={key:'',svg:''};   // the drawing of the open sheet: first without its pictures, then with them
function _povKey(po){return[po.id,po.sheetVersion,po.editedAt,(po.addNotes||[]).length,poeStageOf(po)].join('|');}
async function _povDraw(po){
  const key=_povKey(po),put=()=>{const b=document.getElementById('pov-paper');if(b&&b.getAttribute('data-key')===key)b.innerHTML=_pov.svg;};   // the engine's own markup, every stored text escaped in it
  if(_pov.key===key){put();return;}
  _pov={key,svg:''};
  for(const photos of[false,true]){
    try{
      const r=await window.printDocument({type:'po-draft',deliver:'svg',photos,data:ponSheet(po,{now:Date.now(),by:session.name,bars:_bscBars(po.id),state:ponDraft(po)?'DRAFT':'CUTTING'})});
      if(_pov.key!==key)return;
      _pov.svg=r.svg;put();
    }catch(e){
      console.warn('[po-sheet] the sheet could not be drawn:',e);
      if(_pov.key!==key||_pov.svg)return;
      _pov.key='';const b=document.getElementById('pov-paper');if(b)b.replaceWith(_povPlain(po,'pov.no_draw'));return;
    }
  }
  if(/did not load/.test(_pov.svg))_pov.key='';   // a picture is missing: ask again the next time it is opened
}
/* A PO without a sheet of its own (made before sheets had versions), or a sheet that could not be drawn: its facts in words. */
function _povPlain(po,why){
  const d=_poeE('div','poe-doc pov-plain');d.appendChild(_poeTE('p','wb-note',why));d.appendChild(_poeInfoGrid(po,_poeWorkingCheck()));
  const n=_poeNotes(po);if(n)d.appendChild(n);
  return d;
}
function povSheet(po){
  const wrap=_poeE('div','pov'),side=_poeE('aside','pov-side'),own=ponOwns(po),say=(cls,key,p)=>side.appendChild(_poeTE('p','wb-note '+cls,key,p));
  if(own){const b=_poeE('div','pov-paper');b.id='pov-paper';b.setAttribute('data-key',_povKey(po));b.appendChild(_poeTE('p','wb-mute','pov.drawing'));wrap.appendChild(b);setTimeout(()=>_povDraw(po),0);}
  else wrap.appendChild(_povPlain(po,'pov.no_sheet'));
  if(own){const p=povPrinted(po);say(p.state==='old'?'bad':'','pov.print_'+p.state,{when:_poeFmtDue(p.at),by:p.by,v:po.sheetVersion});if(p.state==='old'&&po.sheetChange)side.appendChild(_poeE('p','wb-mute',po.sheetChange));}
  if(poeCanEnter(_poeUser())&&!_poeIsPc())say('warn','poe.ro_phone');
  const m=_poeMarks(po.id);if(m)side.appendChild(m);
  if(side.firstChild)wrap.appendChild(side);
  return wrap;
}
const _povWho=u=>!u?'—':u==='uzaib'?'Kashif':u.charAt(0).toUpperCase()+u.slice(1);
function _povTable(cls,heads,rows,foot){
  const t=_poeE('table','poe-table '+cls),line=(tag,cells)=>{const tr=_poeE('tr');cells.forEach((c,i)=>{const td=_poeE(tag,/^[+-]?[\d.]+( kg| m)?$/.test(c)?'poe-n':'');phI18nSet(td,tag==='th'?_poeD(c):c);if(!i&&tag==='td')td.classList.add('poe-b');tr.appendChild(td);});return tr;};
  const h=_poeE('thead'),b=_poeE('tbody');h.appendChild(line('th',heads));rows.forEach(r=>b.appendChild(line('td',r)));t.appendChild(h);t.appendChild(b);
  if(foot){const f=_poeE('tfoot'),tr=line('td',foot);f.appendChild(tr);t.appendChild(f);}
  const w=_poeE('div','poe-tablewrap');w.appendChild(t);return w;
}
/* passes: '' | 'loading' | 'ok' | 'error', whether the gate passes of this PO were just read */
function povDone(po,passes){
  const wrap=_poeE('div','pov pov-done'),doc=_poeE('div','poe-doc'),e=po.cutEntry||{},c=povCut(po),rolls=e.rolls||[],unit=e.unit||'kg',used=Math.round(rolls.reduce((a,r)=>a+(r.useWeight||0),0)*100)/100,bk=_poeBuckets();
  const facts=_poeE('div','poe-info'),fact=(k,v)=>{const x=_poeE('div','poe-cell');x.appendChild(_poeTE('span','poe-k',k));x.appendChild(_poeE('span','poe-v',v||'—'));facts.appendChild(x);};
  fact('poe.k_article',po.name);fact('poe.k_code',po.code);fact('poe.k_fabric',po.fabric);if(po.colour)fact('poe.k_colour',po.colour);if(po.finishedColour)fact('poe.k_finished',po.finishedColour);
  fact('pov.cut_on',_poeFmtDue(po.liveAt||e.committedAt||Date.parse(po.cutAt)));fact('poe.k_master',po.cutMaster||e.master);fact('pov.by',_povWho(po.liveBy||e.committedBy));
  doc.appendChild(facts);
  const h=k=>doc.appendChild(_poeTE('h2','pov-h',k));
  h('poe.pieces_by_size');
  doc.appendChild(_povTable('',['poe.th_size','poe.th_ordered','poe.th_cut','pov.th_diff','poe.sum_bundles'],c.rows.map(r=>[r.z,r.ordered,r.cut,_povDiff(r.cut-r.ordered),r.bundles.length?r.bundles.join('-')+' ('+r.bundles.length+')':'—']),
    [_poeD('poe.total'),c.ordered,c.cut,_povDiff(c.cut-c.ordered),_poeD('pov.n_bundles',{n:c.bundles})]));
  h('poe.fabric_used');
  if(rolls.length)doc.appendChild(_povTable('',['poe.th_code','poe.th_fabric','poe.th_full','poe.th_used','poe.th_left'],rolls.map(r=>{const b=bk[r.invKey];return[r.rollCode,b?b.fabType+' '+(b.gsm||0)+'gsm '+b.color:r.invKey,r.weight,r.useWeight,Math.round((r.weight-r.useWeight)*100)/100];}),
    [_poeD('poe.total'),'','',used+' '+unit,c.cut?_poeD('pov.each',{n:unit==='kg'?Math.round(used*1000/c.cut)+' g':Math.round(used*100/c.cut)/100+' m'}):'']));
  else doc.appendChild(_poeTE('p','wb-mute','pov.no_rolls'));
  const n=_poeNotes(po);if(n)doc.appendChild(n);
  wrap.appendChild(doc);wrap.appendChild(_povPapersBox(po,passes));
  return wrap;
}
const _povDiff=n=>n>0?'+'+n:String(n);
function _povPapersBox(po,state){
  const side=_poeE('aside','pov-side pov-papers'),line=(title,sub,btn)=>{const d=_poeE('div','pov-paperline'),t=_poeE('div','');t.appendChild(title);if(sub)t.appendChild(sub);d.appendChild(t);if(btn)d.appendChild(btn);side.appendChild(d);};
  side.appendChild(_poeTE('h2','pov-h','pov.papers'));
  line(_poeTE('b','','pov.final_po'),null,_poeBtn('key','pov.print',()=>window.generatePOPdf(po.fbKey||po.id)));
  if(state==='error'){const p=_poeTE('p','wb-note bad','pov.passes_failed');side.appendChild(p);side.appendChild(_poeBtn('','cutting.refresh',()=>_poeFresh()));}
  povPapers(po,typeof allPasses!=='undefined'&&allPasses||[]).forEach(x=>{
    const at=x.job?{job:_poeD('poe.job_'+x.job.kind),vendor:x.pass?x.pass.dest:x.job.vendor}:null,p=x.pass,title=at?_poeTE('b','','pov.job_pass',at):_poeTE('b','','pov.fabric_pass');
    if(p){const s=typeof gpnStatus==='function'?gpnStatus(p).label:'';return line(title,_poeE('span','wb-mute',[p.id,p.totalUnits?p.totalUnits+' pcs':'',s].filter(Boolean).join(' · ')),_poeBtn('','pov.print',()=>window.generateGPPdf(p.id)));}
    if(state!=='ok')return line(title,_poeTE('span','wb-mute',state==='error'?'pov.not_read':'pov.reading'));
    if(x.after)return line(title,_poeTE('span','wb-mute','pov.after',{vendor:x.after.vendor}));
    line(title,_poeTE('span','wb-mute',x.make&&typeof window.vgpOpenMake==='function'?'pov.not_made':'pov.not_made_ask'),x.make&&typeof window.vgpOpenMake==='function'?_poeBtn('key','pov.make',()=>window.vgpOpenMake(po.id)):null);
  });
  return side;
}
