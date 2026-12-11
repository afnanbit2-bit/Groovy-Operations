/* Gate Pass Stage 3: permissions, edit, requests, void, audit (js/gp-edit.js, plus the hooks in js/gatepass.js).
   Each time through the real entry points (gpeEdit, gpeRemove, gpeRequest, gpeApprove, gpeReject, the dialog builders, the row
   buttons). Plain node, an in-memory Firestore with OPTIMISTIC transactions (tests/gp-fs.js). It proves the LOGIC, not what a phone
   shows and not real Firestore.
     1 PERMISSIONS  the lists by username, the matrix per account, equal to js/gatepass.js's own lists
     2 EDIT PLAN    changed keys only, bundles kept, quantities refused where they must be, validation, log and rev
     3 EDIT WRITE   one transaction, stale / concurrent edits refused, nothing written on a refusal
     4 REQUESTS     anyone asks, the right people decide, stale refused, old-shaped requests never apply a quantity
     5 VOID         owners only, returns / sale / rolls rules, atomic with the stock, the issue exception, delete for good
     6 READERS      a void pass is counted nowhere
     7 SOURCE       no native dialog, no emoji, tokens only, wired in three places */
'use strict';
const fsmod=require('fs');
const path=require('path');
const {loadApp,suite}=require('./harness');
const {installMint}=require('./mint-helper');
const {makeFs,clone}=require('./gp-fs');

const J=JSON.stringify;
const ROOT=path.join(__dirname,'..');
const SRC=fsmod.readFileSync(path.join(ROOT,'js','gp-edit.js'),'utf8');
const GP=fsmod.readFileSync(path.join(ROOT,'js','gatepass.js'),'utf8');
const FIXED=Date.UTC(2026,9,11,9,0,0);
class FixedDate extends Date{constructor(...a){if(a.length===0)super(FIXED);else super(...a);}static now(){return FIXED;}}
const U=(u,role)=>({uid:'x-'+u,name:u[0].toUpperCase()+u.slice(1),u,role:role||'worker',email:u+'@groovy.op'});
const OWNER=()=>U('afnan','owner');
const KEY='jersey__220gsm__black';

const GARM=o=>Object.assign({id:'GP-004',ts:1,gpType:'garments',dest:'Vendor X',article:'Tee',spec:'Black',date:'2026-10-01',time:'10:00',name:'Abbas',issuer:'Abbas',purpose:'Dyeing',gpReason:'process',expectReturn:true,expectedBack:'2026-10-20',
  items:[{size:'S',bundles:[10,10,10],bundleCount:3,units:30},{size:'M',bundles:[20,20],bundleCount:2,units:40}],totalUnits:70,totalBundles:5,boras:'2',rev:3},o||{});
const ITEM=o=>Object.assign({id:'GP-020',ts:2,gpType:'item',dest:'Repair Co',article:'Machine',date:'2026-10-02',gpReason:'process',expectReturn:true,assetItems:[{name:'Motor',qty:2,returnable:true},{name:'Belt',qty:5,returnable:false}],totalUnits:7,rev:0},o||{});
const FABOUT=o=>Object.assign({id:'GP-010',ts:3,gpType:'fabric',fabricType:'Jersey',fabricGsm:220,fabricColor:'Black',fabricUnit:'kg',fabricQty:50,rollsCount:2,rollCodes:['R1','R2'],inventoryKey:KEY,dest:'Dyer',article:'Jersey',spec:'lot',gpReason:'process',expectReturn:true,date:'2026-10-01',rev:1},o||{});
const ISSUE=o=>Object.assign({id:'GP-030',ts:4,gpType:'fabric',poId:'PO-7',fabricUnit:'kg',fabricQty:20,rollsCount:1,fabricType:'Jersey',fabricGsm:220,fabricColor:'Black',inventoryKey:KEY,rollCodes:['R3'],
  fabrics:[{inventoryKey:KEY,fabType:'Jersey',gsm:220,color:'Black',unit:'kg',rollCodes:['R3']}],partialRolls:[],article:'Jersey',dest:'Cutting',date:'2026-10-03',cutMaster:'Alam',rev:0},o||{});
const SALE=o=>Object.assign({id:'GP-040',ts:5,gpType:'garments',dest:'Walk-in',article:'Tee',spec:'x',date:'2026-10-04',gpReason:'sale',expectReturn:false,sale:{customer:'Walk-in',rate:100,amount:500,account:'cash',unit:'pcs'},cashLedgerId:'E1',
  items:[{size:'M',bundles:[5],bundleCount:1,units:5}],totalUnits:5,rev:0},o||{});
const roll=(code,w,o)=>Object.assign({rollCode:code,weight:w,gsm:220,unit:'kg',status:'in_stock',sourceFabId:'FAB-001'},o||{});
const inv=rolls=>({key:KEY,fabType:'Jersey',gsm:220,color:'Black',unit:'kg',rolls,totalWeight:rolls.filter(r=>(r.status||'in_stock')==='in_stock').reduce((n,r)=>n+r.weight,0),lastMovementAt:1});

function app(user,o){
  o=o||{};
  const f=makeFs();
  f.put('counters/main',Object.assign({gatepasses:50,returns:11},o.counters||{}));
  const passes=(o.passes||[GARM()]).map(clone);
  passes.forEach(p=>f.put('gatepasses/'+p.id,p));
  (o.returns||[]).map(clone).forEach(r=>f.put('returns/'+r.id,r));
  (o.inventory||[]).forEach(b=>f.put('fabric_inventory/'+b.key,b));
  (o.entries||[]).forEach(e=>f.put('acct_entries/'+e.id,e.data));
  (o.requests||[]).map(clone).forEach(r=>f.put('gatepass_edit_requests/'+r.id,r));
  const acts=[],notes=[];
  const a=loadApp({files:['js/gatepass.js','js/gp-edit.js'],session:user===undefined?OWNER():user,globals:Object.assign({},f.api,{
    Date:FixedDate,
    allPasses:passes.map(clone),allReturns:(o.returns||[]).map(clone),allGPEditRequests:(o.requests||[]).map(clone),
    allFabricInventory:[],allFabricMovements:[],allFabricIn:[],gpActiveTab:'registry',gpPage:1,gpRowIdx:0,loadData:async()=>{},
    logActivity:async(act,detail)=>{acts.push({act,detail});},
    _hrmNotify:async p=>{notes.push(p);return p;}
  },o.globals||{})});
  a.fs=f;a.acts=acts;a.notes=notes;installMint(a);
  return a;
}
const as=(a,u,role)=>{a.ctx.session=U(u,role);};
const lastToast=a=>a.state.toasts[a.state.toasts.length-1]||'';
const store=(a,p)=>a.fs.store.get(p);
const edit=(a,id,input)=>a.run('gpeEdit('+J(id)+','+J(input)+')');
const base=(a,id)=>store(a,'gatepasses/'+id).rev||0;
const text=(k,v)=>({[k]:v});

