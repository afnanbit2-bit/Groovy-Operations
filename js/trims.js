/* trims.js: the trims of a product, for the Store (js/store.js) and the Product Library (js/product-library-trims.js). Loads before both.
   A trim list is one trim_templates record: {productCode, productName, items:[{itemCode,itemName,qtyPerPiece,pricePerUnit,bySize?}], log?}.
   bySize holds only the sizes that differ: {XL:{itemCode,itemName,qtyPerPiece,pricePerUnit}}. qtyPerPiece 0 there = this size does not use it.
   Here: what a PO needs (pure), and the one way to save a list (a transaction). Docs: docs/claude/product-library.md, "Trims". */
const _trimSize=z=>({XXL:'2XL',XXXL:'3XL'})[z]||z;
const _trimR=n=>Math.round(n*1e6)/1e6;
const _TRIM_ORDER=['XXXS','XXS','XS','S','M','L','XL','2XL','3XL','4XL'];
const trimSized=t=>!!(t&&t.bySize&&Object.keys(t.bySize).length);
const trimEach=t=>t.qtyPerPiece||t.qtyPerUnit||1;
// One line as it is for one size.
function trimFor(t,z){
  const s=t.bySize&&t.bySize[z]||{},own=s.itemCode&&s.itemCode!==t.itemCode;
  return{itemCode:own?s.itemCode:t.itemCode,itemName:own?s.itemName||s.itemCode:t.itemName||t.itemCode,qtyPerPiece:s.qtyPerPiece==null?trimEach(t):s.qtyPerPiece,pricePerUnit:(own?s.pricePerUnit:t.pricePerUnit)||0};
}
// The pieces of a PO by size: the cut ones once it is cut, else the ordered ones. Pieces with no size are under ''; note says so in words.
function trimRun(po){
  const cut=!!po.cutQty&&Object.values(po.cutQty).some(v=>parseFloat(v)>0),n={},qty=parseInt(po.qty)||1;let got=0,note='';
  Object.entries((cut?po.cutQty:po.sizes)||{}).forEach(([z,v])=>{v=parseFloat(v);if(v>0){z=_trimSize(z);n[z]=(n[z]||0)+v;got+=v;}});
  if(!cut&&got<qty){
    n['']=qty-got;
    note=got?`The sizes of this PO add up to ${got}, not ${qty}. For trims that differ by size, the other ${qty-got} are counted with the usual item. Check them before you issue.`
      :`This PO has no sizes. For trims that differ by size, all ${qty} pieces are counted with the usual item. Check them before you issue.`;
  }else if(!cut&&got>qty)note=`The sizes of this PO add up to ${got}, not ${qty}. Trims that differ by size are counted from the sizes. Check them before you issue.`;
  return{n,note};
}
/* What a PO needs from the Store: {lines:[{itemCode,itemName,qtyPerPiece,pricePerUnit,required,bySize?}],note}.
   A line without bySize: the amount a piece x the PO's quantity, rounded up, as it always was. each reads the amount of such a line.
   Lines with bySize: from the PO's sizes, added up per store item, rounded up once. bySize on the answer says how much is for which size. */
function trimNeed(items,po,each){
  const qty=parseInt(po.qty)||1,lines=[],by={};let run=null;
  (items||[]).forEach(t=>{
    if(!trimSized(t)){const q=(each||trimEach)(t);lines.push({itemCode:t.itemCode,itemName:t.itemName,qtyPerPiece:q,pricePerUnit:t.pricePerUnit,required:Math.ceil(q*qty)});return;}
    run=run||trimRun(po);
    Object.entries(run.n).forEach(([z,n])=>{
      const x=trimFor(t,z);if(!(x.qtyPerPiece>0))return;
      const l=by[x.itemCode]||(lines.push(by[x.itemCode]=Object.assign(x,{required:0,bySize:{}})),by[x.itemCode]);
      l.bySize[z]=_trimR((l.bySize[z]||0)+n*x.qtyPerPiece);
    });
  });
  Object.values(by).forEach(l=>{l.required=Math.ceil(_trimR(Object.values(l.bySize).reduce((a,b)=>a+b,0)));});
  return{lines,note:run?run.note:''};
}
// The trims of one piece in rupees. With lines by size it is the lowest to the highest over the sizes.
function trimCost(items){
  const zs=['',...new Set(items.filter(trimSized).flatMap(i=>Object.keys(i.bySize)))];
  const L=zs.map(z=>items.reduce((s,i)=>{const x=trimSized(i)?trimFor(i,z):i;return s+(x.pricePerUnit||0)*(trimSized(i)?x.qtyPerPiece:i.qtyPerPiece||1);},0)),lo=Math.min(...L),hi=Math.max(...L);
  return hi?lo===hi?hi.toFixed(2):lo.toFixed(2)+' to '+hi.toFixed(2):'';
}
const _trimZs=o=>Object.keys(o).sort((a,b)=>{const at=z=>z?_TRIM_ORDER.indexOf(z)+1||99:999;return at(a)-at(b)||(a<b?-1:1);});
const trimSizesText=o=>_trimZs(o||{}).map(z=>(z||'no size')+': '+o[z]).join(', ');   // "M: 40, XL: 12"
/* Take a by-size line out of a store item that is kept by size: each size from its own box, never from another one. What a box does not have stays short.
   Gives {sizes: the boxes after, take:{XL:12}, qty, full}, or null when the item is not kept in these sizes (then the old split is used). */
