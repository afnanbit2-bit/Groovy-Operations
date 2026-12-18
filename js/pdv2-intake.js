/* pdv2-intake (Dec 2026, Project Denim v2 phase 10): the UNITS SUPPLIED Excel import and the supplied vs sold vs in-stock reconciliation.
   Classic script in the one shared scope: EVERY global here starts with pdv2in / _pdv2in / PDV2IN. Built with createElement and textContent only. CSS: the `pdv2-intake` block of css/main.css (tokens only).
   Collection project_denim_intake/{ts-rand} (append-only, rules in firestore.rules, mirrored by PDV2IN_FIELDS): ONE document per IMPORT BATCH (not per row), so a batch is written atomically:
     qty (the batch total, whole units: the Phase 5 reader pdv2lgSupplied sums this field of every non-void document, so the Overview "Awaiting units supplied" turns into numbers by itself),
     rowCount, fileName, hash (content fingerprint of the rows), dupOf (id of an earlier batch with the same hash, else ''), rows [{pid, sku, size, qty, day, batch}], by, byName, at, status 'posted' | 'void'.
     A void adds voidedAt / voidedBy / voidedByName / voidReason to the SAME document (status posted -> void, once). Nothing is edited or deleted; re-importing a file makes a NEW batch.
   Units supplied = the sum of the non-void batches (pdv2inUnitsSupplied). Investment = units x 1,500 (PDV2LG_CAPITAL, owner decision).
   The import NEVER writes during the check: file -> parse (vendored SheetJS) -> column mapping -> dry-run report (errors block the confirm; warnings do not) -> explicit confirm -> one setDoc.
   The columns of Afnan's real file are not known yet, so the importer is tolerant: it finds the header row, auto-detects the columns from many spellings and the user can remap them. */
