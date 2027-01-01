/* po-sheet.js: the two views around data entry (js/po-entry.js draws them, _poe.view): the sheet of a PO that is not cut yet, exactly as it prints, and the finished PO with
   every paper of it, to look at and to print again. Prefix pov. Nothing here writes (the outside work of an older PO: js/po-outside.js); printing the sheet is ponPrint (js/po-new.js), which notes the print on the PO.
   The sheet is the print engine's own drawing (printDocument, deliver 'svg'), so the screen and the paper cannot differ. */

/* ── rules (pure) ── */
/* Is the paper on the floor still the newest sheet? {state:'never'|'old'|'ok', at, by, u, was:{v,qty}} from the print log, the last change and the added notes. was: the version on that paper, when it is an older one. */
function povPrinted(po){
  const ms=v=>typeof v==='number'?v:Date.parse(v)||0,last=(po.printLog||[]).filter(l=>l.stage==='draft').pop();
  if(!last)return{state:'never'};
  const changed=Math.max(ms(po.editedAt),...(po.addNotes||[]).map(n=>ms(n.at)));
  return{state:changed>ms(last.at)?'old':'ok',at:ms(last.at),by:last.byName||last.by||'',u:last.by||'',was:(po.sheetWas||[]).find(w=>w.till>ms(last.at))||null};
}
/* Ordered against cut, by size. */
function povCut(po){
  const e=po.cutEntry||{},cut=po.cutQty&&typeof po.cutQty==='object'?po.cutQty:e.sizes||{},n=v=>Number(v)||0,own=po.sizes||{};
  const rows=POE_SIZES.filter(z=>n(own[z])||n(cut[z])).map(z=>({z,ordered:n(own[z]),cut:n(cut[z]),bundles:e.split&&e.split[z]||[]})),sum=k=>rows.reduce((a,r)=>a+r[k],0);
  return{rows,ordered:sum('ordered'),cut:sum('cut'),bundles:rows.reduce((a,r)=>a+r.bundles.length,0)};
}
/* The gate passes of a finished PO: [{pass} for the fabric, then for each outside job {job,pass} for every pass it has, {job,before} for a job done before the app made passes, {job,due,mine} for what can go out now, or {job,after} while it waits (after null: for the stitching)].
   kinds: the jobs this person may make a pass for. */
function povPapers(po,passes,kinds){
  const id=po.cutEntry&&po.cutEntry.passId,jobs=vgpJobs(po),own=(passes||[]).filter(p=>p&&p.poId===po.id&&!p.voided&&!p.cancelled&&p.gpType==='fabric');
  const due=kinds&&kinds.length?vgpDueNow(po,passes,kinds):null,out=[{pass:own.find(p=>p.id===id)||own[0]||null}];
  jobs.forEach((job,i)=>{
    const l=vgpPassesOf(po,job.kind,passes),mine=!!due&&due.job.kind===job.kind,now=mine?due:vgpDue(po,job.kind,passes);
    l.forEach(pass=>out.push({job,pass}));
    if(now)out.push({job,due:now,mine});
    else if(!l.length&&vgpBefore(po,job.kind,passes))out.push({job,before:vgpBefore(po,job.kind,passes)});
    else if(!l.length)out.push({job,after:jobs[i-1]||null});
  });
  return out;
}

