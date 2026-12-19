/* pdv2-partner (Dec 2026, Project Denim v2 phase 6): how the EXTERNAL logins (Babar, accounts, restock) get their data. They are refused every raw collection by firestore.rules (shopify_orders,
   shopify_line_items, postex_orders, shopify_products, inventory snapshots), so the page cannot run its 4,400-read loader for them. Instead it reads two server-written, partner-safe
   documents (netlify/lib/denim-ledger-core.js, written by netlify/functions/denim-ledger-sync-background.js with the admin SDK; no client can write them):
     project_denim_stock/main   one document: the registry products' variants, stock now, the sold-unit events, and the run's counts. Every Denim role reads it (the restock login too).
     project_denim_ledger/{id}  one document per Babar order (the SAME parcel shape pdBuildParcels makes, plus customerName). Babar and accounts read it; the restock login does not (it names customers).
   Neither carries Groovy's revenue share or any cost. The result is poured into the SAME state the raw loader fills (_pd.cat, _pd.snap, _pdPar), so every tab renders unchanged.
   Classic script, one shared scope: every global is pdv2pn* / _pdv2pn*. Loaded before project-denim.js; uses its globals only at call time. */
const PDV2PN_LEDGER='project_denim_ledger';
const PDV2PN_STOCK='project_denim_stock';
let _pdv2pn={stock:null};
const PDV2PN_NOT_BUILT='The partner summary has not been built yet: an owner runs the Denim ledger sync once (docs/claude/project-denim.md, "Phase 6 human checklist").';
// The stock summary -> the catalog and snapshot state the Stock and Restock tabs read.
async function pdv2pnLoadStock(){
  _pd.cat.state='loading';_pd.snap.state='loading';_pdPaint();
  try{
    const s=await _pdRace(getDoc(doc(db,PDV2PN_STOCK,'main')),PD_READ_MS);
    if(!s.exists()){
      _pdv2pn.stock=null;
      _pd.cat={state:'error',rows:null,products:[],err:PDV2PN_NOT_BUILT};
      _pd.snap={state:'none',stock:null,ms:null,day:'',err:PDV2PN_NOT_BUILT};
    }else{
      const d=s.data()||{};_pdv2pn.stock=d;
      _pd.cat={state:'ok',rows:[],products:Array.isArray(d.products)?d.products:[],err:''};
      const ms=typeof d.snapshotMs==='number'?d.snapshotMs:null;
      _pd.snap={state:'ok',stock:{byInv:d.stockByInv&&typeof d.stockByInv==='object'?d.stockByInv:{},byVar:d.stockByVar&&typeof d.stockByVar==='object'?d.stockByVar:{}},ms,day:String(d.day||''),err:''};
    }
  }catch(e){
    _pd.cat={state:'error',rows:null,products:[],err:pdErrText(PDV2PN_STOCK,e)};
    _pd.snap={state:'error',stock:null,ms:null,day:'',err:pdErrText(PDV2PN_STOCK,e)};
  }
  _pdPaint();
  _pdMaybeParcels();
}
// One parcel document -> the parcel the views expect (a stored number or text is never trusted blindly: only the known fields are kept, with safe defaults).
function pdv2pnParcel(x){
  x=x||{};
  const n=v=>typeof v==='number'&&isFinite(v)?v:0,t=v=>v==null?'':String(v);
  const items=(Array.isArray(x.items)?x.items:[]).map(i=>({title:t(i&&i.title),size:t(i&&i.size),qty:n(i&&i.qty),price:n(i&&i.price),sku:t(i&&i.sku),pid:t(i&&i.pid),how:t(i&&i.how),refunded:n(i&&i.refunded)}));
  const p={orderId:t(x.orderId),orderNumber:t(x.orderNumber),day:t(x.day),createdMs:n(x.createdMs),fulfillment:t(x.fulfillment),financial:t(x.financial),total:n(x.total),items,
    babarLines:n(x.babarLines),babarQty:n(x.babarQty),babarSubtotal:n(x.babarSubtotal),codes:Array.isArray(x.codes)?x.codes.map(t).slice(0,10):[],orderLines:n(x.orderLines),mixed:x.mixed===true,
    cn:t(x.cn),raw:t(x.raw),bucket:t(x.bucket)||'norecord',sub:t(x.sub),deliveryDay:t(x.deliveryDay),cod:typeof x.cod==='number'&&isFinite(x.cod)?x.cod:null,otherCns:n(x.otherCns),
    pxDay:t(x.pxDay),pxRef:t(x.pxRef),pay:x.pay&&typeof x.pay==='object'?x.pay:null,customerName:t(x.customerName)};
  return p;
}
// Every order once (a placeholder document made before the CN existed loses to the one with a CN), newest first like the raw loader.
function pdv2pnDedupe(parcels){
  const by={};
  parcels.forEach(p=>{const k=p.orderId||('n'+p.orderNumber),o=by[k];if(!o||(!o.cn&&p.cn))by[k]=p;});
  return Object.keys(by).map(k=>by[k]).sort((a,b)=>b.createdMs-a.createdMs||(a.orderNumber<b.orderNumber?1:-1));
}
// The raw loader's twin for the external logins. Restock reads no parcel at all (its sold events are in the stock summary).
async function pdv2pnLoadParcels(){
  const gen=++_pdPar.gen,sig=_pdParSig();
  _pdPar.state='loading';_pdPar.err='';_pdPar.errCol='';_pdPar.sig=sig;_pdPar.gen=gen;_pdParProg('Reading the partner summary',0,0);_pdPaint();
  let col=PDV2PN_STOCK;
  try{
    const sd=_pdv2pn.stock;
    if(!sd)throw{code:'not-built',message:PDV2PN_NOT_BUILT};
    const meta=sd.meta&&typeof sd.meta==='object'?sd.meta:{};
    let parcels=[],reads=1;
    if(pdv2rlTabOk('parcels')){
      col=PDV2PN_LEDGER;
      const snap=await _pdRace(_pdRetry(()=>getDocs(collection(db,PDV2PN_LEDGER))),PD_READ_MS*3);
      const all=[];snap.forEach(d=>{reads++;all.push(pdv2pnParcel(d.data()));});
      parcels=pdv2pnDedupe(all);
    }
    if(_pdPar.gen!==gen)return;
    const stats=meta.stats&&meta.stats.counts?meta.stats:null;
    const data={parcels,stats,unmatched:meta.unmatched||{lines:0,bySku:{}},reads:{lines:0,orders:0,px:0,meta:reads},pxFrom:String(meta.pxFrom||''),shopFrom:String(meta.shopFrom||''),fetched:0,matchedLines:0,
      events:pdv2rlTabOk('parcels')?undefined:(Array.isArray(sd.sold)?sd.sold:[])};
    _pdPar={state:'ok',err:'',errCol:'',prog:null,data,at:Date.now(),sig,reads:data.reads,gen};
  }catch(e){
    if(_pdPar.gen!==gen)return;
    _pdPar={state:'error',err:e&&e.code==='not-built'?PDV2PN_NOT_BUILT:pdErrText(col,e),errCol:col,prog:null,data:null,at:0,sig,reads:null,gen};
  }
  _pdPaint();
  if(_pdPar.state==='ok'&&_pdPar.sig!==_pdParSig())_pdMaybeParcels();
}
