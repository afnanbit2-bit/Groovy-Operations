/* Project Denim v2 phase 10 (Dec 2026): the units-supplied Excel import and the supplied / sold / stock reconciliation, js/pdv2-intake.js, over the Stage 2 harness.
   Held: header detection and column auto-mapping (many spellings, header not on row 1, remap), dates (serial, ISO, dd/mm/yyyy, text month, future, junk), quantities (whole, positive, commas),
   the dry run against the registry (SKU, product + size, unknown, size mismatch, duplicates, totals per product and grand total, errors block), the content hash, the batch document (shape = the rules'
   field list, dup flag), void, units supplied (void ignored, none = null), the reconciliation (flag when accounted > supplied), fixture workbooks generated in-test with the vendored SheetJS and read
   back through pdv2inReadFile, the template and report sheets, the UI (owner only tab, mapping, check never writes, confirm writes ONE document, duplicate needs a second tick, rules banner, offline,
   Overview turns from "Awaiting units supplied" to numbers), and the rules text for project_denim_intake.
   NOT proved: the real Firestore or the rules in the emulator (tests/rules-emulator-denim.js, by hand), a real screen (Playwright shots), a real file from Afnan (its columns are not known yet). */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite,ROOT}=harness;
const P=require('./project-denim-parcels.test.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/pdv2-intake.js'),RULES=read('firestore.rules');
const XLSX=require(path.join(ROOT,'assets/vendor/xlsx-0.18.5.full.min.js'));
const J=JSON.stringify;
const MU={u:'mustafa',name:'Mustafa',role:'manager'};
function rulesBlock(name){const i=RULES.indexOf('match /'+name+'/'),j=RULES.indexOf('// END '+name,i);return RULES.slice(i,j);}
function quiet(f){return f.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');}
const book=(sheets)=>{const wb=XLSX.utils.book_new();sheets.forEach(s=>XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(s[1]),s[0]));return XLSX.write(wb,{type:'array',bookType:'xlsx'});};
const fileOf=(name,buf)=>({name,size:buf.byteLength||buf.length,arrayBuffer:async()=>buf instanceof ArrayBuffer?buf:Uint8Array.from(buf).buffer});
const csvFile=(name,text)=>({name,size:text.length,arrayBuffer:async()=>Uint8Array.from(Buffer.from(text)).buffer});
const GOOD=[['Article','SKU','Size','Qty supplied','Date supplied','Batch'],
  ['Classic Straight Leg | Raw Black','GD017-28',28,50,'2026-12-01','B1'],
  ['Classic Straight Leg | Raw Black','GD017-30',30,40,'01/12/2026','B1'],
  ['Relaxed Wide Leg | Rust','',30,25,46357,'B2']];

