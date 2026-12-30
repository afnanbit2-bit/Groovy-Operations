/* older-pos.js: "Update older POs", for once. On top of Cutting, for Afnan, Ammar and Mustafa: the 27 POs of the older New PO form that were open on 30 Dec 2026, with the outside work Afnan gave for each.
   One press writes it on the live records, one transaction for each PO (pwoSave, js/po-outside.js). It is gone when none of the 27 is left. Prefix opu.
   TO DELETE after use: this file, its line in index.html and in sw.js, the line with opuDraw in js/ph-mod-cutting.js, tests/older-pos.test.js, tests/rules-emulator-older-pos.js. js/po-outside.js stays. */
// PO number: [the product it had, the job, or '' = no outside job]. Afnan, 30 Dec 2026.
const OPU_SAID={365:['GB028',''],366:['GST084',''],367:['GH042',''],368:['GHZ008',''],369:['GH037','printing'],370:['GH044',''],371:['GST001','printing'],372:['GH049',''],373:['GH052',''],374:['GH056',''],375:['GH050',''],376:['GST079',''],377:['GH067','printing'],
  378:['GH066','printing'],379:['GH058','printing'],380:['GH060','printing'],381:['GH059','printing'],382:['GHZ021',''],383:['GST017','printing'],384:['GST078','printing'],385:['GST069','embroidery'],386:['GB030',''],387:['GST079',''],388:['GST072','embroidery'],389:['GST062','embroidery'],
  390:['GH061','dye'],391:['GST068','embroidery']};
const OPU_IDS=Object.keys(OPU_SAID).map(n=>'PO-'+n);