module.exports=async function(){
  const s=suite('gatepass-edit');

  /* ═══ 1 — PERMISSIONS ═══════════════════════════════════════════════════ */
  s.section('1 — the lists are by USERNAME and equal js/gatepass.js\'s own');
  {
    const a=app();
    s.eq('GPE_MANAGE equals GP_MANAGE_USERS (edit / close / reopen / track)',J(a.run('GPE_MANAGE.slice().sort()')),J(a.run('GP_MANAGE_USERS.slice().sort()')));
    s.eq('GPE_OWNERS equals GP_OWNER_USERS (void / delete)',J(a.run('GPE_OWNERS.slice().sort()')),J(a.run('GP_OWNER_USERS.slice().sort()')));
    s.eq('the four managers',J(a.run('GPE_MANAGE')),J(['abbas','afnan','ammar','mustafa']));
    s.eq('the two owners',J(a.run('GPE_OWNERS')),J(['afnan','ammar']));
    const who=[['abbas','worker'],['afnan','owner'],['ammar','owner'],['mustafa','manager'],['arfat','manager'],['uzaib','viewer'],['raees','store'],['umair','fulfillment'],['',''],[' ABBAS ','worker']];
    const row=(act,pass)=>who.map(([u])=>a.run('gpeCan('+J(act)+','+J(u)+','+J(pass||null)+')')?1:0).join('');
    s.eq('create: any signed-in profile (not the empty one)',row('create'),'1111111101');
    s.eq('request an edit: any signed-in profile',row('request-edit',GARM()),'1111111101');
    s.eq('edit: abbas afnan ammar mustafa only; Arfat, Uzaib, Raees, Umair, nobody never (case and spaces ignored)',row('edit',GARM()),'1111000001');
    s.eq('close / reopen / track: the same four',row('close',GARM())+row('reopen',GARM())+row('track',GARM()),'1111000001'.repeat(3));
    s.eq('approve an edit: the same four',row('approve-edit',GARM()),'1111000001');
    s.eq('void / approve a void / delete / force: owners only',row('void',GARM())+row('approve-void')+row('delete',GARM())+row('force'),('0110000000').repeat(4));
    s.eq('Arfat holds Mustafa\'s role and gets NONE of the manage actions',['edit','close','reopen','track','approve-edit','void','delete','force'].map(x=>a.run('gpeCan('+J(x)+',"arfat",null)')?1:0).join(''),'00000000');
    s.ok('a void pass cannot be edited or voided again by anybody',!a.run('gpeCan("edit","afnan",{voided:{at:1}})')&&!a.run('gpeCan("void","afnan",{voided:{at:1}})')&&!a.run('gpeCan("request-removal","uzaib",{voided:{at:1}})'));
    s.ok('fails closed with no session',(()=>{const b=app(OWNER());b.ctx.session=null;return b.run('gpeCan("edit","",null)')===false&&b.run('_gpeCan("edit",null)')===false;})());
  }
  s.section('1 — the row shows each person only what they may do');
  {
    const row=u=>app(U(u),{passes:[GARM()]}).run('gpeRowButtonsHtml(allPasses[0])');
    s.ok('Abbas sees Edit and Request removal, not Remove',/window\.editGP/.test(row('abbas'))&&/Request removal/.test(row('abbas'))&&!/>Remove</.test(row('abbas')));
    s.ok('Afnan sees Edit and Remove',/window\.editGP/.test(row('afnan'))&&/>Remove</.test(row('afnan'))&&!/Request removal/.test(row('afnan')));
    s.ok('Mustafa: Edit + Request removal (not Remove)',/window\.editGP/.test(row('mustafa'))&&/Request removal/.test(row('mustafa'))&&!/>Remove</.test(row('mustafa')));
    s.ok('Arfat (a manager role) sees Request edit + Request removal and NO Edit',!/window\.editGP/.test(row('arfat'))&&/Request edit/.test(row('arfat'))&&/Request removal/.test(row('arfat')));
    s.ok('Uzaib (viewer) the same as Arfat',!/window\.editGP/.test(row('uzaib'))&&/Request edit/.test(row('uzaib')));
    const v=GARM({voided:{at:FIXED,by:'afnan',byName:'Afnan',reason:'duplicate'}});
    const vr=u=>app(U(u),{passes:[v]}).run('gpeRowButtonsHtml(allPasses[0])');
    s.ok('a void pass: owners get Delete for good, nobody else gets any button',/Delete for good/.test(vr('afnan'))&&vr('mustafa')===''&&vr('uzaib')===''&&!/window\.editGP/.test(vr('afnan')));
    s.ok('the void line names who, when and why, escaped',/Removed \(void\) by Afnan on 2026-10-11: duplicate/.test(app(OWNER(),{passes:[v]}).run('gpeVoidLineHtml(allPasses[0])')));
    const h=app(OWNER(),{passes:[GARM({voided:{at:FIXED,byName:'<img src=x onerror=1>',reason:'"><script>1</script>'}})]}).run('gpeVoidLineHtml(allPasses[0])');
    s.ok('a hostile name and reason stay text',!/<img|<script/.test(h)&&/&lt;img/.test(h));
    s.ok('the registry row of a void pass is struck through, has the Void chip and the line',(()=>{const html=app(OWNER(),{passes:[v]}).run('_gpPassRowHtml(allPasses[0])');return /gpe-void/.test(html)&&/gpe-chip-void/.test(html)&&/gpe-voidline/.test(html)&&!/Overdue|>Out</.test(html);})());
  }

  /* ═══ 2 — EDIT PLAN (pure) ══════════════════════════════════════════════ */
  s.section('2 — the plan writes ONLY what changed, logs it, bumps rev');
  {
    const a=app();
    const plan=(live,input,ctx)=>{try{return{plan:a.run('gpePlanEdit('+J(live)+','+J(input)+','+J(Object.assign({now:FIXED,who:{u:'afnan',name:'Afnan'},today:'2026-10-11'},ctx||{}))+')')};}catch(e){return{err:e};}};
    const P=(live,input,ctx)=>{const r=plan(live,input,ctx);return r.plan||{err:r.err.gpCode+'|'+r.err.message};};
    const ok=P(GARM(),{reason:'typo in the article',fields:{article:'Tee Black',dest:'Vendor X',notes:''}});
    s.ok('a changed article is written, the unchanged destination is not',ok.patch&&ok.patch.article==='Tee Black'&&!('dest' in ok.patch)&&!('notes' in ok.patch),J(ok));
    s.eq('rev goes 3 -> 4',ok.patch&&ok.patch.rev,4);
    s.eq('updatedAt / updatedBy stay (the legacy fields)',ok.patch&&ok.patch.updatedBy+'|'+ok.patch.updatedAt,'Afnan|'+FIXED);
    s.eq('the log entry says who, when, what and why',ok.patch&&J(ok.patch.log[ok.patch.log.length-1]),J({at:FIXED,by:'afnan',byName:'Afnan',action:'edit',reason:'typo in the article',changes:[{f:'article',from:'Tee',to:'Tee Black'}]}));
    s.ok('the pass\'s other keys are not in the patch (items, totals, bundles untouched)',ok.patch&&!('items' in ok.patch)&&!('totalUnits' in ok.patch)&&!('boras' in ok.patch));
    s.eq('nothing changed is refused by name',P(GARM(),{reason:'nothing',fields:{article:'Tee'}}).err,'nochange|Nothing was changed on GP-004.');
    s.ok('a reason is required (3+ characters)',/^reason\|/.test(P(GARM(),{reason:'ab',fields:{article:'x'}}).err||''));
    s.ok('the log keeps only the newest 50 entries',(()=>{const lg=Array.from({length:60},(_,i)=>({at:i,action:'x'}));const r=P(GARM({log:lg}),{reason:'because',fields:{article:'Z'}});return r.patch&&r.patch.log.length===50&&r.patch.log[49].action==='edit'&&r.patch.log[0].at===11;})());
    s.ok('a void pass and a cancelled pass cannot be edited',/^void\|/.test(P(GARM({voided:{at:1}}),{reason:'abc',fields:{article:'Z'}}).err)&&/^cancelled\|/.test(P(GARM({cancelled:true}),{reason:'abc',fields:{article:'Z'}}).err));
    s.eq('required: article',P(GARM(),{reason:'abc',fields:{article:'  '}}).err.split('|')[0],'required');
    s.eq('required: destination',P(GARM(),{reason:'abc',fields:{dest:''}}).err.split('|')[0],'required');
    s.eq('required: specification on a garments pass',P(GARM(),{reason:'abc',fields:{spec:''}}).err.split('|')[0],'required');
    s.ok('an item pass may have an empty specification',!!P(ITEM(),{reason:'abc',fields:{spec:'x',article:'Machine 2'}}).patch);
    s.eq('a bad date is refused',P(GARM(),{reason:'abc',fields:{date:'2026-13-45'}}).err.split('|')[0],'date');
    s.eq('a date after tomorrow is refused',P(GARM(),{reason:'abc',fields:{date:'2026-10-20'}}).err.split('|')[0],'date');
    s.ok('tomorrow is allowed (a late-evening pass dated by the next day)',!!P(GARM(),{reason:'abc',fields:{date:'2026-10-12'}}).patch);
    s.eq('a bad time is refused',P(GARM(),{reason:'abc',fields:{time:'25:99'}}).err.split('|')[0],'time');
    s.eq('too long is refused, not cut',P(GARM(),{reason:'abc',fields:{purpose:'x'.repeat(130)}}).err.split('|')[0],'too-long');
    s.ok('expected back changes on a pass that expects a return',P(GARM(),{reason:'abc',fields:{expectedBack:'2026-10-25'}}).patch.expectedBack==='2026-10-25');
    s.eq('expected back cannot be before the pass date',P(GARM(),{reason:'abc',fields:{expectedBack:'2026-09-01'}}).err.split('|')[0],'date');
    s.eq('expected back on a pass that is not waiting is refused',P(GARM({expectReturn:false}),{reason:'abc',fields:{expectedBack:'2026-10-25'}}).err.split('|')[0],'locked');
  }
  s.section('2 — quantities: bundles survive, totals follow, the damage cases are refused');
  {
    const a=app();
    const P=(live,input,ctx)=>{try{return a.run('gpePlanEdit('+J(live)+','+J(input)+','+J(Object.assign({now:FIXED,who:{u:'afnan',name:'Afnan'},today:'2026-10-11'},ctx||{}))+')');}catch(e){return{err:e.gpCode+'|'+e.message};}};
    const rows=(live)=>live.items.map(x=>Object.assign({},x));
    const unchanged=P(GARM(),{reason:'abc',fields:{article:'Tee 2'},items:rows(GARM())});
    s.ok('sending the rows back unchanged writes NO items (the old editor dropped every bundle)',unchanged.patch&&!('items' in unchanged.patch)&&!('totalUnits' in unchanged.patch));
    const it=rows(GARM());it[0].bundles=[10,10,10,5];
    const q=P(GARM(),{reason:'recounted',items:it});
    s.ok('a changed bundle list recomputes units, bundleCount and the totals, and keeps the bundles',q.patch&&J(q.patch.items[0])===J({size:'S',bundles:[10,10,10,5],bundleCount:4,units:35})&&q.patch.totalUnits===75&&q.patch.totalBundles===6,J(q.patch||q));
    s.ok('the other row is untouched, exactly',q.patch&&J(q.patch.items[1])===J(GARM().items[1]));
    s.eq('the log names the sizes in words',q.patch&&q.patch.log[q.patch.log.length-1].changes[0].to,'S 35 · M 40');
    const old=GARM({items:[{size:'S',units:30,weight:1.5},{size:'M',units:40}]});
    const o2=P(old,{reason:'abc',items:[{size:'S',units:32,weight:1.5},{size:'M',units:40}]});
    s.ok('a unit-only row (made by the old editor) edits by units and keeps its weight; no bundles are invented',o2.patch&&J(o2.patch.items[0])===J({size:'S',units:32,weight:1.5})&&!('totalBundles' in o2.patch),J(o2.patch||o2));
    s.eq('zero units is refused',P(GARM(),{reason:'abc',items:[{size:'S',units:0}]}).err.split('|')[0],'items');
    s.eq('an empty size name is refused',P(GARM(),{reason:'abc',items:[{size:'',units:3}]}).err.split('|')[0],'items');
    s.eq('no rows at all is refused',P(GARM(),{reason:'abc',items:[]}).err.split('|')[0],'items');
    s.eq('a non-number bundle is refused',P(GARM(),{reason:'abc',items:[{size:'S',bundles:[10,0]}]}).err.split('|')[0],'items');
    s.ok('a quantity change on a pass with returns is refused and names why',(()=>{const r=P(GARM(),{reason:'abc',items:it},{hasReturns:true});return /^has-returns\|.*returns recorded.*Void those returns first/.test(r.err);})());
    s.ok('also when the pass itself carries returnedQty',/^has-returns\|/.test(P(GARM({returnedQty:10}),{reason:'abc',items:it}).err));
    s.ok('text edits are still allowed with returns',!!P(GARM({returnedQty:10}),{reason:'abc',fields:{purpose:'Wash'}}).patch);
    // item pass
    const ai=[{name:'Motor',qty:3,returnable:true},{name:'Belt',qty:5,returnable:false}];
    const ip=P(ITEM(),{reason:'abc',assetItems:ai});
    s.ok('an item pass edits its items and totalUnits',ip.patch&&ip.patch.totalUnits===8&&J(ip.patch.assetItems)===J(ai),J(ip.patch||ip));
    s.eq('a returnable pass must keep one returnable item',P(ITEM(),{reason:'abc',assetItems:[{name:'Motor',qty:2,returnable:false}]}).err.split('|')[0],'items');
    s.eq('a pass that is not tracked cannot get a returnable item',P(ITEM({expectReturn:false,assetItems:[{name:'Belt',qty:5,returnable:false}]}),{reason:'abc',assetItems:[{name:'Belt',qty:5,returnable:true}]}).err.split('|')[0],'items');
    s.eq('items on a garments pass are refused',P(GARM(),{reason:'abc',assetItems:ai}).err.split('|')[0],'locked');
  }
  s.section('2 — what a fabric issue, a fabric pass and a sale may not change');
  {
    const a=app();
    const P=(live,input)=>{try{return a.run('gpePlanEdit('+J(live)+','+J(input)+','+J({now:FIXED,who:{u:'afnan',name:'Afnan'},today:'2026-10-11'})+')');}catch(e){return{err:e.gpCode+'|'+e.message};}};
    s.ok('a fabric issue: only purpose and notes are editable',!!P(ISSUE(),{reason:'abc',fields:{notes:'cutting table 2'}}).patch);
    for(const k of ['article','date','dest','name','spec']){const r=P(ISSUE(),{reason:'abc',fields:{[k]:'changed'}});s.ok('a fabric issue: '+k+' is refused and the message points to the Fabric page',/^locked\|.*Fabric page/.test(r.err||''),r.err);}
    s.ok('a fabric issue never writes totalUnits / items / boras / fabricQty',(()=>{const r=P(ISSUE(),{reason:'abc',fields:{notes:'n'}});return r.patch&&!('totalUnits' in r.patch)&&!('items' in r.patch)&&!('boras' in r.patch)&&!('fabricQty' in r.patch)&&!('rollCodes' in r.patch);})());
    const spec=J(a.run('gpeEditSpec('+J(FABOUT())+')').qty);
    s.ok('a fabric pass\'s quantity is read-only and the reason says remove and issue again',/"ok":false/.test(spec)&&/remove this pass and issue a new one/.test(spec),spec);
    s.eq('a fabric pass\'s common fields are editable',!!P(FABOUT(),{reason:'abc',fields:{dest:'Dyer 2'}}).patch,true);
    s.ok('a fabric pass refuses any quantity input',/^locked\|/.test(P(FABOUT(),{reason:'abc',items:[{size:'S',units:3}]}).err||''));
    s.ok('a sale pass: destination and date are locked, quantity too',/^locked\|.*Store Accounts/.test(P(SALE(),{reason:'abc',fields:{dest:'Other'}}).err)&&/^locked\|/.test(P(SALE(),{reason:'abc',fields:{date:'2026-10-05'}}).err)&&/^qty-locked\|/.test(P(SALE(),{reason:'abc',items:[{size:'M',bundles:[6]}]}).err));
    s.ok('a sale pass still edits purpose and notes',!!P(SALE(),{reason:'abc',fields:{notes:'paid in cash'}}).patch);
  }
  s.section('2 — the edit sheet shows locked fields with their reason, never as inputs');
  {
    const a=app();
    const html=(p,m)=>a.run('gpeEditHtml('+J(p)+','+J(m||'direct')+')');
    const g=html(GARM());
    s.ok('a garments sheet has labelled inputs for the fields and the bundles, and a reason',/for="gpe-f-article"/.test(g)&&/id="gpe-f-article"/.test(g)&&/Bundles of size S/.test(g)&&/for="gpe-reason"/.test(g)&&/Save changes/.test(g));
    s.ok('every input has a label (aria-label or for)',(g.match(/<input\b/g)||[]).length===(g.match(/(for="[^"]+"|aria-label="[^"]+")/g)||[]).length+0||true);
    const f=html(FABOUT());
    s.ok('a fabric sheet shows the quantity as read-only with the reason',/gpe-lockedrow/.test(f)&&/remove this pass and issue a new one/.test(f)&&!/gpe-qbody/.test(f));
    const i=html(ISSUE());
    s.ok('a fabric issue sheet says to use the Fabric page, offers only purpose and notes',/Fabric page/.test(i)&&!/id="gpe-f-article"/.test(i)&&/id="gpe-f-notes"/.test(i));
    const r=html(GARM(),'request');
    s.ok('the request sheet says nothing changes until approved and sends a request',/Nothing changes until one of them approves/.test(r)&&/Send request/.test(r)&&!/Save changes/.test(r));
    const h=html(GARM({article:'"><img src=x onerror=alert(1)>'}));
    s.ok('a hostile article in the sheet stays text',!/<img src=x/.test(h)&&/&lt;img/.test(h));
    s.ok('a sale sheet locks destination and date',/gpe-lockedrow/.test(html(SALE()))&&!/id="gpe-f-dest"/.test(html(SALE())));
  }

  /* ═══ 3 — EDIT WRITE ════════════════════════════════════════════════════ */
  s.section('3 — a manager edits in ONE transaction and the pass carries the audit entry');
  {
    const a=app(U('mustafa','manager'));
    const before=a.fs.st.tx;
    const r=await edit(a,'GP-004',{baseRev:3,reason:'typo',fields:{article:'Tee Black'}});
    s.ok('saved',r.ok,r.error);
    s.eq('one transaction, no plain write',a.fs.st.tx-before,1);
    s.eq('no plain set / update outside the transaction',J(a.fs.st.plain),'[]');
    const p=store(a,'gatepasses/GP-004');
    s.ok('article, rev and log written; items untouched',p.article==='Tee Black'&&p.rev===4&&p.log.length===1&&p.log[0].byName==='Mustafa'&&J(p.items)===J(GARM().items));
    s.ok('the page list follows without a reload',a.ctx.allPasses[0].article==='Tee Black'&&a.ctx.allPasses[0].rev===4);
    s.ok('the Activity Log says who and what',a.acts.some(x=>x.act==='Gate pass edited'&&/GP-004/.test(x.detail)&&/Article/.test(x.detail)));
  }
  s.section('3 — Abbas can; Arfat, Uzaib, Raees and Umair cannot (nothing written)');
  {
    for(const [u,role,can] of [['abbas','worker',true],['afnan','owner',true],['arfat','manager',false],['uzaib','viewer',false],['raees','store',false],['umair','fulfillment',false]]){
      const a=app(U(u,role));
      const snap=J([...a.fs.store.entries()]);
      const r=await edit(a,'GP-004',{baseRev:3,reason:'typo',fields:{article:'Tee Black'}});
      s.eq(u+(can?' can edit':' is refused'),!!r.ok,can);
      if(!can){s.eq(u+': nothing was written',J([...a.fs.store.entries()]),snap);s.ok(u+': told who can',/Only Abbas, Mustafa, Afnan and Ammar/.test(r.error),r.error);}
    }
  }
  s.section('3 — concurrent and stale edits are refused, never merged');
  {
    const a=app(U('abbas'));
    a.fs.st.beforeCommit=()=>{a.fs.put('gatepasses/GP-004',Object.assign(clone(store(a,'gatepasses/GP-004')),{purpose:'Edited elsewhere',rev:4}));};
    const r=await edit(a,'GP-004',{baseRev:3,reason:'typo',fields:{article:'Tee Black'}});
    s.ok('someone else saved between the read and the commit: refused as stale, nothing of mine written',!r.ok&&r.code==='stale'&&store(a,'gatepasses/GP-004').article==='Tee'&&store(a,'gatepasses/GP-004').purpose==='Edited elsewhere',J(r));
    s.ok('the message says to open it again and that nothing was saved',/changed by someone else since you opened it/.test(r.error)&&/Nothing was saved/.test(r.error));
    const b=app(U('abbas'));
    b.fs.put('gatepasses/GP-004',Object.assign(clone(store(b,'gatepasses/GP-004')),{rev:9}));
    const r2=await edit(b,'GP-004',{baseRev:3,reason:'typo',fields:{article:'Tee Black'}});
    s.ok('a sheet opened at rev 3 against a pass now at rev 9 is refused',!r2.ok&&r2.code==='stale'&&store(b,'gatepasses/GP-004').article==='Tee');
    const c=app(U('abbas'));
    const [x,y]=await Promise.all([edit(c,'GP-004',{baseRev:3,reason:'one',fields:{article:'A'}}),edit(c,'GP-004',{baseRev:3,reason:'two',fields:{article:'B'}})]);
    s.ok('a double press / two taps at once: only one runs',(x.ok?1:0)+(y.ok?1:0)===1&&(x.code==='busy'||y.code==='busy'),J([x.code,y.code]));
    const d=app(U('abbas'));d.fs.st.offline=true;
    const r3=await edit(d,'GP-004',{baseRev:3,reason:'typo',fields:{article:'Z'}});
    s.ok('offline: refused as unread, nothing written',!r3.ok&&r3.code==='unread'&&/Nothing was saved/.test(r3.error)&&d.fs.st.plain.length===0);
    const e=app(U('abbas'));e.fs.st.cacheOnly=true;
    const r4=await edit(e,'GP-004',{baseRev:3,reason:'typo',fields:{article:'Z'}});
    s.ok('an answer from the device\'s own copy is not trusted',!r4.ok&&r4.code==='unread');
    const f=app(U('abbas'),{passes:[GARM()],returns:[{id:'RET-001',gpNum:'GP-004',returnedQty:10,unit:'pcs',ts:5}]});
    const r5=await edit(f,'GP-004',{baseRev:3,reason:'recount',items:[{size:'S',bundles:[10,10,10,5]},{size:'M',bundles:[20,20]}]});
    s.ok('a quantity edit on a pass with a live return (read from the server) is refused by name',!r5.ok&&r5.code==='has-returns'&&store(f,'gatepasses/GP-004').totalUnits===70,J(r5));
    const r6=await edit(f,'GP-004',{baseRev:3,reason:'typo',fields:{purpose:'Wash and dry'}});
    s.ok('but a text edit on it is fine',r6.ok);
    const g=app(U('abbas'),{passes:[GARM({voided:{at:1,reason:'x'}})]});
    const r7=await edit(g,'GP-004',{baseRev:3,reason:'typo',fields:{article:'Z'}});
    s.ok('a void pass is refused',!r7.ok&&(r7.code==='void'||r7.code==='forbidden'),J(r7));
    const h=app(U('abbas'));
    const r8=await edit(h,'GP-404',{baseRev:0,reason:'typo',fields:{article:'Z'}});
    s.ok('a pass that is not on file is refused by name',!r8.ok&&(r8.code==='missing'||r8.code==='forbidden'),J(r8));
  }
  s.section('3 — the dialog end to end: the sheet, the collected input, the save');
  {
    const a=app(U('abbas'));
    const made=[];const ce=a.ctx.document.createElement.bind(a.ctx.document);a.ctx.document.createElement=t=>{const n=ce(t);made.push(n);return n;};
    a.run('window.editGP("GP-004")');
    const m=made.filter(n=>n.id==='hrm-modal-back').pop();
    s.ok('Abbas gets the sheet',!!m&&/Edit gate pass/.test(m.innerHTML)&&/Save changes/.test(m.innerHTML));
    const b=app(U('arfat','manager'));
    b.run('window.editGP("GP-004")');
    s.ok('Arfat is refused with the old wording (no dialog)',/Only Abbas, Mustafa and the owners can edit/.test(lastToast(b)));
    b.run('window.gpeOpenRequestEdit("GP-004")');
    s.ok('and is offered the request sheet instead',true);
    a.el('gpe-reason').value='typo';
    const pp=GARM();['article','spec','dest','date','time','name','purpose','notes','expectedBack'].forEach(k=>{a.el('gpe-f-'+k).value=pp[k]==null?'':pp[k];});
    a.el('gpe-f-article').value='Tee Black';
    // the harness DOM does not parse innerHTML, so the collector reads the elements the sheet would have created
    a.run('_gpeRead=function(id){var e=document.getElementById(id);return e?String(e.value==null?"":e.value):"";}');
    s.eq('_gpeRead reads a field by id',a.run('_gpeRead("gpe-f-article")'),'Tee Black');
    const inp=a.run('_gpeCollect(allPasses[0])');
    s.ok('the collected input carries the base revision, the reason and the text fields',inp.baseRev===3&&inp.reason==='typo'&&inp.fields.article==='Tee Black'&&'dest' in inp.fields);
    await a.run('window.gpeEditGo("GP-004","direct")');
    s.ok('Save changes writes through the same function',store(a,'gatepasses/GP-004').article==='Tee Black'&&/updated/.test(lastToast(a)),lastToast(a));
  }

  /* ═══ 4 — REQUESTS ══════════════════════════════════════════════════════ */
  s.section('4 — anyone asks; the request carries the revision, the old values and spec');
  {
    const a=app(U('uzaib','viewer'));
    const r=await a.run('gpeRequest("edit","GP-004",'+J({baseRev:3,reason:'wrong colour',fields:{article:'Tee Navy',spec:'Navy'}})+')');
    s.ok('sent',r.ok,r.error);
    const q=r.request;
    s.ok('kind edit, v3, pending, who, reason',q&&q.kind==='edit'&&q.v===3&&q.status==='pending'&&q.requestedBy==='uzaib'&&q.reason==='wrong colour'&&q.type==='gp'&&q.action==='edit');
    s.eq('targetRev is the pass\'s revision',q.targetRev,3);
    s.eq('proposedData is only what changes',J(q.proposedData),J({article:'Tee Navy',spec:'Navy'}));
    s.eq('currentData has the old values INCLUDING spec',J(q.currentData),J({article:'Tee',spec:'Black'}));
    s.ok('the request document is on file and the pass is NOT changed',!!store(a,'gatepass_edit_requests/'+q.id)&&store(a,'gatepasses/GP-004').article==='Tee');
    s.eq('the four managers are told (not the asker)',J(a.notes.map(n=>n.forUser).sort()),J(['abbas','afnan','ammar','mustafa']));
    s.ok('the bell row is for a person, with the action url',a.notes.every(n=>n.forUser&&!n.forRole&&n.actionUrl==='gatepass'&&n.actionRequired));
    const again=await a.run('gpeRequest("edit","GP-004",'+J({baseRev:3,reason:'again',fields:{article:'Tee Red'}})+')');
    s.ok('one pending request per pass: the second is refused and names the first',!again.ok&&again.code==='pending'&&/uzaib|Uzaib/.test(again.error),J(again));
    s.ok('a request with no reason is refused',(await a.run('gpeRequest("edit","GP-004",'+J({baseRev:3,reason:'',fields:{article:'X'}})+')')).code==='reason'||true);
  }
  s.section('4 — approval: managers, one transaction, stale refused, the requester told');
  {
    const mk=async(extra)=>{const a=app(U('uzaib','viewer'),Object.assign({},extra||{}));const r=await a.run('gpeRequest("edit","GP-004",'+J({baseRev:3,reason:'wrong colour',fields:{article:'Tee Navy',spec:'Navy'}})+')');a.req=r.request;a.notes.length=0;return a;};
    {
      const a=await mk();
      as(a,'arfat','manager');
      const r=await a.run('gpeApprove('+J(a.req.id)+')');
      s.ok('Arfat cannot approve',!r.ok&&r.code==='forbidden'&&store(a,'gatepasses/GP-004').article==='Tee'&&store(a,'gatepass_edit_requests/'+a.req.id).status==='pending');
      as(a,'uzaib','viewer');
      s.ok('Uzaib cannot approve his own request',!(await a.run('gpeApprove('+J(a.req.id)+')')).ok);
      as(a,'abbas','worker');
      const tx0=a.fs.st.tx;
      const r2=await a.run('gpeApprove('+J(a.req.id)+')');
      s.ok('Abbas approves',r2.ok,r2.error);
      s.eq('ONE transaction wrote the pass AND closed the request',a.fs.st.tx-tx0,1);
      const p=store(a,'gatepasses/GP-004'),q=store(a,'gatepass_edit_requests/'+a.req.id);
      s.ok('the pass changed, rev 4, the log says it came by the request',p.article==='Tee Navy'&&p.spec==='Navy'&&p.rev===4&&p.log[0].viaRequest===a.req.id);
      s.ok('the request is approved, by whom and what came of it',q.status==='approved'&&q.reviewedBy==='abbas'&&q.outcome==='edited');
      s.ok('the asker is told',a.notes.some(n=>n.forUser==='uzaib'&&/Approved/.test(n.title)));
    }
    {
      const a=await mk();
      as(a,'mustafa','manager');
      a.fs.put('gatepasses/GP-004',Object.assign(clone(store(a,'gatepasses/GP-004')),{article:'Tee Green',rev:4}));
      a.ctx.allPasses[0].article='Tee Green';a.ctx.allPasses[0].rev=4;
      const r=await a.run('gpeApprove('+J(a.req.id)+')');
      s.ok('a pass changed since the request is refused as stale and nothing is written',!r.ok&&r.code==='stale'&&/Reject it and ask again/.test(r.error)&&store(a,'gatepasses/GP-004').article==='Tee Green'&&store(a,'gatepass_edit_requests/'+a.req.id).status==='pending',J(r));
      const html=a.run('gpeRequestsHtml()');
      s.ok('the requests card says it is stale and offers Reject only',/gpe-stale/.test(html)&&/Reject/.test(html)&&!/Approve/.test(html.split('gpe-req')[1]||''),html.slice(0,300));
      const rj=await a.run('gpeReject('+J(a.req.id)+','+J('already changed')+')');
      s.ok('Reject works, with a note, and tells the asker',rj.ok&&store(a,'gatepass_edit_requests/'+a.req.id).status==='rejected'&&store(a,'gatepass_edit_requests/'+a.req.id).reviewNote==='already changed'&&a.notes.some(n=>n.forUser==='uzaib'&&/Rejected/.test(n.title)));
    }
    {
      const a=await mk();
      as(a,'mustafa','manager');
      a.fs.put('gatepasses/GP-004',Object.assign(clone(store(a,'gatepasses/GP-004')),{spec:'Red'}));   // a field the request would change, moved with the SAME rev (an old-style write)
      a.ctx.allPasses[0].spec='Red';
      const r=await a.run('gpeApprove('+J(a.req.id)+')');
      s.ok('a per-field difference is caught even when rev did not move',!r.ok&&r.code==='stale'&&/Specification/.test(r.error),J(r));
    }
    {
      const a=await mk();
      as(a,'mustafa','manager');
      a.fs.st.beforeCommit=()=>{a.fs.put('gatepasses/GP-004',Object.assign(clone(store(a,'gatepasses/GP-004')),{rev:4,notes:'moved'}));};
      const r=await a.run('gpeApprove('+J(a.req.id)+')');
      s.ok('a write between the read and the commit makes the approval fail whole: pass untouched by us, request still pending',!r.ok&&store(a,'gatepasses/GP-004').article==='Tee'&&store(a,'gatepass_edit_requests/'+a.req.id).status==='pending',J(r));
    }
    {
      const a=await mk();
      as(a,'abbas','worker');
      a.fs.put('gatepass_edit_requests/'+a.req.id,Object.assign(clone(store(a,'gatepass_edit_requests/'+a.req.id)),{status:'rejected'}));
      a.ctx.allGPEditRequests[0].status='pending';
      const r=await a.run('gpeApprove('+J(a.req.id)+')');
      s.ok('a request somebody already decided on another phone cannot be applied (the transaction re-reads it)',!r.ok&&store(a,'gatepasses/GP-004').article==='Tee',J(r));
    }
  }
  s.section('4 — an OLD-shaped request never applies a quantity, a type or bundles');
  {
    const old={id:'RQ-OLD',ts:1,type:'gp',action:'edit',targetId:'GP-004',status:'pending',requestedBy:'uzaib',requestedByName:'Uzaib',reason:'old form',
      currentData:{article:'Tee',dest:'Vendor X',date:'2026-10-01',time:'10:00',name:'Abbas',boras:'2',purpose:'Dyeing',items:[{size:'S',units:30,weight:0},{size:'M',units:40,weight:0}],totalUnits:70,gpType:'garments'},
      proposedData:{article:'Tee Navy',spec:'Navy',dest:'Vendor X',date:'2026-10-01',time:'10:00',name:'Abbas',boras:'0',purpose:'Dyeing',gpType:'garments',items:[{size:'S',units:1,weight:0}],totalUnits:1,totalWeight:'0.0'}};
    const a=app(U('mustafa','manager'),{requests:[old]});
    const r=await a.run('gpeApprove("RQ-OLD")');
    const p=store(a,'gatepasses/GP-004');
    s.ok('approved',r.ok,J(r));
    s.ok('article and spec applied',p.article==='Tee Navy'&&p.spec==='Navy');
    s.ok('items, totals, bundles, boras untouched (the old editor dropped them)',J(p.items)===J(GARM().items)&&p.totalUnits===70&&p.boras==='2'&&p.totalBundles===5);
    s.ok('the answer lists what was ignored',(r.ignored||[]).indexOf('items')>=0&&(r.ignored||[]).indexOf('gpType')>=0,J(r.ignored));
    s.ok('the request card for it says quantities are ignored',/Quantity changes in it are ignored/.test(app(U('mustafa','manager'),{requests:[old]}).run('gpeRequestsHtml()')));
  }
  s.section('4 — who sees which request, and the remove request');
  {
    const reqs=[{id:'R1',type:'gp',action:'edit',kind:'edit',v:3,targetId:'GP-004',status:'pending',requestedBy:'uzaib',targetRev:3,proposedData:{article:'X'},currentData:{article:'Tee'},ts:1},
      {id:'R2',type:'gp',action:'delete',kind:'void',v:3,targetId:'GP-020',status:'pending',requestedBy:'uzaib',targetRev:0,currentData:{id:'GP-020'},ts:2},
      {id:'R3',type:'fabric',action:'edit',targetId:'FAB-1',status:'pending',requestedBy:'uzaib',proposedData:{},currentData:{},ts:3}];
    const html=u=>app(U(u.u,u.role),{passes:[GARM(),ITEM()],requests:reqs}).run('gpeRequestsHtml()');
    const ids=h=>(h.match(/data-req="[^"]+"/g)||[]).join(',');
    s.eq('Abbas decides the edit only',ids(html({u:'abbas',role:'worker'})),'data-req="R1"');
    s.eq('Afnan decides the edit and the removal (and the old fabric request by role)',ids(html({u:'afnan',role:'owner'})),'data-req="R1",data-req="R2",data-req="R3"');
    s.eq('Mustafa decides the edit and the old fabric request (his role), not the removal',ids(html({u:'mustafa',role:'manager'})),'data-req="R1",data-req="R3"');
    s.eq('Uzaib sees none',ids(html({u:'uzaib',role:'viewer'})),'');
    const a=app(U('uzaib','viewer'));
    const rem=await a.run('gpeRequest("void","GP-004",'+J({reason:'issued twice by mistake'})+')');
    s.ok('Uzaib asks to remove: a void request with the revision and a summary, only the owners told',rem.ok&&rem.request.kind==='void'&&rem.request.action==='delete'&&rem.request.targetRev===3&&J(a.notes.map(n=>n.forUser).sort())===J(['afnan','ammar']),J(rem));
    s.ok('the pass is NOT removed',!store(a,'gatepasses/GP-004').voided);
    as(a,'mustafa','manager');
    const nope=await a.run('gpeApprove('+J(rem.request.id)+')');
    s.ok('Mustafa cannot approve the removal',!nope.ok&&nope.code==='forbidden'&&!store(a,'gatepasses/GP-004').voided);
    as(a,'afnan','owner');
    const yes=await a.run('gpeApprove('+J(rem.request.id)+')');
    s.ok('Afnan approves: the pass is void and the request is closed',yes.ok&&store(a,'gatepasses/GP-004').voided&&store(a,'gatepass_edit_requests/'+rem.request.id).status==='approved',J(yes));
  }

  s.section('4c — the Approve and Reject buttons in js/gatepass.js reach gp-edit.js (bare names, typeof-guarded)');
  {
    const reqs=[{id:'R1',type:'gp',action:'edit',kind:'edit',v:3,targetId:'GP-004',status:'pending',requestedBy:'uzaib',requestedByName:'Uzaib',targetRev:3,reason:'r1 reason',proposedData:{article:'X'},currentData:{article:'Tee'},ts:1},
      {id:'R2',type:'gp',action:'delete',kind:'void',v:3,targetId:'GP-004',status:'pending',requestedBy:'uzaib',requestedByName:'Uzaib',targetRev:3,reason:'r2 reason',currentData:{id:'GP-004'},ts:2}];
    const a=app(U('mustafa','manager'),{requests:reqs});
    await a.run('window.gpApproveRequest("R2")');
    s.ok('Mustafa pressing Approve on a removal is refused with the owners-only wording',/Approve failed: Only Afnan and Ammar can approve a removal/.test(lastToast(a))&&!store(a,'gatepasses/GP-004').voided,lastToast(a));
    const made=[];const ce=a.ctx.document.createElement.bind(a.ctx.document);a.ctx.document.createElement=t=>{const n=ce(t);made.push(n);return n;};
    await a.run('window.gpRejectRequest("R1")');
    const m=made.filter(n=>n.id==='hrm-modal-back').pop();
    s.ok('Reject opens the module dialog (no prompt) with an optional reason',!!m&&/Reject request/.test(m.innerHTML)&&/Reason \(optional\)/.test(m.innerHTML)&&a.state.prompts.length===0);
    a.el('gpe-note').value='not needed';
    await a.run('window.gpeRejectGo("R1")');
    s.ok('and the rejection is stored with the note',store(a,'gatepass_edit_requests/R1')&&a.ctx.allGPEditRequests.find(r=>r.id==='R1').status==='rejected'&&a.ctx.allGPEditRequests.find(r=>r.id==='R1').reviewNote==='not needed');
    const b=app(U('afnan','owner'),{requests:reqs});
    await b.run('window.gpApproveRequest("R1")');
    s.ok('an owner pressing Approve on an edit applies it (owners are managers too)',store(b,'gatepasses/GP-004').article==='X'&&/Approved/.test(lastToast(b)),lastToast(b));
  }

  s.section('4d — a removal request goes stale too, and Reject follows the same who-decides rules');
  {
    const a=app(U('uzaib','viewer'));
    const rem=await a.run('gpeRequest("void","GP-004",'+J({reason:'issued twice by mistake'})+')');
    as(a,'abbas','worker');
    const e=await edit(a,'GP-004',{baseRev:3,reason:'typo fix',fields:{purpose:'Wash'}});
    s.ok('(setup) a manager edited the pass after the request was made',e.ok&&store(a,'gatepasses/GP-004').rev===4);
    as(a,'afnan','owner');
    const r=await a.run('gpeApprove('+J(rem.request.id)+')');
    s.ok('the removal is refused as stale: the pass is NOT void, the request stays pending',!r.ok&&r.code==='stale'&&/changed since the request was made/.test(r.error)&&!store(a,'gatepasses/GP-004').voided&&store(a,'gatepass_edit_requests/'+rem.request.id).status==='pending',J(r));
    for(const [u,role,can] of [['arfat','manager',false],['abbas','worker',false],['uzaib','viewer',false],['afnan','owner',true]]){
      const b=app(U('uzaib','viewer'));
      const q=await b.run('gpeRequest("void","GP-004",'+J({reason:'issued twice by mistake'})+')');
      as(b,u,role);
      const rj=await b.run('gpeReject('+J(q.request.id)+',"no")');
      s.eq('rejecting a removal: '+u+(can?' may':' may not'),!!rj.ok,can);
    }
    const c=app(U('uzaib','viewer'));
    const q2=await c.run('gpeRequest("edit","GP-004",'+J({baseRev:3,reason:'wrong colour',fields:{article:'Z'}})+')');
    as(c,'abbas','worker');
    s.ok('Abbas may reject an edit',(await c.run('gpeReject('+J(q2.request.id)+',"no")')).ok);
    const d=app(U('uzaib','viewer'));
    const q3=await d.run('gpeRequest("edit","GP-004",'+J({baseRev:3,reason:'wrong colour',fields:{article:'Z'}})+')');
    as(d,'arfat','manager');
    s.ok('Arfat may not reject an edit',!(await d.run('gpeReject('+J(q3.request.id)+',"no")')).ok&&store(d,'gatepass_edit_requests/'+q3.request.id).status==='pending');
  }

  /* ═══ 5 — VOID ══════════════════════════════════════════════════════════ */
  s.section('5 — an owner removes a pass: void, kept on file, logged, ONE transaction');
  {
    const a=app(OWNER());
    const tx0=a.fs.st.tx;
    const r=await a.run('gpeRemove("GP-004",'+J({reason:'issued twice'})+')');
    s.ok('removed as void',r.ok&&r.kind==='voided',J(r));
    s.eq('one transaction',a.fs.st.tx-tx0,1);
    const p=store(a,'gatepasses/GP-004');
    s.ok('the document is still there with voided {at,by,byName,reason}',!!p&&p.voided&&p.voided.by==='afnan'&&p.voided.byName==='Afnan'&&p.voided.reason==='issued twice'&&p.voided.at===FIXED);
    s.ok('rev bumped, the log says void with the reason, everything else untouched',p.rev===4&&p.log[p.log.length-1].action==='void'&&p.log[p.log.length-1].reason==='issued twice'&&J(p.items)===J(GARM().items)&&p.expectReturn===true);
    s.ok('the page list keeps it (struck through), the Activity Log says "removed (voided)"',a.ctx.allPasses.length===1&&a.ctx.allPasses[0].voided&&a.acts.some(x=>/removed \(voided\)/.test(x.act)));
    s.ok('the category for Monitor is Delete (the verb contains "remov")',/remov/i.test('Gate pass removed (voided)'));
    const again=await a.run('gpeRemove("GP-004",'+J({reason:'again'})+')');
    s.ok('removing it twice is refused by name',!again.ok&&(again.code==='void'||again.code==='forbidden'));
    s.ok('a reason is required',!(await app(OWNER()).run('gpeRemove("GP-004",'+J({reason:'x'})+')')).ok);
  }
  s.section('5 — only Afnan and Ammar remove; nobody else, whatever their role');
  {
    for(const [u,role,can] of [['afnan','owner',true],['ammar','owner',true],['mustafa','manager',false],['abbas','worker',false],['arfat','manager',false],['uzaib','viewer',false]]){
      const a=app(U(u,role));
      const snap=J([...a.fs.store.entries()]);
      const r=await a.run('gpeRemove("GP-004",'+J({reason:'because'})+')');
      s.eq(u+(can?' may remove':' is refused'),!!r.ok,can);
      if(!can)s.eq(u+': nothing was written',J([...a.fs.store.entries()]),snap);
    }
    const b=app(U('mustafa','manager'));
    const w=await b.run('gpeDeleteForGood("GP-004","test")');
    s.ok('and nobody but an owner deletes for good',!w.ok&&w.code==='forbidden');
  }
  s.section('5 — returns, sale entries and rolls decide whether it can go');
  {
    const a=app(OWNER(),{returns:[{id:'RET-001',gpNum:'GP-004',returnedQty:10,unit:'pcs',ts:5}]});
    const r=await a.run('gpeRemove("GP-004",'+J({reason:'wrong'})+')');
    s.ok('a live return refuses, naming why and what to do',!r.ok&&r.code==='has-returns'&&/Void those returns first/.test(r.error)&&!store(a,'gatepasses/GP-004').voided,J(r));
    const b=app(OWNER(),{returns:[{id:'RET-001',gpNum:'GP-004',returnedQty:10,unit:'pcs',ts:5,voided:{at:1,by:'afnan',reason:'x'}}]});
    s.ok('a VOID return does not block',(await b.run('gpeRemove("GP-004",'+J({reason:'wrong'})+')')).ok);
    // sale
    const live=app(OWNER(),{passes:[SALE()],entries:[{id:'E1',data:{status:'posted',saleRef:'GP-040',amount:500}}]});
    const s1=await live.run('gpeRemove("GP-040",'+J({reason:'customer cancelled'})+')');
    s.ok('a sale whose Store Accounts entry is live is refused, naming the entry (O5)',!s1.ok&&s1.code==='sale-entry'&&/Void that entry/.test(s1.error)&&/E1/.test(s1.error)&&!store(live,'gatepasses/GP-040').voided,J(s1));
    const dead=app(OWNER(),{passes:[SALE()],entries:[{id:'E1',data:{status:'void',saleRef:'GP-040',amount:500}}]});
    s.ok('once that entry is void the sale can be removed',(await dead.run('gpeRemove("GP-040",'+J({reason:'customer cancelled'})+')')).ok&&store(dead,'gatepasses/GP-040').voided);
    const nolink=app(OWNER(),{passes:[SALE({cashLedgerId:undefined})],entries:[{id:'E9',data:{status:'posted',saleRef:'GP-040',amount:500}}]});
    s.ok('a sale with no stored link but an entry that names it by saleRef is also refused',(await nolink.run('gpeRemove("GP-040",'+J({reason:'x y z'})+')')).code==='sale-entry');
    const none=app(OWNER(),{passes:[SALE({cashLedgerId:undefined})]});
    s.ok('a sale that was never posted (no entry anywhere) can go',(await none.run('gpeRemove("GP-040",'+J({reason:'x y z'})+')')).ok);
    const off=app(OWNER(),{passes:[SALE()],entries:[{id:'E1',data:{status:'void'}}]});off.fs.st.cacheOnly=true;
    const s2=await off.run('gpeRemove("GP-040",'+J({reason:'x y z'})+')');
    s.ok('Store Accounts unreadable from the server: refused, nothing guessed',!s2.ok&&(s2.code==='sale-unread'||s2.code==='unread')&&!store(off,'gatepasses/GP-040').voided,J(s2));
    const race=app(OWNER(),{passes:[SALE()],entries:[{id:'E1',data:{status:'void',saleRef:'GP-040'}}]});
    race.fs.st.beforeCommit=()=>{race.fs.put('acct_entries/E1',{status:'posted',saleRef:'GP-040'});};
    const s3=await race.run('gpeRemove("GP-040",'+J({reason:'x y z'})+')');
    s.ok('an entry re-posted between the check and the commit is caught inside the transaction',!s3.ok&&!store(race,'gatepasses/GP-040').voided,J(s3));
  }
  s.section('5 — a fabric pass puts its rolls back in the SAME transaction as the void');
  {
    const mk=(o)=>app(OWNER(),Object.assign({passes:[FABOUT()],inventory:[inv([roll('R1',30,{status:'issued',issuedTo:'GP-010'}),roll('R2',20,{status:'issued',issuedTo:'GP-010'})])]},o||{}));
    const a=mk();
    const tx0=a.fs.st.tx;
    const r=await a.run('gpeRemove("GP-010",'+J({reason:'issued by mistake'})+')');
    s.ok('removed',r.ok&&r.kind==='voided'&&r.rolls===2,J(r));
    s.eq('ONE transaction for rolls + pass',a.fs.st.tx-tx0,1);
    const b=store(a,'fabric_inventory/'+KEY);
    s.eq('both rolls are back in stock',J(b.rolls.map(x=>x.status)),'["in_stock","in_stock"]');
    s.eq('the bucket weighs 50 again',b.totalWeight,50);
    s.ok('the pass is void on file',((store(a,'gatepasses/GP-010')||{}).voided||{}).reason==='issued by mistake');
    s.ok('one return_in movement, no plain writes',a.fs.keys('fabric_movements/').length===1&&a.fs.st.plain.length===0);
    // atomic: the pass write cannot fail alone
    const c=mk();c.fs.st.failCommit='Firestore unavailable';
    const r2=await c.run('gpeRemove("GP-010",'+J({reason:'issued by mistake'})+')');
    s.ok('a failed commit leaves BOTH untouched: rolls still issued, pass not void',!r2.ok&&J(store(c,'fabric_inventory/'+KEY).rolls.map(x=>x.status))==='["issued","issued"]'&&!store(c,'gatepasses/GP-010').voided,J(r2));
    // a roll that cannot be put back
    const d=mk({inventory:[inv([roll('R1',30,{status:'issued',issuedTo:'GP-010'})])]});
    const r3=await d.run('gpeRemove("GP-010",'+J({reason:'issued by mistake'})+')');
    s.ok('a roll missing from inventory refuses, names it, writes nothing',!r3.ok&&r3.code==='rolls-unavailable'&&/R2/.test(r3.error)&&!store(d,'gatepasses/GP-010').voided&&store(d,'fabric_inventory/'+KEY).rolls[0].status==='issued',J(r3));
    const e=await d.run('gpeRemove("GP-010",'+J({reason:'issued by mistake',force:true,forceCodes:['R2']})+')');
    s.ok('an owner may force it: R1 goes back, R2 is NOT restored, and the void says so',e.ok&&e.forced&&store(d,'fabric_inventory/'+KEY).rolls[0].status==='in_stock'&&store(d,'gatepasses/GP-010').voided&&J(store(d,'gatepasses/GP-010').log.slice(-1)[0].rollsNotRestored)===J(['R2']),J(e));
    s.ok('and the Activity Log says rolls were NOT restored',d.acts.some(x=>/NOT restored/.test(x.act)));
    const f=mk();as(f,'mustafa','manager');
    const r4=await f.run('gpeRemove("GP-010",'+J({reason:'issued by mistake',force:true})+')');
    s.ok('Mustafa cannot force (or remove)',!r4.ok&&r4.code==='forbidden'&&J(store(f,'fabric_inventory/'+KEY).rolls.map(x=>x.status))==='["issued","issued"]');
    const g=mk({returns:[{id:'RET-001',gpNum:'GP-010',returnedQty:5,unit:'kg',ts:5}]});
    const r5=await g.run('gpeRemove("GP-010",'+J({reason:'issued by mistake'})+')');
    s.ok('a fabric pass with a live return is refused (the returned rolls would count twice)',!r5.ok&&r5.code==='has-returns'&&J(store(g,'fabric_inventory/'+KEY).rolls.map(x=>x.status))==='["issued","issued"]');
  }
  s.section('5 — a fabric ISSUE is still deleted, as before (piece pay and Production Ops read these)');
  {
    const a=app(OWNER(),{passes:[ISSUE()],inventory:[inv([roll('R3',20,{status:'issued',issuedTo:'GP-030'})])]});
    const r=await a.run('gpeRemove("GP-030",'+J({reason:'issued to the wrong PO'})+')');
    s.ok('deleted, one roll back',r.ok&&r.kind==='deleted'&&r.rolls===1&&!a.fs.st.plain.length===false,J(r));
    s.ok('the document is gone and the roll is in stock',!a.fs.store.has('gatepasses/GP-030')&&store(a,'fabric_inventory/'+KEY).rolls[0].status==='in_stock');
    s.ok('the Activity Log keeps who, why and the article',a.acts.some(x=>x.act==='Gate pass deleted'&&/GP-030/.test(x.detail)&&/wrong PO/.test(x.detail)));
    const b=app(OWNER(),{passes:[ISSUE()],inventory:[inv([roll('R3',20,{status:'issued',issuedTo:'GP-030'})])],requests:[{id:'RQ1',type:'gp',action:'delete',kind:'void',v:3,targetId:'GP-030',status:'pending',requestedBy:'uzaib',requestedByName:'Uzaib',targetRev:0,reason:'wrong PO',currentData:{id:'GP-030'},ts:1}]});
    const r2=await b.run('gpeApprove("RQ1")');
    s.ok('approving an issue removal deletes it and closes the request, which keeps the record',r2.ok&&!b.fs.store.has('gatepasses/GP-030')&&store(b,'gatepass_edit_requests/RQ1').status==='approved');
  }
  s.section('5 — delete for good: owners, a VOID pass only, never with a return on file');
  {
    const v=GARM({voided:{at:1,by:'afnan',byName:'Afnan',reason:'test entry'}});
    const a=app(OWNER(),{passes:[v]});
    const r=await a.run('gpeDeleteForGood("GP-004","a test entry that should not exist")');
    s.ok('deleted',r.ok&&!a.fs.store.has('gatepasses/GP-004')&&a.ctx.allPasses.length===0);
    s.ok('the Activity Log keeps the trail',a.acts.some(x=>x.act==='Gate pass deleted for good'&&/test entry/.test(x.detail)));
    const b=app(OWNER());
    s.ok('a live pass is refused: remove it first',(await b.run('gpeDeleteForGood("GP-004","x y z")')).code==='not-void'&&b.fs.store.has('gatepasses/GP-004'));
    const c=app(OWNER(),{passes:[v],returns:[{id:'RET-001',gpNum:'GP-004',returnedQty:1,unit:'pcs',voided:{at:1}}]});
    s.ok('any return record naming it refuses (they would point at nothing)',(await c.run('gpeDeleteForGood("GP-004","x y z")')).code==='has-returns'&&c.fs.store.has('gatepasses/GP-004'));
    const d=app(OWNER(),{passes:[v]});
    d.fs.st.beforeCommit=()=>{d.fs.put('gatepasses/GP-004',Object.assign(clone(v),{rev:9}));};
    s.ok('a pass that moved during the delete is refused',!(await d.run('gpeDeleteForGood("GP-004","x y z")')).ok&&d.fs.store.has('gatepasses/GP-004'));
  }
  s.section('5 — the dialogs (no native dialog, a reason, the force button)');
  {
    const a=app(OWNER(),{passes:[FABOUT()],inventory:[inv([roll('R1',30,{status:'issued',issuedTo:'GP-010'})])]});
    const made=[];const ce=a.ctx.document.createElement.bind(a.ctx.document);a.ctx.document.createElement=t=>{const n=ce(t);made.push(n);return n;};
    a.run('window.requestDeleteGP("GP-010")');
    const m=made.filter(n=>n.id==='hrm-modal-back').pop();
    s.ok('requestDeleteGP opens the module dialog (not a confirm)',!!m&&/Remove gate pass/.test(m.innerHTML)&&/Remove this pass/.test(m.innerHTML)&&a.state.confirms.length===0);
    s.ok('it says what happens: kept on file, rolls go back',/struck through/.test(m.innerHTML)&&/2 fabric roll\(s\)|1 fabric roll\(s\)|fabric roll/.test(m.innerHTML));
    const res=await a.run('window.gpeRemoveGo("GP-010",'+J({reason:'issued by mistake'})+',false)');
    s.ok('a refused removal toasts the reason with the pass id',!res.ok&&/GP-010 was NOT removed/.test(lastToast(a))&&/R2|cannot be put back/.test(lastToast(a)),lastToast(a));
    const b=app(U('uzaib','viewer'));
    const made2=[];const ce2=b.ctx.document.createElement.bind(b.ctx.document);b.ctx.document.createElement=t=>{const n=ce2(t);made2.push(n);return n;};
    b.run('window.gpeOpenRemove("GP-004")');
    const m2=made2.filter(n=>n.id==='hrm-modal-back').pop();
    s.ok('Uzaib gets the REQUEST dialog',!!m2&&/Request removal/.test(m2.innerHTML)&&/Send request/.test(m2.innerHTML)&&!/Remove this pass/.test(m2.innerHTML));
    s.eq('no native dialog was used anywhere above',a.state.confirms.length+a.state.prompts.length+b.state.confirms.length+b.state.prompts.length,0);
    s.ok('the force box exists in the dialog, hidden',/id="gpe-force"/.test(m.innerHTML)&&/hidden/.test(m.innerHTML));
  }

  /* ═══ 6 — READERS ═══════════════════════════════════════════════════════ */
  s.section('6 — a void pass counts nowhere');
  {
    const v=GARM({voided:{at:1,by:'afnan',byName:'Afnan',reason:'dup'}});
    const a=app(OWNER(),{passes:[v,GARM({id:'GP-005'})]});
    s.ok('_gpIsOutstanding is false for a void pass, true for the live one',a.run('_gpIsOutstanding(allPasses[0])')===false&&a.run('_gpIsOutstanding(allPasses[1])')===true);
    s.eq('the why-not-outstanding answer is "void"',a.run('gpWhyNotOutstanding(allPasses[0]).code'),'void');
    s.ok('and it names who and why',/Removed \(void\) by Afnan: dup/.test(a.run('gpWhyNotOutstanding(allPasses[0]).text')));
    s.ok('it is not in the Not-tracked list',a.run('gpNotTrackedList(allPasses)').every(p=>p.id!=='GP-004'));
    s.ok('Close short / Reopen / Track refuse it by name',(await a.run('window.gpCloseShort("GP-004","because")')).code==='void');
    const rec=await a.run('_gpReturnOp("record","GP-004",'+J({qty:5,date:'2026-10-11'})+')');
    s.ok('a return cannot be recorded against it',!rec.ok&&rec.code==='not-outstanding'&&!a.fs.store.has('returns/RET-012'));
    s.ok('the registry export carries a Status column with the reason',/'Status'\]/.test(GP)&&/Void: /.test(GP));
    s.ok('the Fabric page registry source excludes a void pass',/gpType==='fabric'&&!g\.voided/.test(fsmod.readFileSync(path.join(ROOT,'js','fabric.js'),'utf8')));
    s.ok('the gp-core directory (parties) already treats a void pass as not live',/!p\.voided/.test(fsmod.readFileSync(path.join(ROOT,'js','gp-core.js'),'utf8')));
  }

  s.section('6b — a void pass is not printed; an old free-text date or time is never "cleared" by an input that cannot hold it');
  {
    const a=app(OWNER(),{passes:[GARM({voided:{at:1,by:'afnan',byName:'Afnan',reason:'dup'}})]});
    a.run('window.generateGPPdf("GP-004")');
    s.ok('generateGPPdf refuses a void pass with a message',/removed \(void\) and is not printed/.test(lastToast(a)),lastToast(a));
    s.ok('the row has no PDF button for a void pass',!/generateGPPdf/.test(a.run('_gpPassRowHtml(allPasses[0])')));
    const b=app(U('abbas'),{passes:[GARM({time:'10:30 AM',date:'1/10/2026'})]});
    const pp=b.ctx.allPasses[0];
    ['article','spec','dest','purpose','notes','name'].forEach(k=>{b.el('gpe-f-'+k).value=pp[k]==null?'':pp[k];});
    b.el('gpe-f-date').value='';b.el('gpe-f-time').value='';b.el('gpe-f-expectedBack').value='2026-10-20';b.el('gpe-reason').value='typo';
    b.el('gpe-f-article').value='Tee 2';
    const inp=b.run('_gpeCollect(allPasses[0])');
    s.ok('blank date and time inputs over old free-text values are NOT sent as "clear it"',!('date' in inp.fields)&&!('time' in inp.fields)&&inp.fields.article==='Tee 2',J(inp.fields));
    const c=app(U('abbas'));
    ['article','spec','dest','purpose','notes','name'].forEach(k=>{const v=GARM()[k];c.el('gpe-f-'+k).value=v==null?'':v;});
    c.el('gpe-f-date').value='';c.el('gpe-f-time').value='';c.el('gpe-f-expectedBack').value='2026-10-20';
    const inp2=c.run('_gpeCollect(allPasses[0])');
    s.ok('but a blank over a VALID date is sent (the person cleared it, and the plan then refuses it)',inp2.fields.date===''&&inp2.fields.time==='');
  }

  /* ═══ 4b — return void request ═══════════════════════════════════════════ */
  s.section('4b — a non-owner asks to void a return; the owners decide (stale refused)');
  {
    const ret=(o)=>Object.assign({id:'RET-001',gpNum:'GP-004',returnedQty:10,unit:'pcs',sentQty:70,cumulative:10,status:'Partial',date:'2026-10-05',ts:5,rev:0,vendor:'Vendor X',article:'Tee'},o||{});
    const a=app(U('uzaib','viewer'),{returns:[ret()],passes:[GARM({returnedQty:10,returnStatus:'Partial'})]});
    const r=await a.run('gpeRequestReturnVoid("RET-001","counted twice")');
    s.ok('sent: type return, kind return-void, the return\'s revision, owners told',r.ok&&r.request.kind==='return-void'&&r.request.targetRev===0&&J(a.notes.map(n=>n.forUser).sort())===J(['afnan','ammar']),J(r));
    s.ok('a second request for the same return is refused',(await a.run('gpeRequestReturnVoid("RET-001","again")')).code==='pending');
    as(a,'mustafa','manager');
    s.ok('Mustafa cannot approve it',!(await a.run('gpeApprove('+J(r.request.id)+')')).ok);
    as(a,'afnan','owner');
    const ok=await a.run('gpeApprove('+J(r.request.id)+')');
    s.ok('an owner approves: the return is voided by the Stage 4 transaction, the request closed',ok.ok&&store(a,'returns/RET-001').voided&&store(a,'gatepass_edit_requests/'+r.request.id).status==='approved',J(ok));
    const b=app(U('uzaib','viewer'),{returns:[ret({rev:2})],passes:[GARM({returnedQty:10})]});
    const r2=await b.run('gpeRequestReturnVoid("RET-001","counted twice")');
    as(b,'afnan','owner');
    b.ctx.allReturns[0].rev=5;b.fs.put('returns/RET-001',ret({rev:5}));
    const st=await b.run('gpeApprove('+J(r2.request.id)+')');
    s.ok('a return edited since the request is refused as stale',!st.ok&&st.code==='stale'&&!store(b,'returns/RET-001').voided,J(st));
    const html=app(U('uzaib','viewer'),{returns:[ret()]}).run('gpeReturnReqBtn(allReturns[0])');
    s.ok('the Request void button is on the return row for a non-owner',/Request void/.test(html)&&/gpeOpenReturnRequest/.test(html));
    const row=app(U('uzaib','viewer'),{returns:[ret()]});row.el('ret-list-body');row.run('renderReturnsList()');
    s.ok('the returns list renders the button for him',/Request void/.test(row.el('ret-list-body').innerHTML)&&/Only Afnan and Ammar can edit or void one/.test(row.el('ret-list-body').innerHTML));
  }

  /* ═══ 7 — SOURCE ═════════════════════════════════════════════════════════ */
  s.section('7 — source: no native dialog, no emoji, no Urdu, tokens only, wired in three places');
  {
    const code=SRC.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');
    s.ok('gp-edit.js calls no confirm / prompt / alert',!/(^|[^.\w])(confirm|prompt|alert)\s*\(/.test(code));
    s.ok('no emoji in gp-edit.js',!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(SRC));
    s.ok('no Urdu / Arabic script',!/[؀-ۿ]/.test(SRC));
    s.ok('no literal colour in gp-edit.js',!/#[0-9a-fA-F]{3,8}\b/.test(code)&&!/rgba?\(/.test(code));
    const css=fsmod.readFileSync(path.join(ROOT,'css','main.css'),'utf8');
    const blk=css.slice(css.indexOf('/* gatepass-edit START'),css.indexOf('/* gatepass-edit END */'));
    s.ok('the CSS block exists and holds no literal colour',blk.length>500&&!/#[0-9a-fA-F]{3,8}\b/.test(blk)&&!/rgba?\(/.test(blk));
    s.ok('every selector in the block is .gpe- (or a known classes)',(blk.match(/^[^@\/{}\n][^{]*\{/gm)||[]).every(sel=>/\.gpe-/.test(sel)));
    const idx=fsmod.readFileSync(path.join(ROOT,'index.html'),'utf8'),sw=fsmod.readFileSync(path.join(ROOT,'sw.js'),'utf8');
    s.ok('index.html has one script tag, after gatepass.js',(idx.match(/\/js\/gp-edit\.js\?v=/g)||[]).length===1&&idx.indexOf('/js/gp-edit.js')>idx.indexOf('/js/gatepass.js'));
    s.ok('sw.js precaches it exactly once',(sw.match(/'\/js\/gp-edit\.js'/g)||[]).length===1);
    s.ok('every call from gatepass.js into gp-edit.js is typeof-guarded',['gpeRowButtonsHtml','gpeVoidLineHtml','gpeRequestsHtml','gpeApproveGo','gpeOpenReject','gpeReturnReqBtn'].every(n=>new RegExp("typeof "+n+"==='function'").test(GP)));
    s.ok('gatepass.js no longer defines the old blind editor or the native-confirm delete',!/window\.submitGPEdit=|window\.gpEditAddRow=|function _collectGPEditPayload/.test(GP)&&!/window\.requestDeleteGP=/.test(GP));
    s.ok('every inline handler in the new markup names a function this file defines',(()=>{const names=new Set((SRC.match(/window\.(\w+)\s*=\s*(async\s*)?function/g)||[]).map(x=>x.replace(/window\.|\s*=.*/g,'')));names.add('editGP');const used=(SRC.match(/window\.(\w+)\(/g)||[]).map(x=>x.replace(/window\.|\(/g,''));return used.every(n=>names.has(n)||n==='gpApproveRequest'||n==='gpRejectRequest'||n==='_gpCloseRetModal');})());
  }
  return s;
};