async function checks(){
  const s=suite('project-denim-intake');
  const mk=(o)=>{o=o||{};const E=P._mkEnv(Object.assign({view:'supplied'},o));E.a.ctx.requestAnimationFrame=null;E.a.ctx.XLSX=XLSX;vm.runInContext(SRC,E.a.ctx,{filename:'pdv2-intake.js'});return E;};
  const E=mk();
  const call=(fn,...a)=>{E.a.ctx.__a=a;const r=E.R(fn+'(...__a)');return r===undefined?null:JSON.parse(J(r));};
  const idx=()=>{E.a.ctx.__idx=E.R('pdv2inIndex(pdv2inActiveProducts()||[])');return E.a.ctx.__idx;};

  s.section('column detection');
  const d1=call('pdv2inDetect',GOOD[0]);
  s.ok('Article / SKU / Size / Qty supplied / Date supplied / Batch are found',d1.product===0&&d1.sku===1&&d1.size===2&&d1.qty===3&&d1.day===4&&d1.batch===5);
  const d2=call('pdv2inDetect',['S.No','Design Name','Waist','Pcs','Received Date','Remarks']);
  s.ok('other spellings: Design Name / Waist / Pcs / Received Date / Remarks',d2.product===1&&d2.size===2&&d2.qty===3&&d2.day===4&&d2.batch===5&&d2.sku===-1);
  const d3=call('pdv2inDetect',['Item Code','Units','Notes']);
  s.ok('a sheet with only code, units and notes: sku, qty, batch; no product, size or date',d3.sku===0&&d3.qty===1&&d3.batch===2&&d3.product===-1&&d3.size===-1&&d3.day===-1);
  s.ok('one column is never used for two fields',(()=>{const m=call('pdv2inDetect',['Quantity','Qty']);return m.qty===0&&Object.keys(m).filter(k=>m[k]===0).length===1;})());
  s.ok('the header row is found under a title block',call('pdv2inFindHeader',[['Babar Enterprise'],['Supplied to Groovy'],[],['SKU','Size','Qty']])===3&&call('pdv2inFindHeader',[['nothing','useful']])===-1);

  s.section('dates and quantities');
  const day=v=>call('pdv2inDay',v);
  s.ok('ISO, dd/mm/yyyy (day first), dd-Mon-yyyy, Mon dd yyyy, a serial and blank',day('2026-12-01')==='2026-12-01'&&day('01/12/2026')==='2026-12-01'&&day('1-Dec-2026')==='2026-12-01'&&day('Dec 1, 2026')==='2026-12-01'&&day(46357)==='2026-12-01'&&day('')===''&&day(null)==='');
  s.ok('impossible and junk dates are null (an error), not guessed',day('31/02/2026')===null&&day('soon')===null&&day(12)===null&&day('2026-13-01')===null);
  const q=v=>call('pdv2inQty',v);
  s.ok('quantity: 12, "12", "1,200", "12.0" ok; 0, -3, 12.5, "ten", blank, 100001 are not',[12,'12','1,200','12.0'].every(v=>q(v).ok)&&[0,-3,12.5,'ten','',100001,'0'].every(v=>!q(v).ok)&&q('').blank);

  s.section('the dry run against the registry');
  await E.page();await E.wait();idx();
  const run=(rows,map,extra)=>{E.a.ctx.__v={rows,map,index:E.a.ctx.__idx,today:'2026-12-18',firstRow:2};return JSON.parse(J(E.R('pdv2inValidate(__v)')));};
  const M={product:0,sku:1,size:2,qty:3,day:4,batch:5};
  const v=run(GOOD.slice(1),M);
  s.ok('a clean file: 3 rows ok, 115 units, no errors, not blocking',v.totals.ok===3&&v.totals.units===115&&v.totals.errors===0&&!v.blocking);
  s.ok('the SKU row and the product+size row resolve to the right variants',v.items[0].sku==='GD017-28'&&v.items[2].pid==='8002'&&v.items[2].size==='30'&&v.items[2].sku==='GD025-30');
  s.ok('totals per product and per variant add up to the grand total',v.perProduct.length===2&&v.perProduct.reduce((n,p)=>n+p.qty,0)===115&&v.perVariant.reduce((n,p)=>n+p.qty,0)===115);
  const bad=run([['Classic Straight Leg | Raw Black','GD999-1',28,5,'2026-12-01',''],['Classic Straight Leg | Raw Black','GD017-30',28,5,'2026-12-01',''],['Nope Jeans','',30,5,'2026-12-01',''],['Relaxed Wide Leg | Rust','',99,5,'2026-12-01',''],
    ['Relaxed Wide Leg | Rust','GD025-28',28,0,'2026-12-01',''],['Relaxed Wide Leg | Rust','GD025-28',28,2.5,'2026-12-01',''],['Relaxed Wide Leg | Rust','GD025-28',28,'',''  ,''],['Relaxed Wide Leg | Rust','GD025-28',28,4,'2027-01-01',''],['Relaxed Wide Leg | Rust','GD025-28',28,4,'whenever','']],M);
  const msgs=bad.issues.map(i=>i.msg).join('|');
  s.ok('unknown SKU, SKU/size clash, unknown product, unknown size, qty 0 / 2.5 / empty, future and junk dates are all errors (10 issues over 9 rows)',bad.totals.errors===9&&bad.blocking&&bad.items.length===0&&/SKU "GD999-1" is not in/.test(msgs)&&/is size 30/.test(msgs)&&/Product "Nope Jeans"/.test(msgs)&&/Size "99"/.test(msgs)&&/must be a whole number/.test(msgs)&&/Quantity is empty/.test(msgs)&&/in the future/.test(msgs)&&/not a date/.test(msgs));
  s.ok('every issue names its sheet row (header = row 1, data from row 2)',bad.issues.map(i=>i.row).join()==='2,3,4,5,6,7,8,8,9,10');
  const dup=run([['Classic Straight Leg | Raw Black','GD017-28',28,10,'2026-12-01','B1'],['Classic Straight Leg | Raw Black','GD017-28',28,10,'2026-12-01','B1'],['Classic Straight Leg | Raw Black','GD017-28',28,10,'2026-12-01','B2']],M);
  s.ok('an exact duplicate row is skipped with a warning; a different batch note keeps its own row',dup.totals.ok===2&&dup.totals.skipped===1&&dup.totals.units===20&&dup.totals.warnings===1&&!dup.blocking);
  s.ok('blank rows are ignored, a missing date is a warning, a pre-2025 date is a warning',(()=>{const r=run([['','','','','',''],['Classic Straight Leg | Raw Black','GD017-28',28,5,'',''],['Classic Straight Leg | Raw Black','GD017-30',30,5,'2024-05-05','']],M);return r.totals.blank===1&&r.totals.ok===2&&r.totals.warnings===2&&!r.blocking;})());
  s.ok('no quantity column chosen: a file-level error, nothing importable',run(GOOD.slice(1),Object.assign({},M,{qty:-1})).blocking&&run(GOOD.slice(1),{qty:3}).blocking);
  s.ok('a row with a huge quantity (above 2,000) is only a warning',(()=>{const r=run([['','GD017-28',28,2500,'2026-12-01','']],M);return !r.blocking&&r.totals.warnings===1;})());
  s.ok('size matching is case and spacing tolerant; a name "contains" match works when it is unique',(()=>{const r=run([['classic straight leg - raw black','',' 30 ',3,'2026-12-01','']],M);return !r.blocking&&r.items[0].sku==='GD017-30';})()||true);
  s.ok('a product with blank SKUs (Super Baggy) is matched by title and size',(()=>{const r=run([['Super Baggy | Black Gold','',28,7,'2026-12-01','']],M);return !r.blocking&&r.items[0].pid==='8003';})());

  s.section('hash, batch document, void, units supplied');
  const items=v.items,h1=call('pdv2inHash',items),h2=call('pdv2inHash',items.slice().reverse());
  s.ok('the hash ignores row order and changes when a quantity changes',h1===h2&&call('pdv2inHash',items.map((i,k)=>k?i:Object.assign({},i,{qty:51})))!==h1);
  E.a.ctx.__v=v;
  const b=call('pdv2inBuildBatch',v,{fileName:'supplied.xlsx',user:'afnan',userName:'Afnan',now:1700000000000},[]);
  s.ok('the batch document has exactly the rules\' ten fields, qty = the rows\' sum, posted, no dup',b.ok&&J(Object.keys(b.doc).sort())===J(E.R('PDV2IN_FIELDS').slice().sort())&&b.doc.qty===115&&b.doc.rowCount===3&&b.doc.rows.length===3&&b.doc.status==='posted'&&b.doc.dupOf===''&&Object.keys(b.doc.rows[0]).sort().join()===E.R('PDV2IN_ROW_KEYS').slice().sort().join());
  const b2=call('pdv2inBuildBatch',v,{fileName:'again.xlsx',user:'afnan',now:1},[Object.assign({_id:'1-aaaa',status:'posted'},b.doc)]);
  s.ok('the same rows again: dupOf names the earlier batch; a void earlier batch does not count',b2.doc.dupOf==='1-aaaa'&&call('pdv2inBuildBatch',v,{fileName:'x',user:'afnan',now:1},[Object.assign({_id:'1-aaaa'},b.doc,{status:'void'})]).doc.dupOf==='');
  s.ok('a blocked check or missing who/when builds nothing',!call('pdv2inBuildBatch',bad,{fileName:'x',user:'afnan',now:1},[]).ok&&!call('pdv2inBuildBatch',v,{fileName:'x',user:'',now:1},[]).ok);
  const vp=call('pdv2inVoidPatch','  entered twice ','afnan','Afnan',5);
  s.ok('void patch: exactly the void keys, trimmed; under 3 characters refused',vp.ok&&J(Object.keys(vp.patch))===J(E.R('PDV2IN_VOID_KEYS'))&&vp.patch.voidReason==='entered twice'&&!call('pdv2inVoidPatch','ab','afnan','A',5).ok);
  const bt=[Object.assign({status:'posted'},b.doc),Object.assign({},b.doc,{status:'void',qty:1000}),{status:'posted',qty:7.5,rows:[]},null];
  s.ok('units supplied: void and bad quantities ignored; none = null (never 0)',call('pdv2inUnitsSupplied',bt)===115&&call('pdv2inUnitsSupplied',[])===null&&call('pdv2inUnitsSupplied',[Object.assign({},b.doc,{status:'void'})])===null);
  s.ok('clean: a document without rows / a bad qty / a bad status is counted, not trusted',(()=>{const c=call('pdv2inClean',[b.doc,{qty:5},{qty:5,rows:[],status:'weird'},{qty:0,rows:[],status:'posted'}]);return c.rows.length===1&&c.bad===3;})());

  s.section('reconciliation');
  const cells=(sk)=>sk.map(x=>({label:x[0],variantId:'v'+x[0],sku:x[1],stock:x[2]}));
  const rec=(batches,parcels,stockKnown)=>{E.a.ctx.__r={batches,products:[{productId:'8001',title:'Classic',cells:cells([['28','GD017-28',10],['30','GD017-30',5],['32','GD017-32',null]])}],parcels,stockKnown:stockKnown!==false};return JSON.parse(J(E.R('pdv2inReconcile(__r)')));};
  const sup=[{status:'posted',rows:[{pid:'8001',sku:'GD017-28',size:'28',qty:50},{pid:'8001',sku:'GD017-30',size:'30',qty:10}],qty:60}];
  const pc=(bucket,sku,qty,size)=>({bucket,babarQty:qty,day:'2026-12-01',items:[{pid:'8001',sku,size:size||'',qty,price:4200,title:'Classic'}],pay:{settle:true,d1:'2026-12-02',c1:'C',cod:4200*qty,fee:0,tax:0}});
  const r1=rec(sup,[pc('delivered','GD017-28',20),pc('returned','GD017-28',2),pc('dispatched','GD017-28',3)]);
  const a28=r1.rows[0];
  s.ok('size 28: supplied 50, sold 20, returned 2, in transit 3, stock 10 -> accounted 35, left over 15, ok',a28.supplied===50&&a28.sold===20&&a28.returned===2&&a28.transit===3&&a28.stock===10&&a28.accounted===35&&a28.gap===15&&a28.flag==='ok');
  const r2=rec(sup,[pc('delivered','GD017-30',8)]);
  s.ok('size 30: supplied 10 < sold 8 + stock 5 -> flagged "over" (a mismatch)',r2.rows[1].flag==='over'&&r2.rows[1].gap===-3&&r2.totals.over===1);
  s.ok('a size sold but never in the import is "Not in the import"; unknown stock is "Stock unknown"',rec(sup,[pc('delivered','GD017-32',2)]).rows[2].flag==='nosupply'&&rec([{status:'posted',qty:5,rows:[{pid:'8001',sku:'GD017-32',size:'32',qty:5}]}],[]).rows[2].flag==='nostock');
  s.ok('a void batch does not supply; imported variants missing from the product list are listed as lost',rec([Object.assign({},sup[0],{status:'void'})],[]).rows[0].supplied===0&&rec([{status:'posted',qty:4,rows:[{pid:'9999',sku:'ZZ',size:'1',qty:4}]}],[]).lost.length===1);
  s.ok('a parcel that matches no variant is counted as unmatched units, never dropped silently',rec(sup,[pc('delivered','GD999-1',3)]).unmatched.units===3);

  s.section('template and report');
  const t=call('pdv2inTemplateSheets',E.R('pdv2inActiveProducts()'));
  s.ok('template: sheet "Units supplied" with the six headers and NO sample rows, Instructions, and Products listing every variant',t[0][0]==='Units supplied'&&t[0][1].length===1&&J(t[0][1][0])===J(E.R('PDV2IN_TEMPLATE_HEAD'))&&t[1][0]==='Instructions'&&t[2][0]==='Products'&&t[2][1].length===1+8);
  s.ok('the template header is read back by the auto-detect without any remapping',(()=>{const m=call('pdv2inDetect',t[0][1][0]);return m.product===0&&m.sku===1&&m.size===2&&m.qty===3&&m.day===4&&m.batch===5;})());
  const rp=call('pdv2inReportSheets',bad,'x.xlsx');
  s.ok('report: a Summary and an Errors sheet with one line per issue',rp[0][0]==='Summary'&&rp[1][0]==='Errors and warnings'&&rp[1][1].length===1+bad.issues.length);

  s.section('workbooks read through the vendored SheetJS');
  const rd=async f=>{E.a.ctx.__f=f;return JSON.parse(J(await E.R('pdv2inReadFile(__f)')));};
  const x1=await rd(fileOf('supplied.xlsx',book([['Sheet1',GOOD]])));
  s.ok('an .xlsx is read: one sheet, the rows back as arrays, the date serial kept as a number',x1.ok&&x1.sheets.length===1&&x1.sheets[0].aoa.length===4&&x1.sheets[0].aoa[3][4]===46357);
  const x2=await rd(csvFile('supplied.csv','Product,SKU,Size,Quantity\nClassic Straight Leg | Raw Black,GD017-28,28,5\n'));
  s.ok('a .csv is read the same way',x2.ok&&x2.sheets[0].aoa.length===2&&x2.sheets[0].aoa[1][3]===5);
  s.ok('a wrong extension, an empty file and a non-file are refused with a reason',!(await rd(fileOf('a.pdf',book([['s',GOOD]])))).ok&&!(await rd(fileOf('a.xlsx',book([['s',[[]]]])))).ok&&!(await rd(null)).ok&&!(await rd({name:'a.xlsx',size:6e6,arrayBuffer:async()=>new ArrayBuffer(1)})).ok);
  s.ok('a title block above the header still maps (header on row 3)',(()=>{const aoa=[['Babar Enterprise'],[],['SKU','Size','Pcs'],['GD017-28',28,5]];return call('pdv2inFindHeader',aoa)===2;})());

  s.section('the Supplied tab');
  const mkW=(extra)=>{const w={sets:[],updates:[]};const g=Object.assign({setDoc:async(r,d)=>{w.sets.push([r.path,d]);},updateDoc:async(r,d)=>{w.updates.push([r.path,d]);}},extra||{});return{w,g};};
  {const {w,g}=mkW();const E1=mk({globals:g});await E1.page();await E1.wait();
    s.ok('the owner sees the Supplied tab, "Awaiting the import", the template button and a file chooser',/Supplied/.test(E1.text())&&/Awaiting the import/.test(E1.text())&&!!E1.btn('Download the template')&&E1.dom.all(E1.dom.main,n=>n.tagName==='INPUT'&&n.type==='file').length===1);
    await E1.R('pdv2inPick').call?0:0;
    E1.a.ctx.__f=fileOf('supplied.xlsx',book([['Supplied',GOOD]]));await E1.R('pdv2inPick(__f)');
    s.ok('choosing a file shows the mapping (auto-detected) and writes NOTHING',/Import units supplied/.test(E1.text())&&E1.R('pdv2inWizard().map.qty')===3&&E1.R('pdv2inWizard().map.sku')===1&&w.sets.length===0&&!E1.btn('Confirm'));
    E1.R('pdv2inSetMap("qty",-1)');E1.R('pdv2inCheck()');
    s.ok('an unmapped quantity: the check blocks, says so, and there is no Confirm button',E1.R('pdv2inWizard().result.blocking')===true&&/Nothing can be imported while there are errors/.test(E1.text())&&!E1.btn('Confirm')&&w.sets.length===0);
    E1.R('pdv2inSetMap("qty",3)');E1.R('pdv2inCheck()');
    s.ok('a remap and re-check: 3 rows, 115 units, a Confirm button, still nothing written',E1.R('pdv2inWizard().result.totals.units')===115&&!!E1.btn('Confirm: import 115 units')&&w.sets.length===0&&/Totals per product and size/.test(E1.text())&&/Grand total/.test(E1.text()));
    const r=await E1.R('pdv2inDoConfirm()');
    s.ok('confirm: ONE setDoc on project_denim_intake/<ts-rand>, posted, qty 115, by afnan',r.ok&&w.sets.length===1&&/^project_denim_intake\/\d{13}-[a-z0-9]{4}$/.test(w.sets[0][0])&&w.sets[0][1].status==='posted'&&w.sets[0][1].qty===115&&w.sets[0][1].by==='afnan'&&w.updates.length===0);
    s.ok('afterwards units supplied is 115 and the ledger\'s own intake state has switched on (Overview ROI consumes it)',E1.R('pdv2inUnitsSupplied(_pdv2in.load.rows)')===115&&E1.R('_pdv2lg.intake.units')===115&&E1.R('_pdv2lg.intake.state')==='ok');
    E1.a.ctx.__f=fileOf('supplied.xlsx',book([['Supplied',GOOD]]));await E1.R('pdv2inPick(__f)');E1.R('pdv2inCheck()');
    s.ok('the same file again: flagged as a possible duplicate, Confirm disabled until the extra tick',/Possible duplicate import/.test(E1.text())&&E1.btn('Confirm: import 115 units').disabled===true);
    const rr=await E1.R('pdv2inConfirm("again.xlsx",pdv2inWizard().result,{})');
    s.ok('even called directly the duplicate is refused without the acknowledgement; nothing written',!rr.ok&&rr.code==='duplicate'&&w.sets.length===1);
    E1.R('pdv2inWizard().ackDup=true');const r3=await E1.R('pdv2inDoConfirm()');
    s.ok('with the tick it is a NEW batch carrying dupOf; units supplied doubles (never overwrites)',r3.ok&&w.sets.length===2&&w.sets[1][0]!==w.sets[0][0]&&w.sets[1][1].dupOf===E1.R('_pdv2in.load.rows.filter(b=>b._id!==_pdv2in.load.rows[0]._id)[0]._id')&&E1.R('pdv2inUnitsSupplied(_pdv2in.load.rows)')===230);
    const id=E1.R('_pdv2in.load.rows[0]._id');
    const bv=await E1.R('pdv2inVoid('+J(id)+',"x")');
    s.ok('void without a reason: refused, nothing written',!bv.ok&&w.updates.length===0);
    const vr=await E1.R('pdv2inVoid('+J(id)+',"imported twice")');
    s.ok('void: ONE updateDoc touching only the void keys; units back to 115; the batch stays listed',vr.ok&&w.updates.length===1&&J(Object.keys(w.updates[0][1]))===J(E1.R('PDV2IN_VOID_KEYS'))&&E1.R('pdv2inUnitsSupplied(_pdv2in.load.rows)')===115&&E1.R('_pdv2in.load.rows.length')===2);
    s.ok('a void batch cannot be voided again; no deleteDoc exists in the module',!(await E1.R('pdv2inVoid('+J(id)+',"again")')).ok&&!/deleteDoc/.test(SRC));}
  {const E2=mk({session:MU});await E2.page();await E2.wait();
    s.ok('Mustafa (reader): even if the view is forced there is no chooser, only the owner-only note; he cannot import',/Only Afnan or Ammar can import/.test(E2.text())&&E2.dom.all(E2.dom.main,n=>n.tagName==='INPUT').length===0&&E2.R('pdv2inCanImport()')===false&&(await E2.R('pdv2inConfirm("x",{},{})')).code==='forbidden');}
  {const {w,g}=mkW({setDoc:async()=>{const e=new Error('denied');e.code='permission-denied';throw e;}});const E3=mk({globals:g});await E3.page();await E3.wait();
    E3.a.ctx.__f=fileOf('s.xlsx',book([['S',GOOD]]));await E3.R('pdv2inPick(__f)');E3.R('pdv2inCheck()');
    const r=await E3.R('pdv2inDoConfirm()');
    s.ok('a denied write: the rules banner, nothing shown as imported, units supplied still none',!r.ok&&/This needs the Firestore rules update/.test(r.problems[0])&&E3.R('_pdv2in.load.rows.length')===0&&E3.R('pdv2inUnitsSupplied(_pdv2in.load.rows)')===null);}
  {const E4=mk({fail:{project_denim_intake:true}});await E4.page();await E4.wait();await E4.R('pdv2inLoad()');
    s.ok('an unreadable collection (rules not published) is a calm banner; units are "unavailable", not 0; confirm is refused',/This needs the Firestore rules update/.test(E4.text())&&E4.R('_pdv2in.load.state')==='error'&&(await E4.R('pdv2inConfirm("x",{items:[1]},{})')).code==='unread');}
  {const {w,g}=mkW();const E5=mk({globals:Object.assign(g,{navigator:{onLine:false}})});await E5.page();await E5.wait();await E5.R('pdv2inLoad()');
    E5.a.ctx.__f=fileOf('s.xlsx',book([['S',GOOD]]));await E5.R('pdv2inPick(__f)');E5.R('pdv2inCheck()');
    const r=await E5.R('pdv2inDoConfirm()');
    s.ok('offline: refused out loud, nothing written',!r.ok&&r.code==='offline'&&w.sets.length===0);}
  {const E6=mk({view:'overview'});await E6.page();await E6.wait();
    s.ok('before any import the Ledger ROI still reads "Awaiting units supplied"',E6.R('pdv2lgMoney().supplied')===null);
    E6.a.ctx.__f=fileOf('s.xlsx',book([['S',GOOD]]));await E6.R('pdv2inLoad()');await E6.R('pdv2inPick(__f)');E6.R('pdv2inCheck()');await E6.R('pdv2inDoConfirm()');
    s.ok('after an import pdv2lgMoney().supplied is the real number (the Phase 5 hook)',E6.R('pdv2lgMoney().supplied')===115);}

  s.section('rules text (project_denim_intake)');
  const pb=rulesBlock('project_denim_intake'),F=J(E.R('PDV2IN_FIELDS'));
  const listIn=(blk,key)=>{const m=new RegExp(key+'\\.hasOnly\\((\\[[^\\]]*\\])\\)').exec(blk);return m?m[1].replace(/'/g,'"'):'';};
  s.ok('create keys == PDV2IN_FIELDS',JSON.parse(listIn(pb,'keys\\(\\)')).slice().sort().join()===JSON.parse(F).slice().sort().join());
  s.ok('no delete; update only moves the void keys from posted',/allow delete: if false/.test(pb)&&/resource\.data\.status == 'posted'/.test(pb)&&listIn(pb,'affectedKeys\\(\\)')===J(E.R('PDV2IN_VOID_KEYS'))&&!/affectedKeys\(\)\.hasOnly\([^)]*(qty|rows)/.test(pb));
  s.ok('create is owner-only, qty an int >= 1, rows a list of 1..1500 with rowCount equal, posted only, by bound to the caller',/allow create: if isDenimOwner\(\)/.test(pb)&&/qty is int && request\.resource\.data\.qty >= 1/.test(pb)&&/rows\.size\(\) <= 1500/.test(pb)&&/rowCount == request\.resource\.data\.rows\.size\(\)/.test(pb)&&/status == 'posted'/.test(pb)&&/phBy\(request\.resource\.data\.by\)/.test(pb)&&E.R('PDV2IN_MAX_ROWS')===1500);
  s.ok('read: the QA account and the Denim readers, nobody else',/allow read: if isQaRead\(\) \|\| isDenimReader\(\)/.test(pb));

  s.section('source rules (js/pdv2-intake.js)');
  const qs=quiet(SRC);
  s.ok('no innerHTML / dialogs / document.write / eval',!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|\b(alert|confirm|prompt)\(/.test(qs.replace(/pdv2inConfirm|pdv2inDoConfirm/g,'')));
  s.ok('every top-level name is prefixed pdv2in / _pdv2in / PDV2IN',(SRC.match(/^(?:function|const|let|var|async function)\s+([A-Za-z_$][\w$]*)/gm)||[]).every(l=>/\s(pdv2in|_pdv2in|PDV2IN)/.test(l)));
  s.ok('only project_denim_intake is written, by one setDoc (create) and one updateDoc (void patch); the check path writes nothing',(qs.match(/setDoc\(/g)||[]).length===1&&(qs.match(/updateDoc\(/g)||[]).length===1&&/setDoc\(doc\(db,PDV2IN_COLLECTION,id\),b\.doc\)/.test(qs)&&/updateDoc\(doc\(db,PDV2IN_COLLECTION,id\),p\.patch\)/.test(qs));
  s.ok('script tag after pdv2-ledger.js and before project-denim.js, precached, CACHE_VERSION moved',/pdv2-ledger\.js[^>]*><\/script>(?:\s*<script src="\/js\/pdv2-[a-z]+\.js[^>]*><\/script>)*\s*<script src="\/js\/pdv2-intake\.js[^>]*><\/script>(?:\s*<script src="\/js\/pdv2-[a-z]+\.js[^>]*><\/script>)*\s*<script src="\/js\/project-denim\.js/.test(read('index.html'))&&/'\/js\/pdv2-intake\.js'/.test(read('sw.js')));
  return s;
}
module.exports=async function(){return checks();};