/* ── on the page ── */
let _pov={key:'',svg:''};   // the drawing of the open sheet: first without its pictures, then with them
const _povMark=po=>{const m=phMarkOf(po.id);return{mark:m&&m.marks||null,markOk:phMarksState().ok};};   // as Production Ops read them
function _povKey(po){const k=_povMark(po),n=poPrintMarkNow(po,k.mark,k.markOk);return[po.id,po.sheetVersion,po.editedAt,JSON.stringify([po.jobs,po.work]),(po.addNotes||[]).length,poeStageOf(po),n.priority,n.said].join('|');}
async function _povDraw(po){
  const key=_povKey(po),put=()=>{const b=document.getElementById('pov-paper');if(b&&b.getAttribute('data-key')===key){b.innerHTML=_pov.svg;if(typeof _pcuKitDrawn==='function')_pcuKitDrawn();}};   // the engine's own markup, every stored text escaped in it
  if(_pov.key===key){put();return;}
  _pov={key,svg:''};
  let data=null;
  for(const photos of[false,true]){
    try{
      data=data||await ponSheetNow(po,{now:Date.now(),by:session.name,bars:_bscBars(po.id),..._povMark(po)});
      const r=await window.printDocument({type:'po-draft',deliver:'svg',photos,data:{...data}});
      if(_pov.key!==key)return;
      _pov.svg=r.svg;put();
    }catch(e){
      console.warn('[po-sheet] the sheet could not be drawn:',e);
      if(_pov.key!==key||_pov.svg)return;
      _pov.key='';if(typeof _pcuKitFailed==='function'&&_pcuKitFailed(po))return;const b=document.getElementById('pov-paper');if(b)b.replaceWith(_povPlain(po,'pov.no_draw'));return;
    }
  }
  if(/could not|did not load/.test(_pov.svg))_pov.key='';   // a picture is missing: ask again the next time it is opened
}
/* A PO of the old form that is not to be cut any more (cancelled), or a sheet that could not be drawn: its facts in words. */
function _povPlain(po,why){
  const d=_poeE('div','poe-doc pov-plain');d.appendChild(_poeTE('p','wb-note',why));d.appendChild(_poeInfoGrid(po,_poeWorkingCheck()));
  const n=_poeNotes(po);if(n)d.appendChild(n);
  return d;
}
function povSheet(po){
  const wrap=_poeE('div','pov'),side=_poeE('aside','pov-side'),own=ponOwns(po),sheet=own||ponOldToCut(po),say=(cls,key,p)=>side.appendChild(_poeTE('p','wb-note '+cls,key,p));
  if(sheet){const b=_poeE('div','pov-paper');b.id='pov-paper';b.setAttribute('data-key',_povKey(po));b.appendChild(_poeTE('p','wb-mute','pov.drawing'));wrap.appendChild(b);setTimeout(()=>_povDraw(po),0);}
  else wrap.appendChild(_povPlain(po,'pov.no_sheet'));
  if(own){const p=povPrinted(po);if(p.state!=='old')say('','pov.print_'+p.state,{when:_poeFmtDue(p.at),by:p.by});}
  if(poeCanEnter(_poeUser())&&!_poeIsPc())say('warn','poe.ro_phone');
  if(sheet&&!own&&typeof pwoMay==='function'&&pwoMay()){   // Afnan, Ammar and Mustafa: a PO of the older form did not ask for it
    const p=_poeE('p','wb-note'+(pwoKnown(po)?'':' warn'),'Outside work: '+(pwoKnown(po)?pwoText(pwoOf(po)):'not written on this PO')+' '),b=_poeE('button','wb-btn wb-press',pwoKnown(po)?'Change':'Write it');b.type='button';b.id='pov-work';
    b.onclick=()=>window.pwoOpen(po.id,{onDone:()=>{if(_poe.active)_poeRender();}});p.appendChild(b);side.appendChild(p);
  }
  const m=_poeMarks(po.id);if(m)side.appendChild(m);
  if(side.firstChild)wrap.appendChild(side);
  return wrap;
}
/* The strip over the sheet and the entry while the paper on the floor is an old one: {key,params,change}, or null. */
function povOld(po){
  const p=povPrinted(po),w=p.was;if(p.state!=='old')return null;
  if(!w)return{key:'pov.print_old',params:{when:_poeFmtDue(p.at),by:p.by}};
  return{key:w.qty===po.qty?'pov.old_v':'pov.old_qty',params:{who:p.u===session.u?_poeD('pov.you'):p.by,a:w.v,v:po.sheetVersion,p:w.qty,n:po.qty},change:w.v===po.sheetVersion-1?po.sheetChange||'':''};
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
  rolls.forEach(r=>{const odd=poeRollOdd(po,bk[r.invKey]);if(odd)doc.appendChild(_poeTE('p','wb-note bad','pov.odd',{code:r.rollCode,why:_poeD('poe.odd_'+odd)}));});
  h('poe.pieces_by_size');
  doc.appendChild(_povTable('',['poe.th_size','poe.th_ordered','poe.th_cut','pov.th_diff','poe.sum_bundles'],c.rows.map(r=>[r.z,r.ordered,r.cut,_povDiff(r.cut-r.ordered),r.bundles.length?r.bundles.join('-')+' ('+r.bundles.length+')':'—']),
    [_poeD('poe.total'),c.ordered,c.cut,_povDiff(c.cut-c.ordered),_poeD('pov.n_bundles',{n:c.bundles})]));
  if((e.days||[]).length>1){h('pov.by_day');doc.appendChild(_povTable('',['poe.day',...c.rows.map(r=>r.z),'poe.total'],e.days.map(d=>[_poeFmtDue(d.at),...c.rows.map(r=>d.sizes[r.z]===undefined?'':d.sizes[r.z]),c.rows.reduce((a,r)=>a+(d.sizes[r.z]||0),0)])));}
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
  const passes=typeof allPasses!=='undefined'&&allPasses||[],kinds=vgpJobs(po).map(j=>j.kind).filter(k=>vgpSeesMake(po,k)),l=povPapers(po,passes,kinds);
  side.appendChild(_poeTE('h2','pov-h','pov.papers'));
  const all=_poeBtn('key pov-all','pov.print_all',()=>{all.disabled=true;povPrintAll(po,l).then(()=>{all.disabled=false;});},{disabled:state!=='ok'});all.id='poe-print-all';side.appendChild(all);
  line(_poeTE('b','','pov.final_po'),null,_poeBtn('','pov.print',()=>window.generatePOPdf(po.fbKey||po.id)));
  if(state==='error'){side.appendChild(_poeTE('p','wb-note bad','pov.passes_failed'));side.appendChild(_poeBtn('','cutting.refresh',()=>_poeFresh()));}
  l.forEach(x=>{
    const p=x.pass,title=x.job?_poeTE('b','','pov.job_pass',{job:_poeD('poe.job_'+x.job.kind),vendor:p?p.dest:x.job.vendor}):_poeTE('b','','pov.fabric_pass');
    if(p)return line(title,_poeE('span','wb-mute',[p.id,p.totalUnits?p.totalUnits+' pcs':'',typeof gpnStatus==='function'?gpnStatus(p).label:''].filter(Boolean).join(' · ')),_poeBtn('','pov.print',()=>window.generateGPPdf(p.id)));
    if(x.before)return line(title,_poeTE('span','wb-mute','pov.before_'+x.before.was,{pass:x.before.pass?' · '+x.before.pass:''}));
    if(state!=='ok')return line(title,_poeTE('span','wb-mute',state==='error'?'pov.not_read':'pov.reading'));
    if(!x.due)return line(title,_poeTE('span','wb-mute',x.job&&x.job.kind==='dye'?'pov.dye_next':x.after?'pov.after':'pov.not_made',{vendor:x.after&&x.after.vendor}));
    if(!x.mine)return line(title,_poeTE('span','wb-mute','pov.ask_qc'));
    line(title,_poeTE('span','wb-mute',x.job.kind==='dye'?'pov.dye_ready':x.due.more?'pov.more':x.due.first?'pov.not_made':'pov.back',{n:x.due.max}),_poeBtn('key','pov.make',()=>window.vgpOpenMake(po.id,{onDone:()=>{if(_poe.active)_poeRender();}})));
  });
  return side;
}
/* One PDF: the final PO, the vendors' passes, the fabric pass. The data of each is what its own Print button gives (poPrintRun in js/po-print.js, generateGPPdf in js/gatepass.js). */
async function povPrintAll(po,papers){
  let unread='';
  const pass=p=>({type:'gate-pass',data:Object.assign({},p,{documentType:'Gate Pass',documentNumber:p.id,issuedBy:p.issuer||p.name||'',person:p.name,destination:p.dest,gpType:_gpPdfType(p),saleAccountLabel:'',urduLevel:'none'},gpxPdfExtras(p))});
  const made=await window.printPapers({filename:po.id+'-papers.pdf',items:async()=>{
    const rb=await poPrintReadBundles(po),l=papers.filter(y=>y.pass);unread=rb.ok?'':rb.error;
    return[{type:'po',data:Object.assign(_poPdfData(po),{final:await poPrintFinalNow(po,rb)})},...l.filter(y=>y.job).concat(l.filter(y=>!y.job)).map(y=>pass(y.pass))];
  }});
  if(!made)return;
  if(unread)showToast('The bundles could not be read ('+unread+'), so the PO in this file has no bundle list.',true);
  const bad=await poPrintRecord(Object.assign(po,{fbKey:po.fbKey||po.id}),'after-cut');
  if(bad)showToast('The papers were made, but the print could not be noted: '+bad,true);
}