function trimTake(item,line){
  if(!item||!item.sizeSpecific||!trimSized(line))return null;
  const box={};Object.keys(item.sizes||{}).forEach(k=>{box[_trimSize(k)]=k;});
  if(!Object.keys(line.bySize).some(z=>box[z]))return null;
  const sizes=Object.assign({},item.sizes),take={};let qty=0,full=true;
  _trimZs(line.bySize).forEach(z=>{
    const want=_trimR(line.bySize[z]-(line.issuedBySize&&line.issuedBySize[z]||0));if(want<=0)return;
    const have=box[z]?Math.max(0,parseFloat(sizes[box[z]])||0):0,got=Math.min(want,have);
    if(got<want)full=false;
    if(got>0){sizes[box[z]]=_trimR(have-got);take[z]=got;qty=_trimR(qty+got);}
  });
  return{sizes,take,qty,full};
}

/* ── saving a list. Nothing here ever deletes one ── */
const trimKey=v=>JSON.stringify(v||[],(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort()):x);   // the same text for the same trims, whatever the order of the keys
// The trims in words, for the list of changes: "1 Main label, 1 Zip (XL: 1 Long zip)". price: with prices, when only a price changed.
function trimSay(items,price){
  const one=x=>x.qtyPerPiece?`${x.qtyPerPiece} ${x.itemName}${price?' at Rs '+x.pricePerUnit:''}`:'none';
  return(items||[]).map(t=>one(trimFor(t,''))+(trimSized(t)?` (${_trimZs(t.bySize).map(z=>z+': '+one(trimFor(t,z))).join(', ')})`:'')).join(', ')||'empty';
}
const trimTplId=code=>'TT-'+String(code).replace(/[^A-Za-z0-9-]/g,'_');   // a fixed id, so two people cannot make two lists for one product
// The ids of the lists saved under a code, now. The Store and New PO use the first, so that is the one to change.
async function trimTplIds(code){
  const s=await getDocs(query(collection(db,'trim_templates'),where('productCode','==',code)));
  if(s.metadata&&s.metadata.fromCache)throw new Error('no connection');
  return s.docs.map(d=>d.id).sort();
}
// The record after a change. Everything that is not named here stays as it was.
function trimTplNext(was,items,o){
  const at=new Date(),a=trimSay(was&&was.items),b=trimSay(items),price=a===b;
  return Object.assign({},was,o||{},{items,updatedBy:session.name,updatedAt:at.getTime(),log:[...(was&&was.log||[]),{at:at.toISOString(),by:session.u,f:'trims',from:price?trimSay(was&&was.items,1):a,to:price?trimSay(items,1):b}]},
    was?{}:{createdBy:session.name,createdAt:at.getTime()});
}
// The copies on this device follow a save: the Store's list and the Product Library's.
function trimTplHeld(id,rec){
  if(typeof allTemplates!=='undefined'){const i=allTemplates.findIndex(t=>t._id===id),r=Object.assign({},rec,{_id:id});if(i>=0)allTemplates[i]=r;else if(allTemplates.length||typeof _storeLoadAttempted!=='undefined'&&_storeLoadAttempted){allTemplates.push(r);allTemplates.sort((a,b)=>a._id<b._id?-1:1);}}
  if(typeof _plibTrimHeld==='function')_plibTrimHeld(id,rec);
}
/* Change one list for the Store. change(saved or null) gives [items, other fields], or null for nothing to do. It can throw {say} to stop. */
async function trimTplWrite(id,change){
  let rec=null;
  await runTransaction(db,async tx=>{
    const ref=doc(db,'trim_templates',id),s=await tx.get(ref),was=s.exists()?s.data():null,x=change(was);
    rec=x?trimTplNext(was,...x):was;
    if(x)tx.set(ref,rec);
  });
  if(rec)trimTplHeld(id,rec);
  return rec;
}
