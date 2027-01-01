/* Fabric Inventory > Count (js/fabric-count.js), the kg or metre choice of Fabric In, and who is offered a roll that was not found. Made-up rolls. */
'use strict';
const fs=require('fs'),path=require('path'),harness=require('./harness'),mk=require('./fabric-suppliers-seed');
const J=JSON.stringify,JK='jersey__220gsm__black',TK='twill__240gsm__khaki',{roll,stock,ts}=mk;

module.exports=async function(){
  const s=harness.suite('fabric-count'),eq=(n,a,b)=>s.eq(n,J(a),J(b));
  const plain=h=>h.replace(/&nbsp;|\u00a0/g,' ').replace(/<[^>]+>/g,' ').replace(/\s+/g,' '),R=(a,c)=>[].concat(...Object.values(a.db.fabric_inventory).map(f=>f.rolls)).find(r=>r.rollCode===c),page=a=>plain(a.run('_fctHTML()')),mv=a=>Object.values(a.db.fabric_movements).filter(m=>/^new/.test(m.id||''));
  const open=(u,o)=>{const a=mk(u,o);a.run('_vnaPg=_FCT_PG;window.scrollTo=()=>{};document.querySelector=()=>null');return a;},go=(a,c)=>a.run(`_VNA_DO.fctgo('${c}')`),w=(a,v)=>{a.run(`_fct.S.w='${v}'`);return a.run('_fctWeigh()');},same=a=>a.run('_fctWeigh(true)'),no=(a,c)=>a.run(`_VNA_DO.fctno('${c}')`);

  s.section('same and different');
  {
    const a=open('kashif');eq('every roll in stock or held, not the issued ones',a.run('[fctModel(allFabricInventory).total,fctModel(allFabricInventory).done]'),[7,0]);
    go(a,' j1 ');s.ok('a scan in any case shows fabric and weight',/J1 Jersey 220 gsm Black In the app: 40 kg/.test(page(a)));await same(a);eq('Same: counted, no line in the log, not a move',[R(a,'J1').count.state,R(a,'J1').weight,R(a,'J1').count.by,mv(a).length],['ok',40,'Kashif',0]);
    s.ok('progress',/Counted 1 of 7 rolls/.test(page(a)),page(a));go(a,'J3');await w(a,'48');s.ok('different: weigh once more, nothing is saved yet',a.run('_fct.S.step')===2&&a.ctl.saves===1&&/Put it on the scale once more/.test(page(a)));await w(a,'48.5');
    eq('the second one wins',[R(a,'J3').weight,R(a,'J3').count.was,R(a,'J3').labelStale,a.db.fabric_inventory[JK].totalWeight],[48.5,50,true,88.5]);eq('and the log has both',mv(a).map(m=>[m.subtype,m.qty,m.note]),[['edit',48.5,'Roll J3 counted: 50 kg to 48.5 kg, weighed twice']]);
    s.ok('the screen of the app has it at once',a.run(`allFabricInventory.find(x=>x._id==='${JK}').totalWeight`)===88.5&&a.run('allFabricMovements.length')===1);
    go(a,'B1');await w(a,'19');await w(a,'20');eq('the second time it was the same: no change',[R(a,'B1').weight,R(a,'B1').count.state,mv(a).length],[20,'ok',1]);
    for(const v of ['','abc','0','-3']){go(a,'D1');await w(a,v);s.ok('refused: "'+v+'"',!!a.run('_fct.S.err')&&a.run('_fct.S.step')===1);}
    go(a,'D1');a.ctl.after=()=>{a.ctl.after=null;throw new Error('offline');};await same(a);const n=a.ctl.saves;s.ok('the answer was lost: the roll stays in hand',!!a.run('_fct.S'));await same(a);eq('pressed again: not saved twice',[a.ctl.saves,a.run('_fct.S')],[n,null]);
    go(a,'F1');a.db.fabric_inventory['fleece__320gsm__navy'].rolls[0].weight=31;await same(a);s.ok('it was cut in between: start this roll again, with the new weight',!R(a,'F1').count&&/changed a moment ago/.test(a.run('_fct.S.err'))&&/In the app: 31 kg/.test(page(a)));
    go(a,'F2');s.ok('an issued roll is not counted',/Issued rolls are not counted/.test(a.run('_fct.err')));a.run('_fct.S=null');go(a,'ZZ9');s.ok('not in the app: said, with the way to Fabric In',/ZZ9 is not in the app/.test(page(a))&&/Enter it in Fabric In/.test(page(a)));
    s.ok('no price anywhere on it',!/Rs|rate|price/i.test(page(a)));
  }

  s.section('not found, found');
  {
    const a=open('kashif');await no(a,'J1');eq('once: still in stock',[R(a,'J1').status,R(a,'J1').count.looks],['in_stock',1]);await no(a,'J1');eq('twice: waits',[R(a,'J1').status,R(a,'J1').count.looks],['in_stock',2]);s.ok('... for one of the three',/Waits for Afnan, Ammar or Mustafa/.test(page(a)));
    await a.run("_VNA_DO.fctgone('J1')");eq('Kashif cannot confirm it',R(a,'J1').status,'in_stock');await no(a,'T2');s.ok('a held roll cannot be missing',!R(a,'T2').count&&/held for PO-9/.test(a.toasts.pop()));
    go(a,'T2');await w(a,'140');s.ok('... nor get another weight before it is released',R(a,'T2').weight===150&&/PO-9/.test(a.run('_fct.S.err')));go(a,'T2');await same(a);eq('... but it can be counted',R(a,'T2').count.state,'ok');
    const b=open('mustafa',{world:{fabric_inventory:Object.values(a.db.fabric_inventory),fabric_movements:[]}});await b.run("_VNA_DO.fctgone('J1')");eq('Mustafa confirms: out of the totals, not deleted',[R(b,'J1').status,R(b,'J1').missingBy,b.db.fabric_inventory[JK].totalWeight,mv(b).map(m=>m.subtype)],['missing','Mustafa',50,['edit']]);
    s.ok('it counts as done, in its own list',/Not found They are in no total/.test(page(b))&&b.run('fctModel(allFabricInventory).done')===2);
    await b.run("_VNA_DO.fctfound('J1')");eq('Found: back in stock, and it is weighed now',[R(b,'J1').status,R(b,'J1').missingAt,b.db.fabric_inventory[JK].totalWeight,b.run('_fct.S.code')],['in_stock',undefined,90,'J1']);await same(b);eq('counted',R(b,'J1').count.state,'ok');
  }

  s.section('who, and what came later');
  for(const u of ['sami','claude']){const a=open(u);s.ok(u+' looks only',!/data-a="fct(go|no|same)"/.test(a.run("_fct.open['"+JK+"']=true,_fctHTML()"))&&/Left to count/.test(page(a)));a.run("_fctStart(_fctGot('J1'))");await same(a);eq('... and saves nothing',a.ctl.saves,undefined);}
  {const L=[stock('Jersey',220,'Black','kg',[roll('A',5,{count:{state:'ok',at:ts(2),was:5,weight:5}}),roll('B',5,{addedAt:ts(1)}),roll('C',5,{addedAt:ts(3)})])];eq('a roll that came in after the count began needs none',mk('afnan').V('fctModel',L).total,2);}

  s.section('a roll that was not found is offered to nobody');
  {
    const inv=mk.world().fabric_inventory;inv[0].rolls[0].status='missing';const a=open('afnan',{world:{fabric_inventory:inv}});a.run("document.getElementById=()=>null;confirm=()=>true;_fabIssueRenderSelected=()=>{};_fabIssueSyncChecklist=()=>{};_fabRibRenderSelected=()=>{}");
    a.run("_fabIssueAdd('J1')");eq('the issue form refuses its scan',[a.run('_fabIssueRolls.length'),/not found at the roll count/.test(a.toasts.pop())],[0,true]);a.run("_fabIssueAdd('J3')");eq('and takes the next one',a.run('_fabIssueRolls.length'),1);
    const call=o=>a.run(`_fabInvUpsert(Object.assign({fabType:'Jersey',gsm:220,color:'Black',unit:'kg'},${J(o)})).then(()=>'done',e=>e.code||e.message)`);
    for(const o of [{removeRollCodes:['J1']},{reserveRollCodes:['J1'],reservePO:'PO-1',strictReserve:true},{deleteRollCodes:['J1']}])eq(Object.keys(o)[0]+' is refused',await call(o),'fabric/rolls-unavailable');
    await call({supplierReturnRollCodes:['J1','J3'],reason:'x'});eq('the Returns tab leaves it',[R(a,'J1').status,R(a,'J3').status],['missing','returned_supplier']);
    const p=JSON.parse(a.run("JSON.stringify(_fabInvBucketPayload('k','Jersey',220,'Black','kg',[{weight:5,status:'missing'},{weight:7}]))"));eq('and no total has it',[p.totalWeight,p.rollsCount,p.reservedCount],[7,1,0]);
  }

  s.section('kg or metres in Fabric In');
  {
    const a=open('afnan'),call=o=>a.run(`_fabInvUpsert(Object.assign({oneUnit:true,addRolls:[{rollCode:'N1',weight:5}]},${J(o)})).then(()=>'done',e=>e.message)`);
    s.ok('metres into a fabric whose rolls are in kg: refused, said plainly',/Jersey 220 gsm Black is kept in kg, and it has rolls in the app\. Receive it in kg too\. Nothing was saved\./.test(await call({fabType:'Jersey',gsm:220,color:'Black',unit:'m'}))&&!R(a,'N1'));
    eq('the same unit goes in',await call({fabType:'Jersey',gsm:220,color:'Black',unit:'kg'}),'done');s.ok('kg into metres: refused',/kept in metres/.test(await call({fabType:'Twill',gsm:240,color:'Khaki',unit:'kg'})));eq('a new fabric takes either',await call({fabType:'Twill',gsm:240,color:'Red',unit:'kg'}),'done');
    a.db.fabric_inventory[TK].rolls.forEach(r=>{r.status='issued';});eq('no roll left of it: the other unit is fine',await call({fabType:'Twill',gsm:240,color:'Khaki',unit:'kg'}),'done');
    const el={'fab-unit':{value:'kg',dataset:{}},'fab-supplier':{value:'Daniyal Twill'}};a.app.ctx.EL=el;a.run('document.getElementById=id=>EL[id]||null;document.querySelectorAll=()=>[]');a.run('window.updateFabUnit()');eq('prefilled by the supplier, as before',el['fab-unit'].value,'m');
    el['fab-unit'].dataset.picked='1';el['fab-unit'].value='kg';a.run('window.updateFabUnit()');eq('what the person picked stays',a.run('_fabInUnit()'),'kg');
  }

  s.section('old records: nothing is refused for a missing or differently written unit, and the pages open');
  {
    const k=open('afnan'),clash=(unit,...rolls)=>!!k.run(`_fabUnitClash(${J(rolls[0]===null?null:{fabType:'Twill',gsm:240,color:'Khaki',unit:'kg',rolls:rolls.length?rolls:undefined})},'${unit}')`),r=(unit,x)=>Object.assign({rollCode:'x',weight:5,unit,status:'in_stock'},x);
    for(const m of ['m','M','meter','meters','metre','Metres',' m '])eq(`rolls in "${m}": metres go in, kg does not`,[clash('m',r(m)),clash('kg',r(m))],[false,true]);
    for(const q of ['kg','KG','Kgs'])eq(`rolls in "${q}": kg goes in, metres do not`,[clash('kg',r(q)),clash('m',r(q))],[false,true]);
    for(const [what,...L] of [['no unit on the roll',r(undefined)],['an empty unit',r('')],['a unit nobody knows',r('mtr')],['no unit and no status',r(null,{status:undefined})],['both units already, as some Daniyal Twill fabric may have',r('m'),r('kg')],['only rolls that are gone',r('m',{status:'issued'}),r('kg',{status:'returned_supplier'})],['a roll of 0',r('m',{weight:0})],['no fabric yet',null],['a fabric without rolls']])eq(what+': both go in',[clash('kg',...L),clash('m',...L)],[false,false]);
    const bare={fabricin:[{id:'FAB-OLD',supplier:'JR Trader',fabType:'Jersey',gsm:220,color:'Black'},{id:'FAB-X',ts:mk.ts(40),supplier:'',fabType:'Twill',gsm:240,color:'Khaki',rolls:[{rollNumber:'T9',weight:'12'}]}],
      fabric_inventory:[{_id:'jersey__220gsm__black',fabType:'Jersey',gsm:220,color:'Black',rolls:[{rollCode:'O1',weight:12},{rollCode:'O2',weight:9.5,sourceFabId:'FAB-OLD'}]},{_id:'twill__240gsm__khaki',fabType:'Twill',gsm:'240',color:'Khaki',unit:'meters'}]};
    const a=open('afnan',{world:bare}),add=o=>a.run(`_fabInvUpsert(Object.assign({oneUnit:true,fabType:'Jersey',gsm:220,color:'Black',unit:'kg',addRolls:[{rollCode:'N1',weight:5}]},${J(o||{})})).then(()=>'done',e=>e.message)`);
    eq('an old fabric with no unit takes kg, a bucket in "meters" takes metres',[await add(),await add({fabType:'Twill',gsm:240,color:'Khaki',unit:'m'})],['done','done']);
    eq('its old rolls are as they were',a.db.fabric_inventory.jersey__220gsm__black.rolls.slice(0,2),bare.fabric_inventory[0].rolls);
    s.ok('the Count tab lists them',/O1/.test((go(a,'O1'),a.run('_fctHTML()'))));await same(a);eq('... and one is counted',R(a,'O1').count.state,'ok');
    const b=mk('afnan',{world:bare});await b.run('_fspOpen()');for(const v of ['over','price','worth'])s.ok('Fabric suppliers, '+v+': opens',!/NaN|undefined|Invalid/.test(b.run(`_fsp.view='${v}';_fspHTML()`))&&!b.run('_fsp.fail'));
  }

  s.section('a counted roll in the rest of Fabric Inventory');
  {
    const w=mk.world(),up=(a,o)=>a.run(`_fabInvUpsert(Object.assign({fabType:'Jersey',gsm:220,color:'Black',unit:'kg'},${J(o)})).then(()=>'done',e=>e.message)`),inv=x=>{const v=JSON.parse(J(w.fabric_inventory));Object.assign(v[0].rolls[0],x);return{world:{fabric_inventory:v}};};
    const dom="document.getElementById=id=>EL[id]||null;confirm=()=>true;_fabCanDelete=()=>true;_fabBusyStart=()=>true;_fabBusyEnd=()=>{};window.hrmCloseModal=()=>{};_fabAfterRollChange=()=>{};LOT=70;_allocFabLot=async()=>String(++LOT);loadData=async()=>{};window.fabInvDrill=()=>{};logActivity=async()=>{}";
    const edit=async(x,v)=>{const a=open('afnan',inv(x));a.db.fabricin['FAB-001'].rolls=[{rollCode:'J1',weight:40},{rollCode:'J2',weight:60}];a.run('allFabricIn.find(f=>f.id==="FAB-001").rolls=[{rollCode:"J1",weight:40},{rollCode:"J2",weight:60}]');a.app.ctx.updateDoc=async(r,d)=>{Object.assign(a.db[r.col][r.id],JSON.parse(J(d)));};a.app.ctx.EL={'fer-weight':{value:String(v)},'fer-gsm':{value:'220'},'fer-qc':{checked:true}};a.run(dom);await a.run("window.saveFabricRoll('FAB-001','J1')");const f=a.db.fabricin['FAB-001'];return[f.totalWeight,f.rolls[0].weight,f.rolls[0].qcPassed,R(a,'J1').weight,R(a,'J1').qcPassed];};
    eq('QC tick after a count that changed the weight: the receipt keeps what came in',await edit({weight:38,count:{state:'ok',at:1,was:40,weight:38}},38),[100,40,true,38,true]);
    eq('... after a part was cut',await edit({weight:30,partiallyConsumed:true,consumptionLog:[{gp:'GP-1',weight:10}]},30),[100,40,true,30,true]);eq('a weight typed after a count: the roll only',await edit({count:{state:'ok',at:1,was:40,weight:40}},39),[100,40,true,39,true]);
    eq('a tick alone',await edit({},40),[100,40,true,40,true]);eq('a typing mistake on an untouched roll is corrected on the receipt, as before',await edit({},42),[102,42,true,42,true]);

    const c=open('afnan');go(c,'J1');await same(c);const left=c.run('fctModel(allFabricInventory).left');c.app.ctx.updateDoc=async()=>{};c.app.ctx.EL={'fc-type':{value:'Jersey'},'fc-color':{value:'Olive'},'fc-gsm':{value:'260'}};c.run(dom);
    await c.run("window._fabDoCorrect('drill__260gsm__olive')");eq('Correct fabric on an uncounted roll: still to count',c.run('fctModel(allFabricInventory).left'),left);await c.run(`window._fabDoCorrect('${JK}')`);const n=c.db.fabric_inventory['jersey__260gsm__olive'].rolls;eq('... on a counted one: its count and the day it came stay',[n.filter(r=>r.count&&r.count.state==='ok').length,n.every(r=>r.addedAt<2),c.run('fctModel(allFabricInventory).left')],[1,true,left]);

    const d={restockRollCodes:['J1'],restockDraws:{J1:{weight:10,po:'PO-1',ts:1}},sourceId:'GP-5'},cut={weight:30,partiallyConsumed:true,originalWeight:40,consumptionLog:[{gp:'GP-5',weight:10,po:'PO-1',ts:1}]},m=open('afnan',inv(Object.assign({status:'missing',missingAt:1},cut)));
    s.ok('a voided pass gives nothing back to a roll that was not found, and says what to do',/J1 \(not found at the count: press Found/.test(await up(m,d))&&R(m,'J1').weight===30&&!m.ctl.saves);await m.run("_VNA_DO.fctfound('J1')");eq('... after Found it does',[await up(m,d),R(m,'J1').weight],['done',40]);
    const z=JSON.parse(J(w.fabric_inventory));z[4].rolls[0].status='missing';const q=open('afnan',{world:{fabric_inventory:z}});s.ok('metres into a fabric whose only roll was not found in kg: refused',/kept in kg/.test(await q.run("_fabInvUpsert({fabType:'Rib 1x1',gsm:240,color:'Black',unit:'m',oneUnit:true,addRolls:[{rollCode:'N',weight:9}]}).then(()=>'done',e=>e.message)")));
  }
  {const f=fs.readFileSync(path.join(__dirname,'../js/fabric.js'),'utf8');s.ok('the Count tab is in the page, for Kashif in Production Ops too (same page)',/\['count','Count'\]/.test(f)&&/tab==='count'\)fctRender\(el\)/.test(f));}
  return s;
};