/* ── rules (pure) ── */
const _opuJob=id=>PON_WORK.find(x=>x[0]===OPU_SAID[id.slice(3)][1])||null;   // [kind, label, vendor]
const opuOpen=po=>pwoIs(po)&&!pwoKnown(po)&&['cut','uncut'].includes(pwoAt(po));
/* The answer of Afnan in the shape of pwoSave. b: {was, pass} for a job of a cut PO. */
function opuWant(id,b){
  const j=_opuJob(id);if(!j)return{jobs:[],dye:false,before:{}};
  return{jobs:j[0]==='dye'?[]:[{kind:j[0],vendor:j[2]}],dye:j[0]==='dye',before:b&&b.was?{[j[0]]:{was:b.was,pass:b.pass||''}}:{}};
}
const _opuVendor=(j,s)=>new RegExp(j[2].split(' ')[0],'i').test(String(s||''));
/* What the gate passes since the cut say about one PO: {made} the app's own pass of this job, or {clear} the one pass typed by hand that names this PO and this job, and {list} every pass that can be it (not those that name only other POs). */
function opuPasses(po,passes){
  const j=_opuJob(po.id),d=VGP_JOBS.find(x=>x[0]===j[0]),n=po.id.slice(3),re=new RegExp('PO[\\s#:.-]*0*'+n+'(?!\\d)','i'),since=Date.parse((po.cutDate||String(po.cutAt||'').slice(0,10)||'2026-12-01')+'T00:00:00+05:00');
  const text=p=>[p.article,p.articleName,p.articleCode,p.spec,p.notes,p.purpose,p.dest,p.poId,JSON.stringify(p.items||[])].join(' '),other=t=>(t.match(/PO[\s#:.-]*0*(\d+)/gi)||[]).some(x=>Number(x.replace(/\D/g,''))!==Number(n));
  const l=passes.filter(p=>p&&!p.voided&&!p.cancelled&&!p.sale&&p.gpType!=='fabric'&&(p.ts||0)>=since),own=l.filter(p=>p.poId===po.id&&vgpKindOf(p)===j[0]);
  if(own.length)return{made:own[0],clear:null,list:own};
  const job=p=>_opuVendor(j,p.dest)||d[3].test(String(p.purpose||'')),free=l.filter(p=>!p.poId||p.poId===po.id),names=free.filter(p=>re.test(text(p))),sure=names.filter(p=>job(p)&&!other(text(p)));
  const code=String(po.code||'').toLowerCase(),name=String(po.name||'').toLowerCase();
  const list=free.filter(p=>{const t=text(p).toLowerCase();return names.includes(p)||!other(t)&&(code&&t.includes(code)||name&&t.includes(name)||_opuVendor(j,p.dest));}).sort((a,b)=>names.includes(b)-names.includes(a)||(a.ts||0)-(b.ts||0));
  return{made:null,clear:sure.length===1?sure[0]:null,list};
}
const _opuBack=p=>vgpCameBack(p)||(Number(p.returnedQty)||0)>=(Number(p.totalUnits)||0)&&Number(p.returnedQty)>0;
/* One PO: {id, po, state, why, want, facts:[text], ask}. state: 'ok' it can be written | 'ask' somebody has to choose | 'skip'. x: {passes, jobs, bills} read for it, or null while they did not load.
   pick: {was, pass, sure} chosen on the screen. */
function opuRow(id,po,x,pick){
  const j=_opuJob(id),row=(state,why,o)=>Object.assign({id,po,state,why,want:null,facts:[],ask:''},o);
  if(!po)return row('skip','Not found.');
  const at=pwoAt(po);
  if(at==='cancelled')return row('skip','Cancelled. It stays as it is.');
  if(at==='closed')return row('skip','Closed. It stays as it is.');
  if(!pwoIs(po))return row('skip','It is a PO of the new form already.');
  if(pwoKnown(po))return row('skip','Done: '+pwoText(pwoOf(po))+'.');
  if(String(po.code||'').toUpperCase()!==OPU_SAID[id.slice(3)][0])return row('skip',`The product is ${po.code||'empty'} now, not ${OPU_SAID[id.slice(3)][0]}. Write it by hand: PO Registry, More, Outside work.`);
  const jc=po.jobCopies||{},says=[['printing','printing'],['embroidery','embroidery'],['washing','dye']].filter(k=>jc[k[0]]===true&&(!j||j[0]!==k[1])).map(k=>PON_WORK.find(w=>w[0]===k[1])[1]),facts=[];
  if(says.length)facts.push(`The PO itself says ${says.join(' and ')}.`);
  const clash=says.length&&!(pick&&pick.sure);
  if(!j||at==='uncut')return row(clash?'ask':'ok','',{want:opuWant(id),facts,ask:clash?'sure':''});
  if(!x)return row('ask',_opu.wait?'Reading the gate passes…':'The gate passes were not read. Press Read again.',{facts});
  const g=opuPasses(po,x.passes),line=p=>[p.id,p.date?p.date.split('-').reverse().join('/'):'','to '+(p.dest||'?'),p.purpose,(Number(p.totalUnits)||0)+' pcs',_opuBack(p)?'back':'not back',[p.article,p.notes].filter(Boolean).join(', ').slice(0,90)].filter(Boolean).join(' · ');
  g.list.slice(0,6).forEach(p=>facts.push(line(p)));if(g.list.length>6)facts.push(`and ${g.list.length-6} more passes to ${j[2]}`);
  x.jobs.forEach(e=>facts.push(`Job on the ${j[0]==='embroidery'?'embroidery':'printing'} screens: ${e.processType||e.jobType||''}, ${String(e.currentStage||e.status||'').replace(/_/g,' ')}${e.cancelled?', cancelled':''}`));
  if(x.bills.length)facts.push(`${x.bills.length} bill${x.bills.length>1?'s':''} of ${j[2]} on the printing screens`);
  const got=(Array.isArray(po.packingReceipts)?po.packingReceipts:[]).reduce((n,r)=>n+(Number(r.qty)||0),0);if(got>0)facts.push(`QC counted ${got} of ${_vgpCutSum(po)} pieces.`);
  if(!facts.length)facts.push('No gate pass or job names this PO.');
  if(g.made)return row(clash?'ask':'ok',`${g.made.id} is its gate pass already.`,{want:opuWant(id),facts,ask:clash?'sure':''});
  const b=pick&&pick.was!==undefined?pick:g.clear?{was:_opuBack(g.clear)?'back':'out',pass:g.clear.id}:{was:undefined,pass:''};
  return row(b.was===undefined||clash?'ask':'ok',b.was===undefined?'Choose if the pieces were sent.':'',{want:b.was===undefined?null:opuWant(id,b),facts,before:b,ask:clash?'sure':''});
}

/* ── on the page ── */
let _opu={st:'',po:{},x:{},pick:{},said:{},err:'',busy:false,at:0,box:null};
const _opuSee=()=>pwoMay()&&allPOs.some(p=>OPU_IDS.includes(p.id)&&opuOpen(p));
const _opuRows=()=>OPU_IDS.slice().reverse().map(id=>opuRow(id,_opu.po[id]||null,_opu.x[id]||null,_opu.pick[id]));
/* The 27 POs as the server has them, and for the cut ones with a job: the passes since the cut, and what the printing screens hold. */
async function opuRead(){
  if(_opu.busy||_opu.st==='reading')return;
  const run=_opu.run=(_opu.run||0)+1;Object.assign(_opu,{st:'reading',err:'',po:{},x:{},wait:false});_opuPaint();
  const old=s=>{if(s.metadata&&s.metadata.fromCache)throw new Error('no connection');return s;};
  try{
    await Promise.all(OPU_IDS.map(async id=>{const s=old(await getDoc(doc(db,'pos',id)));if(s.exists())_opu.po[id]=Object.assign({},s.data(),{id});const h=allPOs.find(p=>p.id===id);if(h)Object.assign(h,s.data());}));   // what somebody else wrote meanwhile counts too
    _opu.st='ok';_opu.wait=true;_opuPaint();                                     // the POs that need no gate pass can be written from here on
  }catch(e){console.warn('[older POs]',e);_opu.st='bad';_opu.err='The POs could not be read. Check the connection and press Read again. Nothing was changed.';_opuPaint();return;}
  try{
    const l=OPU_IDS.filter(id=>_opu.po[id]&&opuOpen(_opu.po[id])&&_opuJob(id)&&pwoAt(_opu.po[id])==='cut');
    if(l.length){
      const from=Math.min(...l.map(id=>Date.parse((_opu.po[id].cutDate||'2026-12-01')+'T00:00:00+05:00'))),rows=async(c,...w)=>old(await getDocs(query(collection(db,c),...w))).docs.map(d=>d.data());
      const passes=await rows('gatepasses',where('ts','>=',from));
      await Promise.all(l.map(async id=>{const[jobs,bills]=await Promise.all([rows('printing_jobs',where('poNumber','==',id)),rows('printing_billing',where('poNumber','==',id))]);if(run===_opu.run)_opu.x[id]={passes,jobs,bills};}));
    }
  }catch(e){console.warn('[older POs] passes',e);}
  if(run===_opu.run){_opu.wait=false;_opuPaint();}
}
/* Every PO that is clear, one after the other. One that fails does not stop the others. */
async function opuGo(){
  if(_opu.busy||_opu.st!=='ok')return;
  _opu.busy=true;_opu.err='';_opu.said={};
  const l=_opuRows().filter(r=>r.state==='ok');let done=0,bad=0;
  for(const r of l){
    _opu.said[r.id]='Saving…';_opuPaint();
    const s=await pwoSave(r.id,r.want,{seen:pwoSeen(r.po),type:'po_newer_form',word:'updated to the newer form, as Afnan said on 30 Dec 2026'});
    if(s.ok){done++;_opu.po[r.id]=Object.assign({},s.po,{id:r.id});delete _opu.said[r.id];}else{bad++;_opu.said[r.id]=s.error;}
  }
  _opu.busy=false;
  if(bad)_opu.err=`${done} updated, ${bad} not. Read the lines below, then press Read again.`;
  if(done)try{await logActivity('Older POs updated',l.filter(r=>!_opu.said[r.id]).map(r=>r.id).join(', '));}catch(e){}
  showToast(done+(done===1?' PO':' POs')+' updated'+(bad?', '+bad+' not':''),!!bad);
  _opuPaint();if(_phk.host&&!_phk.open)_phkPaint();                              // the panel goes when nothing is left, and the lists below show the jobs
}
function _opuRowEl(r){
  const E=_gpEsc,off=_opu.busy,j=_opuJob(r.id),cut=r.po&&pwoAt(r.po)==='cut',said=_opu.said[r.id],li=phEl('li'),t=[];
  li.style.cssText='display:flex;flex-wrap:wrap;gap:4px 14px;padding:10px 20px;border-top:1px solid var(--border);align-items:start';
  li.innerHTML=`<b style="flex:0 0 78px">${E(r.id)}</b><span style="flex:1.3 1 180px">${E(r.po&&r.po.name||'')}<br><span class="wb-mute">${E([r.po&&r.po.code,cut?'cut':r.po?'not cut':''].filter(Boolean).join(' · '))}</span></span><span style="flex:1.6 1 230px"><b>${j?E(j[1]+' at '+j[2]):'No outside work'}</b>${r.before&&r.state!=='skip'?'<br>'+pwoWasHtml(r.id,r.before,'opuPick',off):''}</span>
    <span style="flex:2.6 1 240px">${r.facts.map(f=>`<span style="display:block" class="wb-mute">${E(f)}</span>`).join('')}${r.ask==='sure'?`<label><input type="checkbox" onchange="window.opuSure('${r.id}')"${off?' disabled':''}> Write it as Afnan said: ${j?E(j[1]):'no outside work'}</label>`:''}${said||r.why?`<b${said&&said!=='Saving…'?' role="alert" style="color:var(--wb-bad)"':''}>${E(said||r.why)}</b>`:''}</span>`;
  return li;
}
function _opuPaint(){
  const b=_opu.box;if(!b)return;
  phClear(b);if(!_opuSee())return;
  const btn=(id,text,fn,off,key)=>{const e=phEl('button','wb-btn wb-press'+(key?' key':''),text);e.type='button';e.id=id;e.disabled=!!off;e.addEventListener('click',fn);return e;},look=typeof qaCanLook==='function'&&qaCanLook();
  const s=phEl('section','phk-list',null,[phEl('h2','','Update older POs')]);s.id='opu';
  const rows=_opu.st==='ok'?_opuRows():[],ok=rows.filter(r=>r.state==='ok').length,ask=rows.filter(r=>r.state==='ask'),skip=rows.filter(r=>r.state==='skip');
  s.appendChild(phEl('p','wb-mute','These POs were made before the form asked for outside work. Afnan gave the answers on 30 Dec. Each one gets its outside work, nothing else. How it was is kept in the history of the PO.'));
  if(_opu.err)s.appendChild(phEl('p','wb-note bad',_opu.err));
  const bar=phEl('div');bar.style.cssText='display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:10px 20px';
  bar.appendChild(btn('opu-go',_opu.busy?'Saving…':`Update ${ok} PO${ok===1?'':'s'}`,opuGo,_opu.busy||look||!ok,true));bar.appendChild(btn('opu-read',_opu.st==='reading'?'Reading…':'Read again',opuRead,_opu.busy||_opu.st==='reading'));
  if(_opu.st==='ok')bar.appendChild(phEl('span','',[ok+' ready',ask.length?ask.length+' to choose':'',skip.length?skip.length+' done or left as they are':''].filter(Boolean).join(', ')));
  s.appendChild(bar);
  const list=l=>phEl('ul','',null,l.map(_opuRowEl));
  if(rows.length)s.appendChild(list(ask.concat(rows.filter(r=>r.state==='ok'))));
  if(skip.length){const h=phEl('summary','',skip.length+' done or left as they are'),d=phEl('details','',null,[h,list(skip)]);h.style.padding='10px 20px';s.appendChild(d);}
  b.appendChild(s);
}
/* Above the lists of Cutting (js/ph-mod-cutting.js calls it whenever it draws them). It reads by itself once. */
function opuDraw(lists){
  if(!_opuSee()||_opu.box&&_opu.box.parentNode===lists.parentNode&&_opu.st)return;
  if(_opu.box&&_opu.box.parentNode)_opu.box.remove();
  _opu.box=phEl('div');lists.parentNode.insertBefore(_opu.box,lists);_opuPaint();if(!_opu.st)opuRead();
}
if(typeof window!=='undefined'){
  window.opuPick=(id,what,v)=>{
    const r=opuRow(id,_opu.po[id],_opu.x[id],_opu.pick[id]),b=Object.assign({was:undefined,pass:''},r.before,_opu.pick[id]);
    if(what==='pass'){b.pass=v.trim().toUpperCase();_opu.pick[id]=b;return;}
    b.was=v==='?'?undefined:v;if(!v)b.pass='';_opu.pick[id]=b;_opuPaint();
  };
  window.opuSure=id=>{_opu.pick[id]=Object.assign({},_opu.pick[id],{sure:!(_opu.pick[id]||{}).sure});_opuPaint();};
}