const PDV2IN_COLLECTION='project_denim_intake';
const PDV2IN_FIELDS=['qty','rowCount','fileName','hash','dupOf','rows','by','byName','at','status'];
const PDV2IN_ROW_KEYS=['pid','sku','size','qty','day','batch'];
const PDV2IN_VOID_KEYS=['status','voidedAt','voidedBy','voidedByName','voidReason'];
const PDV2IN_MAX_ROWS=1500;      // rows per batch (one document: well under the 1 MB limit)
const PDV2IN_MAX_QTY=100000;     // per row
const PDV2IN_BIG_QTY=2000;       // a single row above this is a warning ("check the quantity")
const PDV2IN_MAX_FILE=5*1024*1024;
const PDV2IN_FIELD_DEFS=[ // key, label, required, header spellings (normalised: lower case, letters and digits only)
  ['product','Product',false,['product','productname','producttitle','title','article','articlename','item','itemname','design','style','description','name']],
  ['sku','SKU',false,['sku','skucode','code','itemcode','articlecode','productcode','gdcode','variantsku','barcode']],
  ['size','Size',false,['size','sizes','waist','waistsize','variant','option','sz']],
  ['qty','Quantity',true,['qty','quantity','units','unit','pieces','pcs','pc','suppliedqty','qtysupplied','unitssupplied','suppliedunits','received','qtyreceived','count','total','nos']],
  ['day','Date supplied',false,['date','datesupplied','supplydate','supplieddate','deliverydate','receiveddate','dateofsupply','dated','day']],
  ['batch','Batch / notes',false,['batch','batchno','batchnumber','lot','lotno','notes','note','remarks','remark','comment','comments','ref','reference','challan','challanno','dcno']]
];
const PDV2IN_TEMPLATE_HEAD=['Product','SKU','Size','Quantity','Date supplied','Batch / notes'];
const PDV2IN_RULES_MSG='This needs the Firestore rules update (owner publishes from the Console).';
const _pdv2inNorm=s=>String(s==null?'':s).trim().toLowerCase().replace(/[^a-z0-9]+/g,'');
const _pdv2inUp=s=>String(s==null?'':s).trim().toUpperCase();
const _pdv2inTxt=s=>String(s==null?'':s).replace(/\s+/g,' ').trim();
/* ── parse and column mapping (pure) ───────────────────────────────────────── */
// The header row of a sheet: the first of the top 15 rows with the most recognised headers (at least one, and a quantity column if any row has one).
function pdv2inFindHeader(aoa){
  let best=-1,bestScore=0;
  for(let i=0;i<Math.min(15,(aoa||[]).length);i++){
    const m=pdv2inDetect(aoa[i]),score=Object.keys(m).filter(k=>m[k]>-1).length+(m.qty>-1?1:0);
    if(score>bestScore){best=i;bestScore=score;}
  }
  return best;
}
// headers (an array of cells) -> {product,sku,size,qty,day,batch: column index or -1}. An exact spelling wins over a partial one; one column is never used twice.
function pdv2inDetect(headers){
  const hs=(headers||[]).map(_pdv2inNorm),used={},out={};
  PDV2IN_FIELD_DEFS.forEach(d=>{out[d[0]]=-1;});
  [0,1].forEach(pass=>{
    PDV2IN_FIELD_DEFS.forEach(d=>{
      if(out[d[0]]>-1)return;
      for(let i=0;i<hs.length;i++){
        if(used[i]||!hs[i])continue;
        const hit=pass===0?d[3].indexOf(hs[i])>-1:d[3].some(s=>s.length>3&&hs[i].indexOf(s)>-1);
        if(hit){out[d[0]]=i;used[i]=true;break;}
      }
    });
  });
  return out;
}
// A cell -> 'YYYY-MM-DD' or null. Accepts an Excel serial number, ISO, dd/mm/yyyy (day first: Pakistan), dd-Mon-yyyy, Mon dd, yyyy. A blank cell returns ''.
function pdv2inDay(v){
  if(v===null||v===undefined||(typeof v==='string'&&!v.trim()))return'';
  const iso=(y,m,d)=>{const s=String(y).padStart(4,'0')+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');return pdv2lgDayOk(s)?s:null;};
  if(v instanceof Date)return isNaN(v.getTime())?null:v.toISOString().slice(0,10);
  if(typeof v==='number'){
    if(!isFinite(v)||v<20000||v>80000)return null; // 1954..2119 as an Excel serial
    return new Date(Math.round((v-25569)*86400000)).toISOString().slice(0,10);
  }
  const s=String(v).trim(),MON={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,sept:9,oct:10,nov:11,dec:12};
  let m=/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(s);if(m)return iso(m[1],+m[2],+m[3]);
  m=/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);if(m)return iso(m[3].length===2?2000+(+m[3]):+m[3],+m[2],+m[1]);
  const mon=t=>MON[t.slice(0,4).toLowerCase()]||MON[t.slice(0,3).toLowerCase()]||0;
  m=/^(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{2}|\d{4})$/.exec(s);if(m&&mon(m[2]))return iso(m[3].length===2?2000+(+m[3]):+m[3],mon(m[2]),+m[1]);
  m=/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);if(m&&mon(m[1]))return iso(+m[3],mon(m[1]),+m[2]);
  return null;
}
// A quantity cell -> {ok,n,blank}. Whole numbers only: "12", "1,200", 12, "12.0" are fine; 12.5, 0, -3, "ten" are not.
function pdv2inQty(v){
  if(v===null||v===undefined||(typeof v==='string'&&!v.trim()))return{ok:false,blank:true,n:null};
  const n=typeof v==='number'?v:(/^-?\d[\d,]*(\.\d+)?$/.test(String(v).trim())?Number(String(v).trim().replace(/,/g,'')):NaN);
  return{ok:Number.isInteger(n)&&n>0&&n<=PDV2IN_MAX_QTY,blank:false,n:isFinite(n)?n:null};
}
/* ── the registry index (pure) ─────────────────────────────────────────────── */
// products = [{productId,title,variants:[{variantId,sku,size,color,option3}]}] (the active registry products found in the catalog) -> lookups.
function pdv2inIndex(products){
  const idx={bySku:{},byTitle:{},list:[],variants:0};
  (products||[]).forEach(p=>{
    const title=_pdv2inTxt(p.title),tk=_pdv2inNorm(title),node={pid:String(p.productId),title,sizes:{}};
    idx.list.push(node);idx.byTitle[tk]=idx.byTitle[tk]||[];idx.byTitle[tk].push(node);
    (p.variants||[]).forEach(v=>{
      const sz=_pdv2inUp(v.size||v.option3||v.color||''),ent={pid:node.pid,title,sku:_pdv2inTxt(v.sku),size:_pdv2inTxt(v.size||v.option3||v.color||''),variantId:String(v.variantId||'')};
      idx.variants++;
      if(ent.sku)idx.bySku[_pdv2inUp(ent.sku)]=ent;
      if(sz){node.sizes[sz]=node.sizes[sz]||[];node.sizes[sz].push(ent);}
    });
  });
  return idx;
}
// One row's product/sku/size cells -> {ent} | {why}. SKU wins; else product title (exact, then "starts with" / "contains" when exactly one product fits) + size.
function pdv2inResolve(idx,c){
  const sku=_pdv2inUp(c.sku),size=_pdv2inUp(c.size),title=_pdv2inNorm(c.product);
  if(sku){
    const e=idx.bySku[sku];
    if(!e)return{why:'SKU "'+_pdv2inTxt(c.sku)+'" is not in the Project Denim registry.'};
    if(size&&_pdv2inUp(e.size)!==size)return{why:'SKU '+e.sku+' is size '+e.size+', but the row says size '+_pdv2inTxt(c.size)+'.'};
    if(title&&_pdv2inNorm(e.title)!==title&&_pdv2inNorm(e.title).indexOf(title)<0&&title.indexOf(_pdv2inNorm(e.title))<0)return{why:'SKU '+e.sku+' belongs to "'+e.title+'", but the row says "'+_pdv2inTxt(c.product)+'".'};
    return{ent:e};
  }
  if(!title)return{why:'The row has neither a SKU nor a product name.'};
  let nodes=idx.byTitle[title]||[];
  if(!nodes.length)nodes=idx.list.filter(n=>{const t=_pdv2inNorm(n.title);return t.indexOf(title)>-1||title.indexOf(t)>-1;});
  if(!nodes.length)return{why:'Product "'+_pdv2inTxt(c.product)+'" is not in the Project Denim registry.'};
  if(nodes.length>1)return{why:'"'+_pdv2inTxt(c.product)+'" matches '+nodes.length+' products; add the SKU column to say which.'};
  const n=nodes[0];
  if(!size)return{why:'Product "'+n.title+'" has sizes; the row has no size (or SKU).'};
  const es=n.sizes[size]||[];
  if(!es.length)return{why:'Size "'+_pdv2inTxt(c.size)+'" is not a variant of "'+n.title+'" (sizes: '+Object.keys(n.sizes).join(', ')+').'};
  if(es.length>1)return{why:'"'+n.title+'" size '+_pdv2inTxt(c.size)+' has more than one variant; add the SKU column.'};
  return{ent:es[0]};
}
/* ── the dry run (pure: never writes) ──────────────────────────────────────── */
// o = {rows: array of arrays (data rows), map: {product,sku,size,qty,day,batch -> column index|-1}, index: pdv2inIndex(), today: 'YYYY-MM-DD', firstRow: sheet row number of rows[0]}
// -> {lines, issues, items, perVariant, perProduct, totals:{rows,ok,errors,warnings,skipped,blank,units}}
function pdv2inValidate(o){
  const map=(o&&o.map)||{},rows=(o&&o.rows)||[],idx=(o&&o.index)||pdv2inIndex([]),today=o&&o.today,first=Number(o&&o.firstRow)||2;
  const cell=(r,k)=>map[k]>-1&&map[k]!==undefined&&map[k]!==null?r[map[k]]:'';
  const lines=[],issues=[],items=[],seen={},per={},prod={};
  const T={rows:0,ok:0,errors:0,warnings:0,skipped:0,blank:0,units:0};
  const add=(sev,n,field,msg,L)=>{issues.push({row:n,sev,field,msg});if(L){L.issues.push({sev,field,msg});}};
  if(!(map.qty>-1))issues.push({row:0,sev:'error',field:'Quantity',msg:'No Quantity column is chosen. Pick it in the column mapping.'});
  if(!(map.sku>-1)&&!(map.product>-1))issues.push({row:0,sev:'error',field:'Product',msg:'Choose a SKU column or a Product column (with Size) so each row can be matched to a Project Denim product.'});
  rows.forEach((r,i)=>{
    const n=first+i,vals=PDV2IN_FIELD_DEFS.map(d=>cell(r,d[0]));
    if(vals.every(v=>v===''||v===null||v===undefined||(typeof v==='string'&&!v.trim()))){T.blank++;return;}
    T.rows++;
    const c={product:cell(r,'product'),sku:cell(r,'sku'),size:cell(r,'size')};
    const L={n,issues:[],sev:'ok',item:null,product:_pdv2inTxt(c.product),sku:_pdv2inTxt(c.sku),size:_pdv2inTxt(c.size),qty:cell(r,'qty'),day:cell(r,'day'),batch:_pdv2inTxt(cell(r,'batch'))};
    lines.push(L);
    if(issues.some(x=>x.row===0&&x.sev==='error')){L.sev='error';return;}
    const q=pdv2inQty(L.qty);
    if(!q.ok){add('error',n,'Quantity',q.blank?'Quantity is empty.':(q.n!==null&&q.n>PDV2IN_MAX_QTY?'Quantity '+q.n+' is above the limit of '+PDV2IN_MAX_QTY+'.':'Quantity "'+_pdv2inTxt(L.qty)+'" must be a whole number above 0.'),L);}
    else if(q.n>PDV2IN_BIG_QTY)add('warn',n,'Quantity','Quantity '+q.n+' is unusually large for one row: check it.',L);
    const res=pdv2inResolve(idx,c);
    if(!res.ent)add('error',n,map.sku>-1&&c.sku?'SKU':'Product',res.why,L);
    const d=pdv2inDay(L.day);
    if(d===null)add('error',n,'Date supplied','Date "'+_pdv2inTxt(L.day)+'" is not a date I can read (use e.g. 2026-12-18 or 18/12/2026).',L);
    else if(d===''){add('warn',n,'Date supplied','No date: stored without one.',L);}
    else if(pdv2lgDayOk(today)&&d>today)add('error',n,'Date supplied','Date '+d+' is in the future.',L);
    else if(d<'2025-01-01')add('warn',n,'Date supplied','Date '+d+' is before 2025: check it.',L);
    if(L.issues.some(x=>x.sev==='error')){L.sev='error';T.errors++;return;}
    const it={pid:res.ent.pid,sku:res.ent.sku,size:res.ent.size,qty:q.n,day:d||'',batch:L.batch.slice(0,60),title:res.ent.title,variantId:res.ent.variantId};
    const dk=[it.pid,_pdv2inUp(it.sku||it.size),it.qty,it.day,_pdv2inUp(it.batch)].join('|');
    if(seen[dk]){add('warn',n,'Row','Same product, size, quantity, date and batch as row '+seen[dk]+': skipped as a duplicate (put a different batch / note on it to keep both).',L);L.sev='warn';L.skipped=true;T.skipped++;T.warnings++;return;}
    seen[dk]=n;
    L.item=it;items.push(it);T.units+=it.qty;
    if(L.issues.length){L.sev='warn';T.warnings++;}
    T.ok++;
    const k=pdv2inKey(it.pid,it.sku,it.size);
    per[k]=per[k]||{key:k,pid:it.pid,title:it.title,sku:it.sku,size:it.size,qty:0,rows:0};per[k].qty+=it.qty;per[k].rows++;
    prod[it.pid]=prod[it.pid]||{pid:it.pid,title:it.title,qty:0,rows:0};prod[it.pid].qty+=it.qty;prod[it.pid].rows++;
  });
  if(!T.rows&&!issues.length)issues.push({row:0,sev:'error',field:'File',msg:'No data rows were found under the header row.'});
  if(T.rows>PDV2IN_MAX_ROWS)issues.push({row:0,sev:'error',field:'File',msg:'More than '+PDV2IN_MAX_ROWS+' rows in one import: split the file.'});
  issues.forEach(x=>{if(x.row===0&&x.sev==='error'&&!T.errors)T.errors=1;});
  const blocking=issues.some(x=>x.sev==='error');
  return{lines,issues,items,perVariant:Object.keys(per).map(k=>per[k]).sort((a,b)=>a.title<b.title?-1:a.title>b.title?1:(pdSizeCompare(a.size,b.size)||0)),perProduct:Object.keys(prod).map(k=>prod[k]).sort((a,b)=>a.title<b.title?-1:1),totals:T,blocking};
}
function pdv2inKey(pid,sku,size){return String(pid)+'|'+(sku?'S:'+_pdv2inUp(sku):'Z:'+_pdv2inUp(size));}
// A content fingerprint of the rows that will be written (order and file name do not matter). Not a security hash: it only recognises "the same file again".
function pdv2inHash(items){
  const s=(items||[]).map(i=>[i.pid,_pdv2inUp(i.sku),_pdv2inUp(i.size),i.qty,i.day,_pdv2inUp(i.batch)].join('~')).sort().join('\n');
  let h1=0xdeadbeef^s.length,h2=0x41c6ce57^s.length;
  for(let i=0;i<s.length;i++){const ch=s.charCodeAt(i);h1=Math.imul(h1^ch,2654435761);h2=Math.imul(h2^ch,1597334677);}
  h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
  h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
  return((h2>>>0).toString(16).padStart(8,'0')+(h1>>>0).toString(16).padStart(8,'0'))+'-'+(items||[]).length;
}
/* ── the batch document, void, units supplied (pure) ───────────────────────── */
// -> {ok, doc, problems}. `v` is a pdv2inValidate result with no blocking error; `prior` the loaded batches (for the duplicate flag).
function pdv2inBuildBatch(v,meta,prior){
  const problems=[],m=meta||{};
  if(!v||v.blocking||!(v.items&&v.items.length))problems.push('The check found errors or no usable rows: nothing can be imported.');
  if(v&&v.items&&v.items.length>PDV2IN_MAX_ROWS)problems.push('More than '+PDV2IN_MAX_ROWS+' rows in one import.');
  if(!m.user||!(Number(m.now)>0))problems.push('Who and when are missing.');
  if(problems.length)return{ok:false,problems};
  const hash=pdv2inHash(v.items),dup=(prior||[]).filter(b=>b&&b.hash===hash&&b.status!=='void')[0];
  const rows=v.items.map(i=>({pid:String(i.pid),sku:String(i.sku||'').slice(0,40),size:String(i.size||'').slice(0,20),qty:i.qty,day:i.day||'',batch:String(i.batch||'').slice(0,60)}));
  return{ok:true,problems,doc:{qty:rows.reduce((n,r)=>n+r.qty,0),rowCount:rows.length,fileName:_pdv2inTxt(m.fileName).slice(0,120),hash,dupOf:dup?String(dup._id||''):'',rows,by:String(m.user),byName:String(m.userName||m.user).slice(0,60),at:Number(m.now),status:'posted'},dup:dup||null};
}
function pdv2inVoidPatch(reason,user,name,now){
  const r=_pdv2inTxt(reason);
  if(r.length<3)return{ok:false,problem:'A reason of at least 3 characters is needed.'};
  if(r.length>500)return{ok:false,problem:'The reason is too long (500 characters at most).'};
  return{ok:true,patch:{status:'void',voidedAt:Number(now),voidedBy:String(user),voidedByName:String(name||user).slice(0,60),voidReason:r}};
}
// Loaded documents -> usable batches (a document with no rows array or a bad qty is counted, not trusted).
function pdv2inClean(docs){
  const rows=[];let bad=0;
  (docs||[]).forEach(d=>{
    if(d&&Array.isArray(d.rows)&&Number.isInteger(d.qty)&&d.qty>0&&(d.status==='posted'||d.status==='void'))rows.push(d);else bad++;
  });
  rows.sort((a,b)=>(Number(b.at)||0)-(Number(a.at)||0));
  return{rows,bad};
}
// The hook Phase 5 reads: units supplied from batches (void ones and bad quantities ignored). No usable batch = null: never a guess, never 0.
function pdv2inUnitsSupplied(batches){return pdv2lgSupplied(batches);}
// key (pdv2inKey) -> units, over the non-void batches.
function pdv2inSuppliedByVariant(batches){
  const out={};
  (batches||[]).forEach(b=>{if(!b||b.status==='void'||!Array.isArray(b.rows))return;b.rows.forEach(r=>{const q=r&&r.qty;if(Number.isInteger(q)&&q>0){const k=pdv2inKey(r.pid,r.sku,r.size);out[k]=(out[k]||0)+q;}});});
  return out;
}
/* ── reconciliation: supplied vs sold vs in stock (pure) ───────────────────── */
// o = {batches, products:[{productId,title,cells:[{label,variantId,sku,stock}]}] (pdCells), parcels (the Parcels tab's list), stockKnown}
// accounted = sold + in stock + returned (coming back) + in transit. gap = supplied - accounted: negative = MORE accounted for than supplied = a MISMATCH (flagged);
// positive = units not accounted for (information: they may be in production QC, samples or lost).
function pdv2inReconcile(o){
  const sup=pdv2inSuppliedByVariant(o&&o.batches),rows=[],byKey={},bySku={},bySize={};
  ((o&&o.products)||[]).forEach(p=>{(p.cells||[]).forEach(c=>{
    const sku=String(c.sku||''),size=String(c.label==null?'':c.label).split(' - ')[0];
    const r={key:pdv2inKey(p.productId,sku,size),pid:String(p.productId),title:String(p.title||''),label:String(c.label),sku,supplied:0,sold:0,returned:0,transit:0,stock:typeof c.stock==='number'?c.stock:null};
    rows.push(r);byKey[r.key]=r;if(sku)bySku[_pdv2inUp(sku)]=r;const zk=r.pid+'|'+_pdv2inUp(size);if(!bySize[zk])bySize[zk]=r;
  });});
  const lost=[];
  Object.keys(sup).forEach(k=>{if(byKey[k])byKey[k].supplied+=sup[k];else lost.push({key:k,qty:sup[k]});});
  const unmatched={units:0};
  ((o&&o.parcels)||[]).forEach(p=>{
    if(!p)return;
    const sold=typeof pdStmtSold==='function'?pdStmtSold(p).sold:false,b=p.bucket;
    const field=sold?'sold':b==='returned'?'returned':(b==='dispatched'||b==='out')?'transit':'';
    if(!field)return;
    (p.items||[]).forEach(i=>{
      const q=Number(i.qty);if(!(q>0))return;
      const r=(i.sku&&bySku[_pdv2inUp(i.sku)])||bySize[String(i.pid||'')+'|'+_pdv2inUp(i.size)];
      if(r)r[field]+=q;else unmatched.units+=q;
    });
  });
  const stockKnown=!!(o&&o.stockKnown);
  rows.forEach(r=>{
    r.accounted=r.sold+r.returned+r.transit+(r.stock!==null&&r.stock>0?r.stock:0);
    r.gap=r.supplied-r.accounted;
    r.flag=r.supplied===0&&r.accounted===0?'none':r.supplied===0?'nosupply':(r.stock===null&&stockKnown)?'nostock':r.gap<0?'over':'ok';
  });
  const t={supplied:0,sold:0,stock:0,returned:0,transit:0,over:0,rows:rows.length};
  rows.forEach(r=>{t.supplied+=r.supplied;t.sold+=r.sold;t.returned+=r.returned;t.transit+=r.transit;t.stock+=r.stock!==null&&r.stock>0?r.stock:0;if(r.flag==='over')t.over++;});
  return{rows,totals:t,lost,unmatched};
}
/* ── template and report (data only; the download is below) ────────────────── */
function pdv2inTemplateSheets(products){
  const plist=[['Product','SKU','Size','Variant ID']];
  (products||[]).forEach(p=>(p.variants||[]).forEach(v=>plist.push([p.title,v.sku||'',v.size||v.option3||v.color||'',v.variantId||''])));
  return[
    ['Units supplied',[PDV2IN_TEMPLATE_HEAD.slice()]],
    ['Instructions',[
      ['Units supplied: how to fill the sheet "Units supplied"'],
      ['One row per product and size (or per delivery of it). Delete nothing from the header row; extra columns are ignored.'],
      ['Product: the Project Denim product title (needed when there is no SKU).'],
      ['SKU: the variant SKU. Best way to be matched exactly; see the sheet "Products" for every SKU.'],
      ['Size: needed when there is no SKU, and checked against the SKU when both are given.'],
      ['Quantity: a whole number above 0 (required).'],
      ['Date supplied: 2026-12-18 or 18/12/2026 (day first) or an Excel date. Optional; cannot be in the future.'],
      ['Batch / notes: optional free text (up to 60 characters). Two otherwise identical rows are treated as a duplicate unless this differs.'],
      ['Nothing is saved until you check the file in the app and press Confirm. Importing the same rows again makes a new batch that is flagged as a possible duplicate.']
    ]],
    ['Products',plist]
  ];
}
function pdv2inReportSheets(v,fileName){
  const T=v.totals,sum=[['Units supplied import check'],['File',fileName||''],['Rows with data',T.rows],['Rows importable',T.ok],['Rows with errors',T.errors],['Rows with warnings',T.warnings],['Duplicate rows skipped',T.skipped],['Units to import',T.units],[]];
  sum.push(['Product','Size','SKU','Units','Rows']);
  v.perVariant.forEach(p=>sum.push([p.title,p.size,p.sku,p.qty,p.rows]));
  sum.push(['Grand total','','',T.units,T.ok]);
  const iss=[['Sheet row','Severity','Column','Message']];
  v.issues.forEach(x=>iss.push([x.row||'',x.sev==='error'?'Error':'Warning',x.field,x.msg]));
  return[['Summary',sum],['Errors and warnings',iss]];
}
/* ── state, load, write ────────────────────────────────────────────────────── */
let _pdv2in={load:{state:'idle',rows:[],bad:0,err:'',denied:false},busy:false,msg:null,wiz:null,gen:0};
function pdv2inCanImport(){return typeof pdv2lgIsOwner==='function'&&pdv2lgIsOwner();} // TODO Phase 6: switch to pdv2rl* once js/pdv2-roles.js lands
function pdv2inErrText(e){return e&&e.code==='permission-denied'?PDV2IN_RULES_MSG:pdErrText(PDV2IN_COLLECTION,e);}
function _pdv2inSyncLedger(){
  if(_pdv2in.load.state==='ok')_pdv2lg.intake={state:'ok',units:pdv2inUnitsSupplied(_pdv2in.load.rows),err:''};
}
async function pdv2inLoad(){
  if(!pdCanSee())return;
  _pdv2in.load.state='loading';
  try{
    const snap=await _pdRace(_pdRetry(()=>getDocs(collection(db,PDV2IN_COLLECTION))),PD_READ_MS*2);
    const docs=[];snap.forEach(d=>{const x=d.data();if(x)docs.push(Object.assign({},x,{_id:d.id}));});
    const c=pdv2inClean(docs);
    _pdv2in.load={state:'ok',rows:c.rows,bad:c.bad,err:'',denied:false};
    _pdv2inSyncLedger();
  }catch(e){_pdv2in.load={state:'error',rows:[],bad:0,err:pdv2inErrText(e),denied:!!(e&&e.code==='permission-denied')};}
  _pdPaint();
}
// The confirm: ONE append-only document. Returns {ok, id, doc} or {ok:false, code, problems}.
async function pdv2inConfirm(fileName,v,opts){
  if(!pdv2inCanImport()||_pdv2in.busy)return{ok:false,code:'forbidden',problems:['Only Afnan or Ammar can import units supplied.']};
  if(_pdv2in.load.state!=='ok')return{ok:false,code:'unread',problems:['The existing batches could not be read, so a duplicate check is not possible. Retry the read first.']};
  const now=Date.now(),user=_pdSessionU(),name=(typeof session!=='undefined'&&session&&session.name)||user;
  const b=pdv2inBuildBatch(v,{fileName,user,userName:name,now},_pdv2in.load.rows);
  if(!b.ok)return{ok:false,code:'invalid',problems:b.problems};
  if(b.dup&&!(opts&&opts.ackDuplicate))return{ok:false,code:'duplicate',problems:['The same rows were already imported in batch from "'+(b.dup.fileName||'a file')+'". Tick the extra confirmation to import them again.']};
  if(_pdOffline())return{ok:false,code:'offline',problems:['No connection. An import needs one (nothing was written).']};
  _pdv2in.busy=true;const id=pdv2lgId(now);
  try{
    await setDoc(doc(db,PDV2IN_COLLECTION,id),b.doc);
    _pdv2in.busy=false;
    _pdv2in.load.rows=pdv2inClean(_pdv2in.load.rows.concat([Object.assign({},b.doc,{_id:id})])).rows;
    _pdv2inSyncLedger();
    try{if(typeof logActivity==='function')logActivity('Denim units supplied imported',b.doc.qty+' units in '+b.doc.rowCount+' rows from '+(b.doc.fileName||'a file'));}catch(_){}
    return{ok:true,id,doc:b.doc};
  }catch(e){
    _pdv2in.busy=false;
    return{ok:false,code:e&&e.code==='permission-denied'?'denied':'failed',problems:[pdv2inErrText(e)]};
  }
}
async function pdv2inVoid(id,reason){
  if(!pdv2inCanImport()||_pdv2in.busy)return{ok:false,code:'forbidden'};
  const row=_pdv2in.load.rows.filter(r=>r._id===id)[0];
  if(!row||row.status!=='posted')return{ok:false,code:'gone',problems:['This batch is not posted (already void or not found).']};
  const user=_pdSessionU(),name=(typeof session!=='undefined'&&session&&session.name)||user;
  const p=pdv2inVoidPatch(reason,user,name,Date.now());
  if(!p.ok)return{ok:false,code:'invalid',problems:[p.problem]};
  if(_pdOffline())return{ok:false,code:'offline',problems:['No connection. Nothing was written.']};
  _pdv2in.busy=true;
  try{
    await updateDoc(doc(db,PDV2IN_COLLECTION,id),p.patch);
    _pdv2in.busy=false;Object.assign(row,p.patch);_pdv2inSyncLedger();
    try{if(typeof logActivity==='function')logActivity('Denim supply batch voided',row.qty+' units, '+(row.fileName||''));}catch(_){}
    return{ok:true};
  }catch(e){
    _pdv2in.busy=false;
    return{ok:false,code:e&&e.code==='permission-denied'?'denied':'failed',problems:[pdv2inErrText(e)]};
  }
}
/* ── the file (browser) ────────────────────────────────────────────────────── */
// A File -> {ok, name, sheets:[{name,aoa}]} | {ok:false, problem}. Reads with the vendored SheetJS; dates stay Excel serials (pdv2inDay converts them), nothing is evaluated.
async function pdv2inReadFile(file){
  if(typeof XLSX==='undefined'||!XLSX.read)return{ok:false,problem:'The Excel library is not loaded on this page: nothing was read.'};
  if(!file)return{ok:false,problem:'Choose a file first.'};
  if(file.size>PDV2IN_MAX_FILE)return{ok:false,problem:'The file is over 5 MB: split it.'};
  if(!/\.(xlsx|xls|csv)$/i.test(file.name||''))return{ok:false,problem:'Choose an .xlsx, .xls or .csv file.'};
  try{
    const buf=await file.arrayBuffer();
    const wb=XLSX.read(buf,{type:'array'});
    const sheets=wb.SheetNames.map(n=>({name:n,aoa:XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,raw:true,defval:'',blankrows:false})})).filter(s=>s.aoa.length);
    if(!sheets.length)return{ok:false,problem:'The file has no data.'};
    return{ok:true,name:file.name,sheets};
  }catch(e){return{ok:false,problem:'The file could not be read as a spreadsheet.'};}
}
function _pdv2inDownload(sheets,name){
  if(typeof XLSX==='undefined'||!XLSX.utils||!XLSX.writeFile){pdv2Toast('The Excel library is not loaded on this page: nothing was exported.',4200);return false;}
  const wb=XLSX.utils.book_new();
  sheets.forEach(s=>XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(s[1]),s[0]));
  XLSX.writeFile(wb,name);return true;
}
function pdv2inActiveProducts(){
  if(_pd.reg.state!=='ok'||_pd.cat.state!=='ok')return null;
  const byId={};(_pd.cat.products||[]).forEach(p=>{byId[p.productId]=p;});
  return _pd.reg.rows.filter(r=>r.active!==false).map(r=>byId[String(r.productId)]).filter(Boolean);
}
function pdv2inTemplateDownload(){return _pdv2inDownload(pdv2inTemplateSheets(pdv2inActiveProducts()||[]),'Denim-units-supplied-template.xlsx');}
function pdv2inReportDownload(){
  const w=_pdv2in.wiz;if(!w||!w.result)return false;
  return _pdv2inDownload(pdv2inReportSheets(w.result,w.name),'Denim-supply-check-'+pdPktDay()+'.xlsx');
}
/* ── wizard ────────────────────────────────────────────────────────────────── */
function pdv2inWizard(){return _pdv2in.wiz;}
function _pdv2inReset(){_pdv2in.wiz=null;_pdv2in.msg=null;}
async function pdv2inPick(file){
  const r=await pdv2inReadFile(file);
  if(!r.ok){_pdv2in.msg={kind:'err',text:r.problem};_pdv2in.wiz=null;_pdPaint();return r;}
  // the sheet with the most rows is the default
  let si=0;r.sheets.forEach((s,i)=>{if(s.aoa.length>r.sheets[si].aoa.length)si=i;});
  _pdv2in.wiz={name:r.name,sheets:r.sheets,si:0,hdr:0,map:{},result:null,ackDup:false};
  _pdv2in.msg=null;pdv2inChooseSheet(si);return r;
}
function pdv2inChooseSheet(i){
  const w=_pdv2in.wiz;if(!w)return;
  w.si=i;const aoa=w.sheets[i].aoa;
  const h=pdv2inFindHeader(aoa);w.hdr=h<0?0:h;w.headerFound=h>-1;
  w.map=pdv2inDetect(aoa[w.hdr]||[]);w.result=null;w.ackDup=false;_pdPaint();
}
function pdv2inSetMap(k,col){const w=_pdv2in.wiz;if(!w)return;w.map[k]=col===''||col==null?-1:Number(col);w.result=null;w.ackDup=false;_pdPaint();}
function pdv2inSetHeader(n){const w=_pdv2in.wiz;if(!w)return;const aoa=w.sheets[w.si].aoa,r=Math.max(0,Math.min(aoa.length-1,Number(n)-1||0));w.hdr=r;w.map=pdv2inDetect(aoa[r]||[]);w.result=null;_pdPaint();}
// The dry run. Reads nothing from the network and writes nothing.
function pdv2inCheck(){
  const w=_pdv2in.wiz;if(!w)return null;
  const prods=pdv2inActiveProducts();
  if(!prods){_pdv2in.msg={kind:'err',text:'The product registry and the Shopify catalog must be loaded before a file can be checked (see the alerts above).'};_pdPaint();return null;}
  const aoa=w.sheets[w.si].aoa;
  w.result=pdv2inValidate({rows:aoa.slice(w.hdr+1),map:w.map,index:pdv2inIndex(prods),today:pdPktDay(),firstRow:w.hdr+2});
  w.hash=pdv2inHash(w.result.items);w.ackDup=false;_pdv2in.msg=null;_pdPaint();return w.result;
}
function pdv2inDupBatch(){
  const w=_pdv2in.wiz;if(!w||!w.result||w.result.blocking)return null;
  return _pdv2in.load.rows.filter(b=>b.hash===w.hash&&b.status!=='void')[0]||null;
}
async function pdv2inDoConfirm(){
  const w=_pdv2in.wiz;if(!w||!w.result)return{ok:false};
  const r=await pdv2inConfirm(w.name,w.result,{ackDuplicate:w.ackDup});
  if(r.ok){_pdv2in.msg={kind:'ok',text:'Imported '+r.doc.qty.toLocaleString('en-US')+' units in '+r.doc.rowCount+' rows from '+(r.doc.fileName||'the file')+'. Units supplied now counts them.'};_pdv2in.wiz=null;}
  else _pdv2in.msg={kind:'err',text:'Not imported. '+(r.problems||[]).join(' ')};
  _pdPaint();return r;
}
/* ── render ────────────────────────────────────────────────────────────────── */
const _pdv2inN=n=>n==null?'unavailable':Number(n).toLocaleString('en-US');
function _pdv2inCellText(v){return v==null?'':(v instanceof Date?v.toISOString().slice(0,10):String(v));}
function _pdv2inTable(head,rows,cls){
  const wrap=_pdv2El('div','pdv2in-tw'),t=_pdv2El('table','pdv2in-t'+(cls?' '+cls:''));
  const th=_pdv2El('thead'),tr=_pdv2El('tr');head.forEach(h=>{const c=_pdv2El('th','',h);c.setAttribute('scope','col');tr.appendChild(c);});th.appendChild(tr);t.appendChild(th);
  const tb=_pdv2El('tbody');rows.forEach(r=>{const x=_pdv2El('tr',r.cls||'');r.cells.forEach((c,i)=>{const td=_pdv2El('td',i>0&&r.num&&r.num[i]?'num':'');if(c&&c.nodeType)td.appendChild(c);else td.textContent=c==null?'':String(c);x.appendChild(td);});tb.appendChild(x);});
  t.appendChild(tb);wrap.appendChild(t);return wrap;
}
function _pdv2inChip(text,kind){return _pdv2El('span','pdv2-chip'+(kind?' '+kind:''),text);}
function _pdv2inMapNode(w){
  const aoa=w.sheets[w.si].aoa,hdrs=aoa[w.hdr]||[],box=_pdv2El('div','pdv2in-map');
  if(w.sheets.length>1){
    const sel=document.createElement('select');sel.className='pd-in';sel.setAttribute('aria-label','Sheet');
    w.sheets.forEach((s,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=s.name+' ('+s.aoa.length+' rows)';if(i===w.si)o.selected=true;sel.appendChild(o);});
    sel.addEventListener('change',()=>pdv2inChooseSheet(Number(sel.value)));
    box.appendChild(_pdv2inFld('Sheet',sel));
  }
  const hr=document.createElement('input');hr.type='number';hr.min='1';hr.max=String(aoa.length);hr.className='pd-in';hr.value=String(w.hdr+1);hr.setAttribute('aria-label','Header row number');
  hr.addEventListener('change',()=>pdv2inSetHeader(hr.value));
  box.appendChild(_pdv2inFld('Header row (sheet row number)',hr));
  PDV2IN_FIELD_DEFS.forEach(d=>{
    const sel=document.createElement('select');sel.className='pd-in';sel.setAttribute('aria-label','Column for '+d[1]);
    const none=document.createElement('option');none.value='';none.textContent=d[2]?'Choose the column':'Not in the file';sel.appendChild(none);
    hdrs.forEach((h,i)=>{if(_pdv2inTxt(h)==='')return;const o=document.createElement('option');o.value=String(i);o.textContent=_pdv2inTxt(h).slice(0,40)+' (col '+(i+1)+')';if(w.map[d[0]]===i)o.selected=true;sel.appendChild(o);});
    sel.addEventListener('change',()=>pdv2inSetMap(d[0],sel.value));
    box.appendChild(_pdv2inFld(d[1]+(d[2]?' *':''),sel));
  });
  return box;
}
function _pdv2inFld(label,input){const w=_pdv2El('label','pdv2-fld');w.appendChild(_pdv2El('span','pdv2-fld-l',label));w.appendChild(input);return w;}
function _pdv2inPreview(w){
  const aoa=w.sheets[w.si].aoa,rows=aoa.slice(w.hdr,w.hdr+6).map(r=>({cells:(r||[]).slice(0,8).map(_pdv2inCellText)}));
  const n=Math.max.apply(null,[0].concat(rows.map(r=>r.cells.length)));
  return _pdv2inTable(Array.from({length:n},(_,i)=>'Col '+(i+1)),rows.map(r=>({cells:r.cells.concat(Array(n-r.cells.length).fill(''))})),'pdv2in-prev');
}
function _pdv2inReview(w){
  const v=w.result,T=v.totals,box=_pdv2El('div','pdv2in-rev');
  const tiles=_pdv2El('div','pd-tiles');
  tiles.appendChild(_pdTile(T.rows,'Rows in the file',T.blank?T.blank+' blank row(s) ignored':''));
  tiles.appendChild(_pdTile(T.ok,'Rows to import',T.skipped?T.skipped+' duplicate(s) skipped':''));
  tiles.appendChild(_pdTile(T.errors,'Rows with errors',T.errors?'must be fixed first':''));
  tiles.appendChild(_pdTile(T.warnings,'Warnings'));
  tiles.appendChild(_pdTile(_pdv2inN(T.units),'Units to import','x Rs 1,500 = Rs '+_pdv2inN(T.units*PDV2LG_CAPITAL)));
  box.appendChild(tiles);
  const bad=v.issues.length;
  if(v.blocking)box.appendChild(_pdEl('div','pd-msg err','Nothing can be imported while there are errors. Fix the file (or the column mapping above) and check again. Nothing has been written.'));
  else box.appendChild(_pdEl('div','pd-msg ok','The check passed'+(T.warnings?' with '+T.warnings+' warning(s)':'')+'. Nothing has been written yet: it is saved only when you confirm below.'));
  if(bad){
    box.appendChild(_pdEl('h3','pd-h3','Errors and warnings ('+bad+')'));
    const rows=v.issues.slice(0,200).map(x=>({cls:x.sev==='error'?'bad':'warn',cells:[x.row||'-',_pdv2inChip(x.sev==='error'?'Error':'Warning',x.sev==='error'?'bad':'warn'),x.field,x.msg]}));
    box.appendChild(_pdv2inTable(['Row','Type','Column','What to fix'],rows,'pdv2in-iss'));
    if(bad>200)box.appendChild(_pdEl('div','pd-note','Showing the first 200 of '+bad+'. The download has all of them.'));
  }
  if(v.perVariant.length){
    box.appendChild(_pdEl('h3','pd-h3','Totals per product and size'));
    const rows=v.perVariant.map(p=>({num:{3:1,4:1},cells:[p.title,p.size||'-',p.sku||'-',_pdv2inN(p.qty),p.rows]}));
    rows.push({cls:'tot',num:{3:1,4:1},cells:['Grand total','','',_pdv2inN(T.units),T.ok]});
    box.appendChild(_pdv2inTable(['Product','Size','SKU','Units','Rows'],rows));
  }
  const bar=_pdv2El('div','pdv2-lg-bar');
  bar.appendChild(_pdBtn('Download this report (.xlsx)','',pdv2inReportDownload));
  box.appendChild(bar);
  if(!v.blocking){
    const dup=pdv2inDupBatch();
    if(dup){
      const lab=_pdv2El('label','pdv2in-ack');const cb=document.createElement('input');cb.type='checkbox';cb.checked=!!w.ackDup;
      cb.addEventListener('change',()=>{w.ackDup=cb.checked;_pdPaint();});
      lab.appendChild(cb);lab.appendChild(_pdv2El('span','','These exact rows were already imported (batch "'+(dup.fileName||'a file')+'", '+_pdv2inN(dup.qty)+' units). Importing them again would double the units supplied. Tick to import them anyway as a new batch.'));
      box.appendChild(_pdEl('div','pd-msg err','Possible duplicate import.'));box.appendChild(lab);
    }
    const go=_pdBtn(_pdv2in.busy?'Importing…':'Confirm: import '+_pdv2inN(T.units)+' units','pd-btn-primary pdv2-block',async()=>{const b=go;b.disabled=true;await pdv2inDoConfirm();},_pdv2in.busy||(!!dup&&!w.ackDup)||_pdv2in.load.state!=='ok');
    box.appendChild(go);
  }
  return box;
}
function _pdv2inWizNode(){
  const w=_pdv2in.wiz,box=_pdv2El('div','pdv2-ov-card pdv2in-wiz');
  box.appendChild(_pdv2El('h3','pdv2-ov-h','Import units supplied'));
  if(!w){
    box.appendChild(_pdv2El('p','pdv2-ov-note','Choose Afnan\'s Excel (.xlsx, .xls or .csv). Nothing is saved when you choose a file: you check the columns, read the check, and only then confirm.'));
    const inp=document.createElement('input');inp.type='file';inp.accept='.xlsx,.xls,.csv';inp.className='pdv2in-file';inp.setAttribute('aria-label','Units supplied file');
    inp.addEventListener('change',()=>{if(inp.files&&inp.files[0])pdv2inPick(inp.files[0]);});
    box.appendChild(inp);
    const bar=_pdv2El('div','pdv2-lg-bar');bar.appendChild(_pdBtn('Download the template (.xlsx)','',pdv2inTemplateDownload));box.appendChild(bar);
    return box;
  }
  box.appendChild(_pdv2El('p','pdv2-ov-note','File: '+w.name+(w.headerFound?'':'. No header row was recognised: pick the header row and the columns yourself.')));
  box.appendChild(_pdv2inMapNode(w));
  box.appendChild(_pdEl('h3','pd-h3','The first rows from the header'));box.appendChild(_pdv2inPreview(w));
  const bar=_pdv2El('div','pdv2-lg-bar');
  bar.appendChild(_pdBtn('Check the file','pd-btn-primary',pdv2inCheck));
  bar.appendChild(_pdBtn('Start over','',()=>{_pdv2inReset();_pdPaint();}));
  box.appendChild(bar);
  if(w.result)box.appendChild(_pdv2inReview(w));
  return box;
}
function _pdv2inBatchRow(b){
  const li=_pdv2El('li','pdv2-lg-row'+(b.status==='void'?' void':''));
  const m=_pdv2El('div','pdv2-lg-m');
  m.appendChild(_pdv2El('b','',b.fileName||'Import'));
  m.appendChild(_pdv2El('span','pdv2-lg-s',_pdv2inN(b.rowCount)+' rows · '+pdPktDayOf(b.at)+' · by '+(b.byName||b.by)));
  if(b.dupOf)m.appendChild(_pdv2El('span','pdv2-lg-s warn','Imported again over an earlier batch with the same rows.'));
  if(b.status==='void')m.appendChild(_pdv2El('span','pdv2-lg-s warn','Void: '+(b.voidReason||'')+' ('+(b.voidedByName||b.voidedBy||'')+')'));
  li.appendChild(m);
  const a=_pdv2El('div','pdv2-lg-a');a.appendChild(_pdv2El('span','pdv2-lg-amt',_pdv2inN(b.qty)+' units'));
  if(b.status==='void')a.appendChild(_pdv2inChip('Void','warn'));
  else if(pdv2inCanImport()){const x=_pdBtn('Void','pdv2-lg-void',()=>pdv2inVoidSheet(b._id));x.setAttribute('aria-label','Void the batch '+(b.fileName||''));a.appendChild(x);}
  li.appendChild(a);return li;
}
function pdv2inVoidSheet(id){
  if(!pdv2inCanImport())return;
  const row=_pdv2in.load.rows.filter(r=>r._id===id)[0];if(!row||row.status!=='posted')return;
  const form=_pdv2El('form','pdv2-form');form.setAttribute('novalidate','');
  form.appendChild(_pdv2El('p','pdv2-ov-note','Void the batch "'+(row.fileName||'')+'" ('+_pdv2inN(row.qty)+' units)? It stays in the list, marked void, and stops counting as units supplied.'));
  const why=document.createElement('input');why.type='text';why.className='pd-in';why.maxLength=500;why.setAttribute('aria-label','Reason');why.placeholder='Why is it void?';
  form.appendChild(_pdv2inFld('Reason',why));
  const err=_pdv2El('p','pd-msg err');err.setAttribute('role','alert');err.setAttribute('hidden','');form.appendChild(err);
  const go=_pdBtn('Void batch','pd-btn-primary pdv2-block',()=>{});go.setAttribute('type','submit');form.appendChild(go);
  form.addEventListener('submit',async ev=>{
    ev.preventDefault();err.setAttribute('hidden','');go.disabled=true;
    const r=await pdv2inVoid(id,why.value);go.disabled=false;
    if(!r.ok){err.textContent=(r.problems||['Not saved.']).join(' ');err.removeAttribute('hidden');return;}
    pdv2SheetClose();pdv2Toast('Batch voided');_pdPaint();
  });
  pdv2SheetOpen('Void supply batch',form);why.focus();
}
function _pdv2inRecon(){
  const box=_pdv2El('div','pdv2-ov-card');
  box.appendChild(_pdv2El('h3','pdv2-ov-h','Supplied, sold and in stock'));
  const prods=pdv2inActiveProducts(),batches=_pdv2in.load.rows;
  if(!prods||_pdPar.state!=='ok'||!_pdPar.data){
    box.appendChild(_pdv2El('p','pdv2-ov-note',_pdPar.state==='error'?'The parcels could not be read, so sold units are unavailable: '+_pdPar.err:'Loading the parcels and stock to compare…'));
    if(typeof _pdMaybeParcels==='function'&&_pdPar.state==='idle')_pdMaybeParcels();
    return box;
  }
  const stock=_pd.snap.state==='ok'?_pd.snap.stock:null;
  const cp=prods.map(p=>({productId:p.productId,title:p.title,cells:pdCells(p,stock)}));
  const R=pdv2inReconcile({batches,products:cp,parcels:_pdPar.data.parcels,stockKnown:!!stock});
  if(!batches.some(b=>b.status==='posted')){box.appendChild(_pdv2El('p','pdv2-ov-note','No units supplied have been imported yet, so there is nothing to compare.'));return box;}
  const T=R.totals;
  box.appendChild(_pdv2El('p','pdv2-ov-note','Supplied '+_pdv2inN(T.supplied)+' · sold '+_pdv2inN(T.sold)+' · in stock '+(stock?_pdv2inN(T.stock):'unavailable')+' · coming back '+_pdv2inN(T.returned)+' · in transit '+_pdv2inN(T.transit)+(T.over?' · '+T.over+' variant(s) flagged':'')+'.'));
  const rows=R.rows.filter(r=>r.flag!=='none').map(r=>({cls:r.flag==='over'?'bad':'',num:{2:1,3:1,4:1,5:1,6:1,7:1},cells:[r.title+(r.label?' / '+r.label:''),
    r.flag==='over'?_pdv2inChip('More accounted for than supplied','bad'):r.flag==='nosupply'?_pdv2inChip('Not in the import','warn'):r.flag==='nostock'?_pdv2inChip('Stock unknown','warn'):_pdv2inChip('OK','ok'),
    _pdv2inN(r.supplied),_pdv2inN(r.sold),r.stock===null?'-':_pdv2inN(r.stock),_pdv2inN(r.returned+r.transit),r.gap]}));
  box.appendChild(_pdv2inTable(['Product / size','Status','Supplied','Sold','In stock','Returns / transit','Left over'],rows,'pdv2in-rec'));
  if(R.lost.length)box.appendChild(_pdEl('div','pd-note warn',R.lost.length+' imported variant(s) are no longer in the product list; their units still count as supplied.'));
  if(R.unmatched.units)box.appendChild(_pdEl('div','pd-note','Parcels hold '+_pdv2inN(R.unmatched.units)+' unit(s) that match no listed variant.'));
  box.appendChild(_pdv2El('p','pdv2-ov-note','Flagged = sold + in stock + coming back + in transit is MORE than what was supplied: the import is missing units or the count is wrong. "Left over" is supplied minus all of those (units not yet accounted for: samples, QC rejects or losses).'));
  return box;
}
function pdv2inSection(){
  const sec=_pdEl('section','pd-panel pdv2in');
  const hd=_pdSecHead(sec,'Units supplied');
  _pdSecInfo(sec,hd,'supplied','Units supplied is what Babar has delivered to Groovy in total. It comes only from the Excel import: each import is a batch that is added and never edited or deleted; a wrong batch is voided with a reason and stops counting. Investment = units supplied x Rs 1,500. The projected ROI on the Overview switches on once a batch exists. Only Afnan and Ammar can import.');
  if(!pdv2inCanImport()){sec.appendChild(_pdEl('div','pd-note','Only Afnan or Ammar can import units supplied.'));return sec;}
  if(_pdv2in.load.state==='idle')pdv2inLoad(); // an error is retried by the Retry button, never by a repaint
  const L=_pdv2in.load;
  if(L.state==='error')sec.appendChild(_pdAlert(L.denied?'Units supplied is not available yet':'Units supplied could not be read',L.err,pdv2inLoad));
  if(L.state==='idle'||L.state==='loading')sec.appendChild(pdv2Skel(2));
  if(_pdv2in.msg){const m=_pdEl('div','pd-msg '+_pdv2in.msg.kind,_pdv2in.msg.text);m.setAttribute('role',_pdv2in.msg.kind==='err'?'alert':'status');sec.appendChild(m);}
  const units=L.state==='ok'?pdv2inUnitsSupplied(L.rows):null;
  const tiles=_pdv2El('div','pd-tiles');
  tiles.appendChild(_pdTile(L.state==='ok'?(units===null?'None yet':_pdv2inN(units)):null,'Units supplied',units===null&&L.state==='ok'?'Awaiting the import':''));
  tiles.appendChild(_pdTile(units===null?null:'Rs '+_pdv2inN(units*PDV2LG_CAPITAL),'Investment','units x Rs 1,500'));
  tiles.appendChild(_pdTile(L.state==='ok'?L.rows.filter(b=>b.status==='posted').length:null,'Batches',L.rows.some(b=>b.status==='void')?L.rows.filter(b=>b.status==='void').length+' void':''));
  sec.appendChild(tiles);
  if(L.state==='ok'&&L.bad)sec.appendChild(_pdEl('div','pd-note warn',L.bad+' document(s) in the intake collection could not be understood and are left out.'));
  sec.appendChild(_pdv2inWizNode());
  if(L.state==='ok'){
    sec.appendChild(_pdEl('h3','pd-h3','Imported batches'));
    if(!L.rows.length)sec.appendChild(_pdEl('div','empty','No batch yet. Import the file with the box above.'));
    const ul=_pdv2El('ul','pdv2-lg-list');L.rows.forEach(b=>ul.appendChild(_pdv2inBatchRow(b)));sec.appendChild(ul);
  }
  sec.appendChild(_pdv2inRecon());
  return sec;
}
