/* Groovy Operations — store.js
   Plain global JS (NO modules). Loaded via <script src>. Firebase globals
   (db, auth, rtdb, setDoc, doc, collection, query, ...) are provided on
   window by the bootstrap module in index.html before __bootApp() runs.
   Code is byte-identical to the original single-file index.html. */

const INITIAL_ITEMS=[
  // ── NECK LABELS ──
  {code:'NL1',  name:'Groovy Top Label Black',          category:'neck_labels',  unit:'pcs', sizeSpecific:true,  sizes:{XXS:424,XS:330,S:452,M:1400,L:572,XL:1880},                                        lowStockThreshold:500},
  {code:'NL2',  name:'Groovy Tops Label Cream',         category:'neck_labels',  unit:'pcs', sizeSpecific:true,  sizes:{XS:0,S:4,M:1500,L:3000,XL:2910},                                                   lowStockThreshold:500},
  {code:'NL3',  name:'AAO Tops Label Red',              category:'neck_labels',  unit:'pcs', sizeSpecific:true,  sizes:{XS:500,S:600,M:1136,L:1800,XL:1304},                                               lowStockThreshold:500},
  {code:'NL4',  name:'AAO Tops Label Black',            category:'neck_labels',  unit:'pcs', sizeSpecific:true,  sizes:{S:3000,M:0,L:0,XL:0},                                                              lowStockThreshold:500},
  {code:'NL5',  name:'CLTRD Tops Label B/W',            category:'neck_labels',  unit:'pcs', sizeSpecific:true,  sizes:{XS:4276,S:5680,M:4930,L:6184,XL:11194,XXL:1000},                                  lowStockThreshold:500},
  {code:'NL6',  name:'CLTRD Tops Label Red',            category:'neck_labels',  unit:'pcs', sizeSpecific:true,  sizes:{XS:5280,S:7200,M:5560,L:9900,XL:21732,XXL:400},                                   lowStockThreshold:500},
  {code:'NL7',  name:'GRVY Babytee/Woman Cream',        category:'neck_labels',  unit:'pcs', sizeSpecific:true,  sizes:{S:0,M:0,L:0,XL:0},                                                                lowStockThreshold:200},
  {code:'NL8',  name:'GRVY Babytee/Woman Black',        category:'neck_labels',  unit:'pcs', sizeSpecific:true,  sizes:{S:0,M:0,L:0,XL:0},                                                                lowStockThreshold:200},
  {code:'NL9',  name:'GRVY Shirting Cream Label',       category:'neck_labels',  unit:'pcs', sizeSpecific:true,  sizes:{S:340,M:464,L:500,XL:280},                                                        lowStockThreshold:200},
  {code:'NL10', name:'Groovy Outerwear Jacket Black',   category:'neck_labels',  unit:'pcs', sizeSpecific:true,  sizes:{S:150,M:400,L:500,XL:308},                                                        lowStockThreshold:500},
  {code:'NL13', name:'Groovy Tops Label V1 Black',      category:'neck_labels',  unit:'pcs', sizeSpecific:false, balance:3000,                                                                              lowStockThreshold:500},
  {code:'NL13-2',name:'GROOVY Oversized Black Canvas',  category:'neck_labels',  unit:'pcs', sizeSpecific:true,  sizes:{S:4880,M:4400,L:3660,XL:5520},                                                    lowStockThreshold:500},
  {code:'NL14', name:'GRVY Babytee Black V1',           category:'neck_labels',  unit:'pcs', sizeSpecific:true,  sizes:{XS:2000,S:2800,M:1700,L:2290},                                                    lowStockThreshold:500},
  // ── SLEEVE & HEM LABELS ──
  {code:'SL1',  name:'GRVY BTM Hem Label',              category:'sleeve_labels',unit:'pcs', sizeSpecific:false, balance:4100, lowStockThreshold:500},
  {code:'SL2',  name:'CLTRD Cargo Side Label',          category:'sleeve_labels',unit:'pcs', sizeSpecific:false, balance:0,    lowStockThreshold:500},
  {code:'SL3',  name:'GRVY Cargo V2 Iron-On Label',     category:'sleeve_labels',unit:'pcs', sizeSpecific:false, balance:3600, lowStockThreshold:500},
  {code:'SL4',  name:'AAO Hoodie Bottom Hem Label Red', category:'sleeve_labels',unit:'pcs', sizeSpecific:false, balance:0,    lowStockThreshold:500},
  {code:'SL5',  name:'AAO Hoodie Bottom Hem Label Black',category:'sleeve_labels',unit:'pcs',sizeSpecific:false, balance:0,    lowStockThreshold:500},
  {code:'SL6',  name:'Groovy Shirting Flag Label',      category:'sleeve_labels',unit:'pcs', sizeSpecific:false, balance:0,    lowStockThreshold:200},
  // ── HANGTAGS & CAP LABELS ──
  {code:'HT01', name:'GRVY All Product Hangtag',        category:'hangtags',     unit:'pcs', sizeSpecific:false, balance:4600, lowStockThreshold:500},
  {code:'HT03', name:'GRVY Hangtag Essentials',         category:'hangtags',     unit:'pcs', sizeSpecific:false, balance:2900, lowStockThreshold:500},
  {code:'HT04', name:'GRVY Hangtag Headwear',           category:'hangtags',     unit:'pcs', sizeSpecific:false, balance:2900, lowStockThreshold:300},
  {code:'HT05', name:'GRVY Hangtag Shirt',              category:'hangtags',     unit:'pcs', sizeSpecific:false, balance:3100, lowStockThreshold:500},
  {code:'HT06', name:'GRVY Hangtag Denim',              category:'hangtags',     unit:'pcs', sizeSpecific:false, balance:2200, lowStockThreshold:500},
  {code:'HW01', name:'GRVY Headwear Snap Label',        category:'hangtags',     unit:'pcs', sizeSpecific:false, balance:7100, lowStockThreshold:300},
  {code:'HW02', name:'GRVY Headwear Inner Label Black', category:'hangtags',     unit:'pcs', sizeSpecific:false, balance:3600, lowStockThreshold:300},
  {code:'HW04', name:'GRVY Headwear Care Label Satin',  category:'hangtags',     unit:'pcs', sizeSpecific:false, balance:2700, lowStockThreshold:300},
  {code:'TS-01',name:'Tag String',                      category:'hangtags',     unit:'pcs', sizeSpecific:false, balance:6600, lowStockThreshold:500},
  // ── PATCHES ──
  {code:'SP1',      name:'Hoodie Emblem Black',             category:'patches',  unit:'pcs', sizeSpecific:false, balance:2640, lowStockThreshold:500},
  {code:'SP2',      name:'Hoodie Emblem White',             category:'patches',  unit:'pcs', sizeSpecific:false, balance:1115, lowStockThreshold:500},
  {code:'SP3',      name:'Combat Hoodie Black Badge',       category:'patches',  unit:'pcs', sizeSpecific:false, balance:145,  lowStockThreshold:200},
  {code:'SL8',      name:'GRVY Trousers/Cargos Logo Black', category:'patches',  unit:'pcs', sizeSpecific:false, balance:900,  lowStockThreshold:500},
  {code:'PL1-BLU',  name:'Patch Label For Shirt (Blue)',    category:'patches',  unit:'pcs', sizeSpecific:false, balance:800,  lowStockThreshold:200},
  {code:'AAO-PL01', name:'AAO Patch Label',                 category:'patches',  unit:'pcs', sizeSpecific:false, balance:1020, lowStockThreshold:200},
  {code:'SPW',      name:'White Groovy Size Patch',         category:'patches',  unit:'pcs', sizeSpecific:true,  sizes:{XS:600,S:400,M:1600,L:1400,XL:600},          lowStockThreshold:500},
  {code:'SPB',      name:'Black Groovy Size Patch',         category:'patches',  unit:'pcs', sizeSpecific:true,  sizes:{XS:600,S:240,M:1800,L:1540,XL:500},          lowStockThreshold:500},
  // ── BOTTOM LABELS ──
  {code:'BL1',  name:'GRVY Trousers/Cargos New',        category:'bottom_labels',unit:'pcs', sizeSpecific:true,  sizes:{XXXS:1440,XXS:1940,XS:1900,S:6500,M:5700,L:6640,XL:1920,XXL:670},                lowStockThreshold:500},
  {code:'BL2',  name:'CLTRD Denim Belt B/W',            category:'bottom_labels',unit:'pcs', sizeSpecific:true,  sizes:{'26"':980,'28"':400,'30"':1650,'32"':1816,'34"':1000,'36"':1088},                 lowStockThreshold:500},
  {code:'BL3',  name:'GRVY Denim Belt Cream',           category:'bottom_labels',unit:'pcs', sizeSpecific:true,  sizes:{'26"':200,'28"':340,'30"':40,'32"':6,'34"':294,'36"':304,'38"':200},              lowStockThreshold:500},
  {code:'BL4',  name:'GRVY Denim Belt Black',           category:'bottom_labels',unit:'pcs', sizeSpecific:true,  sizes:{GrvyStudio:9600,Baggy:9000,'26"':800,'28"':1000,'30"':2000,'32"':3000,'34"':3200,'36"':1620,'38"':1600}, lowStockThreshold:500},
  {code:'BL5',  name:'CLTRD Trousers/Cargos Black',     category:'bottom_labels',unit:'pcs', sizeSpecific:false, balance:0,    lowStockThreshold:200},
  {code:'BL6',  name:'AAO Denim Belt Red',              category:'bottom_labels',unit:'pcs', sizeSpecific:true,  sizes:{'26"':0,'28"':0,'30"':714,'32"':452,'34"':360,'36"':834,'38"':800},               lowStockThreshold:200},
  {code:'BL7',  name:'AAO Denim Belt Black',            category:'bottom_labels',unit:'pcs', sizeSpecific:true,  sizes:{'26"':0,'28"':0,'30"':0,'32"':0,'34"':0,'36"':0,'38"':0},                        lowStockThreshold:200},
  {code:'BL8',  name:'AAO Trousers/Cargos Red',         category:'bottom_labels',unit:'pcs', sizeSpecific:false, balance:0,    lowStockThreshold:200},
  {code:'BL9',  name:'AAO Trousers/Cargos Black',       category:'bottom_labels',unit:'pcs', sizeSpecific:false, balance:0,    lowStockThreshold:200},
  {code:'BL10', name:'GRVY Denim Label V1',             category:'bottom_labels',unit:'pcs', sizeSpecific:true,  sizes:{'26"':0,'28"':0,'30"':0,'32"':0,'34"':952,'36"':3062,'38"':3160},                lowStockThreshold:500},
  {code:'BL11', name:'GRVY Trouser/Cargo Label V1',     category:'bottom_labels',unit:'pcs', sizeSpecific:true,  sizes:{S:0,M:0,L:0,XL:100},                                                             lowStockThreshold:200},
  // ── METAL TRIMS ──
  {code:'BT1',   name:'GRVY Denim Main Button',         category:'metal_trims',  unit:'pcs', sizeSpecific:false, balance:4714, lowStockThreshold:500},
  {code:'BT4',   name:'GRVY Main Rivett',               category:'metal_trims',  unit:'pcs', sizeSpecific:false, balance:0,    lowStockThreshold:500},
  {code:'BT-SQ', name:'GRVY Square Batch',              category:'metal_trims',  unit:'pcs', sizeSpecific:false, balance:900,  lowStockThreshold:500},
  {code:'BT5',   name:'CLTRD Closed Star Eyelets',      category:'metal_trims',  unit:'pcs', sizeSpecific:false, balance:0,    lowStockThreshold:200},
  {code:'BT6',   name:'CLTRD Puller/Zips',              category:'metal_trims',  unit:'pcs', sizeSpecific:false, balance:0,    lowStockThreshold:200},
  {code:'BT7',   name:'GRVY Puller/Zip',                category:'metal_trims',  unit:'pcs', sizeSpecific:false, balance:0,    lowStockThreshold:200},
  {code:'BT8',   name:'GRVY Closed Coin Eyelet',        category:'metal_trims',  unit:'pcs', sizeSpecific:false, balance:0,    lowStockThreshold:200},
  {code:'BT9',   name:'GRVY Trouser/Hoodie Eyelet #2',  category:'metal_trims',  unit:'pcs', sizeSpecific:false, balance:0,    lowStockThreshold:200},
  // ── TWILL TAPE ──
  {code:'TT1',   name:'GRVY Twill Tape',                category:'twill_tape',   unit:'meters',sizeSpecific:false,balance:2213,lowStockThreshold:100},
  {code:'TT2',   name:'CLTR Twill Tape',                category:'twill_tape',   unit:'meters',sizeSpecific:false,balance:200, lowStockThreshold:50},
  {code:'TT3',   name:'AAO Twill Tape',                 category:'twill_tape',   unit:'meters',sizeSpecific:false,balance:0,   lowStockThreshold:50},
  {code:'TT-WG', name:'White Twill Tape (grams)',       category:'twill_tape',   unit:'grams', sizeSpecific:true, sizes:{regular:4000,bold:5400,'off-white':4100},    lowStockThreshold:500},
  {code:'TT-BK', name:'Black Twill Tape',               category:'twill_tape',   unit:'kg',    sizeSpecific:false,balance:18,  lowStockThreshold:5},
  {code:'TT-WP', name:'White Twill Tape Packets (Yasir Bros)',category:'twill_tape',unit:'kg', sizeSpecific:false,balance:8,   lowStockThreshold:2},
  // ── PACKAGING ──
  {code:'IP1',   name:'GROOVY Inner Polythene',         category:'packaging',    unit:'pcs',   sizeSpecific:false,balance:16300,lowStockThreshold:1000},
  {code:'IP2',   name:'Cultured Inner Polythene',       category:'packaging',    unit:'packets',sizeSpecific:false,balance:3,   lowStockThreshold:1},
  {code:'IP3',   name:'AAO Inner Polythene',            category:'packaging',    unit:'pcs',   sizeSpecific:false,balance:94,  lowStockThreshold:100},
  {code:'PF1',   name:'Plane Flyer',                   category:'packaging',    unit:'packets',sizeSpecific:false,balance:0,   lowStockThreshold:1},
  {code:'OP1',   name:'GROOVY Outer Pkg SMALL',         category:'packaging',    unit:'packets',sizeSpecific:false,balance:0,   lowStockThreshold:100},
  {code:'OP2',   name:'GROOVY Outer Pkg MEDIUM',        category:'packaging',    unit:'packets',sizeSpecific:false,balance:2400,lowStockThreshold:100},
  {code:'OP3',   name:'GROOVY Outer Pkg LARGE',         category:'packaging',    unit:'packets',sizeSpecific:false,balance:0,   lowStockThreshold:100},
  {code:'OP4',   name:'CULTURED Outer Pkg MEDIUM',      category:'packaging',    unit:'packets',sizeSpecific:false,balance:0,   lowStockThreshold:100},
  {code:'OP5',   name:'AAO Outer Pkg MEDIUM',           category:'packaging',    unit:'packets',sizeSpecific:false,balance:0,   lowStockThreshold:100},
  // ── DRAWSTRING & ELASTIC ──
  {code:'DS1-T', name:'Black Drawstring Trouser',       category:'drawstring',   unit:'100pc bundles',sizeSpecific:false,balance:608,  lowStockThreshold:5},
  {code:'DS1-H', name:'Black Drawstring Hoodie',        category:'drawstring',   unit:'100pc bundles',sizeSpecific:false,balance:8,    lowStockThreshold:2},
  {code:'DS-E15',name:'Elastic 1.5 inch',               category:'drawstring',   unit:'kg',    sizeSpecific:false,balance:43,  lowStockThreshold:5},
  {code:'DS-E2', name:'Elastic 2 inch',                 category:'drawstring',   unit:'kg',    sizeSpecific:false,balance:0,   lowStockThreshold:5},
  {code:'DS-DP', name:'Dori Pipin',                     category:'drawstring',   unit:'pcs',   sizeSpecific:false,balance:21,  lowStockThreshold:5},
  {code:'DC-01', name:'Topper and Dori (DC-01)',        category:'drawstring',   unit:'pcs',   sizeSpecific:true, sizes:{toppers:1000,dori:7}, lowStockThreshold:100},
  // ── NECK RIB ──
  {code:'NR-MB-BL',name:'Mid Black Blue',               category:'neck_rib',     unit:'pcs',   sizeSpecific:false,balance:356, lowStockThreshold:100},
  {code:'NR-MB-Y', name:'Mid Black Yellow',             category:'neck_rib',     unit:'pcs',   sizeSpecific:false,balance:40,  lowStockThreshold:50},
  {code:'NR-PB',   name:'Plane Black',                  category:'neck_rib',     unit:'pcs',   sizeSpecific:false,balance:2818,lowStockThreshold:200},
  {code:'NR-MB-DY',name:'Mid Black Dark Yellow',        category:'neck_rib',     unit:'pcs',   sizeSpecific:false,balance:740, lowStockThreshold:100},
  {code:'NR-PBL',  name:'Plane Blue',                   category:'neck_rib',     unit:'pcs',   sizeSpecific:false,balance:0,   lowStockThreshold:100},
  {code:'NR-OW',   name:'Mid Orange White',             category:'neck_rib',     unit:'pcs',   sizeSpecific:false,balance:1472,lowStockThreshold:100},
  {code:'NR-GB',   name:'Mid Gray Blue',                category:'neck_rib',     unit:'pcs',   sizeSpecific:false,balance:1250,lowStockThreshold:100},
  {code:'NR-NB',   name:'Navy Rib Set',                 category:'neck_rib',     unit:'pcs',   sizeSpecific:false,balance:60,  lowStockThreshold:50},
  {code:'NR-WCM',  name:'White Collar Mid Black',       category:'neck_rib',     unit:'pcs',   sizeSpecific:false,balance:400, lowStockThreshold:100},
  {code:'NR-RC',   name:'Red Collar Rib Set',           category:'neck_rib',     unit:'pcs',   sizeSpecific:false,balance:240, lowStockThreshold:50},
  {code:'NR-MBO',  name:'Mid Black Orange',             category:'neck_rib',     unit:'pcs',   sizeSpecific:false,balance:800, lowStockThreshold:100},
  // ── BUNDLE TAGS ──
  {code:'BND-TAG', name:'Bundle Tag',                   category:'bundle_tag',   unit:'pcs',   sizeSpecific:false,balance:5032,lowStockThreshold:500},
  // ── ZIPS ──
  {code:'ZP-BS25', name:'Black Silver Zip 25"',         category:'zips',         unit:'pcs',   sizeSpecific:false,balance:0,   lowStockThreshold:100},
  {code:'ZP-PW25', name:'Plain White Zip 25"',          category:'zips',         unit:'pcs',   sizeSpecific:false,balance:0,   lowStockThreshold:100},
  {code:'ZP-CRM',  name:'Cream Zip',                    category:'zips',         unit:'pcs',   sizeSpecific:false,balance:0,   lowStockThreshold:100},
  {code:'ZP-BG',   name:'Black Golden Zip',             category:'zips',         unit:'pcs',   sizeSpecific:false,balance:0,   lowStockThreshold:100},
  {code:'ZP-SM',   name:'Small Zip',                    category:'zips',         unit:'pcs',   sizeSpecific:false,balance:0,   lowStockThreshold:100},
  {code:'ZP-NB',   name:'Navy Blue Zip',                category:'zips',         unit:'pcs',   sizeSpecific:false,balance:0,   lowStockThreshold:100},
  // ── THREADS ──
  {code:'THR-W',   name:'Thread White',                 category:'threads',      unit:'cones', sizeSpecific:false,balance:144, lowStockThreshold:20},
  {code:'THR-B',   name:'Thread Black',                 category:'threads',      unit:'cones', sizeSpecific:false,balance:314, lowStockThreshold:20},
  {code:'THR-C',   name:'Thread Cream',                 category:'threads',      unit:'cones', sizeSpecific:false,balance:254, lowStockThreshold:20},
  {code:'THR-SG',  name:'Thread Slate Gray',            category:'threads',      unit:'cones', sizeSpecific:false,balance:124, lowStockThreshold:20},
  {code:'THR-SB',  name:'Thread Slate Blue (40/2)',     category:'threads',      unit:'cones', sizeSpecific:false,balance:0,   lowStockThreshold:20},
  {code:'THR-CB',  name:'Thread Chocolate Brown',       category:'threads',      unit:'cones', sizeSpecific:false,balance:0,   lowStockThreshold:20},
  {code:'THR-LB',  name:'Thread Light Brown',           category:'threads',      unit:'cones', sizeSpecific:false,balance:0,   lowStockThreshold:20},
  {code:'THR-DB',  name:'Thread Dark Brown',            category:'threads',      unit:'cones', sizeSpecific:false,balance:0,   lowStockThreshold:20},
  {code:'THR-MR',  name:'Thread Maroon',                category:'threads',      unit:'cones', sizeSpecific:false,balance:0,   lowStockThreshold:20},
  {code:'THR-LG',  name:'Thread Light Gray',            category:'threads',      unit:'cones', sizeSpecific:false,balance:101, lowStockThreshold:20},
  {code:'THR-DG',  name:'Thread Dark Gray',             category:'threads',      unit:'cones', sizeSpecific:false,balance:198, lowStockThreshold:20},
  {code:'THR-CC',  name:'Thread Cora Color',            category:'threads',      unit:'cones', sizeSpecific:false,balance:226, lowStockThreshold:20},
  {code:'THR-FG',  name:'Thread Forest Green',          category:'threads',      unit:'cones', sizeSpecific:false,balance:101, lowStockThreshold:20},
  {code:'THR-GR',  name:'Thread Green',                 category:'threads',      unit:'cones', sizeSpecific:false,balance:138, lowStockThreshold:20},
  {code:'THR-MG',  name:'Thread Military Green',        category:'threads',      unit:'cones', sizeSpecific:false,balance:53,  lowStockThreshold:20},
  {code:'THR-NB',  name:'Thread Navy Blue',             category:'threads',      unit:'cones', sizeSpecific:false,balance:129, lowStockThreshold:20},
  {code:'THR-BG',  name:'Thread Burgundy',              category:'threads',      unit:'cones', sizeSpecific:false,balance:217, lowStockThreshold:20},
  {code:'THR-WN',  name:'Thread Water Nylon Cone',      category:'threads',      unit:'cones', sizeSpecific:false,balance:93,  lowStockThreshold:20},
];
const CAT_LABELS={
  neck_labels:'Neck Labels',sleeve_labels:'Sleeve & Hem Labels',hangtags:'Hangtags & Cap Labels',
  patches:'Patches',bottom_labels:'Bottom Labels',metal_trims:'Metal Trims',twill_tape:'Twill Tape',
  packaging:'Packaging',drawstring:'Drawstring & Elastic',neck_rib:'Neck Rib',
  bundle_tag:'Bundle Tags',zips:'Zips',threads:'Threads',
};
const CAT_ORDER=['neck_labels','sleeve_labels','hangtags','patches','bottom_labels','metal_trims','twill_tape','packaging','drawstring','neck_rib','bundle_tag','zips','threads'];
const CAT_PREFIX={
  neck_labels:'NL',sleeve_labels:'SL',hangtags:'HT',patches:'PT',bottom_labels:'BL',
  metal_trims:'BT',twill_tape:'TT',packaging:'PKG',drawstring:'DS',neck_rib:'NR',
  bundle_tag:'BG',zips:'ZP',threads:'TH'
};
function _allCats(){
  const dyn=allStoreCategories.map(c=>c.key).filter(k=>!CAT_LABELS[k]);
  return[...CAT_ORDER,...dyn];
}
function _catLabel(key){
  if(CAT_LABELS[key])return CAT_LABELS[key];
  const c=allStoreCategories.find(x=>x.key===key);
  return c?c.label:key;
}
function _catPrefix(key){
  if(CAT_PREFIX[key])return CAT_PREFIX[key];
  const c=allStoreCategories.find(x=>x.key===key);
  if(c&&c.prefix)return c.prefix;
  return(key||'').split('_').map(w=>w.slice(0,1)).join('').toUpperCase()||'IT';
}
function _slugifyCat(s){return(s||'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,40);}
function _suggestNextCode(prefix){
  if(!prefix)return'';
  const re=new RegExp('^'+prefix.replace(/[.*+?^${}()|[\\]\\\\]/g,'\\$&')+'(\\d+)','i');
  let max=0;
  for(const it of allItems){const m=(it.code||'').match(re);if(m){const n=parseInt(m[1],10);if(n>max)max=n;}}
  return prefix+String(max+1).padStart(2,'0');
}

// ── Helpers ──
function _storeInventoryOldHtml(){
  const lowStock=allItems.filter(i=>getStatus(i)!=='green');
  const cats=_allCats();
  const catCounts={};
  for(const c of cats)catCounts[c]=0;
  for(const it of allItems)if(it.category&&catCounts[it.category]!=null)catCounts[it.category]++;
  let h=`<div class="page-head" style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px">
    <div><div class="page-title">Inventory</div><div class="page-sub">${allItems.length} items across ${cats.length} categories</div></div>
    <button class="btn-primary" style="width:auto;padding:10px 18px" onclick="window.showAddItemForm()">+ Add Item</button>
  </div>`;
  // Custom categories (anything not in CAT_LABELS) live in store_categories.
  // When that read fails the chips for them just aren't drawn — which reads
  // as "the category was deleted", not as "the list didn't load".
  const catErr=_storeLoadFailed('store_categories');
  if(catErr){
    h+=`<div class="card" style="border-left:3px solid var(--amber);margin-bottom:14px">
      <div style="font-size:13px;font-weight:700;margin-bottom:4px">Custom categories could not be loaded</div>
      <div style="font-size:12px;color:var(--muted)">Only the built-in categories are listed below. Any category added in-app is missing from the filters until this loads. — ${_ilEsc((catErr&&catErr.message)||'unknown error')}</div>
    </div>`;
  }
  if(lowStock.length){
    h+=`<div class="card" style="border-left:3px solid #dc2626;margin-bottom:16px">
      <div class="card-title">⚠ Low / Out of Stock (${lowStock.length} items)</div>
      ${lowStock.map(i=>`<div class="info-row"><span><strong>${i.code}</strong> — ${i.name}</span><span class="badge badge-${getStatus(i)}">${getBalance(i)} ${i.unit}</span></div>`).join('')}
    </div>`;
  }
  const chip=(key,label,count,active)=>`<button onclick="window.invSetCat('${key}')" style="padding:6px 12px;border:1px solid ${active?'var(--dark)':'var(--border)'};border-radius:999px;background:${active?'var(--dark)':'var(--surface)'};color:${active?'var(--on-dark)':'var(--text)'};font-size:13px;cursor:pointer;font-family:inherit;font-weight:${active?'600':'500'}">${label}${count!=null?` <span style="opacity:.7;font-weight:400">${count}</span>`:''}</button>`;
  let chipsHTML=chip('all','All',allItems.length,_invFilterCat==='all');
  for(const c of cats){
    if(!catCounts[c])continue;
    chipsHTML+=chip(c,_catLabel(c),catCounts[c],_invFilterCat===c);
  }
  h+=`<div class="card" style="margin-bottom:14px;padding:12px">
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <div style="display:flex;gap:6px;flex-wrap:wrap;flex:1;min-width:0">${chipsHTML}</div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <input id="inv-search" placeholder="Search code or name…" value="${_invSearchQ.replace(/"/g,'&quot;')}" oninput="window.invSetSearch(this.value)" style="padding:7px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;font-family:inherit;outline:none;min-width:180px">
        <select onchange="window.invSetSort(this.value)" style="padding:7px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;font-family:inherit;outline:none;background:var(--surface)">
          ${[['category','Sort: by category'],['az','A → Z'],['za','Z → A'],['low','Stock low → high'],['recent','Recently added']].map(([v,l])=>`<option value="${v}"${_invSort===v?' selected':''}>${l}</option>`).join('')}
        </select>
      </div>
    </div>
  </div>`;
  let list=allItems.slice();
  if(_invFilterCat!=='all')list=list.filter(i=>i.category===_invFilterCat);
  if(_invSearchQ){const q=_invSearchQ.toLowerCase();list=list.filter(i=>(i.code||'').toLowerCase().includes(q)||(i.name||'').toLowerCase().includes(q));}
  if(_invSort==='az')list.sort((a,b)=>(a.name||'').localeCompare(b.name||''));
  else if(_invSort==='za')list.sort((a,b)=>(b.name||'').localeCompare(a.name||''));
  else if(_invSort==='low')list.sort((a,b)=>getBalance(a)-getBalance(b));
  else if(_invSort==='recent')list.sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
  const cardHTML=(item)=>{const s=getStatus(item),b=getBalance(item);const img=item.imageUrl?`<div onclick="window._invImgPreview('${item.imageUrl}','${(item.code||'').replace(/'/g,'')}')" style="width:42px;height:42px;border-radius:6px;background:url('${item.imageUrl}') center/cover no-repeat,#fafafa;border:1px solid var(--border);flex-shrink:0;cursor:zoom-in"></div>`:'';return`<div class="item-card status-${s}">
    <div style="display:flex;gap:8px;align-items:flex-start">
      ${img}
      <div style="min-width:0;flex:1">
        <div class="item-code">${item.code}</div>
        <div class="item-name">${item.name}</div>
      </div>
    </div>
    <div class="item-bal ${s}">${b} <span style="font-size:13px;font-weight:400">${item.unit}</span></div>
    ${item.sizeSpecific?`<div class="item-sizes">${formatSizes(item)}</div>`:''}
    <div style="margin-top:8px;display:flex;align-items:center;gap:6px;flex-wrap:wrap">
      <span class="badge badge-${s}">${s==='green'?'In Stock':s==='amber'?'Low Stock':'Out of Stock'}</span>
      <button onclick="window.editStoreItem('${item.code}')" style="padding:3px 8px;background:none;border:1px solid var(--border);border-radius:6px;font-size:12px;cursor:pointer;font-family:inherit;color:var(--muted)" onmouseenter="this.style.borderColor='var(--dark)'" onmouseleave="this.style.borderColor='var(--border)'">Edit</button>
      <button onclick="window.deleteStoreItem('${item.code}')" class="btn-danger" style="padding:3px 8px;font-size:12px">Delete</button>
    </div>
  </div>`;};
  if(!list.length){
    h+=`<div class="empty" style="padding:24px;text-align:center">No items match this filter.</div>`;
  }else if(_invSort==='category'){
    for(const cat of cats){
      const items=list.filter(i=>i.category===cat);
      if(!items.length)continue;
      h+=`<div class="section-title">${_catLabel(cat)}</div><div class="item-grid">${items.map(cardHTML).join('')}</div>`;
    }
    const orphans=list.filter(i=>!cats.includes(i.category));
    if(orphans.length){
      h+=`<div class="section-title">Uncategorised</div><div class="item-grid">${orphans.map(cardHTML).join('')}</div>`;
    }
  }else{
    h+=`<div class="item-grid">${list.map(cardHTML).join('')}</div>`;
  }
  return h+'<div style="height:80px"></div>';
}

window._invImgPreview=function(url,code){
  document.getElementById('_inv-img-lb')?.remove();
  const lb=document.createElement('div');
  lb.id='_inv-img-lb';
  lb.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:2400;display:flex;align-items:center;justify-content:center;padding:24px;cursor:zoom-out';
  lb.onclick=()=>lb.remove();
  lb.innerHTML=`<div style="max-width:90vw;max-height:85vh;display:flex;flex-direction:column;align-items:center;gap:8px"><img src="${url}" style="max-width:100%;max-height:80vh;object-fit:contain;border-radius:8px;background:var(--surface)"><div style="color:var(--on-dark);font-size:13px">${code||''}</div></div>`;
  document.body.appendChild(lb);
};
window.invSetCat=function(c){_invFilterCat=c;const m=document.getElementById('main-content');if(m)m.innerHTML=_storeInventoryOldHtml();};
window.invSetSearch=function(v){
  _invSearchQ=v||'';
  clearTimeout(window._invSearchTo);
  window._invSearchTo=setTimeout(()=>{
    const m=document.getElementById('main-content');if(m){m.innerHTML=_storeInventoryOldHtml();const i=document.getElementById('inv-search');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length);}}
  },180);
};
window.invSetSort=function(v){_invSort=v;const m=document.getElementById('main-content');if(m)m.innerHTML=_storeInventoryOldHtml();};

function renderStoreReceive(){
  _rcvNewMode=false;
  const opts=`<option value="__new__" style="font-weight:700;color:var(--accent-success)">+ New item — not in inventory yet</option>`+
    allItems.map(i=>`<option value="${i.code}">${i.code} — ${i.name}</option>`).join('');
  return`<div class="page-head"><div class="page-title">Receive stock with no bill</div></div>
  <div class="card">
    <div style="font-size:14px;color:var(--muted);margin-bottom:12px">Bought it? Use <b>Record purchase</b> in Accounts instead. It adds the stock for you.</div>
    <div oninput="window.storeTwinClear()">
    <div class="form-grid">
      <div class="field"><label>Item *</label><select id="rcv-item" onchange="window.onRcvItemChange()">${opts}</select></div>
      <div class="field"><label for="rcv-nobill">Why no bill? *</label><select id="rcv-nobill"><option value="">Pick one</option>${SS_NO_BILL.map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select></div>
      <div class="field"><label>Supplier / source</label><input id="rcv-supplier" placeholder="Optional"></div>
      <div class="field"><label>Date</label><input id="rcv-date" type="date" value="${todayStr()}"></div>
      <div class="field"><label>Received By</label><input value="${session.name}" readonly></div>
      <div class="field" style="grid-column:1/-1"><label>Notes</label>
        <textarea id="rcv-notes" rows="2" style="padding:9px 11px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface-2);font-family:inherit;outline:none;width:100%;resize:vertical" placeholder="Optional"></textarea>
      </div>
    </div>
    <div id="rcv-new-wrap" style="margin-top:12px"></div>
    <div id="rcv-qty-wrap" style="margin-top:12px"></div>
    </div>
    <div id="rcv-twin"></div>
    <button class="btn-primary" id="rcv-save" style="margin-top:12px" onclick="window.submitReceive()">Save receipt</button>
  </div>
  <div class="card" id="rcv-recent" style="margin-top:12px"></div><div style="height:80px"></div>`;
}

// ── The two doors ── Receive (no bill) and an Accounts purchase both add stock. Before either saves, the last days of the log are read for the
// same item and quantity, from the other door or from this one (js/store-stock-core.js ssTwins). It asks, it never blocks. `read` false: the log could not be
// read just now, so only the rows this page already has were looked at, and the save says so.
async function _storeRecentIn(){
  const since=Date.now()-(SS_TWIN_DAYS+1)*864e5,by={};
  (allTransactions||[]).forEach((t,i)=>{if(t&&t.type==='received'&&Number(t.ts)>=since)by[t._id||'m'+i]=t;});
  let read=true,timer;
  try{
    const q=_fsRunQuery('store_transactions',{from:[{collectionId:'store_transactions'}],where:{fieldFilter:{field:{fieldPath:'ts'},op:'GREATER_THAN_OR_EQUAL',value:fsVal(since)}},orderBy:[{field:{fieldPath:'ts'},direction:'DESCENDING'}],limit:2000});
    (await Promise.race([q,new Promise((_,no)=>{timer=setTimeout(()=>no(new Error('too slow')),8000);})])).forEach(t=>{if(t.type==='received')by[t._id]=t;});
  }catch(e){read=false;console.warn('two doors: the stock log could not be read',e);}
  finally{clearTimeout(timer);}
  return{rows:Object.values(by),read};
}
const _STORE_UNCHECKED=' The double entry check could not read the stock log.';
const _storeDay=d=>{const t=new Date(typeof d==='string'?d+'T00:00:00':d);return isNaN(t)?String(d||''):t.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});};
let _storeTwin=null;   // the warning on screen: {box, actions(), hits, door, go(reason)}
function _storeTwinHtml(o,ask){
  const buy=o.door==='purchase';
  const list=o.hits.map(h=>{
    const it=allItems.find(i=>i.code===h.itemCode)||{},r=h.row,sized=!!it.sizeSpecific;
    return`<div style="font-weight:700">⚠ Looks like this was already added by ${r.acctEntryId?'a purchase':'Receive'} on ${_ilEsc(_storeDay(r.date||r.ts))} (same item, same ${sized?'total ':''}quantity)</div>
      <div style="margin:4px 0 10px">${_ilEsc(it.name||h.itemCode)}, ${h.qty} ${_ilEsc(it.unit||r.unit||'')}${sized?' in total (the size split may differ)':''}${r.supplier?', from '+_ilEsc(r.supplier):''}${r.noBill?', no bill: '+_ilEsc(ssNoBillLabel(r.noBill)):''}.</div>`;
  }).join('');
  const again=buy&&o.hits.every(h=>h.row.acctEntryId);   // the same purchase typed twice: the money would be there twice too
  const why=again?'Saving this purchase would add the stock and the money again.':buy?'Saving this purchase would add the stock again.':'If it is the same delivery, adding it again counts the stock twice.';
  const foot=ask
    ?`<div class="field" style="margin-top:10px"><label for="twin-reason">Why is this a different delivery? *</label><input id="twin-reason" maxlength="200" placeholder="e.g. second lot came the next day"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button type="button" class="btn-outline" onclick="window.storeTwinAct('back')" style="min-height:44px">Back</button><button type="button" class="btn-primary" style="width:auto;margin:0;min-height:44px" onclick="window.storeTwinAct('add')">Add anyway</button></div>`
    :`<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button type="button" id="twin-same" class="btn-primary" style="width:auto;margin:0;min-height:44px" onclick="window.storeTwinAct('same')">Same delivery, don't add</button><button type="button" class="btn-outline" style="min-height:44px" onclick="window.storeTwinAct('ask')">Different delivery, add anyway</button></div>
      ${buy&&!again?`<div style="margin-top:10px">Tip: to record only the money, clear the item code on that line. A line without a code adds no stock.</div>`:''}`;
  return`<div role="alert" style="margin-top:12px;padding:14px;border:1px solid var(--accent-warning);border-radius:10px;background:var(--accent-warning-soft);color:var(--text);font-size:14px;line-height:1.5">${list}<div>${why}</div>${foot}</div>`;
}
function _storeTwinDraw(ask){
  const o=_storeTwin,box=o&&document.getElementById(o.box);if(!box)return;
  box.innerHTML=_storeTwinHtml(o,ask);
  const a=o.actions();if(a)a.style.display='none';
  const f=document.getElementById(ask?'twin-reason':'twin-same');if(f&&f.focus)f.focus();
  if(box.scrollIntoView)box.scrollIntoView({block:'nearest'});
}
function _storeTwinShow(o){_storeTwin=o;_storeTwinDraw(false);}
window.storeTwinClear=function(){
  const o=_storeTwin;if(!o)return;_storeTwin=null;
  const box=document.getElementById(o.box);if(box)box.innerHTML='';
  const a=o.actions();if(a)a.style.display='';
};
window.storeTwinAct=function(act){
  const o=_storeTwin;if(!o)return;
  if(act==='ask'||act==='back'){_storeTwinDraw(act==='ask');return;}
  if(act==='same'){window.storeTwinClear();showToast('Nothing was added.');return;}
  const reason=(document.getElementById('twin-reason')?.value||'').trim();
  if(reason.length<5){showToast('Say in a few words why this is a different delivery.',true);return;}
  window.storeTwinClear();
  return o.go(reason);
};

let _rcvRecent=null;   // {at, rows, read}: what the check looks at, for the table under the form
async function _rcvRecentPaint(){
  const box=document.getElementById('rcv-recent');if(!box)return;
  const code=()=>document.getElementById('rcv-item')?.value;
  const draw=body=>{box.innerHTML=`<div style="font-size:14px;font-weight:600;margin-bottom:8px">Recent stock in for this item</div>${body}`;};
  if(code()==='__new__'){draw('<div style="font-size:14px;color:var(--muted)">A new item has nothing to match, so it is not checked.</div>');return;}
  if(!_rcvRecent||Date.now()-_rcvRecent.at>60000){
    draw('<div style="font-size:14px;color:var(--muted)">Reading the stock log…</div>');
    const got=await _storeRecentIn();_rcvRecent={at:Date.now(),...got};
    if(code()==='__new__')return;
  }
  const rows=ssNetReceived(_rcvRecent.rows).filter(r=>r.itemCode===code()&&Date.now()-Number(r.ts)<=SS_TWIN_DAYS*864e5).sort((a,b)=>b.ts-a.ts);
  const warn=_rcvRecent.read?'':'<div style="font-size:14px;color:var(--accent-warning);margin-bottom:8px">The stock log could not be read just now, so this may not be complete.</div>';
  draw(warn+(rows.length?rows.map(r=>`<div class="info-row"><span>${_ilEsc(_storeDay(r.date||r.ts))} · ${r.acctEntryId?'Purchase':'Receive'}${r.supplier?' · '+_ilEsc(r.supplier):''}${r.noBill?' · '+_ilEsc(ssNoBillLabel(r.noBill)):''}</span><b style="white-space:nowrap;padding-left:12px">${r.qty} ${_ilEsc(r.unit||'')}</b></div>`).join('')
    :`<div style="font-size:14px;color:var(--muted)">Nothing was added in the last ${SS_TWIN_DAYS} days.</div>`));
}

function _rcvCatOptions(selected){
  const items=_allCats().map(k=>`<option value="${k}"${k===selected?' selected':''}>${_catLabel(k)}</option>`).join('');
  return`<option value="">— pick category —</option>${items}<option value="__new_cat__" style="font-weight:700;color:var(--accent-success)">+ New category…</option>`;
}

function _rcvUnitOptions(selected){
  const units=['pcs','meters','kg','grams','cones','packets','100pc bundles'];
  const opts=units.map(u=>`<option value="${u}"${u===selected?' selected':''}>${u}</option>`).join('');
  return`<option value="">— pick unit —</option>${opts}<option value="__custom__">Custom…</option>`;
}

function _renderRcvNewForm(){
  return`<div style="background:var(--accent-success-soft);border:1px solid var(--accent-success);border-radius:10px;padding:14px;margin-bottom:6px">
    <div style="font-weight:700;font-size:14px;color:var(--accent-success);margin-bottom:10px">New item — will be added to Inventory</div>
    <div class="form-grid">
      <div class="field"><label>Category *</label>
        <select id="rcvn-cat" onchange="window.onRcvNewCatChange()">${_rcvCatOptions('')}</select>
      </div>
      <div class="field"><label>Code *</label>
        <input id="rcvn-code" placeholder="Pick category first" style="text-transform:uppercase">
        <div style="font-size:11px;color:var(--muted);margin-top:3px">Auto-suggested from category. Edit if needed.</div>
      </div>
      <div class="field" style="grid-column:1/-1"><label>Item Name *</label>
        <input id="rcvn-name" placeholder="e.g. New Patch Label Black">
      </div>
      <div class="field" style="grid-column:1/-1">
        <label>Image <span style="font-weight:400;color:var(--muted)">(optional)</span></label>
        <div style="display:flex;gap:10px;align-items:center">
          <div id="rcvn-img-preview" style="width:54px;height:54px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2);flex-shrink:0;display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:11px">No image</div>
          <input type="file" id="rcvn-img-file" accept="image/*" style="font-size:12px;font-family:inherit" onchange="window._rcvOnImgPick(this)">
          <input type="hidden" id="rcvn-img-url" value="">
          <input type="hidden" id="rcvn-img-status" value="ready">
        </div>
      </div>
      <div class="field"><label>Unit *</label>
        <select id="rcvn-unit" onchange="window.onRcvNewUnitChange()">${_rcvUnitOptions('pcs')}</select>
      </div>
      <div class="field" id="rcvn-custom-unit-wrap" style="display:none"><label>Custom unit</label>
        <input id="rcvn-custom-unit" placeholder="e.g. rolls">
      </div>
      <div class="field"><label>Low-stock threshold</label>
        <input id="rcvn-thresh" type="number" min="0" value="200">
        <div style="font-size:11px;color:var(--muted);margin-top:3px">Default 200 — change anytime in Inventory.</div>
      </div>
      <div class="field" style="display:flex;align-items:center;gap:8px;padding-top:22px">
        <input type="checkbox" id="rcvn-sized" onchange="window.onRcvSizedToggle()" style="width:auto;margin:0">
        <label for="rcvn-sized" style="margin:0;cursor:pointer;font-size:14px">Size-specific item</label>
      </div>
      <div class="field" id="rcvn-sizes-wrap" style="grid-column:1/-1;display:none"><label>Sizes (comma-separated, e.g. XS,S,M,L,XL)</label>
        <input id="rcvn-sizes-list" placeholder="XS,S,M,L,XL" oninput="window.onRcvSizedListChange()">
      </div>
    </div>
  </div>`;
}

window._rcvOnImgPick=async function(input){
  const file=input.files&&input.files[0];if(!file)return;
  const status=document.getElementById('rcvn-img-status');
  const preview=document.getElementById('rcvn-img-preview');
  const urlField=document.getElementById('rcvn-img-url');
  if(status)status.value='uploading';
  if(preview){preview.style.background='#fafafa';preview.textContent='Uploading…';preview.style.color='#999';}
  try{
    const url=await uploadToCloudinary(file);
    if(urlField)urlField.value=url;
    if(preview){preview.textContent='';preview.style.backgroundImage=`url('${url}')`;preview.style.backgroundSize='cover';preview.style.backgroundPosition='center';}
    if(status)status.value='ready';
  }catch(e){
    if(status)status.value='error';
    if(preview){preview.textContent='Failed';preview.style.color='#dc2626';}
    showToast('Upload failed: '+e.message,true);
  }
};

function onRcvItemChange(){
  const code=document.getElementById('rcv-item')?.value;
  const newWrap=document.getElementById('rcv-new-wrap');
  const wrap=document.getElementById('rcv-qty-wrap');
  if(!wrap||!newWrap)return;
  window.storeTwinClear();_rcvRecentPaint();
  if(code==='__new__'){
    _rcvNewMode=true;
    newWrap.innerHTML=_renderRcvNewForm();
    wrap.innerHTML=`<div class="field"><label>Qty received · Pick category & unit first</label>
      <input type="number" id="rcv-flat" min="0" placeholder="0" disabled style="background:var(--surface-2)"></div>`;
    return;
  }
  _rcvNewMode=false;
  newWrap.innerHTML='';
  const item=allItems.find(i=>i.code===code);if(!item)return;
  if(item.sizeSpecific){
    wrap.innerHTML=`<div class="field"><label>Qty received per size (${item.unit})</label>
      <div class="size-grid">${Object.keys(item.sizes||{}).map(sz=>`<div class="size-field"><label>${sz}</label>
        <input type="number" min="0" placeholder="0" id="rcv-${safeId(sz)}">
        <div class="stk">Stk: ${item.sizes[sz]||0}</div></div>`).join('')}</div></div>`;
  }else{
    wrap.innerHTML=`<div class="field"><label>Qty received (${item.unit}) · Current stock: ${getBalance(item)}</label>
      <input type="number" id="rcv-flat" min="0" placeholder="0"></div>`;
  }
}

window.onRcvNewCatChange=function(){
  const sel=document.getElementById('rcvn-cat');
  if(!sel)return;
  const v=sel.value;
  if(v==='__new_cat__'){
    sel.value='';
    window.openNewCategoryDialog((newKey)=>{
      const sel2=document.getElementById('rcvn-cat');
      if(!sel2)return;
      sel2.innerHTML=_rcvCatOptions(newKey);
      sel2.value=newKey;
      window.onRcvNewCatChange();
    });
    return;
  }
  if(!v)return;
  const codeEl=document.getElementById('rcvn-code');
  if(codeEl&&!codeEl.dataset.userTouched){
    codeEl.value=_suggestNextCode(_catPrefix(v));
  }
  if(codeEl){codeEl.addEventListener('input',()=>{codeEl.dataset.userTouched='1';},{once:true});}
  _refreshRcvNewQty();
};

window.onRcvNewUnitChange=function(){
  const sel=document.getElementById('rcvn-unit');if(!sel)return;
  const wrap=document.getElementById('rcvn-custom-unit-wrap');
  if(wrap)wrap.style.display=sel.value==='__custom__'?'block':'none';
  _refreshRcvNewQty();
};

window.onRcvSizedToggle=function(){
  const cb=document.getElementById('rcvn-sized');
  const sw=document.getElementById('rcvn-sizes-wrap');
  if(sw)sw.style.display=cb&&cb.checked?'block':'none';
  _refreshRcvNewQty();
};

window.onRcvSizedListChange=function(){_refreshRcvNewQty();};

function _rcvNewUnit(){
  const u=document.getElementById('rcvn-unit')?.value||'';
  if(u==='__custom__')return(document.getElementById('rcvn-custom-unit')?.value||'').trim();
  return u;
}

function _refreshRcvNewQty(){
  const wrap=document.getElementById('rcv-qty-wrap');
  if(!wrap||!_rcvNewMode)return;
  const unit=_rcvNewUnit()||'units';
  const sized=document.getElementById('rcvn-sized')?.checked;
  if(sized){
    const list=(document.getElementById('rcvn-sizes-list')?.value||'').split(',').map(s=>s.trim()).filter(Boolean);
    if(!list.length){wrap.innerHTML=`<div class="field"><label>Qty received · enter size list above</label><input type="number" disabled style="background:var(--surface-2)" placeholder="0"></div>`;return;}
    wrap.innerHTML=`<div class="field"><label>Qty received per size (${_gpEsc(unit)})</label>
      <div class="size-grid">${list.map(sz=>`<div class="size-field"><label>${_gpEsc(sz)}</label>
        <input type="number" min="0" placeholder="0" id="rcv-${safeId(sz)}">
        <div class="stk">New</div></div>`).join('')}</div></div>`;
  }else{
    wrap.innerHTML=`<div class="field"><label>Qty received (${_gpEsc(unit)})</label>
      <input type="number" id="rcv-flat" min="0" placeholder="0"></div>`;
  }
}

// The new item as typed, with no stock. Receive adds the quantity below; a purchase (store-accounts.js) posts its own.
function _rcvNewItemFields(){
  const v=k=>(document.getElementById(k)?.value||'').trim();
  const cat=v('rcvn-cat');
  const code=v('rcvn-code').toUpperCase();
  const name=v('rcvn-name');
  const unit=_rcvNewUnit();
  const thresh=_parseThreshold(document.getElementById('rcvn-thresh')?.value,_STORE_DEFAULT_LOW);
  const sized=document.getElementById('rcvn-sized')?.checked;
  const imgStatus=document.getElementById('rcvn-img-status')?.value;
  const imageUrl=document.getElementById('rcvn-img-url')?.value||'';
  if(imgStatus==='uploading')throw new Error('Image still uploading…');
  if(!cat||cat==='__new_cat__')throw new Error('Pick a category for the new item.');
  if(!code)throw new Error('New item code is required.');
  if(!name)throw new Error('New item name is required.');
  if(!unit)throw new Error('Pick a unit for the new item.');
  if(allItems.some(i=>(i.code||'').toUpperCase()===code))throw new Error('Code '+code+' already exists.');
  const item={code,name,category:cat,unit,lowStockThreshold:thresh,sizeSpecific:!!sized,imageUrl,createdBy:session.name,createdAt:Date.now()};
  if(sized){
    const list=(document.getElementById('rcvn-sizes-list')?.value||'').split(',').map(s=>s.trim()).filter(Boolean);
    if(!list.length)throw new Error('List sizes for the new item.');
    item.sizes=Object.fromEntries(list.map(sz=>[sz,0]));
  }else item.balance=0;
  return item;
}
// An item with no stock yet, created by a purchase line just before the purchase is saved. The same item again (a lost answer, pressed twice) is fine.
async function _storeAddEmptyItem(item){
  const ref=doc(db,'store_items',item.code);
  await runTransaction(db,async tx=>{
    const d=await tx.get(ref),was=d.exists()?d.data():null;
    if(was&&!(was.createdAt===item.createdAt&&was.createdBy===item.createdBy))throw new Error('Code '+item.code+' already exists.');
    if(!was)tx.set(ref,_storeClean(item));
  });
  if(!allItems.some(i=>i.code===item.code))allItems.push({...item,_id:item.code});
  await logActivity('Item added via purchase',`${item.code} — ${item.name} (${_catLabel(item.category)})`);
}
async function _rcvCreateNewItem(){
  const item=_rcvNewItemFields();
  let totalQty=0;
  if(item.sizeSpecific){
    const sizes={};let any=false;
    for(const sz of Object.keys(item.sizes)){
      const qv=parseFloat(document.getElementById('rcv-'+safeId(sz))?.value)||0;
      sizes[sz]=qv;if(qv){any=true;totalQty+=qv;}
    }
    if(!any)throw new Error('Enter qty for at least one size.');
    item.sizes=sizes;
  }else{
    const qv=parseFloat(document.getElementById('rcv-flat')?.value)||0;
    if(!qv)throw new Error('Enter quantity received.');
    item.balance=qv;totalQty=qv;
  }
  return{item,totalQty};
}

// ── Every change of stock by an issue or a receipt goes through here ──
// One transaction: it reads the items (and the PO and its issue request, when named) as they are NOW, judge() works on those copies
// and says what moved, and the stock, the movements and the request are saved together or not at all. This page's own copy of an item
// can be old: writing it back put stock back that somebody else had just issued.
// judge(live) changes live.items[code] and gives {moves:[...], req?:{fields to change}, short?:[...]}. It throws to refuse everything.
// o.opKey (js/store-stock-core.js) names the action: its movements get the ids opKey-0, opKey-1... and if opKey-0 is already in the log the
// action already happened (a retry after an unclear failure, a second press, a reload): nothing is written and the result says dup:true.
let _storeBusy=false;
const _storeAttempts={};   // intent -> attempt id, kept until that action has landed (ssAttempt)
async function _storeOnce(fn){
  if(_storeBusy){showToast('Still saving. Please wait.');return;}
  _storeBusy=true;
  try{return await fn();}finally{_storeBusy=false;}
}
const _storeNum=v=>Math.round((parseFloat(v)||0)*1e6)/1e6;
const _storeNewId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const _storeClean=o=>JSON.parse(JSON.stringify(o,(k,v)=>v===undefined?null:v));
const _storePoOf=id=>(typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).find(p=>p.id===id)||allActivePOs.find(p=>p.id===id)||null;
const _storePoCancelled=po=>!!po&&po.poStatus==='cancelled';
function _storeHold(code,item){const i=allItems.findIndex(x=>x.code===code);if(i>=0)allItems[i]={...item,_id:code};}
async function _storeStockTx(codes,o,judge){
  let out=null,seen={};
  try{
    await runTransaction(db,async tx=>{
      const refs={},live={items:{},req:null,po:null};
      for(const c of new Set(codes)){refs[c]=doc(db,'store_items',c);const d=await tx.get(refs[c]);if(d.exists())live.items[c]=d.data();}
      seen=Object.fromEntries(Object.entries(live.items).map(([c,it])=>[c,{...it}]));
      if(o.opKey&&(await tx.get(doc(db,'store_transactions',ssMoveId(o.opKey,0)))).exists()){out={items:{},moves:[],short:[],req:null,dup:true};return;}
      const reqRef=o.reqId?doc(db,'po_issue_requests',o.reqId):null;
      if(reqRef){const d=await tx.get(reqRef);live.req=d.exists()?d.data():null;}
      if(o.poId){
        const mine=_storePoOf(o.poId),d=await tx.get(doc(db,'pos',o.poKey||mine&&(mine.fbKey||mine._id)||o.poId));
        live.po=d.exists()?d.data():mine;
        if(_storePoCancelled(live.po))throw new Error(o.poId+' is cancelled. Nothing was issued.');
      }
      const r=judge(live),moves=r.moves.map((m,i)=>({..._storeClean(m),_id:o.opKey?ssMoveId(o.opKey,i):_storeNewId()})),short=(r.short||[]).map(x=>({..._storeClean(x),_id:_storeNewId()}));
      const items={};moves.forEach(m=>{items[m.itemCode]=live.items[m.itemCode];});
      Object.entries(items).forEach(([c,it])=>{if(o.create)tx.set(refs[c],_storeClean(it));else tx.update(refs[c],it.sizeSpecific?{sizes:_storeClean(it.sizes)}:{balance:it.balance});});
      moves.forEach(({_id,...m})=>tx.set(doc(db,'store_transactions',_id),m));
      short.forEach(({_id,...x})=>tx.set(doc(db,'po_shortfalls',_id),x));
      const req=r.req?{...live.req,..._storeClean(r.req)}:null;
      if(req)tx.update(reqRef,_storeClean(r.req));
      out={items,moves,short,req};
    });
  }catch(e){
    Object.entries(seen).forEach(([c,it])=>_storeHold(c,it));   // the screen shows the stock as it is now
    throw e;
  }
  if(out.dup&&!o.create)Object.entries(seen).forEach(([c,it])=>_storeHold(c,it));   // it was already saved: show the stock as it is now
  Object.entries(out.items).forEach(([c,it])=>{if(o.create)allItems.push({...it,_id:c});else _storeHold(c,it);});
  allTransactions.unshift(...out.moves.slice().reverse());
  allPoShortfalls.push(...out.short);
  if(out.req){const i=allPoIssueRequests.findIndex(r=>r.id===o.reqId);if(i>=0)allPoIssueRequests[i]=out.req;}
  return out;
}

async function submitReceive(ok){
  const supplier=(document.getElementById('rcv-supplier')?.value||'').trim();
  const date=document.getElementById('rcv-date')?.value||todayStr();
  const notes=(document.getElementById('rcv-notes')?.value||'').trim();
  const noBill=document.getElementById('rcv-nobill')?.value||'';
  if(!ssNoBillLabel(noBill)){showToast('Pick why there is no bill.',true);return;}
  if(noBill==='other'&&!notes){showToast('Write the reason in Notes.',true);return;}
  const move=(item,qty,more)=>({type:'received',itemCode:item.code,itemName:item.name,supplier,date,notes,by:session.name,ts:Date.now(),qty,unit:item.unit,noBill,...more});
  if([...document.querySelectorAll('#rcv-qty-wrap input')].some(i=>parseFloat(i.value)<0)){showToast('A received quantity cannot be less than 0. To correct the stock, edit the item in Inventory.',true);return;}
  return _storeOnce(async()=>{
    try{
      if(_rcvNewMode){
        const{item,totalQty}=await _rcvCreateNewItem();
        await _storeStockTx([item.code],{create:true},live=>{
          if(live.items[item.code])throw new Error('Code '+item.code+' already exists.');
          live.items[item.code]=item;
          return{moves:[move(item,totalQty,{firstReceipt:true})]};
        });
        await logActivity('Item added via Receive',`${item.code} — ${item.name} (${_catLabel(item.category)})`);
        showToast(`${item.code} created & received ✓`);
        renderStoreSection('receive');
        return;
      }
      const code=document.getElementById('rcv-item')?.value;
      const item=allItems.find(i=>i.code===code);
      if(!item){showToast('Select an item.',true);return;}
      const add={};
      if(item.sizeSpecific){
        for(const sz of Object.keys(item.sizes||{})){const v=_storeNum(document.getElementById('rcv-'+safeId(sz))?.value);if(v)add[sz]=v;}
        if(!Object.keys(add).length){showToast('Enter qty for at least one size.',true);return;}
      }else{
        add['']=_storeNum(document.getElementById('rcv-flat')?.value);
        if(!add['']){showToast('Enter quantity received.',true);return;}
      }
      const total=_storeNum(Object.values(add).reduce((a,b)=>a+b,0)),lines=[{itemCode:code,qty:total}],sig=ssTwinSig(lines),anyway=ok&&ok.sig===sig?ok.reason:'';
      const intent=['receive',code,add,supplier,date,notes,session.name];   // names the receipt for a retry: the reasons stay out, so a changed reason is still the same receipt
      let read=true;
      if(!anyway&&!ssAttemptOpen(_storeAttempts,intent)){   // a retry after an unclear failure finds its own row by its id, further down
        const seen=await _storeRecentIn(),hits=ssTwins(seen.rows,lines,Date.now());read=seen.read;
        if(hits.length){_storeTwinShow({box:'rcv-twin',actions:()=>document.getElementById('rcv-save'),hits,door:'receive',go:reason=>submitReceive({reason,sig})});return;}
      }
      await _storeStockTx([code],{opKey:ssOpKey('rcv',ssAttempt(_storeAttempts,intent))},live=>{
        const it=live.items[code],st=ssStaleItem(item,it);
        if(!st.ok)throw new Error(st.why);
        const r=ssApplyDelta(it,it.sizeSpecific?add:add['']);
        if(!r.ok)throw new Error(r.why);
        live.items[code]=r.item;
        return{moves:[move(r.item,total,anyway?{twinReason:anyway}:{})]};
      });
      ssAttemptDone(_storeAttempts,intent);
      _rcvRecent=null;
      showToast('Stock received ✓'+(read?'':_STORE_UNCHECKED));
      _checkShortfallsOnReceive(code).catch(()=>{});
      renderStoreSection('receive');
    }catch(e){showToast('Error: '+(e.message||e),true);}
  });
}

window.openNewCategoryDialog=function(onCreated){
  document.getElementById('_cat-modal')?.remove();
  const modal=document.createElement('div');
  modal.id='_cat-modal';
  modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2200;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:var(--surface);border-radius:14px;width:100%;max-width:380px;box-shadow:0 12px 48px rgba(0,0,0,.25)">
    <div style="padding:14px 18px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
      <span style="font-weight:700;font-size:16px">New category</span>
      <button onclick="document.getElementById('_cat-modal').remove()" style="background:none;border:none;font-size:23px;cursor:pointer;color:var(--muted)">×</button>
    </div>
    <div style="padding:16px;display:grid;gap:10px">
      <div class="field"><label>Display label *</label>
        <input id="_cat-label" placeholder="e.g. Cardboard Boxes" oninput="window._catLabelChanged()">
      </div>
      <div class="field"><label>Code prefix *</label>
        <input id="_cat-prefix" placeholder="e.g. CB" maxlength="6" style="text-transform:uppercase">
        <div style="font-size:11px;color:var(--muted);margin-top:3px">Used to auto-generate item codes (CB01, CB02…).</div>
      </div>
      <div class="field"><label>Internal key</label>
        <input id="_cat-key" placeholder="auto" disabled style="background:var(--surface-2);color:var(--muted)">
      </div>
    </div>
    <div style="padding:0 16px 16px;display:flex;gap:8px;justify-content:flex-end">
      <button class="btn-outline" onclick="document.getElementById('_cat-modal').remove()">Cancel</button>
      <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" id="_cat-save">Create</button>
    </div>
  </div>`;
  document.body.appendChild(modal);
  document.getElementById('_cat-save').onclick=async()=>{
    const label=(document.getElementById('_cat-label')?.value||'').trim();
    const prefix=(document.getElementById('_cat-prefix')?.value||'').trim().toUpperCase();
    const key=_slugifyCat(label);
    if(!label)return showToast('Label is required.',true);
    if(!prefix)return showToast('Code prefix is required.',true);
    if(!key)return showToast('Could not derive a key from the label.',true);
    if(_allCats().includes(key))return showToast('That category already exists.',true);
    try{
      const payload={key,label,prefix,createdBy:session.name,createdAt:Date.now()};
      await fsSet('store_categories',key,payload);
      allStoreCategories.push(payload);
      document.getElementById('_cat-modal').remove();
      showToast('Category added ✓');
      if(typeof onCreated==='function')onCreated(key);
    }catch(e){showToast('Save failed: '+e.message,true);}
  };
};

window._catLabelChanged=function(){
  const lbl=document.getElementById('_cat-label')?.value||'';
  const keyEl=document.getElementById('_cat-key');
  const prefEl=document.getElementById('_cat-prefix');
  if(keyEl)keyEl.value=_slugifyCat(lbl);
  if(prefEl&&!prefEl.dataset.userTouched){
    const words=lbl.trim().split(/\s+/).filter(Boolean);
    let p='';
    if(words.length>=2)p=(words[0][0]+words[1][0]).toUpperCase();
    else if(words.length===1)p=words[0].slice(0,2).toUpperCase();
    prefEl.value=p;
  }
  if(prefEl)prefEl.addEventListener('input',()=>{prefEl.dataset.userTouched='1';},{once:true});
};

function _miRowCells(l,idx){
  const item=allItems.find(i=>i.code===l.itemCode);
  const sized=!!(item&&item.sizeSpecific);
  const opts=allItems.map(i=>`<option value="${i.code}"${i.code===l.itemCode?' selected':''}>${i.code} — ${i.name}</option>`).join('');
  const G='var(--green)',R='var(--red)';
  let stockCell='—',qtyCell='';
  if(sized){
    // Size-specific label: show total stock, and one qty box per size so a
    // single row issues e.g. S=10 M=20 — each logged as its own sized movement.
    const szKeys=Object.keys(item.sizes||{});
    const total=getBalance(item);
    stockCell=`<span style="color:${total>0?G:R}">${total}</span>`;
    qtyCell=`<div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end">${szKeys.map(sz=>{
      const av=_storeNum(item.sizes[sz]);
      const v=(l.sizeQtys&&l.sizeQtys[sz]!=null)?l.sizeQtys[sz]:'';
      return`<div style="display:flex;flex-direction:column;align-items:center;gap:2px">
        <span style="font-size:11px;font-weight:700;color:var(--muted)">${sz}<span style="font-weight:400;color:var(--muted)"> ·${av}</span></span>
        <input type="number" min="0" value="${v}" placeholder="0" ${av>0?'':'disabled'} style="width:50px;padding:4px;border:1px solid ${av>0?'var(--border)':'#eee'};border-radius:6px;font-size:13px;text-align:center" onchange="window._miChangeSizeQty(${idx},'${sz}',this.value)"></div>`;
    }).join('')}</div>`;
  }else{
    const stock=item?getBalance(item):0;
    stockCell=item?`<span style="color:${stock>0?G:R}">${stock}</span>`:'—';
    qtyCell=`<input type="number" min="1" value="${l.qty!=null?l.qty:''}" placeholder="0" style="width:80px;padding:5px;border:1px solid var(--border);border-radius:6px;font-size:13px" onchange="window._miChangeQty(${idx},this.value)">`;
  }
  return`<td style="padding:4px;width:28px"><input type="checkbox" class="mi-row-chk" style="cursor:pointer;width:15px;height:15px"></td>
  <td><select style="width:100%;padding:5px;border:1px solid var(--border);border-radius:6px;font-size:13px" onchange="window._miChangeItem(${idx},this.value)">
    <option value="">— select —</option>${opts}</select></td>
  <td style="text-align:center;font-size:13px">${l.itemCode?stockCell:'—'}</td>
  <td style="text-align:right">${qtyCell}</td>
  <td><button onclick="window._miRemoveRow(${idx})" style="background:none;border:none;font-size:19px;color:var(--muted);cursor:pointer;padding:2px 6px">×</button></td>`;
}
function _miLineQty(l){
  if(!l.itemCode)return 0;
  const item=allItems.find(i=>i.code===l.itemCode);
  if(item&&item.sizeSpecific)return _storeNum(Object.values(l.sizeQtys||{}).reduce((s,v)=>s+_storeNum(v),0));
  return _storeNum(l.qty);
}
function _miSubmitLabel(){
  const valid=_miLines.filter(l=>l.itemCode&&_miLineQty(l)>0);
  if(!valid.length)return'Issue Stock';
  const total=valid.reduce((s,l)=>s+_miLineQty(l),0);
  return`Issue ${valid.length} item${valid.length>1?'s':''} (${total} pcs)`;
}
function _miUpdateSubmitBtn(){const btn=document.getElementById('mi-submit-btn');if(btn)btn.textContent=_miSubmitLabel();}
window._miAddRow=function(){
  _miLines.push({itemCode:'',qty:''});
  const tbody=document.getElementById('mi-tbody');if(!tbody)return;
  const tr=document.createElement('tr');tr.id='mi-row-'+(_miLines.length-1);
  tr.innerHTML=_miRowCells(_miLines[_miLines.length-1],_miLines.length-1);
  tbody.appendChild(tr);_miUpdateSubmitBtn();
};
window._miRemoveRow=function(idx){
  if(_miLines.length<=1){showToast('At least one row required.',true);return;}
  _miLines.splice(idx,1);
  const tbody=document.getElementById('mi-tbody');if(!tbody)return;
  tbody.querySelectorAll('tr').forEach(r=>r.remove());
  _miLines.forEach((l,i)=>{const tr=document.createElement('tr');tr.id='mi-row-'+i;tr.innerHTML=_miRowCells(l,i);tbody.appendChild(tr);});
  _miUpdateSubmitBtn();
};
window._miChangeItem=function(idx,code){
  // Reset the line to match the new item's shape (per-size grid vs flat qty).
  const item=allItems.find(i=>i.code===code);
  _miLines[idx]=item&&item.sizeSpecific?{itemCode:code,sizeQtys:{}}:{itemCode:code,qty:''};
  const row=document.getElementById('mi-row-'+idx);if(!row)return;
  row.innerHTML=_miRowCells(_miLines[idx],idx);
  _miUpdateSubmitBtn();
};
window._miChangeSizeQty=function(idx,sz,v){
  const l=_miLines[idx];if(!l.sizeQtys)l.sizeQtys={};
  if(v===''||v==null)delete l.sizeQtys[sz];else l.sizeQtys[sz]=v;
  _miUpdateSubmitBtn();
};
window._miChangeQty=function(idx,v){_miLines[idx].qty=v;_miUpdateSubmitBtn();};
window._miDeleteSelected=function(){
  const tbody=document.getElementById('mi-tbody');if(!tbody)return;
  const checked=[...tbody.querySelectorAll('.mi-row-chk:checked')];
  if(!checked.length)return showToast('No rows selected — check a row first.',true);
  if(_miLines.length<=checked.length)return showToast('At least one row must remain.',true);
  const checkedRows=new Set(checked.map(cb=>cb.closest('tr')));
  const allRows=[...tbody.querySelectorAll('tr')];
  const keepIndices=allRows.map((r,i)=>checkedRows.has(r)?null:i).filter(i=>i!==null);
  _miLines=keepIndices.map(i=>_miLines[i]);
  tbody.querySelectorAll('tr').forEach(r=>r.remove());
  _miLines.forEach((l,i)=>{const tr=document.createElement('tr');tr.id='mi-row-'+i;tr.innerHTML=_miRowCells(l,i);tbody.appendChild(tr);});
  _miUpdateSubmitBtn();
};

function renderStoreIssue(){
  const pirs=allPoIssueRequests.filter(_pirOpen);
  const pirBanner=pirs.length?`<div class="alert-banner alert-amber" style="cursor:pointer" onclick="window.showPage('po-issue-list')">
    <strong>${pirs.length} PO issue request(s) pending.</strong> <span style="text-decoration:underline">Review →</span>
  </div>`:'';
  return`<div class="page-head"><div class="page-title">Issue Stock</div></div>
  ${pirBanner}
  <div class="card">
    <div class="card-title">Issue against PO <span style="font-size:12px;font-weight:500;color:var(--amber);background:var(--accent-warning-soft);padding:2px 8px;border-radius:10px;margin-left:6px">Work in Progress</span></div>
    <div class="form-grid">
      <div class="field" style="grid-column:1/-1;position:relative"><label>PO Number</label>
        <input id="iss-po" placeholder="Type PO number or pick from list…" autocomplete="off"
          oninput="window.filterPODropMain(this.value)" onfocus="window.filterPODropMain(this.value)" onblur="setTimeout(()=>window.hidePODropMain(),200)">
        <div id="iss-po-drop-main" style="display:none;position:absolute;left:0;right:0;top:100%;z-index:300;background:var(--surface);border:1px solid var(--border);border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.13);max-height:220px;overflow-y:auto;margin-top:3px"></div>
        <div id="iss-po-status" style="font-size:13px;color:var(--muted);margin-top:4px"></div>
      </div>
    </div>
    <div id="iss-po-body"></div>
  </div>
  <div class="card">
    <div class="card-title">Manual issue <span style="font-size:12px;font-weight:600;color:var(--text);background:var(--soft);padding:2px 8px;border-radius:10px;margin-left:6px">● Live</span></div>
    <div class="form-grid">
      <div class="field" style="grid-column:1/-1;position:relative"><label>PO Number *</label>
        <input id="iss-po-ref" placeholder="Type PO number or pick from list…" autocomplete="off"
          oninput="window.filterPODrop(this.value)" onfocus="window.filterPODrop(this.value)" onblur="setTimeout(()=>window.hidePODrop(),200)">
        <div id="iss-po-drop" style="display:none;position:absolute;left:0;right:0;top:100%;z-index:300;background:var(--surface);border:1px solid var(--border);border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.13);max-height:220px;overflow-y:auto;margin-top:3px"></div>
        <div id="iss-po-preview" style="margin-top:8px"></div>
      </div>
      <div class="field"><label>Issued To</label><input id="iss-to" value="Waqas (Stitching)" placeholder="Issued to…"></div>
      <div class="field"><label>Purpose / Notes</label><input id="iss-purpose" placeholder="Reason for issue"></div>
      <div class="field"><label>Date</label><input id="iss-date" type="date" value="${todayStr()}"></div>
    </div>
    <div style="margin-top:12px">
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <thead><tr>
          <th style="padding:6px 4px;border-bottom:2px solid var(--border);width:28px"></th>
          <th style="text-align:left;padding:6px 4px;border-bottom:2px solid var(--border);font-size:12px;color:var(--muted)">Item</th>
          <th style="padding:6px 4px;border-bottom:2px solid var(--border);font-size:12px;color:var(--muted);text-align:center">Stock</th>
          <th style="padding:6px 4px;border-bottom:2px solid var(--border);font-size:12px;color:var(--muted);text-align:center">Qty</th>
          <th style="padding:6px 4px;border-bottom:2px solid var(--border);width:36px"></th>
        </tr></thead>
        <tbody id="mi-tbody">${_miLines.map((l,i)=>`<tr id="mi-row-${i}">${_miRowCells(l,i)}</tr>`).join('')}</tbody>
      </table>
    </div>
    <div style="display:flex;gap:8px;margin-top:10px;align-items:center;flex-wrap:wrap">
      <button class="btn-outline" onclick="window._miAddRow()">+ Add item</button>
      <button class="btn-outline" onclick="window._miDeleteSelected()" style="color:var(--accent-urgent);border-color:var(--accent-urgent)">✕ Delete selected</button>
      <button class="btn-primary" id="mi-submit-btn" style="margin-top:0" onclick="window.submitIssueManual()">${_miSubmitLabel()}</button>
    </div>
  </div><div style="height:80px"></div>`;
}
function filterPODropMain(val){
  const dd=document.getElementById('iss-po-drop-main');if(!dd)return;
  const q=normPO(val);
  const matches=allActivePOs.filter(p=>normPO(p.id).includes(q)||(p.name||'').toLowerCase().includes(q));
  if(!matches.length||!val){dd.style.display='none';return;}
  dd.style.display='block';
  dd.innerHTML=matches.slice(0,10).map(p=>`<div onclick="window.selectPOMain('${p.id}')" style="padding:10px 14px;cursor:pointer;border-bottom:1px solid var(--border);font-size:14px" onmouseenter="this.style.background='#f5f5f5'" onmouseleave="this.style.background=''">
    <span style="font-weight:700;color:var(--red)">${p.id}</span>
    <span style="color:var(--muted);margin-left:6px;font-size:13px">${p.name||'—'} · ${p.currentStage||'—'}</span>
  </div>`).join('');
}
function hidePODropMain(){const dd=document.getElementById('iss-po-drop-main');if(dd)dd.style.display='none';}
function selectPOMain(poId){
  const inp=document.getElementById('iss-po');if(inp)inp.value=poId;
  hidePODropMain();
  onIssPoInput(poId.trim().toUpperCase().replace(/^PO[\s\-]?0*(\d+)$/,'PO-$1'));
}
async function onIssPoInput(raw){
  const normalized=raw.trim().toUpperCase().replace(/^PO[\s\-]?0*(\d+)$/,'PO-$1').replace(/^0*(\d+)$/,'PO-$1')||raw.trim().toUpperCase();
  const statusEl=document.getElementById('iss-po-status');
  const bodyEl=document.getElementById('iss-po-body');
  _poIssueData=null;
  if(!raw.trim()){statusEl.innerHTML='';bodyEl.innerHTML='';return;}
  statusEl.innerHTML=gvLoaderHtml(22,'Looking up the PO',true);
  try{
    const matches=await fsQueryWhere('pos','id',normalized,1);
    if(!matches.length){statusEl.innerHTML='<span style="color:var(--muted)">PO not found</span>';bodyEl.innerHTML='';return;}
    const po=matches[0];
    statusEl.innerHTML=`<span style="color:var(--green);font-weight:600">✓ ${po.name||po.id} · ${po.qty||0} pcs</span>`;
    if(_storePoCancelled(po)){bodyEl.innerHTML=`<div class="alert-banner alert-amber">${_ilEsc(po.id)} is cancelled. Its trims are not issued.</div>`;return;}
    const req=(await fsQueryWhere('po_issue_requests','poId',po.id,1))[0];
    if(req){renderPoIssueRequest(req);return;}   // counted when the PO was made: a later change of the product's trims does not reach it
    const tpl=allTemplates.find(t=>t.productCode&&po.code&&po.code===t.productCode)||(allTemplates.find(t=>t.productType&&po.name&&po.name.toLowerCase().includes(t.productType.toLowerCase())));
    if(!tpl||!tpl.items?.length){bodyEl.innerHTML=`<div class="alert-banner alert-amber">No trim template found for this product. Use manual issue below or create a template first.</div>`;return;}
    _poIssueData={po,tpl};renderPoIssueBody(po,tpl);
  }catch(e){statusEl.innerHTML=`<span style="color:var(--accent-urgent)">Error: ${e.message}</span>`;}
}
// A PO that has its own request: what is needed is the request's, and it is issued there, so it is never given out twice.
function renderPoIssueRequest(req){
  const L=req.snapshot||[],left=_pirOpen(req),i=allPoIssueRequests.findIndex(r=>r.id===req.id);
  if(i>=0)allPoIssueRequests[i]=req;else allPoIssueRequests.unshift(req);
  document.getElementById('iss-po-body').innerHTML=`<div class="alert-banner alert-amber">${left?'This PO has its own trim request, counted when the PO was made. Issue from the request.':'All trims of this PO are already issued. For anything extra use Manual issue below.'}</div>`
    +L.map(l=>`<div class="issue-row"><div><strong>${_ilEsc(l.itemCode)}</strong> — ${_ilEsc(l.itemName)}<div style="font-size:12px;color:var(--muted)">Need: ${l.required}${_trimSizeNote(l.bySize)} · Issued: ${l.issued}</div></div></div>`).join('')
    +`<button class="btn-primary" style="margin-top:10px" onclick="window.openPoIssueDetail('${_ilEsc(req.id)}')">Open the request</button>`;
}
// The product's trims were changed after this PO was made (and it has no request): what they were then, in words, or null.
function _issTrimsSince(po,tpl){
  const plain=t=>String(t||'').replace(/ at Rs [\d.]+/g,''),l=(tpl.log||[]).filter(x=>po.ts&&Date.parse(x.at)>po.ts&&plain(x.from)!==plain(x.to))[0];   // a new price changes no amount
  return l?plain(l.from):null;
}
function renderPoIssueBody(po,tpl){
  const bodyEl=document.getElementById('iss-po-body');
  const need=trimNeed(tpl.items,po),then=_issTrimsSince(po,tpl);
  let rows=need.note?`<div class="alert-banner alert-amber">${need.note}</div>`:'';
  if(then!==null)rows+=`<div class="alert-banner alert-amber">The trims of this product were changed after this PO was made. For one piece it was then: ${_ilEsc(then==='empty'?'no trims':then)}. The amounts below use the trims of today, so nothing is ticked. Tick only what is right for this PO.</div>`;
  for(const req of need.lines){
    const item=allItems.find(i=>i.code===req.itemCode);
    if(!item){if(req.bySize)rows+=`<div class="issue-row"><div><strong>${_ilEsc(req.itemCode)}</strong> is not in the Store any more. Need: ${req.required}${_trimSizeNote(req.bySize)}</div></div>`;continue;}
    const needed=req.required,take=trimTake(item,req);
    const bal=getBalance(item);const ok=take?take.full:bal>=needed;
    rows+=`<div class="issue-row">
      <div style="flex:1;min-width:0"><div><strong>${item.code}</strong> — ${item.name}</div>
        <div style="font-size:12px;color:var(--muted)">Need: ${needed} ${item.unit}${_trimSizeNote(req.bySize)} · Stock: <span class="${ok?'stock-ok':'stock-low'}">${take?formatSizes(item):bal}</span></div></div>
      <label style="display:flex;align-items:center;gap:5px;font-size:13px;cursor:pointer;flex-shrink:0">
        <input type="checkbox" id="${_issChk(req)}" ${ok&&then===null?'checked':''} ${ok?'':'disabled'}> Issue</label>
    </div>`;
  }
  bodyEl.innerHTML=rows+`<button class="btn-primary" style="margin-top:10px" onclick="window.submitPoIssue()">Confirm issue for ${po.id}</button>`;
}
const _issChk=l=>'iss-chk-'+(l.bySize?'z-':'')+safeId(l.itemCode);   // an item can be on an ordinary line and on a by-size line
const _trimSizeNote=b=>b?` (${_ilEsc(trimSizesText(b))})`:'';
// ── PO trim issue: take `qty` out of a SIZED item (fix, Dec 2026) ──
// The PO trim paths (submitPoIssue, submitPoBatchIssue) used to give every
// size Math.floor(qty/sizeCount), clamped at 0, so NL4 x 400 over 4 sizes
// took 100 off S and nothing off the empty sizes: 100 out of 400. The manual
// issue screen (submitIssueManual) deducts exactly what is entered per size,
// never below 0. A template carries only a TOTAL per piece, so the split
// across sizes follows the PO's own size run (cutQty, else sizes) where its
// keys match the item's, and whatever a size cannot give (no stock, no
// matching key, rounding) is taken from the sizes holding the most stock.
// The total deducted is `qty`, or all the stock there is when that is less.
// (Lines by size know the size of each trim: trimTake in js/trims.js is used for them.)
// Pure: no I/O. Returns {sizes, deducted, entries:[{size,qty}]}.
function _trimSizeDeduction(item,qty,po){
  const R=v=>Math.round(v*1e6)/1e6;
  const keys=Object.keys(item&&item.sizes||{});
  const avail={};keys.forEach(k=>{const v=parseFloat(item.sizes[k]);avail[k]=v>0?v:0;});
  const total=R(keys.reduce((s,k)=>s+avail[k],0));
  const want=R(Math.max(0,parseFloat(qty)||0));
  const target=Math.min(want,total);
  const take={};keys.forEach(k=>{take[k]=0;});
  const run=po&&((po.cutQty&&Object.values(po.cutQty).some(v=>parseFloat(v)>0))?po.cutQty:po.sizes)||null;
  const w={};let wSum=0;
  keys.forEach(k=>{const v=run?parseFloat(run[k]):0;w[k]=v>0?v:0;wSum+=w[k];});
  const whole=Number.isInteger(want)&&keys.every(k=>Number.isInteger(avail[k]));
  if(wSum>0&&target>0){
    keys.forEach(k=>{
      if(!w[k])return;
      const raw=target*w[k]/wSum;
      take[k]=Math.min(avail[k],whole?Math.floor(raw):R(raw));
    });
  }
  let left=R(target-keys.reduce((s,k)=>s+take[k],0));
  if(left>0){
    const order=keys.slice().sort((a,b)=>(avail[b]-take[b])-(avail[a]-take[a])||(w[b]-w[a]));
    for(const k of order){
      if(left<=0)break;
      const g=Math.min(avail[k]-take[k],left);
      if(g>0){take[k]=R(take[k]+g);left=R(left-g);}
    }
  }
  const sizes={...(item&&item.sizes||{})};
  const entries=[];
  keys.forEach(k=>{if(take[k]>0){sizes[k]=R(avail[k]-take[k]);entries.push({size:k,qty:take[k]});}});
  return{sizes,deducted:R(entries.reduce((s,e)=>s+e.qty,0)),entries};
}
async function submitPoIssue(){
  if(_storeBusy){showToast('Still saving. Please wait.');return;}
  if(!_poIssueData){showToast('No PO loaded.',true);return;}
  const{po,tpl}=_poIssueData;
  const toIssue=trimNeed(tpl.items,po).lines.filter(req=>document.getElementById(_issChk(req))?.checked);
  if(!toIssue.length){showToast('No items selected.',true);return;}
  return _storeOnce(async()=>{try{
    const reqId='PIR-'+po.id;
    const out=await _storeStockTx(toIssue.map(r=>r.itemCode).filter(_findItem),{reqId,poId:po.id,poKey:po._id,opKey:ssPoIssueKey(po.id)},live=>{
      if(live.req)throw new Error(po.id+' has an issue request. Issue its trims there. Nothing was issued.');
      const gone=ssStaleNeed(toIssue,live.po?trimNeed(tpl.items,live.po).lines:[]);
      if(live.po&&gone.length)throw new Error(po.id+' changed since you opened it ('+gone.join(', ')+'). Open the PO again. Nothing was issued.');
      const moves=[];
      for(const req of toIssue){
        const item=live.items[req.itemCode];if(!item)continue;
        const needed=req.required,take=trimTake(item,req);
        if(take?!take.full:getBalance(item)<needed)throw new Error(item.code+' has too few now. Open the PO again. Nothing was issued.');
        if(take)item.sizes=take.sizes;
        else if(item.sizeSpecific)item.sizes=_trimSizeDeduction(item,needed,live.po||po).sizes;
        else item.balance=_storeNum(_storeNum(item.balance)-needed);
        moves.push({type:'issued',itemCode:item.code,itemName:item.name,issuedTo:'Production',purpose:`PO ${po.id}`,date:todayStr(),by:session.name,ts:Date.now(),qty:needed,unit:item.unit,poId:po.id});
      }
      return{moves};
    });
    if(out.dup){showToast(`The trims for ${po.id} were already issued. Nothing was issued again. For anything extra, use Manual issue.`,true);return;}
    showToast(`Items issued for ${po.id} ✓`);_poIssueData=null;
    document.getElementById('iss-po').value='';
    document.getElementById('iss-po-status').innerHTML='';
    document.getElementById('iss-po-body').innerHTML='';
  }catch(e){showToast('Error: '+e.message,true);}});
}
function onIssItemChange(){}
async function loadActivePOs(){
  try{
    const snap=await fsList('pos',200);
    allActivePOs=snap.filter(p=>p.currentStage&&p.currentStage!=='completed').sort((a,b)=>b.ts-a.ts);
  }catch(e){}
}
function filterPODrop(val){
  const dd=document.getElementById('iss-po-drop');if(!dd)return;
  const q=normPO(val);
  const matches=allActivePOs.filter(p=>normPO(p.id).includes(q)||(p.name||'').toLowerCase().includes(q));
  if(!matches.length||!val){dd.style.display='none';return;}
  dd.style.display='block';
  dd.innerHTML=matches.slice(0,10).map(p=>`<div onclick="window.selectPO('${p.id}')" style="padding:10px 14px;cursor:pointer;border-bottom:1px solid var(--border);font-size:14px" onmouseenter="this.style.background='#f5f5f5'" onmouseleave="this.style.background=''">
    <span style="font-weight:700;color:var(--red)">${p.id}</span>
    <span style="color:var(--muted);margin-left:6px;font-size:13px">${p.name||'—'} · ${p.currentStage||'—'}</span>
  </div>`).join('');
}
function hidePODrop(){const dd=document.getElementById('iss-po-drop');if(dd)dd.style.display='none';}
function selectPO(poId){
  const inp=document.getElementById('iss-po-ref');if(inp)inp.value=poId;
  hidePODrop();lookupManualPO(poId);
}
async function lookupManualPO(raw){
  const el=document.getElementById('iss-po-preview');if(!el)return;
  const q=normPO(raw);if(!q){el.innerHTML='';return;}
  const normalized=raw.trim().toUpperCase().replace(/^PO[\s\-]?0*(\d+)$/,'PO-$1').replace(/^0*(\d+)$/,'PO-$1');
  el.innerHTML='<span style="font-size:13px;color:var(--muted)">Looking up…</span>';
  try{
    let po=allActivePOs.find(p=>normPO(p.id)===q||normPO(p.id)===normPO(normalized));
    if(!po){const matches=await fsQueryWhere('pos','id',normalized,1);if(!matches.length){el.innerHTML='<span style="font-size:13px;color:var(--accent-urgent)">PO not found</span>';return;}po=matches[0];}
    const szs=['XS','S','M','L','XL','2XL'];
    const hasCut=po.cutQty&&szs.some(s=>po.cutQty[s]>0);
    const hasSizes=po.sizes&&szs.some(s=>po.sizes[s]>0);
    const stageLabel=po.currentStage?po.currentStage.charAt(0).toUpperCase()+po.currentStage.slice(1):'—';
    el.innerHTML=`<div style="background:var(--accent-success-soft);border:1px solid var(--accent-success);border-radius:10px;padding:12px 14px">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;flex-wrap:wrap;gap:4px">
        <span style="font-weight:700;color:var(--green);font-size:14px">✓ ${po.name||po.id}</span>
        <span style="font-size:12px;background:var(--soft);color:var(--text);padding:2px 8px;border-radius:10px;font-weight:600">${stageLabel}</span>
      </div>
      <div style="font-size:13px;color:var(--muted);margin-bottom:10px">${po.qty||0} pcs total · ${po.fabric||'—'}</div>
      ${hasCut?`<div style="margin-bottom:6px"><div style="font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Cut Qty</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${szs.filter(s=>po.cutQty[s]>0).map(s=>`<div style="text-align:center;min-width:38px;padding:5px 8px;background:var(--surface);border-radius:6px;border:1px solid var(--accent-success)"><div style="font-size:11px;color:var(--muted)">${s}</div><div style="font-size:15px;font-weight:700;color:var(--dark)">${po.cutQty[s]}</div></div>`).join('')}</div></div>`:''}
      ${hasSizes&&!hasCut?`<div><div style="font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Order Qty (not yet cut)</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${szs.filter(s=>po.sizes[s]>0).map(s=>`<div style="text-align:center;min-width:38px;padding:5px 8px;background:var(--surface);border-radius:6px;border:1px solid #d1d5db"><div style="font-size:11px;color:var(--muted)">${s}</div><div style="font-size:15px;font-weight:700;color:var(--muted)">${po.sizes[s]}</div></div>`).join('')}</div></div>`:''}
      ${!hasCut&&!hasSizes?`<div style="font-size:13px;color:var(--muted)">No size/cut data available yet.</div>`:''}
    </div>`;
  }catch(e){el.innerHTML=`<span style="font-size:13px;color:var(--accent-urgent)">Error: ${e.message}</span>`;}
}
async function submitIssueManual(){
  const poRefRaw=(document.getElementById('iss-po-ref')?.value||'').trim().toUpperCase();
  const poRef=poRefRaw.replace(/^PO[\s\-]?0*(\d+)$/,'PO-$1').replace(/^0*(\d+)$/,'PO-$1')||poRefRaw;
  if(!poRef){showToast('PO Number is required.',true);document.getElementById('iss-po-ref')?.focus();return;}
  const issuedTo=(document.getElementById('iss-to')?.value||'').trim();
  const purpose=(document.getElementById('iss-purpose')?.value||'').trim();
  const date=document.getElementById('iss-date')?.value||todayStr();
  const codes=new Set();
  const plan=[];   // {item, entries:[{size,qty}]} for sized · {item, flatQty} for flat
  for(let i=0;i<_miLines.length;i++){
    const l=_miLines[i];
    if(!l.itemCode){showToast(`Row ${i+1}: select an item.`,true);return;}
    const it=allItems.find(x=>x.code===l.itemCode);
    if(!it){showToast(`Row ${i+1}: item ${l.itemCode} not found.`,true);return;}
    if(codes.has(l.itemCode)){showToast(`Row ${i+1}: ${l.itemCode} is on another row — put all its sizes in one row.`,true);return;}
    codes.add(l.itemCode);
    if(it.sizeSpecific){
      const entries=Object.entries(l.sizeQtys||{}).map(([size,v])=>({size,qty:_storeNum(v)})).filter(e=>e.qty>0);
      if(!entries.length){showToast(`Row ${i+1}: enter a quantity for at least one size of ${l.itemCode}.`,true);return;}
      for(const e of entries){
        const av=_storeNum(it.sizes?.[e.size]);
        if(e.qty>av){showToast(`Row ${i+1}: ${l.itemCode} ${e.size} short — have ${av}, need ${e.qty}.`,true);return;}
      }
      plan.push({item:it,entries});
    }else{
      const qty=_storeNum(l.qty);
      if(!(qty>0)){showToast(`Row ${i+1}: quantity must be > 0.`,true);return;}
      if(qty>getBalance(it)){showToast(`Row ${i+1}: insufficient stock for ${l.itemCode} (have ${getBalance(it)}).`,true);return;}
      plan.push({item:it,flatQty:qty});
    }
  }
  return _storeOnce(async()=>{
    const btn=document.getElementById('mi-submit-btn');if(btn){btn.disabled=true;btn.textContent='Issuing…';}
    try{
      const intent=['issue',poRef,issuedTo,purpose,date,session.name,plan.map(p=>[p.item.code,p.flatQty,p.entries])];
      const out=await _storeStockTx(plan.map(p=>p.item.code),{opKey:ssOpKey('iss',ssAttempt(_storeAttempts,intent))},live=>{
        const moves=[];
        for(const p of plan){
          const code=p.item.code,it=live.items[code];
          if(!it||!!it.sizeSpecific!==!!p.item.sizeSpecific)throw new Error(code+' was changed or removed meanwhile. Open the Store again. Nothing was issued.');
          const move=(qty,more)=>moves.push({type:'issued',itemCode:code,itemName:it.name,issuedTo,purpose,date,by:session.name,ts:Date.now(),qty,unit:it.unit,poRef,...more});
          if(it.sizeSpecific){
            it.sizes={...it.sizes};
            // one transaction PER SIZE so the log shows S:10 · M:20 etc.
            for(const e of p.entries){
              const have=_storeNum(it.sizes[e.size]);
              if(e.qty>have)throw new Error(`${code} ${e.size} has only ${have} left now. Nothing was issued.`);
              it.sizes[e.size]=_storeNum(have-e.qty);move(e.qty,{size:e.size});
            }
          }else{
            const have=_storeNum(it.balance);
            if(p.flatQty>have)throw new Error(`${code} has only ${have} left now. Nothing was issued.`);
            it.balance=_storeNum(have-p.flatQty);move(p.flatQty);
          }
        }
        return{moves};
      });
      ssAttemptDone(_storeAttempts,intent);
      _miLines=[{itemCode:'',qty:''}];
      showToast(out.dup?'This issue was already saved. Nothing was issued again.':`${out.moves.length} movement(s) issued ✓`);renderStoreSection('issue');
    }catch(e){
      showToast('Error: '+e.message,true);
      if(btn){btn.disabled=false;btn.textContent=_miSubmitLabel();}
    }
  });
}

function renderStoreTemplates(){
  const canEdit=session.role==='owner'||session.role==='manager'||session.role==='store';
  const total=allTemplates.length;
  const maxPages=Math.ceil(total/TPL_PER)||1;
  if(_tplPage>maxPages)_tplPage=maxPages;
  const slice=allTemplates.slice((_tplPage-1)*TPL_PER,_tplPage*TPL_PER);
  const editLabel=_tplEditId?'Update Template':'Save Template';
  const editBanner=_tplEditId?`<div style="font-size:13px;background:var(--accent-warning-soft);color:var(--accent-warning);padding:6px 10px;border-radius:6px;margin-bottom:10px;font-weight:600">✏️ Editing template — make changes then click Update Template. <button onclick="window.cancelTplEdit()" style="background:none;border:none;color:var(--accent-warning);cursor:pointer;font-size:13px;text-decoration:underline;font-family:inherit">Cancel</button></div>`:'';
  return`<div class="page-head"><div class="page-title">Trim Templates</div><div class="page-sub">Auto-deducts trims from store when a PO is created</div></div>
  <div class="card" id="tpl-form-card">
    <div class="card-title">Create template</div>
    ${editBanner}
    <div class="form-grid">
      <div class="field" style="grid-column:1/-1;position:relative"><label>Product *</label>
        <input id="tpl-prod-search" placeholder="Type product code or name e.g. GH001 or Black Hoodie…" autocomplete="off"
          onblur="setTimeout(()=>{const d=document.getElementById('tpl-prod-dd');if(d)d.style.display='none'},300)">
        <div id="tpl-prod-dd" style="display:none;position:absolute;left:0;right:0;top:100%;z-index:300;background:var(--surface);border:1px solid var(--border);border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.13);max-height:220px;overflow-y:auto;margin-top:3px"></div>
        <div id="tpl-prod-sel" style="margin-top:6px;font-size:13px;color:var(--green);font-weight:600"></div>
      </div>
    </div>
    <div style="margin-top:12px">
      <div class="section-title" style="margin-bottom:8px">Trim requirements <span style="font-size:12px;font-weight:400;color:var(--muted)">(qty per piece × PO qty = auto-issued)</span></div>
      <div id="tpl-rows"></div>
      <button class="btn-outline" style="width:100%;margin-top:6px" onclick="window.addTplRow()">+ Add trim item</button>
    </div>
    <button class="btn-primary" style="margin-top:10px" onclick="window.submitTemplate()">${editLabel}</button>
  </div>
  ${total?`<div class="card">
    <div class="card-title">Saved templates (${total})</div>
    ${slice.map(t=>`<div style="padding:12px 0;border-bottom:1px solid var(--border)">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
        <div style="flex:1;min-width:0">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span style="font-weight:700;color:var(--dark);font-size:14px">${t.productCode||'—'}</span>
            <span style="font-size:13px;color:var(--muted)">${_ilEsc(t.productName||t.productType||'—')}</span>
          </div>
          <div style="font-size:12px;color:var(--muted);margin-top:4px;display:flex;flex-wrap:wrap;gap:6px">
            ${(t.items||[]).map(i=>`<span style="background:var(--soft);padding:2px 8px;border-radius:8px">${i.itemCode} × ${i.qtyPerPiece||i.qtyPerUnit||1}/pc${i.pricePerUnit?` @ Rs.${i.pricePerUnit}`:''}${trimSized(i)?', by size: '+Object.keys(i.bySize).map(z=>{const x=trimFor(i,z);return`${z} ${_ilEsc(x.itemCode)} × ${x.qtyPerPiece}`;}).join(', '):''}</span>`).join('')||'No items'}
          </div>
          ${(()=>{const tot=trimCost(t.items||[]);return tot?`<div style="font-size:12px;color:var(--dark);font-weight:600;margin-top:4px">Cost/pc: Rs.${tot}</div>`:''})()}
          <div style="font-size:11px;color:var(--green);margin-top:4px">⚡ Auto-deducts on PO creation</div>
        </div>
        ${canEdit?`<div style="display:flex;gap:6px;flex-shrink:0">
          <button class="btn-outline" style="font-size:13px;padding:5px 10px" onclick="window.editTemplate('${t._id}')">Edit</button>
          <button class="btn-danger" style="font-size:13px;padding:5px 10px" onclick="window.deleteTemplate('${t._id}')">Delete</button>
        </div>`:''}
      </div>
    </div>`).join('')}
    ${maxPages>1?`<div style="display:flex;align-items:center;justify-content:center;gap:10px;padding-top:12px;border-top:1px solid var(--border);margin-top:4px">
      <button onclick="window.tplPagePrev()" ${_tplPage===1?'disabled':''} style="padding:5px 14px;border:1px solid var(--border);border-radius:6px;background:var(--surface);cursor:pointer;font-size:13px;font-family:inherit">← Prev</button>
      <span style="font-size:13px;color:var(--muted)">Page ${_tplPage} of ${maxPages}</span>
      <button onclick="window.tplPageNext()" ${_tplPage===maxPages?'disabled':''} style="padding:5px 14px;border:1px solid var(--border);border-radius:6px;background:var(--surface);cursor:pointer;font-size:13px;font-family:inherit">Next →</button>
    </div>`:''}
  </div>`:'<div class="card"><div class="empty">No templates yet. Create one above.</div></div>'}
  <div style="height:80px"></div>`;
}
function filterTplProd(q){
  const dd=document.getElementById('tpl-prod-dd');if(!dd)return;
  if(!q){dd.style.display='none';return;}
  const ql=q.toLowerCase();
  const matches=PRODUCT_CATALOG.filter(p=>p.code.toLowerCase().includes(ql)||p.name.toLowerCase().includes(ql));
  if(!matches.length){dd.style.display='none';return;}
  dd.style.display='block';
  dd.innerHTML=matches.slice(0,12).map(p=>`<div onclick="window.selectTplProd('${p.code}','${p.name.replace(/'/g,'&#39;')}')" style="padding:10px 14px;cursor:pointer;border-bottom:1px solid var(--border);font-size:14px" onmouseenter="this.style.background='#f5f5f5'" onmouseleave="this.style.background=''">
    <span style="font-weight:700;color:var(--red)">${p.code}</span>
    <span style="color:var(--muted);margin-left:8px;font-size:13px">${p.name}</span>
  </div>`).join('');
}
function selectTplProd(code,name){
  _tplProdCode=code;_tplProdName=name;
  const inp=document.getElementById('tpl-prod-search');if(inp)inp.value=code+' — '+name;
  const dd=document.getElementById('tpl-prod-dd');if(dd)dd.style.display='none';
  const sel=document.getElementById('tpl-prod-sel');if(sel)sel.textContent='✓ '+code+' — '+name;
}
function _tplItemRowHTML(rowId,itemCode='',itemName='',qty=1,price=''){
  return`
    <div class="field" style="flex:2;min-width:150px;position:relative"><label>Trim item</label>
      <input class="tpl-item-search" placeholder="Search item code or name…" autocomplete="off"
        value="${itemCode?(itemCode+(itemName?' — '+itemName:'')):''}">
      <div class="tpl-item-dd" style="display:none;position:absolute;left:0;right:0;top:100%;z-index:400;background:var(--surface);border:1px solid var(--border);border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.12);max-height:200px;overflow-y:auto;margin-top:2px"></div>
      <input type="hidden" class="tpl-item-code" value="${itemCode}">
      <input type="hidden" class="tpl-item-name" value="${itemName}">
    </div>
    <div class="field" style="width:80px"><label>Qty / pc</label>
      <input type="number" min="0.01" step="0.01" value="${qty}" placeholder="1" class="tpl-qty"></div>
    <div class="field" style="width:90px"><label>Price / unit</label>
      <input type="number" min="0" step="0.01" value="${price}" placeholder="Rs." class="tpl-price"></div>
    <button onclick="document.getElementById('${rowId}').remove()" style="background:none;border:none;color:var(--muted);font-size:21px;cursor:pointer;align-self:flex-end;padding:0 4px;margin-bottom:2px">×</button>`;
}
function _attachTplItemSearch(div){
  const inp=div.querySelector('.tpl-item-search');
  const dd=div.querySelector('.tpl-item-dd');
  const codeH=div.querySelector('.tpl-item-code');
  const nameH=div.querySelector('.tpl-item-name');
  if(!inp||!dd)return;
  function doFilter(q){
    const ql=q.toLowerCase();
    const matches=allItems.filter(i=>i.code.toLowerCase().includes(ql)||i.name.toLowerCase().includes(ql));
    if(!q||!matches.length){dd.style.display='none';return;}
    dd.style.display='block';
    dd.innerHTML=matches.slice(0,15).map(i=>`<div data-code="${i.code}" data-name="${i.name.replace(/"/g,'&quot;')}" style="padding:9px 12px;cursor:pointer;border-bottom:1px solid var(--border);font-size:14px" onmouseenter="this.style.background='#f5f5f5'" onmouseleave="this.style.background=''">
      <span style="font-weight:700;color:var(--red);font-size:13px">${i.code}</span>
      <span style="color:var(--muted);margin-left:8px;font-size:13px">${i.name}</span>
    </div>`).join('');
    dd.querySelectorAll('[data-code]').forEach(el=>{
      el.addEventListener('mousedown',e=>{
        e.preventDefault();
        inp.value=el.dataset.code+' — '+el.dataset.name;
        codeH.value=el.dataset.code;
        nameH.value=el.dataset.name;
        dd.style.display='none';
      });
    });
  }
  inp.addEventListener('input',()=>doFilter(inp.value));
  inp.addEventListener('focus',()=>doFilter(inp.value));
  inp.addEventListener('blur',()=>setTimeout(()=>{dd.style.display='none';},200));
}
function addTplRow(){
  _tplRowIdx++;const rowId='tpl-row-'+_tplRowIdx;
  const div=document.createElement('div');div.id=rowId;div.className='tpl-item-row';
  div.innerHTML=_tplItemRowHTML(rowId);
  document.getElementById('tpl-rows')?.appendChild(div);
  _attachTplItemSearch(div);
}
async function submitTemplate(){
  if(!_tplProdCode){showToast('Select a product from the search.',true);document.getElementById('tpl-prod-search')?.focus();return;}
  const code=_tplProdCode,name=_tplProdName,editId=_tplEditId;
  const held=allTemplates.find(t=>editId?t._id===editId:t.productCode===code);
  // Lines by size are changed in the Product Library. This form keeps them as they are.
  const bySize=(held&&held.items||[]).filter(trimSized);
  const rows=document.querySelectorAll('#tpl-rows .tpl-item-row');
  if(!rows.length&&!bySize.length){showToast('Add at least one trim item.',true);return;}
  const items=[];let _missingPrice=false;
  rows.forEach(row=>{
    const codeH=row.querySelector('.tpl-item-code');const nameH=row.querySelector('.tpl-item-name');
    const qtyInp=row.querySelector('.tpl-qty');const priceInp=row.querySelector('.tpl-price');
    const pricePerUnit=parseFloat(priceInp?.value)||0;
    if(!pricePerUnit){_missingPrice=true;priceInp?.focus();}
    if(codeH?.value)items.push({itemCode:codeH.value,itemName:nameH?.value||codeH.value,qtyPerPiece:parseFloat(qtyInp?.value)||1,pricePerUnit});
  });
  if(_missingPrice){showToast('Price per unit is required for all items.',true);return;}
  const twice=bySize.find(t=>items.some(i=>i.itemCode===t.itemCode));
  if(twice){showToast(`${twice.itemCode} is already on this product by size. Change it in the Product Library.`,true);return;}
  if(!confirm(`${editId?'Update':'Save'} trim template for ${code} — ${name}?\n\n${items.map(i=>`${i.itemCode} × ${i.qtyPerPiece}/pc @ Rs.${i.pricePerUnit||'—'}`).join('\n')}${bySize.length?`\n\nKept as they are, by size: ${trimSay(bySize)}`:''}`))return;
  if(!editId&&held&&!confirm(`A template for ${code} already exists. Replace it?`))return;
  try{
    const ids=await trimTplIds(code),base=trimKey(held&&held.items);
    if(editId&&held&&held.productCode!==code&&ids.length)throw new Error(`${code} already has its own template. Edit that one.`);
    await trimTplWrite(editId||ids[0]||trimTplId(code),was=>{
      if(editId&&!was)throw new Error('This template was deleted meanwhile. Nothing was saved.');
      if(was&&trimKey(was.items)!==base)throw new Error('Someone changed these trims meanwhile. Nothing was saved. Open the template again.');
      if(was&&!editId&&was.productName&&!_plibSame(was.productName,name))throw new Error(`The trims under ${code} are for "${was.productName}". They were not changed. One of the two products needs its own code.`);
      const old=(was&&was.items||[]).filter(t=>!trimSized(t));
      return[[...items.map(i=>({...(old.find(t=>t.itemCode===i.itemCode)||{}),...i})),...bySize],{productCode:code,productName:name,productType:name}];
    });
    showToast(editId?'Template updated ✓':'Template saved ✓');
    _tplRowIdx=0;_tplProdCode='';_tplProdName='';_tplEditId=null;
    renderStoreSection('templates');
  }catch(e){showToast('Error: '+e.message,true);}
}
function editTemplate(id){
  const t=allTemplates.find(x=>x._id===id);if(!t)return;
  _tplEditId=id;_tplProdCode=t.productCode||'';_tplProdName=t.productName||t.productType||'';
  renderStoreSection('templates');
  // Pre-fill product search
  const inp=document.getElementById('tpl-prod-search');
  const sel=document.getElementById('tpl-prod-sel');
  if(inp)inp.value=_tplProdCode+(_tplProdName?' — '+_tplProdName:'');
  if(sel)sel.textContent='✓ '+_tplProdCode+' — '+_tplProdName;
  // Pre-fill trim rows
  const container=document.getElementById('tpl-rows');if(!container)return;
  container.innerHTML='';_tplRowIdx=0;
  (t.items||[]).filter(i=>!trimSized(i)).forEach(item=>{
    _tplRowIdx++;const rowId='tpl-row-'+_tplRowIdx;
    const div=document.createElement('div');div.id=rowId;div.className='tpl-item-row';
    div.innerHTML=_tplItemRowHTML(rowId,item.itemCode||'',item.itemName||'',item.qtyPerPiece||1,item.pricePerUnit||'');
    container.appendChild(div);
    _attachTplItemSearch(div);
  });
  const bySize=(t.items||[]).filter(trimSized);
  if(bySize.length){
    const div=document.createElement('div');div.className='alert-banner alert-amber';
    div.innerHTML=`<div><strong>By size:</strong> ${_ilEsc(trimSay(bySize))}. ${typeof plibCanSee==='function'&&plibCanSee()?`<a href="#library/p/${encodeURIComponent(t.productCode)}/trims">Change these in the Product Library</a>`:'Afnan, Ammar, Mustafa and Raees change these in the Product Library'}. This form keeps them.</div>`;
    container.appendChild(div);
  }
  // Scroll to form
  document.getElementById('tpl-form-card')?.scrollIntoView({behavior:'smooth',block:'start'});
}
window.cancelTplEdit=function(){_tplEditId=null;_tplProdCode='';_tplProdName='';_tplRowIdx=0;renderStoreSection('templates');};
window.tplPagePrev=function(){if(_tplPage>1){_tplPage--;renderStoreSection('templates');}};
window.tplPageNext=function(){_tplPage++;renderStoreSection('templates');};
async function deleteTemplate(id){
  if(!confirm('Delete this template? This cannot be undone.'))return;
  try{
    await fsDelete('trim_templates',id);allTemplates=allTemplates.filter(t=>t._id!==id);
    showToast('Template deleted');renderStoreSection('templates');
  }catch(e){showToast('Error: '+e.message,true);}
}

function _storeLogOldHtml(){
  const err=_storeLoadFailed('store_transactions');
  return`<div class="page-head"><div class="page-title">Log</div><div class="page-sub">${err?'could not be loaded':allTransactions.length+' movements'}</div></div>
  <div class="card">
    <div style="display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap">
      <div style="display:flex;border:1px solid var(--border);border-radius:8px;overflow:hidden;flex-shrink:0">
        <button id="il-all"  onclick="window.setILDir('')"          style="padding:8px 14px;font-size:13px;font-weight:600;font-family:inherit;border:none;cursor:pointer;background:var(--dark);color:var(--on-dark)">All</button>
        <button id="il-in"   onclick="window.setILDir('received')"  style="padding:8px 14px;font-size:13px;font-weight:600;font-family:inherit;border:none;cursor:pointer;background:var(--surface);color:var(--muted)">▲ Inbound</button>
        <button id="il-out"  onclick="window.setILDir('issued')"    style="padding:8px 14px;font-size:13px;font-weight:600;font-family:inherit;border:none;cursor:pointer;background:var(--surface);color:var(--muted)">▼ Outbound</button>
      </div>
      <input id="il-q"  placeholder="Search item, person…" oninput="window.setILQ(this.value)"  style="flex:1;min-width:120px;padding:8px 12px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface);outline:none">
      <input id="il-po" placeholder="Filter PO…"           oninput="window.setILPO(this.value)" style="width:100px;padding:8px 12px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:var(--surface);outline:none">
    </div>
    <div id="il-body"></div>
    <div id="il-pager" style="display:flex;align-items:center;justify-content:center;gap:10px;padding-top:12px;border-top:1px solid var(--border);margin-top:4px"></div>
  </div><div style="height:80px"></div>`;
}
function setILDir(dir){
  _ilDir=dir;_ilPage=1;
  ['il-all','il-in','il-out'].forEach(id=>{
    const btn=document.getElementById(id);if(!btn)return;
    const active=(id==='il-all'&&dir==='')||(id==='il-in'&&dir==='received')||(id==='il-out'&&dir==='issued');
    btn.style.background=active?'var(--dark)':'var(--surface)';btn.style.color=active?'var(--on-dark)':'var(--muted)';
  });refreshIssueLog();
}
// A refused read and an empty collection must never render the same way.
// "No records found." on a log that has thousands of rows is the single most
// misleading thing this page can say, and it is what it said.
function _ilErrorHTML(err){
  const why=err&&err.quota
    ?'The Firestore read quota or rate limit is exhausted. Check Firebase Console → Usage; on the free Spark plan this is 50,000 reads a day.'
    :_storeIsPermission(err)
      ?'The read was refused. Check that the published firestore.rules match the repo — store_transactions needs a match block.'
      :'The read did not come back.';
  return`<div class="empty" style="padding:22px;text-align:center">
    <div style="font-weight:700;color:var(--red);margin-bottom:6px">Could not load the movement log</div>
    <div style="font-size:13px;color:var(--muted);margin-bottom:4px">${_ilEsc(why)}</div>
    <div style="font-size:12px;color:var(--muted);margin-bottom:12px">${_ilEsc((err&&err.message)||'unknown error')}</div>
    <button class="btn-sm" onclick="window.ilRetryLoad()">Retry</button>
  </div>`;
}
function _ilEsc(s){return String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
window.ilRetryLoad=async function(){
  const body=document.getElementById('il-body');
  if(body)body.innerHTML=gvLoaderSection('Loading');
  await loadStoreTransactions('full',true);
  const m=document.getElementById('main-content');
  if(m&&currentPage==='store-log'){m.innerHTML=_storeLogOldHtml();refreshIssueLog();}
};
function refreshIssueLog(){
  const loadErr=_storeLoadFailed('store_transactions');
  if(loadErr){
    const b=document.getElementById('il-body');const p=document.getElementById('il-pager');
    if(b)b.innerHTML=_ilErrorHTML(loadErr);
    if(p)p.innerHTML='';
    return;
  }
  const ql=_ilQ.toLowerCase();const poq=normPO(_ilPO);
  let list=allTransactions;
  if(_ilDir)list=list.filter(t=>t.type===_ilDir);
  if(ql)list=list.filter(t=>(t.itemName||'').toLowerCase().includes(ql)||(t.itemCode||'').toLowerCase().includes(ql)||(t.issuedTo||'').toLowerCase().includes(ql)||(t.supplier||'').toLowerCase().includes(ql));
  if(poq)list=list.filter(t=>normPO(t.poRef||t.poId||'').includes(poq));
  const total=list.length;const maxPages=Math.min(IL_MAX_PAGES,Math.ceil(total/IL_PER)||1);
  if(_ilPage>maxPages)_ilPage=maxPages;
  const slice=list.slice((_ilPage-1)*IL_PER,_ilPage*IL_PER);
  const body=document.getElementById('il-body');const pager=document.getElementById('il-pager');if(!body)return;
  if(!slice.length){body.innerHTML='<div class="empty">No records found.</div>';if(pager)pager.innerHTML='';return;}
  body.innerHTML=slice.map(tx=>{
    // A Store Accounts correction is a `received` row with a NEGATIVE qty
    // (a purchase quantity corrected down) — it reads as going out.
    const corr=tx.type==='received'&&(Number(tx.qty)||0)<0;
    const isIn=tx.type==='received'&&!corr;
    return`<div class="tx-row">
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span style="font-size:11px;font-weight:700;color:${isIn?'var(--green)':'var(--red)'}">${corr?'▼ CORRECTION':isIn?'▲ INBOUND':'▼ OUTBOUND'}</span>
          <span style="font-size:12px;font-weight:700">${tx.itemCode||'—'}</span>
          ${tx.size?`<span style="font-size:11px;font-weight:700;background:var(--accent-warning-soft);color:var(--accent-warning);padding:2px 7px;border-radius:8px">${tx.size}</span>`:''}
          ${tx.poRef||tx.poId?`<span style="font-size:11px;font-weight:700;background:var(--soft);color:var(--text);padding:2px 7px;border-radius:8px">${tx.poRef||tx.poId}</span>`:''}
        </div>
        <div style="font-size:14px;font-weight:500;margin-top:2px">${tx.itemName||'—'}</div>
        <div style="font-size:12px;color:var(--muted);margin-top:1px">${tx.type==='received'?`From: ${tx.supplier||'—'}`:`To: ${tx.issuedTo||'—'}`}${tx.purpose?` · ${tx.purpose}`:''}${tx.notes?` · ${tx.notes}`:''}${tx.noBill?` · No bill: ${_ilEsc(ssNoBillLabel(tx.noBill))}`:''}${tx.twinReason?` · Added anyway: ${_ilEsc(tx.twinReason)}`:''}</div>
      </div>
      <div style="text-align:right;flex-shrink:0">
        <div style="font-size:17px;font-weight:700;color:${isIn?'var(--green)':'var(--red)'}">${isIn?'+':'−'}${corr?Math.abs(Number(tx.qty)):(tx.qty||0)} <span style="font-size:12px;font-weight:400;color:var(--muted)">${tx.unit||'pcs'}</span></div>
        <div style="font-size:11px;color:var(--muted);margin-top:2px">${tx.date||''}</div>
        <div style="font-size:11px;color:var(--muted)">${tx.by||'—'}</div>
      </div>
    </div>`;
  }).join('');
  if(pager){
    if(maxPages<=1){pager.innerHTML='';return;}
    pager.innerHTML=`
      <button onclick="window.ilPagePrev()" ${_ilPage===1?'disabled':''} style="padding:5px 14px;border:1px solid var(--border);border-radius:6px;background:var(--surface);cursor:pointer;font-size:13px;font-family:inherit">← Prev</button>
      <span style="font-size:13px;color:var(--muted)">Page ${_ilPage} of ${maxPages}</span>
      <button onclick="window.ilPageNext()" ${_ilPage===maxPages?'disabled':''} style="padding:5px 14px;border:1px solid var(--border);border-radius:6px;background:var(--surface);cursor:pointer;font-size:13px;font-family:inherit">Next →</button>`;
  }
}

function _storeDashboardOldHtml(){
  const lowStock=allItems.filter(i=>getStatus(i)!=='green');
  const pendingPirs=allPoIssueRequests.filter(_pirOpen);
  const recent=allTransactions.slice(0,10);
  return`<div class="page-head"><div class="page-title">Store Dashboard</div><div class="page-sub">Welcome, ${session.name}</div></div>
  ${pendingPirs.length?`<div class="card" style="border-left:3px solid var(--red)">
    <div class="card-title">Pending PO Issue Requests (${pendingPirs.length})</div>
    ${pendingPirs.slice(0,5).map(r=>`<div class="req-card">
      <div class="req-head">
        <div><div style="font-weight:700;color:var(--red);font-size:14px">${r.poId||'—'}</div>
          <div style="font-size:12px;color:var(--muted)">${r.poName||'—'} · ${r.poQty||0} pcs</div></div>
        <button class="btn-sm" onclick="window.openPoIssueDetail('${r.id}')">Issue →</button>
      </div>
      <div style="font-size:12px;color:var(--muted)">${(r.snapshot||[]).filter(l=>l.issued<l.required).length} item(s) remaining</div>
    </div>`).join('')}
    ${pendingPirs.length>5?`<div style="text-align:center;margin-top:6px"><button class="btn-sm" onclick="window.showPage('po-issue-list')">View all ${pendingPirs.length} requests</button></div>`:''}
  </div>`:`<div class="card"><div class="card-title">PO Issue Requests</div><div class="empty" style="padding:1rem">No pending requests ✓</div></div>`}
  ${lowStock.length?`<div class="card" style="border-left:3px solid var(--amber)">
    <div class="card-title">⚠ Low / Out of Stock (${lowStock.length})</div>
    ${lowStock.slice(0,10).map(i=>`<div class="info-row">
      <span><strong>${i.code}</strong> — ${i.name}</span>
      <span class="badge badge-${getStatus(i)}">${getBalance(i)} ${i.unit}</span>
    </div>`).join('')}
    ${lowStock.length>10?`<div style="font-size:12px;color:var(--muted);padding-top:6px">+${lowStock.length-10} more items below threshold</div>`:''}
  </div>`:'<div class="alert-banner alert-green">All items are in stock ✓</div>'}
  ${_storeIsSuper()?`<div class="card" style="border-left:3px solid #dc2626">
    <div class="card-title">⚠ Admin — Danger Zone</div>
    <div style="font-size:13px;color:var(--muted);margin-bottom:10px">Overwrites ALL live balances with the hardcoded master list (${INITIAL_ITEMS.length} items). Wipes any unrecorded updates Raees has made. Use only after a verified full physical count.</div>
    <button class="btn-primary" onclick="window.syncStoreItems()">⟳ Apply Stock Update</button>
    <div style="margin-top:14px;padding-top:12px;border-top:1px dashed var(--border)">
      <div style="font-size:13px;color:var(--muted);margin-bottom:8px">One-shot recovery: replays every receive/issue in <code>store_transactions</code> on top of the May-1 seed and shows you a current-vs-reconstructed comparison before any write.</div>
      <button class="btn-sm" onclick="window.reconstructStockPreview()">↺ Preview Reconstruction</button>
    </div>
  </div>`:''}
  <div class="card">
    <div class="card-title">Recent Activity (last 10)</div>
    ${recent.length?recent.map(tx=>{const corr=tx.type==='received'&&(Number(tx.qty)||0)<0;const isIn=tx.type==='received'&&!corr;return`<div class="tx-row">
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span style="font-size:11px;font-weight:700;color:${isIn?'var(--green)':'var(--red)'}">${corr?'▼ CORR':isIn?'▲ IN':'▼ OUT'}</span>
          <span style="font-size:12px;font-weight:700">${tx.itemCode||'—'}</span>
        </div>
        <div style="font-size:14px;margin-top:1px">${tx.itemName||'—'}</div>
      </div>
      <div style="text-align:right;flex-shrink:0">
        <div style="font-weight:700;color:${isIn?'var(--green)':'var(--red)'}">${isIn?'+':'−'}${corr?Math.abs(Number(tx.qty)):(tx.qty||0)} ${tx.unit||'pcs'}</div>
        <div style="font-size:11px;color:var(--muted)">${tx.date||''}</div>
      </div>
    </div>`;}).join(''):'<div class="empty" style="padding:1rem">No transactions yet.</div>'}
  </div>
  <div style="height:80px"></div>`;
}

// The Store danger zone (full stock overwrite, reconstruct-from-log) —
// Afnan and Ammar, by USERNAME, never the owner role (widened to Ammar on
// 25 Sept 2026: "give ammar the same access as i do"). App-layer only:
// store_items is signedIn()-writable in firestore.rules.
const _STORE_SUPER_USERS=['afnan','ammar'];
function _storeIsSuper(){return !!(typeof session!=='undefined'&&session&&_STORE_SUPER_USERS.includes(session.u));}

async function syncStoreItems(){
  if(!_storeIsSuper()){showToast('Only Afnan or Ammar can run a full stock overwrite.',true);return;}
  const phrase=prompt(`⚠ DANGER — Full Stock Overwrite\n\nThis REPLACES all live balances for ${INITIAL_ITEMS.length} items with the hardcoded master list. Any of Raees's recent updates that are not in the master list will be permanently lost.\n\nType OVERWRITE STOCK (in caps) to confirm:`);
  if(phrase!=='OVERWRITE STOCK'){showToast('Cancelled — phrase did not match.',true);return;}
  if(!confirm(`Last chance. Overwrite ${INITIAL_ITEMS.length} items with master values now?`))return;
  showToast('Syncing inventory…');
  try{
    await Promise.all(INITIAL_ITEMS.map(item=>fsSet('store_items',item.code,item).catch(e=>console.warn('Sync fail:',item.code,e))));
    const items=await fsList('store_items');
    allItems=items;
    await logActivity('⚠ Stock overwritten from master',`${INITIAL_ITEMS.length} items reset to seed values by ${session.name}`).catch(()=>{});
    showToast(`Inventory synced ✓ — ${INITIAL_ITEMS.length} items updated`);
    window.showPage('store-inventory');
  }catch(e){showToast('Sync error: '+e.message,true);}
}
window.syncStoreItems=syncStoreItems;

// ══════════════════════════════════════════
// ONE-SHOT RECONSTRUCTION FROM TRANSACTION LOG
// Replays every store_transactions row on top of INITIAL_ITEMS (May-1
// seed) so afnan can recover from the accidental Apply-Stock-Update
// overwrite. Direct edits via the Edit-item dialog are NOT in the log,
// so reconstructed totals are approximations — preview before applying.
// ══════════════════════════════════════════
async function _fsListAll(col,batchSize=1000){
  const tok=await getStoreToken();
  const out=[];let pageToken='';
  do{
    const url=`${_FS_BASE}/${col}?pageSize=${batchSize}${pageToken?`&pageToken=${encodeURIComponent(pageToken)}`:''}`;
    const d=await _fsJson(col,await _fsFetch(url,{headers:{Authorization:`Bearer ${tok}`}}));
    if(d.documents)out.push(...d.documents.map(fromFsDoc));
    pageToken=d.nextPageToken||'';
  }while(pageToken);
  return out;
}

function _reconstructFromTxns(txns){
  const seed=new Map();
  for(const it of INITIAL_ITEMS)seed.set(it.code,JSON.parse(JSON.stringify(it)));
  const recon=new Map();
  for(const[k,v]of seed)recon.set(k,JSON.parse(JSON.stringify(v)));
  const sorted=[...txns].sort((a,b)=>(a.ts||0)-(b.ts||0));
  for(const tx of sorted){
    const code=tx.itemCode;if(!code)continue;
    const sign=tx.type==='received'?+1:tx.type==='issued'?-1:0;
    if(!sign)continue;
    let item=recon.get(code);
    if(!item){
      const cur=allItems.find(i=>i.code===code);if(!cur)continue;
      item=JSON.parse(JSON.stringify(cur));
      if(item.sizeSpecific&&item.sizes){for(const sz of Object.keys(item.sizes))item.sizes[sz]=0;}
      else item.balance=0;
      recon.set(code,item);
    }
    const qty=parseInt(tx.qty)||0;
    if(item.sizeSpecific&&item.sizes){
      const keys=Object.keys(item.sizes);if(!keys.length)continue;
      const per=Math.floor(qty/keys.length);
      for(const k of keys)item.sizes[k]=Math.max(0,(parseInt(item.sizes[k])||0)+sign*per);
    }else{
      item.balance=Math.max(0,(parseInt(item.balance)||0)+sign*qty);
    }
  }
  return recon;
}

window.reconstructStockPreview=async function(){
  if(!_storeIsSuper()){showToast('Restricted to Afnan and Ammar',true);return;}
  showToast('Loading all transactions…');
  let txns;
  try{txns=await _fsListAll('store_transactions');}
  catch(e){showToast('Load failed: '+e.message,true);return;}
  // A read that comes back with nothing would reconstruct every item back to
  // the May-1 seed and offer to Apply that over the live balances. Before the
  // helpers checked r.ok this was reachable from a plain 403.
  if(!txns.length){
    showToast('Read returned 0 transactions — refusing to preview a rebuild from an empty log',true);
    return;
  }
  const recon=_reconstructFromTxns(txns);
  const rows=[];
  for(const cur of allItems){
    const r=recon.get(cur.code);
    const curBal=getBalance(cur);
    const reconBal=r?getBalance(r):null;
    const delta=reconBal===null?null:reconBal-curBal;
    rows.push({code:cur.code,name:cur.name,unit:cur.unit||'pcs',current:curBal,reconstructed:reconBal,delta,sized:!!cur.sizeSpecific,curSizes:cur.sizes||null,reconSizes:r?.sizes||null,inSeed:!!INITIAL_ITEMS.find(s=>s.code===cur.code)});
  }
  rows.sort((a,b)=>{
    if(a.delta===null&&b.delta===null)return a.code.localeCompare(b.code);
    if(a.delta===null)return 1;if(b.delta===null)return -1;
    return Math.abs(b.delta)-Math.abs(a.delta);
  });
  _showReconstructionModal(rows,recon,txns.length);
};

function _showReconstructionModal(rows,recon,txCount){
  document.getElementById('_recon-modal')?.remove();
  const changed=rows.filter(r=>r.delta!==null&&r.delta!==0).length;
  const noBaseline=rows.filter(r=>r.reconstructed===null).length;
  const m=document.createElement('div');
  m.id='_recon-modal';
  m.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:2300;display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML=`<div style="background:var(--surface);border-radius:14px;width:100%;max-width:880px;max-height:90vh;display:flex;flex-direction:column;box-shadow:0 16px 56px rgba(0,0,0,.3)">
    <div style="padding:14px 18px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
      <div>
        <div style="font-weight:700;font-size:16px">Reconstruction Preview</div>
        <div style="font-size:12px;color:var(--muted)">${txCount} transactions replayed · ${changed} items would change · ${noBaseline} item(s) not in May-1 seed</div>
      </div>
      <button onclick="document.getElementById('_recon-modal').remove()" style="background:none;border:none;font-size:23px;cursor:pointer;color:var(--muted)">×</button>
    </div>
    <div style="padding:10px 14px;background:var(--accent-warning-soft);border-bottom:1px solid var(--accent-warning);font-size:13px;color:var(--accent-warning)">
      ⚠ This rebuild does not capture direct balance edits done via the per-item Edit dialog (those don't write to <code>store_transactions</code>). Compare numbers with Raees before hitting Apply.
    </div>
    <div style="overflow:auto;flex:1;padding:0 14px">
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead style="position:sticky;top:0;background:var(--surface);border-bottom:2px solid var(--line)">
          <tr><th style="text-align:left;padding:8px 6px">Code</th><th style="text-align:left;padding:8px 6px">Name</th><th style="text-align:right;padding:8px 6px">Current</th><th style="text-align:right;padding:8px 6px">Reconstructed</th><th style="text-align:right;padding:8px 6px">Δ</th></tr>
        </thead>
        <tbody>
        ${rows.map(r=>{
          const dStyle=r.delta===null?'color:var(--muted)':r.delta>0?'color:var(--accent-success);font-weight:700':r.delta<0?'color:#dc2626;font-weight:700':'color:var(--muted)';
          const dTxt=r.delta===null?'no seed':(r.delta>0?'+':'')+r.delta;
          return`<tr style="border-bottom:1px solid var(--soft)">
            <td style="padding:6px;font-weight:700">${r.code}</td>
            <td style="padding:6px">${r.name}${r.sized?' <span style="font-size:11px;color:var(--muted)">(sized)</span>':''}${r.inSeed?'':' <span style="font-size:11px;color:var(--accent-warning)">[not in seed]</span>'}</td>
            <td style="padding:6px;text-align:right">${r.current} ${r.unit}</td>
            <td style="padding:6px;text-align:right">${r.reconstructed===null?'—':r.reconstructed+' '+r.unit}</td>
            <td style="padding:6px;text-align:right;${dStyle}">${dTxt}</td>
          </tr>`;
        }).join('')}
        </tbody>
      </table>
    </div>
    <div style="padding:12px 18px;border-top:1px solid var(--border);display:flex;gap:10px;justify-content:flex-end;align-items:center">
      <button class="btn-sm" onclick="window._exportReconCsv()">Download CSV</button>
      <button class="btn-sm" onclick="document.getElementById('_recon-modal').remove()">Close</button>
      <button class="btn-primary" onclick="window._applyReconstruction()">Apply Reconstruction</button>
    </div>
  </div>`;
  document.body.appendChild(m);
  window._reconRows=rows;window._reconMap=recon;
}

window._exportReconCsv=function(){
  const rows=window._reconRows||[];if(!rows.length)return;
  const lines=['code,name,unit,current,reconstructed,delta,in_seed'];
  for(const r of rows)lines.push([r.code,JSON.stringify(r.name),r.unit,r.current,r.reconstructed===null?'':r.reconstructed,r.delta===null?'':r.delta,r.inSeed?'yes':'no'].join(','));
  const blob=new Blob([lines.join('\n')],{type:'text/csv'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=`stock-reconstruction-${todayStr()}.csv`;a.click();
  URL.revokeObjectURL(url);
};

window._applyReconstruction=async function(){
  if(!_storeIsSuper()){showToast('Restricted to Afnan and Ammar',true);return;}
  const recon=window._reconMap;if(!recon||!recon.size){showToast('Nothing to apply.',true);return;}
  const phrase=prompt(`⚠ APPLY RECONSTRUCTION\n\nThis will overwrite the live balances of ${recon.size} items with the reconstructed values. Items missing from the seed are left untouched.\n\nType APPLY RECONSTRUCTION (in caps) to confirm:`);
  if(phrase!=='APPLY RECONSTRUCTION'){showToast('Cancelled — phrase did not match.',true);return;}
  showToast('Applying reconstruction…');
  let ok=0,fail=0;
  for(const cur of allItems){
    const r=recon.get(cur.code);if(!r)continue;
    const updated={...cur};
    if(cur.sizeSpecific&&r.sizes)updated.sizes=r.sizes;
    else if(!cur.sizeSpecific&&typeof r.balance==='number')updated.balance=r.balance;
    else continue;
    delete updated._id;
    try{await fsSet('store_items',cur.code,updated);ok++;
      const idx=allItems.findIndex(i=>i.code===cur.code);if(idx>=0)allItems[idx]={...updated,_id:cur.code};
    }catch(e){fail++;console.warn('Recon write fail',cur.code,e);}
  }
  await logActivity('Stock reconstructed from transactions',`${ok} updated, ${fail} failed (by ${session.name})`).catch(()=>{});
  document.getElementById('_recon-modal')?.remove();
  showToast(`Reconstruction applied ✓ — ${ok} updated${fail?', '+fail+' failed':''}`);
  window.showPage('store-inventory');
};

// ══════════════════════════════════════════
// js/env.js picks live or the local emulator; without it (an old cached page) it is live.
const _FS_BASE=(typeof window!=='undefined'&&window.__GV_ENV&&window.__GV_ENV.restBase)||`https://firestore.googleapis.com/v1/projects/groovy-gatepass/databases/(default)/documents`;
// The bare RESOURCE NAME, which is what a runQuery __name__ cursor takes —
// `projects/…/documents/…`, never the https:// endpoint _FS_BASE is.
const _FS_DOCS=_FS_BASE.replace(/^https:\/\/firestore\.googleapis\.com\/v1\//,'');

async function getStoreToken(){
  if(!auth.currentUser)throw new Error('Not signed in');
  return await auth.currentUser.getIdToken(false);
}
function fsVal(v){
  if(v===null||v===undefined)return{nullValue:null};
  if(typeof v==='boolean')return{booleanValue:v};
  if(typeof v==='number')return Number.isInteger(v)?{integerValue:String(v)}:{doubleValue:v};
  if(typeof v==='string')return{stringValue:v};
  if(Array.isArray(v))return{arrayValue:{values:v.map(fsVal)}};
  if(typeof v==='object')return{mapValue:{fields:toFsFields(v)}};
  return{nullValue:null};
}
function toFsFields(obj){
  const f={};
  for(const[k,v]of Object.entries(obj))f[k]=fsVal(v);
  return f;
}
function fromFsVal(v){
  if('nullValue'in v)return null;
  if('booleanValue'in v)return v.booleanValue;
  if('integerValue'in v)return parseInt(v.integerValue);
  if('doubleValue'in v)return v.doubleValue;
  if('stringValue'in v)return v.stringValue;
  if('arrayValue'in v)return(v.arrayValue.values||[]).map(fromFsVal);
  if('mapValue'in v)return fromFsDoc({fields:v.mapValue.fields||{}});
  return null;
}
function fromFsDoc(doc){
  const obj={};
  if(!doc||!doc.fields)return obj;
  for(const[k,v]of Object.entries(doc.fields))obj[k]=fromFsVal(v);
  if(doc.name)obj._id=doc.name.split('/').pop();
  return obj;
}
// A failed REST read used to come back as `[]` — the response body has no
// `documents` key, so the `||[]` swallowed a 401/403/429/500 whole and the
// page rendered "0 records" with no toast, no console line and nothing to
// report. THAT is how the Stock Log "vanished". Every read below now checks
// r.ok and throws an error naming the collection and the status, so a
// refused read reads as a refused read and not as an empty store.
// 429 = RESOURCE_EXHAUSTED. On Firestore that is almost always the daily
// read quota (50,000/day on the free Spark plan), occasionally a burst
// limit. A burst is worth retrying; an exhausted daily quota is not going
// to clear in eight seconds, so this is bounded at three tries and then
// reports honestly rather than hammering a quota that is already gone.
const _FS_RETRY_STATUS={429:1,503:1,500:1};
function _fsRetryWait(res,attempt){
  const h=res&&res.headers&&typeof res.headers.get==='function'?res.headers.get('Retry-After'):null;
  const secs=h?parseInt(h,10):NaN;
  if(Number.isFinite(secs)&&secs>0)return Math.min(secs*1000,8000);
  return Math.min(500*Math.pow(2,attempt),4000)+Math.floor(Math.random()*250);
}
async function _fsFetch(url,init,tries=3){
  let res=null;
  for(let i=0;i<tries;i++){
    res=await fetch(url,init);
    if(res.ok||!_FS_RETRY_STATUS[res.status]||i===tries-1)return res;
    await new Promise(r=>setTimeout(r,_fsRetryWait(res,i)));
  }
  return res;
}
function _fsThrow(col,res,body){
  let msg=(body&&body.error&&body.error.message)||(res&&res.statusText)||'read failed';
  // A bare "429" tells the next person nothing. Say what it means.
  if(res&&res.status===429)msg='Firestore read quota or rate limit exhausted';
  const err=new Error(col+': '+msg+' (HTTP '+((res&&res.status)||'?')+')');
  err.quota=!!(res&&res.status===429);
  err.collection=col;err.status=res&&res.status;
  if(body&&body.error&&body.error.status)err.code=body.error.status;
  throw err;
}
async function _fsJson(col,res){
  let body=null;
  try{body=await res.json();}
  catch(e){if(!res.ok)_fsThrow(col,res,null);throw new Error(col+': unreadable response — '+e.message);}
  if(!res.ok)_fsThrow(col,res,body);
  return body;
}
// Pages through nextPageToken. It used to ignore the token entirely, so a
// collection larger than one response page was silently truncated — items
// simply stopped existing as far as the rest of the app was concerned.
async function fsList(col,pageSize=300){
  const tok=await getStoreToken();
  const out=[];let pageToken='';let guard=0;
  do{
    const url=`${_FS_BASE}/${col}?pageSize=${pageSize}`+(pageToken?`&pageToken=${encodeURIComponent(pageToken)}`:'');
    const d=await _fsJson(col,await _fsFetch(url,{headers:{Authorization:`Bearer ${tok}`}}));
    if(d.documents)out.push(...d.documents.map(fromFsDoc));
    pageToken=d.nextPageToken||'';
  }while(pageToken&&++guard<200);
  return out;
}
async function fsSet(col,id,data){
  const tok=await getStoreToken();
  const r=await fetch(`${_FS_BASE}/${col}/${encodeURIComponent(id)}`,{
    method:'PATCH',
    headers:{Authorization:`Bearer ${tok}`,'Content-Type':'application/json'},
    body:JSON.stringify({fields:toFsFields(data)})
  });
  if(!r.ok){const e=await r.json();throw new Error(e.error?.message||'Write failed');}
  return true;
}
async function fsAdd(col,data){
  const id=Date.now().toString(36)+Math.random().toString(36).slice(2,7);
  try{await fsSet(col,id,data);return id;}catch(e){if(!e||e.name!=='TypeError')throw e;}   // only a lost connection goes on: the record may be saved
  for(let n=1;n<4;n++){
    await new Promise(r=>setTimeout(r,n*1000));
    try{
      const tok=await getStoreToken(),r=await fetch(`${_FS_BASE}/${col}/${encodeURIComponent(id)}`,{headers:{Authorization:`Bearer ${tok}`}});
      if(r.ok)return id;
      if(r.status===404){await fsSet(col,id,data);return id;}
      break;
    }catch(e){if(!e||e.name!=='TypeError')throw e;}
  }
  throw new Error('The connection dropped, so it is not known if this was saved. Refresh and look first, before you save it again.');
}
async function fsDelete(col,id){
  const tok=await getStoreToken();
  const r=await fetch(`${_FS_BASE}/${col}/${encodeURIComponent(id)}`,{method:'DELETE',headers:{Authorization:`Bearer ${tok}`}});
  // A refused delete used to report success to the caller, which then told
  // the user "deleted" and dropped the row from the local array.
  if(!r.ok)_fsThrow(col,r,await r.json().catch(()=>null));
}
// runQuery answers a FAILURE with a bare `{error:{...}}` object rather than
// the array of results, and can also return `[{error:{...}}]`. Both used to
// fall through `Array.isArray(...)?...:[]` and `.filter(d=>d.document)` into
// an empty list, so a refused or over-large query was indistinguishable from
// a collection with nothing in it.
async function _fsRunQuery(col,structuredQuery){
  const tok=await getStoreToken();
  const res=await _fsFetch(`${_FS_BASE}:runQuery`,{
    method:'POST',
    headers:{Authorization:`Bearer ${tok}`,'Content-Type':'application/json'},
    body:JSON.stringify({structuredQuery})
  });
  const body=await _fsJson(col,res);
  if(!Array.isArray(body))_fsThrow(col,res,body);
  const bad=body.find(d=>d&&d.error);
  if(bad)_fsThrow(col,res,bad);
  return body.filter(d=>d.document).map(d=>fromFsDoc(d.document));
}
async function fsQueryWhere(col,field,value,limit=50){
  return _fsRunQuery(col,{from:[{collectionId:col}],where:{fieldFilter:{field:{fieldPath:field},op:'EQUAL',value:fsVal(value)}},limit});
}
// Cursor-paged, so a big history is never one oversized response. The old
// single `limit:3000` call asked Firestore to return the whole movement log
// in one body; this walks it in pages of `page` instead.
//
// The orderBy is `<field> DESC, __name__ DESC` on purpose. Firestore already
// appends __name__ implicitly in the same direction, so this needs no
// composite index — but naming it makes the cursor EXACT: a cursor on the
// value alone would skip or repeat rows that share a `ts`.
async function fsQueryOrdered(col,orderField,limit=100,page=500){
  const out=[];let cursor=null;
  while(out.length<limit){
    const q={
      from:[{collectionId:col}],
      orderBy:[{field:{fieldPath:orderField},direction:'DESCENDING'},
               {field:{fieldPath:'__name__'},direction:'DESCENDING'}],
      limit:Math.min(page,limit-out.length)
    };
    if(cursor)q.startAt={values:cursor,before:false};
    const batch=await _fsRunQuery(col,q);
    out.push(...batch);
    if(batch.length<q.limit)break;
    const last=batch[batch.length-1];
    if(last[orderField]==null||!last._id)break;   // cannot build a cursor — stop rather than loop
    cursor=[fsVal(last[orderField]),{referenceValue:`${_FS_DOCS}/${col}/${last._id}`}];
  }
  return out;
}
// ── New look (ui-kit/src/screens/StoreRoom.tsx): Store Dashboard, Inventory and Log ──────────────────────────────────────────
// Behind the per-user flag in js/kit-mount.js (kitEnabled(), off for everyone). Flag off, or the kit fails to load / throws: the three
// _store*OldHtml() functions above draw today's pages, byte for byte. js/shared.js sets the string with innerHTML, so with the flag on the
// render function returns an empty host and mounts the kit one tick later. READ-ONLY: the model is the data this file already loaded;
// every action is the function today's button calls (showPage, showAddItemForm, editStoreItem, openPoIssueDetail, ilRetryLoad's reload).
function _storeKitOn(){return typeof kitEnabled==='function'&&kitEnabled();}
function _storeKitErr(col){
  const err=_storeLoadFailed(col);if(!err)return null;
  const why=err&&err.quota
    ?'The Firestore read quota or rate limit is exhausted. Check Firebase Console → Usage.'
    :_storeIsPermission(err)
      ?'The read was refused. Check that the published firestore.rules match the repo.'
      :'The read did not come back.';
  return{why,message:(err&&err.message)||'unknown error'};
}
function _storeKitItem(i){return{code:i.code||'',name:i.name||'',category:i.category||'',unit:i.unit||'',balance:getBalance(i),min:_thresholdOf(i),level:getStatus(i),sizes:i.sizeSpecific?formatSizes(i):'',imageUrl:i.imageUrl||'',createdAt:i.createdAt||0};}
function _storeKitTx(t,n){return{id:t.id||t._id||('tx'+n),type:t.type||'',qty:t.qty,unit:t.unit||'',itemCode:t.itemCode||'',itemName:t.itemName||'',size:t.size||'',poRef:t.poRef||t.poId||'',supplier:t.supplier||'',issuedTo:t.issuedTo||'',purpose:t.purpose||'',notes:t.notes||'',date:t.date||'',by:t.by||''};}
function _storeKitModel(view){
  const cats=_allCats();
  return{view,userName:(session&&session.name)||'',isSuper:view==='dashboard'&&_storeIsSuper(),
    items:allItems.map(_storeKitItem),itemsError:_storeKitErr('store_items'),
    cats:cats.map(c=>({key:c,label:_catLabel(c)})),catError:(_storeLoadFailed('store_categories')&&(_storeLoadFailed('store_categories').message||'unknown error'))||'',
    pirs:view==='dashboard'?allPoIssueRequests.filter(_pirOpen).map(r=>({id:r.id,poId:r.poId||'',poName:r.poName||'',poQty:r.poQty||0,remaining:(r.snapshot||[]).filter(l=>l.issued<l.required).length})):[],
    txs:view==='inventory'?[]:allTransactions.slice(0,view==='dashboard'?10:_STORE_TXN_FULL).map((t,n)=>_storeKitTx(t,n)),
    txError:view==='inventory'?null:_storeKitErr('store_transactions')};
}
// The old page for a view, drawn into the main area (the fallback, and "Open today's ...").
function _storeOldInto(view){
  const m=document.getElementById('main-content');if(!m)return;
  if(view==='dashboard')m.innerHTML=_storeDashboardOldHtml();
  else if(view==='inventory')m.innerHTML=_storeInventoryOldHtml();
  else{m.innerHTML=_storeLogOldHtml();refreshIssueLog();}
}
function _storeKitActions(view){
  const page='store-'+view;
  return{
    go:p=>window.showPage(p),
    addItem:()=>window.showAddItemForm(),
    edit:code=>window.editStoreItem(code),
    preview:(url,code)=>window._invImgPreview(url,code),
    issuePo:id=>window.openPoIssueDetail(id),
    openOld:()=>{const h=document.getElementById('store-kit-host');if(h)kitUnmount(h);_storeOldInto(view);},
    // Retry = the same reads today's Retry makes, then the page is drawn again.
    retry:async()=>{
      if(view==='log')await loadStoreTransactions('full',true);
      else{if(view==='dashboard'&&_storeLoadFailed('store_transactions')&&!_storeLoadFailed('store_items'))await loadStoreTransactions('recent',true);else await loadStoreData();}
      if(currentPage===page)window.showPage(page);
    },
  };
}
function _storeKitMount(view){
  const host=document.getElementById('store-kit-host');
  if(!host||currentPage!=='store-'+view)return;
  kitMount(host,'StoreRoom',{vm:_storeKitModel(view),actions:_storeKitActions(view)},()=>{if(host.isConnected!==false&&currentPage==='store-'+view)_storeOldInto(view);});
}
function _storeKitHost(view){setTimeout(()=>_storeKitMount(view),0);return'<div id="store-kit-host"></div>';}
function renderStoreDashboard(){return _storeKitOn()?_storeKitHost('dashboard'):_storeDashboardOldHtml();}
function renderInventory(){return _storeKitOn()?_storeKitHost('inventory'):_storeInventoryOldHtml();}
function renderStoreLog(){return _storeKitOn()?_storeKitHost('log'):_storeLogOldHtml();}

// ── Store utilities ──
function getBalance(item){
  if(item.sizeSpecific)return _storeNum(Object.values(item.sizes||{}).reduce((s,v)=>s+_storeNum(v),0));
  return _storeNum(item.balance);
}
// Parse a low-stock threshold from raw input, preserving an explicit 0
// (0 = "never flag as low"). Blank / invalid falls back to the default.
const _STORE_DEFAULT_LOW=200;   // the one low-stock default: form, parse fallback and status
function _parseThreshold(v,dflt){
  const t=parseInt(v,10);
  return(Number.isFinite(t)&&t>=0)?t:(dflt==null?_STORE_DEFAULT_LOW:dflt);
}
// Effective threshold for an item — honours an explicit 0, only defaults
// to _STORE_DEFAULT_LOW when no threshold has been set at all.
function _thresholdOf(item){
  return(item&&item.lowStockThreshold!=null)?item.lowStockThreshold:_STORE_DEFAULT_LOW;
}
function getStatus(item){
  const b=getBalance(item);
  if(b<=0)return'red';
  if(b<_thresholdOf(item))return'amber';
  return'green';
}
function formatSizes(item){return Object.entries(item.sizes||{}).map(([k,v])=>`${k}: ${v}`).join(' · ');}
function todayStr(){return new Date().toISOString().split('T')[0];}
function tsLabel(ts){return ts?new Date(ts).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'2-digit',hour:'2-digit',minute:'2-digit'}):'—';}
function safeId(str){return(str||'').replace(/[^a-zA-Z0-9]/g,'_');}
function normPO(s){return s.replace(/[\s\-]/g,'').toLowerCase();}
// ── Store data loader (lazy — called on first store page visit) ──
//
// Which reads failed on the last run, by collection name. A page can ask
// `_storeLoadFailed('store_transactions')` and render an honest error state
// instead of an empty one — "nothing came back" and "there is nothing" have
// to look different, which is the whole lesson of the vanished Stock Log.
let _storeLoadErrors={};
function _storeLoadFailed(col){return _storeLoadErrors[col]||null;}
// Exposed for tests and for anything that needs to know how deep the
// in-memory movement history actually goes.
function _storeTxnLoadedDepth(){return _storeTxnDepth;}
function _storeIsPermission(e){
  return !!e&&(e.code==='PERMISSION_DENIED'||e.status===401||e.status===403
    ||String(e.message||'').indexOf('permission')>-1);
}
// The full movement history is THOUSANDS of documents and only three pages
// read it — the Log, Analytics, and the Dashboard's last-ten strip. It used
// to ride in the load-everything path, so opening Receive, Issue, Inventory,
// Templates or any PO-issue page quietly cost ~3,000 Firestore reads that
// nothing on screen used. That is what exhausted the read quota and turned
// every subsequent read into an HTTP 429. It is loaded on demand now, once
// per session, by `loadStoreTransactions()`.
// It is loaded in TWO DEPTHS, because the three pages do not want the same
// thing. The Store Dashboard — the page every store user lands on — renders
// `allTransactions.slice(0,10)`, and was reading 3,000 documents to show
// ten. The Log and Analytics genuinely do scan the whole history.
//
// Blaze removed the daily cap, so this is now a bill rather than an outage;
// it is still 120x more reads than that page has any use for.
const _STORE_TXN_RECENT=25;    // the Dashboard's last-ten strip, with headroom
const _STORE_TXN_FULL=3000;    // the Log and Analytics, which scan everything
const _STORE_TXN_LIMIT=_STORE_TXN_FULL;   // kept: the Retry path's full re-read
// How many rows the history in memory was READ AT, so a page asking for less
// than we already hold is free, and one asking for more upgrades.
let _storeTxnDepth=0;
function _storeTxnWant(need){return need==='full'?_STORE_TXN_FULL:_STORE_TXN_RECENT;}
function _storeTxnJob(limit){
  return{name:'store_transactions',
    run:()=>fsQueryOrdered('store_transactions','ts',limit),
    apply:v=>{allTransactions=v;}};
}
const _STORE_TXN_LOAD=_storeTxnJob(_STORE_TXN_FULL);
// `need` is 'recent' (default) or 'full'; `force` re-reads whatever the
// current depth is, which is what the Log's Retry button wants.
async function loadStoreTransactions(need,force){
  const want=_storeTxnWant(need);
  if(!force&&_storeTxnDepth>=want)return[];
  const failed=await _storeRunLoads([_storeTxnJob(want)]);
  _storeTxnDepth=failed.length?0:want;
  if(failed.length)_storeReportFailures(failed);
  return failed;
}
// Anything that WRITES against the history has to work from the FULL history,
// never the Dashboard's 25 — `_renameStoreItemCode` migrates every row
// carrying the old code, and a partial scan would silently miss most of them
// while reporting a count that looks fine.
async function _storeEnsureTransactions(){
  if(_storeTxnDepth<_STORE_TXN_FULL)await loadStoreTransactions('full');
  return _storeTxnDepth>=_STORE_TXN_FULL;
}
const _STORE_LOADS=[
  {name:'store_items',        run:()=>fsList('store_items'),                          apply:v=>{allItems=v;}},
  {name:'trim_templates',     run:()=>fsList('trim_templates'),                       apply:v=>{allTemplates=v;_storeTplAt=Date.now();}},
  {name:'store_requests',     run:()=>fsList('store_requests'),                       apply:v=>{allRequests=v;}},
  // Custom categories added in-app (anything outside CAT_LABELS). When this
  // read fails, those categories and every item sitting in one disappear
  // from the Inventory chips — so it is NOT optional-and-silent any more.
  {name:'store_categories',   run:()=>fsList('store_categories'),                     apply:v=>{allStoreCategories=v;}},
  {name:'po_issue_requests',  optional:true, run:()=>fsList('po_issue_requests'),     apply:v=>{allPoIssueRequests=v;}},
  {name:'po_edit_requests',   optional:true, run:()=>fsList('po_edit_requests'),      apply:v=>{allPoEditRequests=v;}},
  {name:'po_shortfalls',      optional:true, run:()=>fsList('po_shortfalls'),         apply:v=>{allPoShortfalls=v;}},
];
// Runs the jobs, applies whatever came back, returns the ones that did not.
// Never throws — one refused collection must not take the other seven down
// with it, which is exactly what the old Promise.all did.
async function _storeRunLoads(jobs){
  const settled=await Promise.allSettled(jobs.map(j=>j.run()));
  const failed=[];
  settled.forEach((r,i)=>{
    if(r.status==='fulfilled'){
      delete _storeLoadErrors[jobs[i].name];
      try{jobs[i].apply(Array.isArray(r.value)?r.value:[]);}
      catch(e){console.warn('[loadStoreData] could not apply '+jobs[i].name+':',e);}
    }else{
      _storeLoadErrors[jobs[i].name]=r.reason||new Error('load failed');
      failed.push({job:jobs[i],err:r.reason});
      console.warn('[loadStoreData] '+jobs[i].name+' failed:',(r.reason&&(r.reason.code||r.reason.message))||r.reason);
    }
  });
  return failed;
}
// `!allItems.length` used to be the "already loaded" test, so a failed
// store_items read re-ran the WHOLE loader on every single store page
// navigation — the last thing a quota that is already exhausted needs.
let _storeLoadAttempted=false,_storeTplAt=0;   // when the trim lists were read (js/product-library.js uses the same copy)
function _storeDataLoaded(){return _storeLoadAttempted||!!(allItems&&allItems.length);}
async function loadStoreData(){
  _storeLoadAttempted=true;
  let failed=await _storeRunLoads(_STORE_LOADS);
  // One retry behind a forced token refresh, for the auth/permission
  // failures only — a stale ID token is the one cause this can fix, and
  // re-running the reads that already worked would just double the cost.
  const retry=failed.filter(f=>_storeIsPermission(f.err)).map(f=>f.job);
  if(retry.length&&auth&&auth.currentUser){
    try{
      await auth.currentUser.getIdToken(true);
      const still=await _storeRunLoads(retry);
      const stillNames=new Set(still.map(f=>f.job.name));
      failed=failed.filter(f=>!retry.some(j=>j.name===f.job.name)||stillNames.has(f.job.name));
    }catch(e){console.warn('[loadStoreData] token refresh failed:',e);}
  }
  // Seed the master item list ONLY on a read that actually came back empty.
  // A failed read must never reach this — it would write 112 zeroed items
  // over the live balances on the strength of a 403.
  if(!_storeLoadFailed('store_items')&&!allItems.length){
    showToast('Initialising store items…');
    await Promise.all(INITIAL_ITEMS.map(item=>fsSet('store_items',item.code,item).catch(()=>{})));
    allItems=INITIAL_ITEMS.map(i=>({...i,_id:i.code}));
    showToast('Store initialised ✓');
  }
  _storeReportFailures(failed);
  return failed;
}
// NAME the collections. "Missing or insufficient permissions" on its own is
// unreportable — it is the same string whichever read was refused.
function _storeReportFailures(failed){
  const hard=failed.filter(f=>!f.job.optional);
  if(!hard.length)return;
  const names=hard.map(f=>f.job.name).join(', ');
  const err=hard[0].err;
  const why=err&&err.quota
    ?'Firestore read quota or rate limit exhausted — check Firebase Console → Usage'
    :_storeIsPermission(err)
      ?'permission denied — check the firestore.rules block for '+(hard.length===1?'that collection':'those collections')+' and that the published rules match the repo'
      :((err&&err.message)||'unknown error');
  showToast('Could not load: '+names+' ('+why+')',true);
  console.warn('[loadStoreData] gave up on:',names,hard.map(f=>f.err));
}
// Internal store navigation (maps store section IDs back to showPage)
function renderStoreSection(id){window.showPage('store-'+id);}

// ══════════════════════════════════════════════════════════════════════
// PO ISSUE REQUESTS · EDIT REQUESTS · SHORTFALLS · APPROVER INBOX
// ══════════════════════════════════════════════════════════════════════
const _EDIT_APPROVERS=['ammar','arfat','mustafa'];
function _canApproveEdits(){return _EDIT_APPROVERS.includes(session&&session.u)||(typeof qaCanLook==='function'&&qaCanLook());}   // QA looks; its approve / edit saves are refused by the write guard
function _findItem(code){return allItems.find(i=>i.code===code);}
function _itemStockOf(code){const it=_findItem(code);return it?getBalance(it):0;}
function _lineId(){return 'L'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);}
function _pirLineHasOpenEdit(reqId,lineId){return allPoEditRequests.some(r=>r.issueRequestId===reqId&&r.lineId===lineId&&r.status==='pending');}
// Is there still something to issue? Read from the lines, not from the saved status: a line added after everything was issued left the status at "fully_issued".
function _pirOpen(r){return(r.snapshot?r.snapshot.some(l=>l.issued<l.required):r.status!=='fully_issued')&&!_storePoCancelled(_storePoOf(r.poId));}
function _pirLine(req,lineId){return(req.snapshot||[]).find(l=>l.lineId===lineId);}
async function _notifyStoreRole(payload){
  if(typeof _hrmNotify==='function')return _hrmNotify({forRole:'store',...payload});
}
async function _notifyApprovers(payload){
  if(typeof _hrmNotify!=='function')return;
  for(const u of _EDIT_APPROVERS){await _hrmNotify({forUser:u,...payload});}
}

/* The trims a PO needs, as one request for the Store. Asked again (a second try, or the draft was changed) it is counted again, but only while nothing was given out:
   the check and the write are one transaction. Gives {id,state,items,short,note}: state 'made', 'recounted', or 'issued' (nothing was touched). Tells nobody: js/po-new.js does. */
async function _createPoIssueRequest(po,tpl){
  if(!Array.isArray(allItems)||!allItems.length){try{await loadStoreData();}catch(_){}}
  // This screen has always read qtyPerPiece only (the Issue Stock screen also reads the older qtyPerUnit)
  const need=trimNeed(tpl.items||[],po,ti=>ti.qtyPerPiece||1);
  const snapshot=need.lines.map(l=>{
    const take=trimTake(_findItem(l.itemCode),l),stock=take?take.qty:_itemStockOf(l.itemCode);
    return{lineId:_lineId(),itemCode:l.itemCode,itemName:l.itemName||l.itemCode,qtyPerPiece:l.qtyPerPiece,required:l.required,pricePerUnit:l.pricePerUnit||0,issued:0,shortfall:Math.max(0,l.required-stock),...(l.bySize?{bySize:l.bySize}:{})};
  });
  const pirId='PIR-'+po.id,ref=doc(db,'po_issue_requests',pirId);
  let rec=null,state='';
  await runTransaction(db,async tx=>{
    const s=await tx.get(ref),old=s.exists()?s.data():null;
    if(old&&(old.snapshot||[]).some(l=>Number(l.issued)>0)){state='issued';rec=old;return;}
    rec={id:pirId,poId:po.id,poName:po.name||po.id,productCode:po.code||'',poQty:parseInt(po.qty)||0,templateId:tpl._id||'',templateName:tpl.productName||tpl.productType||po.code,snapshot,status:'pending',createdBy:old&&old.createdBy||session.name,createdAt:old&&old.createdAt||Date.now(),...(old?{recountedBy:session.name,recountedAt:Date.now()}:{}),...(need.note?{note:need.note}:{})};
    state=old?'recounted':'made';
    tx.set(ref,_storeClean(rec));
  });
  allPoIssueRequests=allPoIssueRequests.filter(r=>r.id!==pirId);
  allPoIssueRequests.unshift({...rec,id:pirId});
  return{id:pirId,state,items:(rec.snapshot||[]).length,short:(rec.snapshot||[]).filter(l=>l.shortfall>0).length,note:rec.note||''};
}

function renderPoIssueList(){
  const pirs=allPoIssueRequests.filter(_pirOpen).sort((a,b)=>b.createdAt-a.createdAt);
  return`<div class="page-head"><div class="page-title">PO Issue Requests</div></div>
  ${!pirs.length?'<div class="card"><div class="empty" style="padding:1rem">No pending PO issue requests.</div></div>':''}
  ${pirs.map(r=>{
    const open=r.snapshot?r.snapshot.filter(l=>l.issued<l.required).length:0;
    const short=r.snapshot?r.snapshot.filter(l=>l.shortfall>0).length:0;
    const status=r.status==='partial'?'partial':'pending';
    const statusColor=status==='partial'?'var(--amber)':'var(--red)';
    const statusBg=status==='partial'?'#FEF3C7':'#FEE2E2';
    return`<div class="card" style="border-left:3px solid ${statusColor};cursor:pointer" onclick="window.openPoIssueDetail('${r.id}')">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:4px">
        <div>
          <div style="font-weight:700;font-size:15px">${r.poId||'—'}</div>
          <div style="font-size:13px;color:var(--muted)">${r.poName||'—'} · ${r.poQty||0} pcs</div>
        </div>
        <span style="font-size:12px;font-weight:700;color:${statusColor};background:${statusBg};padding:2px 10px;border-radius:10px">${status==='partial'?'Partially Issued':'Pending'}</span>
      </div>
      <div style="margin-top:8px;font-size:13px;color:var(--muted)">${open} item(s) pending${short?' · '+short+' shortfall(s)':''}</div>
    </div>`;
  }).join('')}
  <div style="height:80px"></div>`;
}

window.openPoIssueDetail=function(reqId){_issueViewingId=reqId;window.showPage('po-issue-detail');};

function renderPoIssuePickList(){
  const req=allPoIssueRequests.find(r=>r.id===_issueViewingId);
  if(!req)return`<button class="back-btn" onclick="window.showPage('po-issue-list')">← Back</button><div class="empty">Request not found.</div>`;
  const editReqs=allPoEditRequests.filter(e=>e.issueRequestId===req.id&&e.status==='pending');
  const cancelled=_storePoCancelled(_storePoOf(req.poId));
  return`<button class="back-btn" onclick="window.showPage('po-issue-list')">← PO Issue Requests</button>
  <div class="page-head"><div class="page-title">${req.poId}</div><div class="page-sub">${req.poName||'—'} · ${req.poQty||0} pcs</div></div>
  ${cancelled?`<div class="alert-banner alert-amber">This PO is cancelled. Its trims are not issued.</div>`:''}${editReqs.length?`<div class="alert-banner alert-amber">⚠ ${editReqs.length} edit request(s) pending approval. Affected lines are frozen.</div>`:''}${req.note?`<div class="alert-banner alert-amber">${_ilEsc(req.note)}</div>`:''}
  <div class="card">
    <div class="card-title">Items to Issue</div>
    ${(req.snapshot||[]).map(l=>{
      const item=_findItem(l.itemCode);
      const take=trimTake(item,l);   // by size: only what the right boxes hold
      const stock=take?take.qty:item?getBalance(item):0;
      const willIssue=Math.min(l.required-l.issued,stock);
      const short=Math.max(0,(l.required-l.issued)-stock);
      const frozen=_pirLineHasOpenEdit(req.id,l.lineId);
      const done=l.issued>=l.required;
      return`<div style="padding:10px 0;border-bottom:1px solid var(--border);${frozen?'opacity:.6;pointer-events:none':''}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:4px">
          <div><div style="font-weight:600;font-size:14px">${l.itemCode} — ${l.itemName}</div>
            <div style="font-size:12px;color:var(--muted)">Needed: ${l.required}${_trimSizeNote(l.bySize)} · Issued: ${l.issued}${_trimSizeNote(l.issuedBySize)} · Stock: ${take?formatSizes(item):stock}</div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-shrink:0">
            ${frozen?'<span style="font-size:11px;color:var(--amber);font-weight:700">⏸ EDIT PENDING</span>':done?'<span style="font-size:11px;color:var(--green);font-weight:700">✓ DONE</span>':short?`<span style="font-size:11px;color:var(--amber);font-weight:700">Short ${short}</span>`:''}
            ${!done&&!frozen&&_canApproveEdits()?`<button class="btn-sm" onclick="window.openLineEditModal('${req.id}','${l.lineId}')">Edit</button>`:''}
          </div>
        </div>
        ${!done&&!frozen&&willIssue>0?`<div style="font-size:13px;margin-top:4px">Will issue: <strong>${willIssue}</strong>${take?_trimSizeNote(take.take):''}</div>`:''}
        ${short&&!done&&!frozen?`<div style="font-size:13px;color:var(--amber);margin-top:2px">Short ${short} pcs — shortfall recorded</div>`:''}
      </div>`;
    }).join('')}
    <div style="display:${cancelled?'none':'flex'};gap:8px;margin-top:12px;flex-wrap:wrap">
      <button class="btn-primary" onclick="window.submitPoBatchIssue('${req.id}')">Issue All Available Stock</button>
      ${_canApproveEdits()?`<button class="btn-outline" onclick="window.openAddLineModal('${req.id}')">+ Add Line</button>`:''}
    </div>
  </div>
  <div style="height:80px"></div>`;
}

window.submitPoBatchIssue=async function(reqId){
  const page=allPoIssueRequests.find(r=>r.id===reqId);
  if(!page){showToast('Request not found.',true);return;}
  return _storeOnce(async()=>{
    try{
      const out=await _storeStockTx((page.snapshot||[]).map(l=>l.itemCode).filter(_findItem),{reqId,poId:page.poId},live=>{
        const req=live.req;if(!req)throw new Error('Request not found.');
        const lines=(req.snapshot||[]).map(l=>({...l})),toIssue=lines.filter(l=>l.issued<l.required&&!_pirLineHasOpenEdit(reqId,l.lineId));
        if(!toIssue.length)throw new Error('Nothing to issue (all done or frozen).');
        const moves=[],short=[],open=(l,n)=>short.push({poId:req.poId,issueRequestId:reqId,lineId:l.lineId,itemCode:l.itemCode,itemName:l.itemName,shortfall:n,createdAt:Date.now(),status:'open'});
        for(const l of toIssue){
          const item=live.items[l.itemCode];if(!item)continue;
          const take=trimTake(item,l),stock=take?take.qty:getBalance(item);
          const qty=Math.min(l.required-l.issued,stock);
          if(qty<=0){open(l,l.required-l.issued);continue;}
          if(take)item.sizes=take.sizes;
          else if(item.sizeSpecific)item.sizes=_trimSizeDeduction(item,qty,live.po).sizes;
          else item.balance=_storeNum(_storeNum(item.balance)-qty);
          moves.push({type:'issued',itemCode:item.code,itemName:item.name,issuedTo:'PO: '+req.poId,purpose:'PO trim issue',date:todayStr(),by:session.name,ts:Date.now(),qty,unit:item.unit||'pcs',poRef:req.poId});
          l.issued=take&&take.full?l.required:_storeNum(l.issued+qty);
          if(take){l.issuedBySize={...(l.issuedBySize||{})};Object.entries(take.take).forEach(([z,n])=>{l.issuedBySize[z]=(l.issuedBySize[z]||0)+n;});}
          if(l.issued<l.required)open(l,_storeNum(l.required-l.issued));
        }
        return{moves,short,req:{snapshot:lines,status:lines.every(l=>l.issued>=l.required)?'fully_issued':'partial'}};
      });
      showToast(out.req.status==='fully_issued'?'All items issued ✓':'Partial issue complete — shortfalls recorded');
    }catch(e){showToast('Error: '+e.message,true);}
    window.showPage('po-issue-detail');
  });
};

async function _checkShortfallsOnReceive(itemCode){
  const open=allPoShortfalls.filter(sf=>sf.itemCode===itemCode&&sf.status==='open');
  if(!open.length)return;
  const item=_findItem(itemCode);if(!item)return;
  const stock=getBalance(item);
  // A record is written at every short issue and none is ever closed: each line counts once, with what its request still needs now.
  const byPO={};
  for(const sf of open){
    const line=(allPoIssueRequests.find(r=>r.id===sf.issueRequestId)?.snapshot||[]).find(l=>l.lineId===sf.lineId);
    const left=line?_storeNum(line.required-(line.issued||0)):Number(sf.shortfall)||0;
    (byPO[sf.poId]=byPO[sf.poId]||{})[line?sf.issueRequestId+'|'+sf.lineId:sf._id||JSON.stringify(sf)]=left;
  }
  for(const[poId,lines]of Object.entries(byPO)){
    const total=_storeNum(Object.values(lines).reduce((s,n)=>s+Math.max(0,n),0));
    if(total>0&&stock>=total&&!_storePoCancelled(_storePoOf(poId))){
      await _notifyStoreRole({type:'shortfall_resolved',priority:'normal',title:`Stock available for ${poId}`,message:`${itemCode} is back in stock. ${total} pcs needed for ${poId}. Review PO issue request.`,actionUrl:`po-issue-detail:PIR-${poId}`});
    }
  }
}

window.openLineEditModal=function(reqId,lineId){
  const req=allPoIssueRequests.find(r=>r.id===reqId);
  const line=req?_pirLine(req,lineId):null;
  if(!line){showToast('Line not found.',true);return;}
  document.getElementById('_pe-modal')?.remove();
  const opts=allItems.map(i=>`<option value="${i.code}"${i.code===line.itemCode?' selected':''}>${i.code} — ${i.name}</option>`).join('');
  const modal=document.createElement('div');
  modal.id='_pe-modal';
  modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2200;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:var(--surface);border-radius:14px;width:100%;max-width:420px;box-shadow:0 12px 48px rgba(0,0,0,.25)">
    <div style="padding:14px 18px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
      <span style="font-weight:700;font-size:16px">Request Line Edit</span>
      <button onclick="document.getElementById('_pe-modal').remove()" style="background:none;border:none;font-size:23px;cursor:pointer;color:var(--muted)">×</button>
    </div>
    <div style="padding:16px;display:grid;gap:10px">
      <div style="font-size:14px;color:var(--muted)">Current: <strong>${line.itemCode}</strong> — ${line.itemName} · Required: ${line.required}</div>
      <div class="field"><label>Change type</label>
        <select id="_pe-type" onchange="window._peTypeChange()">
          <option value="qty">Change quantity</option>
          <option value="swap">Swap item</option>
          <option value="remove">Remove line</option>
        </select>
      </div>
      <div id="_pe-qty-row" class="field"><label>New quantity</label><input id="_pe-qty" type="number" min="1" value="${line.required}"></div>
      <div id="_pe-swap-row" class="field" style="display:none"><label>New item</label><select id="_pe-swap-item">${opts}</select></div>
      <div class="field"><label>Reason *</label><input id="_pe-reason" placeholder="Why is this change needed?"></div>
    </div>
    <div style="padding:0 16px 16px;display:flex;gap:8px;justify-content:flex-end">
      <button class="btn-outline" onclick="document.getElementById('_pe-modal').remove()">Cancel</button>
      <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.submitLineEditRequest('${reqId}','${lineId}')">Submit Request</button>
    </div>
  </div>`;
  document.body.appendChild(modal);
};

window._peTypeChange=function(){
  const t=document.getElementById('_pe-type')?.value;
  document.getElementById('_pe-qty-row').style.display=(t==='qty')?'block':'none';
  document.getElementById('_pe-swap-row').style.display=(t==='swap')?'block':'none';
};

window.submitLineEditRequest=async function(reqId,lineId){
  const req=allPoIssueRequests.find(r=>r.id===reqId);
  const line=req?_pirLine(req,lineId):null;
  if(!line){showToast('Line not found.',true);return;}
  const type=document.getElementById('_pe-type')?.value||'qty';
  const reason=(document.getElementById('_pe-reason')?.value||'').trim();
  if(!reason){showToast('Reason is required.',true);return;}
  if(_pirLineHasOpenEdit(reqId,lineId)){showToast('This line already has an edit waiting for approval.',true);return;}
  const payload={issueRequestId:reqId,poId:req.poId,lineId,type,reason,requestedBy:session.name,createdAt:Date.now(),status:'pending',currentItemCode:line.itemCode,currentItemName:line.itemName,currentRequired:line.required};
  if(type==='qty'){const nq=parseInt(document.getElementById('_pe-qty')?.value)||0;if(nq<1){showToast('Enter a quantity of 1 or more. To take the line away, pick "Remove line".',true);return;}payload.newQty=nq;}
  if(type==='swap'){const ni=document.getElementById('_pe-swap-item')?.value;if(!ni){showToast('Select item.',true);return;}payload.newItemCode=ni;payload.newItemName=allItems.find(i=>i.code===ni)?.name||ni;}
  return _storeOnce(async()=>{try{
    const id=await fsAdd('po_edit_requests',payload);
    allPoEditRequests.push({...payload,_id:id});
    await _notifyApprovers({type:'edit_request',priority:'high',title:`Edit request — ${req.poId}`,message:`${session.name} requested ${type==='qty'?'quantity change':type==='swap'?'item swap':'line removal'} for ${line.itemCode}. Reason: ${reason}`,actionUrl:`po-edit-inbox`});
    document.getElementById('_pe-modal')?.remove();
    showToast('Edit request submitted ✓');window.showPage('po-issue-detail');
  }catch(e){showToast('Error: '+e.message,true);}});
};

window.openAddLineModal=function(reqId){
  const req=allPoIssueRequests.find(r=>r.id===reqId);
  if(!req){showToast('Request not found.',true);return;}
  document.getElementById('_pa-modal')?.remove();
  const opts=allItems.map(i=>`<option value="${i.code}">${i.code} — ${i.name}</option>`).join('');
  const modal=document.createElement('div');
  modal.id='_pa-modal';
  modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2200;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:var(--surface);border-radius:14px;width:100%;max-width:420px;box-shadow:0 12px 48px rgba(0,0,0,.25)">
    <div style="padding:14px 18px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
      <span style="font-weight:700;font-size:16px">Add Line Request</span>
      <button onclick="document.getElementById('_pa-modal').remove()" style="background:none;border:none;font-size:23px;cursor:pointer;color:var(--muted)">×</button>
    </div>
    <div style="padding:16px;display:grid;gap:10px">
      <div class="field"><label>Item *</label><select id="_pa-item">${opts}</select></div>
      <div class="field"><label>Quantity *</label><input id="_pa-qty" type="number" min="1" placeholder="0"></div>
      <div class="field"><label>Reason *</label><input id="_pa-reason" placeholder="Why is this item needed?"></div>
    </div>
    <div style="padding:0 16px 16px;display:flex;gap:8px;justify-content:flex-end">
      <button class="btn-outline" onclick="document.getElementById('_pa-modal').remove()">Cancel</button>
      <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.submitAddLineRequest('${reqId}')">Submit Request</button>
    </div>
  </div>`;
  document.body.appendChild(modal);
};

window.submitAddLineRequest=async function(reqId){
  const req=allPoIssueRequests.find(r=>r.id===reqId);
  if(!req){showToast('Request not found.',true);return;}
  const code=document.getElementById('_pa-item')?.value;
  const qty=parseInt(document.getElementById('_pa-qty')?.value)||0;
  const reason=(document.getElementById('_pa-reason')?.value||'').trim();
  if(!code||qty<1){showToast('Pick an item and enter a quantity of 1 or more.',true);return;}
  if(!reason){showToast('Reason is required.',true);return;}
  const item=allItems.find(i=>i.code===code);
  const payload={issueRequestId:reqId,poId:req.poId,lineId:_lineId(),type:'add',reason,requestedBy:session.name,createdAt:Date.now(),status:'pending',newItemCode:code,newItemName:item?.name||code,newQty:qty};
  return _storeOnce(async()=>{try{
    const id=await fsAdd('po_edit_requests',payload);
    allPoEditRequests.push({...payload,_id:id});
    await _notifyApprovers({type:'edit_request',priority:'high',title:`Add-line request — ${req.poId}`,message:`${session.name} wants to add ${code} (${qty} pcs). Reason: ${reason}`,actionUrl:`po-edit-inbox`});
    document.getElementById('_pa-modal')?.remove();
    showToast('Add-line request submitted ✓');window.showPage('po-issue-detail');
  }catch(e){showToast('Error: '+e.message,true);}});
};

function renderPoEditInbox(){
  if(!_canApproveEdits())return`<div class="empty">Access restricted.</div>`;
  const pending=allPoEditRequests.filter(r=>r.status==='pending').sort((a,b)=>b.createdAt-a.createdAt);
  const typeColor={qty:'#2563eb',swap:'#7c3aed',add:'#16a34a',remove:'#dc2626'};
  const typeBg={qty:'#eff6ff',swap:'#f5f3ff',add:'#f0fdf4',remove:'#fef2f2'};
  return`<div class="page-head"><div class="page-title">Edit Inbox</div><div class="page-sub">Review and approve line-item change requests</div></div>
  ${!pending.length?'<div class="card"><div class="empty" style="padding:1rem">No pending edit requests.</div></div>':''}
  ${pending.map(r=>{
    const tc=typeColor[r.type]||'#111';const bg=typeBg[r.type]||'#f9f9f9';
    return`<div class="card" style="border-left:3px solid ${tc}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:4px">
        <div>
          <div style="font-weight:700;font-size:15px">${r.poId||'—'}</div>
          <div style="font-size:13px;color:var(--muted)">Requested by ${r.requestedBy||'—'}</div>
        </div>
        <span style="font-size:12px;font-weight:700;color:${tc};background:${bg};padding:2px 10px;border-radius:10px;text-transform:uppercase">${r.type}</span>
      </div>
      <div style="margin-top:6px;font-size:14px">
        ${r.type==='add'?`Add <strong>${r.newItemCode}</strong> × ${r.newQty}`:
          r.type==='remove'?`Remove <strong>${r.currentItemCode}</strong>`:
          r.type==='swap'?`Swap <strong>${r.currentItemCode}</strong> → <strong>${r.newItemCode}</strong>`:
          `Change qty <strong>${r.currentItemCode}</strong>: ${r.currentRequired} → ${r.newQty}`}
      </div>
      <div style="font-size:13px;color:var(--muted);margin-top:4px">Reason: ${r.reason||'—'}</div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
        <button class="btn-sm" onclick="window.openReviewModal('${r._id}')">Review</button>
        <button class="btn-sm" style="color:var(--accent-urgent);border-color:var(--accent-urgent)" onclick="window.rejectEditRequest('${r._id}')">Reject</button>
      </div>
    </div>`;
  }).join('')}
  <div style="height:80px"></div>`;
}

window.openReviewModal=function(editId){
  const er=allPoEditRequests.find(r=>r._id===editId);
  if(!er){showToast('Request not found.',true);return;}
  document.getElementById('_rv-modal')?.remove();
  const req=allPoIssueRequests.find(r=>r.id===er.issueRequestId);
  const tplUpdate=req&&req.templateId?`<label style="display:flex;align-items:center;gap:6px;font-size:13px;margin-top:8px;cursor:pointer"><input type="checkbox" id="_rv-update-tpl"> Also update master trim template for future POs</label>`:'';
  let detailHTML='';
  if(er.type==='qty')detailHTML=`<div class="field"><label>Approve qty</label><input id="_rv-qty" type="number" value="${er.newQty}" min="1"></div>`;
  if(er.type==='swap'){const opts=allItems.map(i=>`<option value="${i.code}"${i.code===er.newItemCode?' selected':''}>${i.code} — ${i.name}</option>`).join('');detailHTML=`<div class="field"><label>Confirm swap to</label><select id="_rv-swap">${opts}</select></div>`;}
  if(er.type==='add'){const opts2=allItems.map(i=>`<option value="${i.code}"${i.code===er.newItemCode?' selected':''}>${i.code} — ${i.name}</option>`).join('');detailHTML=`<div class="field"><label>Item</label><select id="_rv-add-item">${opts2}</select></div><div class="field"><label>Qty</label><input id="_rv-add-qty" type="number" value="${er.newQty}" min="1"></div>`;}
  const modal=document.createElement('div');
  modal.id='_rv-modal';
  modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2200;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:var(--surface);border-radius:14px;width:100%;max-width:460px;box-shadow:0 12px 48px rgba(0,0,0,.25)">
    <div style="padding:14px 18px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
      <span style="font-weight:700;font-size:16px">Review Edit Request</span>
      <button onclick="document.getElementById('_rv-modal').remove()" style="background:none;border:none;font-size:23px;cursor:pointer;color:var(--muted)">×</button>
    </div>
    <div style="padding:16px;display:grid;gap:10px">
      <div style="font-size:14px;background:var(--surface-2);padding:10px;border-radius:8px">
        <div><strong>${er.poId}</strong> — ${er.type} request by ${er.requestedBy}</div>
        <div style="font-size:13px;color:var(--muted);margin-top:3px">Reason: ${er.reason}</div>
      </div>
      ${detailHTML}
      <div class="field"><label>Approval note (optional)</label><input id="_rv-note" placeholder="Optional note to requestor"></div>
      ${tplUpdate}
    </div>
    <div style="padding:0 16px 16px;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">
      <button class="btn-outline" onclick="document.getElementById('_rv-modal').remove()">Cancel</button>
      <button class="btn-outline" style="color:#2563eb;border-color:#93c5fd" onclick="window.decideEditRequest('${editId}',true)">Modify & Approve</button>
      <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.decideEditRequest('${editId}',false)">Approve As-Is</button>
    </div>
  </div>`;
  document.body.appendChild(modal);
};

window.rejectEditRequest=async function(editId){
  const er=allPoEditRequests.find(r=>r._id===editId);
  if(!er){showToast('Request not found.',true);return;}
  const reason=prompt('Rejection reason (required):');
  if(!reason)return;
  try{
    await fsSet('po_edit_requests',editId,{...er,status:'rejected',rejectedBy:session.name,rejectedAt:Date.now(),rejectionReason:reason});
    const i=allPoEditRequests.findIndex(r=>r._id===editId);if(i>=0)allPoEditRequests[i]={...er,status:'rejected'};
    if(typeof _hrmNotify==='function')await _hrmNotify({forUser:er.requestedBy||'',type:'edit_rejected',title:`Edit request rejected — ${er.poId}`,message:`Your ${er.type} request for ${er.currentItemCode||er.newItemCode} was rejected. Reason: ${reason}`});
    await logActivity('Edit request rejected',`${er.poId} — ${er.type} on ${er.currentItemCode||er.newItemCode} by ${session.name}`);
    showToast('Request rejected');window.showPage('po-edit-inbox');
  }catch(e){showToast('Error: '+e.message,true);}
};

// The same line with one store item exchanged for another, also inside its sizes.
function _trimSwap(ti,from,code,name){
  const out={...ti};
  if((ti.itemCode||'').toUpperCase()===from.toUpperCase()){out.itemCode=code;if(name)out.itemName=name;}
  if(ti.bySize)out.bySize=Object.fromEntries(Object.entries(ti.bySize).map(([z,x])=>[z,(x.itemCode||'').toUpperCase()===from.toUpperCase()?{...x,itemCode:code,itemName:name||x.itemName}:x]));
  return out;
}
window.decideEditRequest=async function(editId,isModify){
  const er=allPoEditRequests.find(r=>r._id===editId);
  if(!er){showToast('Request not found.',true);return;}
  const req=allPoIssueRequests.find(r=>r.id===er.issueRequestId);
  if(!req){showToast('PO request not found.',true);return;}
  const note=(document.getElementById('_rv-note')?.value||'').trim();
  const updateTpl=document.getElementById('_rv-update-tpl')?.checked&&req.templateId;
  let finalItemCode=er.newItemCode,finalItemName=er.newItemName,finalQty=er.newQty;
  if(isModify){
    if(er.type==='qty')finalQty=parseInt(document.getElementById('_rv-qty')?.value)||0;
    if(er.type==='swap'){finalItemCode=document.getElementById('_rv-swap')?.value||er.newItemCode;finalItemName=allItems.find(i=>i.code===finalItemCode)?.name||finalItemCode;}
    if(er.type==='add'){finalItemCode=document.getElementById('_rv-add-item')?.value||er.newItemCode;finalItemName=allItems.find(i=>i.code===finalItemCode)?.name||finalItemCode;finalQty=parseInt(document.getElementById('_rv-add-qty')?.value)||0;}
  }
  if((er.type==='qty'||er.type==='add')&&!(finalQty>=1)){showToast('The quantity must be 1 or more. Change it and press "Modify & Approve", or reject the request.',true);return;}
  const change=was=>{
    const newSnapshot=(was||[]).map(l=>({...l}));
    if(er.type==='remove'){const idx=newSnapshot.findIndex(l=>l.lineId===er.lineId);if(idx>=0)newSnapshot.splice(idx,1);}
    else if(er.type==='add'){newSnapshot.push({lineId:_lineId(),itemCode:finalItemCode,itemName:finalItemName,required:finalQty,issued:0,shortfall:0,qtyPerPiece:0,pricePerUnit:0});}
    else{const l=newSnapshot.find(x=>x.lineId===er.lineId);if(l){if(er.type==='qty'){if(finalQty!==l.required){delete l.bySize;delete l.issuedBySize;}l.required=finalQty;}if(er.type==='swap'){l.itemCode=finalItemCode;l.itemName=finalItemName;}}}
    return newSnapshot;
  };
  return _storeOnce(async()=>{try{
    // the request as it is now: the Store may have issued from it since this page opened
    let saved=null;
    await runTransaction(db,async tx=>{
      const reqRef=doc(db,'po_issue_requests',req.id),edRef=doc(db,'po_edit_requests',editId),q=await tx.get(reqRef),d=await tx.get(edRef);
      if(!q.exists()||!d.exists())throw new Error('Request not found.');
      if((d.data().status||'pending')!=='pending')throw new Error('This request is already '+d.data().status+'.');
      const live=q.data(),snapshot=change(live.snapshot);
      const status=snapshot.every(l=>l.issued>=l.required)?'fully_issued':snapshot.some(l=>l.issued>0)?'partial':'pending';
      tx.update(reqRef,{snapshot:_storeClean(snapshot),status});
      tx.update(edRef,{status:'approved',approvedBy:session.name,approvedAt:Date.now(),note});
      saved={...live,snapshot,status};
    });
    const ri=allPoIssueRequests.findIndex(r=>r.id===req.id);if(ri>=0)allPoIssueRequests[ri]=saved;
    const i=allPoEditRequests.findIndex(r=>r._id===editId);if(i>=0)allPoEditRequests[i]={...er,status:'approved'};
    let bySizeLeft=false;
    if(updateTpl){
      await trimTplWrite(req.templateId,was=>{
        if(!was)return null;
        const items=(was.items||[]).map(ti=>({...ti})),at=items.findIndex(ti=>ti.itemCode===er.currentItemCode||trimSized(ti)&&Object.values(ti.bySize).some(x=>x.itemCode===er.currentItemCode)),ti=items[at];
        if(er.type==='add')items.push({itemCode:finalItemCode,itemName:finalItemName,qtyPerPiece:req.poQty?finalQty/req.poQty:0,pricePerUnit:0});
        else if(!ti)return null;
        else if(er.type==='swap')items[at]=_trimSwap(ti,er.currentItemCode,finalItemCode,finalItemName);
        else if(trimSized(ti)){bySizeLeft=true;return null;}   // one total cannot say which size changes
        else if(er.type==='remove')items.splice(at,1);
        else ti.qtyPerPiece=req.poQty?finalQty/req.poQty:ti.qtyPerPiece;
        return[items];
      });
    }
    if(typeof _hrmNotify==='function')await _hrmNotify({forUser:er.requestedBy||'',type:'edit_approved',title:`Edit approved — ${er.poId}`,message:`Your ${er.type} request for ${er.currentItemCode||er.newItemCode} was approved.${note?' Note: '+note:''}`});
    await logActivity('Edit request approved',`${er.poId} — ${er.type} on ${er.currentItemCode||er.newItemCode} by ${session.name}`);
    document.getElementById('_rv-modal')?.remove();
    showToast(bySizeLeft?'Edit approved ✓ The product keeps its trims, because they differ by size. Change them in the Product Library.':'Edit approved ✓');window.showPage('po-edit-inbox');
  }catch(e){showToast('Error: '+e.message,true);}});
};

// ── Auto-open printing subnav helpers (no-op placeholders) ──
window._printNavOpen=function(){};

// ══════════════════════════════════════════════════════════════════════
// CHUNK 1 — PRINTING / DECORATION ERP: STATE · PERMISSIONS · CONSTANTS
//            DATA LOADER · RECIPE DIRECTORY
// ══════════════════════════════════════════════════════════════════════

// ── Module state ──────────────────────────────────────────────────────
// ── Expose store functions to global scope (required for inline HTML handlers in module scope) ──
window.onRcvItemChange=onRcvItemChange;
window.submitReceive=submitReceive;
window.filterPODropMain=filterPODropMain;
window.hidePODropMain=hidePODropMain;
window.selectPOMain=selectPOMain;
window.submitPoIssue=submitPoIssue;
window.onIssItemChange=onIssItemChange;
window.loadActivePOs=loadActivePOs;
window.filterPODrop=filterPODrop;
window.hidePODrop=hidePODrop;
window.selectPO=selectPO;
window.submitIssueManual=submitIssueManual;
window.filterTplProd=filterTplProd;
window.renderPoIssueList=renderPoIssueList;
window.renderPoIssuePickList=renderPoIssuePickList;
window.renderPoEditInbox=renderPoEditInbox;
window.selectTplProd=selectTplProd;
window.addTplRow=addTplRow;
window.submitTemplate=submitTemplate;
window.deleteTemplate=deleteTemplate;
window.editTemplate=editTemplate;
window.setILDir=setILDir;
window.refreshIssueLog=refreshIssueLog;
window.setILQ=function(v){_ilQ=v;_ilPage=1;refreshIssueLog();};
window.setILPO=function(v){_ilPO=v;_ilPage=1;refreshIssueLog();};
window.ilPagePrev=function(){if(_ilPage>1){_ilPage--;refreshIssueLog();}};
window.ilPageNext=function(){_ilPage++;refreshIssueLog();};

// ── Store notification state ──
let storeNotifications=[];

// ── Inventory CRUD helpers ──
function _parseSizesInput(str){
  const out={};
  str.trim().split(/[\s,]+/).forEach(part=>{const m=part.match(/^(.+):(\d+(?:\.\d+)?)$/);if(m)out[m[1]]=_storeNum(m[2]);});
  return out;
}
function _buildItemModal(title,item,onSave){
  let existing=document.getElementById('_item-modal');if(existing)existing.remove();
  const cats=_allCats().map(c=>`<option value="${c}"${item&&item.category===c?' selected':''}>${_catLabel(c)}</option>`).join('')+`<option value="__new_cat__" style="font-weight:700;color:var(--accent-success)">+ New category…</option>`;
  const units=['pcs','meters','kg','grams','cones','packets','100pc bundles'];
  const unitOpts=units.map(u=>`<option${item&&item.unit===u?' selected':''}>${u}</option>`).join('');
  const sizesStr=item&&item.sizeSpecific&&item.sizes?Object.entries(item.sizes).map(([k,v])=>`${k}:${v}`).join(' '):'';
  const imgUrl=item&&item.imageUrl||'';
  const modal=document.createElement('div');
  modal.id='_item-modal';
  modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2000;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:var(--surface);border-radius:14px;width:100%;max-width:480px;max-height:90vh;overflow-y:auto;box-shadow:0 12px 48px rgba(0,0,0,.25)">
    <div style="padding:16px 18px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
      <span style="font-weight:700;font-size:16px">${title}</span>
      <button onclick="document.getElementById('_item-modal').remove()" style="background:none;border:none;font-size:23px;cursor:pointer;color:var(--muted)">×</button>
    </div>
    <div style="padding:18px;display:grid;gap:12px">
      <div class="field">
        <label>Image <span style="font-weight:400;color:var(--muted)">(optional)</span></label>
        <div style="display:flex;gap:10px;align-items:center">
          <div id="_im-img-preview" style="width:64px;height:64px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2) center/cover no-repeat;flex-shrink:0;display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:11px;${imgUrl?`background-image:url('${imgUrl}')`:''}">${imgUrl?'':'No image'}</div>
          <div style="display:flex;flex-direction:column;gap:6px">
            <input type="file" id="_im-img-file" accept="image/*" style="font-size:12px;font-family:inherit" onchange="window._imOnImgPick(this)">
            ${imgUrl?`<button type="button" onclick="window._imClearImg()" style="padding:4px 10px;background:var(--surface);border:1px solid var(--accent-urgent);color:var(--accent-urgent);border-radius:6px;font-size:12px;cursor:pointer;font-family:inherit;align-self:flex-start">Remove image</button>`:''}
          </div>
        </div>
        <input type="hidden" id="_im-img-url" value="${imgUrl}">
        <input type="hidden" id="_im-img-status" value="ready">
      </div>
      <div class="field"><label>Code *${item?` <span style="font-weight:400;color:var(--muted)">(rename will migrate transactions)</span>`:''}</label><input id="_im-code" value="${item?item.code:''}" placeholder="e.g. NL5" style="text-transform:uppercase"><input type="hidden" id="_im-orig-code" value="${item?item.code:''}"></div>
      <div class="field"><label>Name *</label><input id="_im-name" value="${item?item.name:''}"></div>
      <div class="field"><label>Category *</label><select id="_im-cat" onchange="window._imCatChange()">${cats}</select></div>
      <div class="field"><label>Unit *</label><select id="_im-unit">${unitOpts}</select></div>
      <div class="field"><label>Low Stock Threshold</label><input id="_im-thresh" type="number" min="0" value="${item&&item.lowStockThreshold!=null?item.lowStockThreshold:_STORE_DEFAULT_LOW}"></div>
      <div style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="_im-sized" ${item&&item.sizeSpecific?'checked':''} onchange="document.getElementById('_im-sized-row').style.display=this.checked?'block':'none';document.getElementById('_im-bal-row').style.display=this.checked?'none':'block'"><label for="_im-sized" style="cursor:pointer;font-size:14px">Size-specific</label></div>
      <div id="_im-sized-row" style="display:${item&&item.sizeSpecific?'block':'none'}">
        <div class="field"><label>Sizes (e.g. XS:100 S:200 M:300)</label><input id="_im-sizes" value="${sizesStr}" placeholder="XS:100 S:200 M:300 L:400"></div>
      </div>
      <div id="_im-bal-row" style="display:${item&&item.sizeSpecific?'none':'block'}">
        <div class="field"><label>Balance</label><input id="_im-bal" type="number" value="${item&&!item.sizeSpecific?item.balance||0:0}"></div>
      </div>
    </div>
    <div style="padding:0 18px 18px"><button class="btn-primary" id="_im-save" style="width:100%">Save</button></div>
  </div>`;
  document.body.appendChild(modal);
  document.getElementById('_im-save').onclick=onSave;
  modal.addEventListener('click',e=>{if(e.target===modal)modal.remove();});
}

window._imOnImgPick=async function(input){
  const file=input.files&&input.files[0];if(!file)return;
  const status=document.getElementById('_im-img-status');
  const preview=document.getElementById('_im-img-preview');
  const urlField=document.getElementById('_im-img-url');
  if(status)status.value='uploading';
  if(preview){preview.style.background='#fafafa';preview.textContent='Uploading…';preview.style.color='#999';}
  try{
    const url=await uploadToCloudinary(file);
    if(urlField)urlField.value=url;
    if(preview){preview.textContent='';preview.style.backgroundImage=`url('${url}')`;preview.style.backgroundSize='cover';preview.style.backgroundPosition='center';}
    if(status)status.value='ready';
  }catch(e){
    if(status)status.value='error';
    if(preview){preview.textContent='Failed';preview.style.color='#dc2626';}
    showToast('Upload failed: '+e.message,true);
  }
};

window._imClearImg=function(){
  const urlField=document.getElementById('_im-img-url');
  const preview=document.getElementById('_im-img-preview');
  const fileInp=document.getElementById('_im-img-file');
  if(urlField)urlField.value='';
  if(preview){preview.style.backgroundImage='';preview.textContent='No image';preview.style.color='#bbb';}
  if(fileInp)fileInp.value='';
};

window._imCatChange=function(){
  const sel=document.getElementById('_im-cat');
  if(!sel||sel.value!=='__new_cat__')return;
  sel.value='';
  window.openNewCategoryDialog((newKey)=>{
    const sel2=document.getElementById('_im-cat');
    if(!sel2)return;
    const cats=_allCats().map(c=>`<option value="${c}"${c===newKey?' selected':''}>${_catLabel(c)}</option>`).join('')+`<option value="__new_cat__" style="font-weight:700;color:var(--accent-success)">+ New category…</option>`;
    sel2.innerHTML=cats;
    sel2.value=newKey;
  });
};

window.showAddItemForm=function(){
  _buildItemModal('Add New Item',null,async()=>{
    if(document.getElementById('_im-img-status')?.value==='uploading')return showToast('Image still uploading…',true);
    const code=document.getElementById('_im-code').value.trim().toUpperCase();
    const name=document.getElementById('_im-name').value.trim();
    if(!code||!name){showToast('Code and name are required.',true);return;}
    if(allItems.some(i=>(i.code||'').toUpperCase()===code))return showToast('Code '+code+' already exists.',true);
    const sized=document.getElementById('_im-sized').checked;
    const imageUrl=document.getElementById('_im-img-url')?.value||'';
    const item={code,name,category:document.getElementById('_im-cat').value,unit:document.getElementById('_im-unit').value,lowStockThreshold:_parseThreshold(document.getElementById('_im-thresh').value,_STORE_DEFAULT_LOW),sizeSpecific:sized,imageUrl};
    if(sized){item.sizes=_parseSizesInput(document.getElementById('_im-sizes').value);}
    else{item.balance=_storeNum(document.getElementById('_im-bal').value);}
    try{
      await fsSet('store_items',code,item);
      const existing=allItems.findIndex(i=>i.code===code);
      if(existing>=0)allItems[existing]={...item,_id:code};else allItems.push({...item,_id:code});
      document.getElementById('_item-modal').remove();
      showToast('Item added ✓');
      window.showPage('store-inventory');
    }catch(e){showToast('Save failed: '+e.message,true);}
  });
};

// Saves an edit of one item on the record as it is NOW. change(live) gives the new record. A new code: the old record goes in the same step.
async function _storeItemWrite(oldCode,newCode,change){
  let out=null,was=null;
  await runTransaction(db,async tx=>{
    const ref=doc(db,'store_items',oldCode),to=doc(db,'store_items',newCode),d=await tx.get(ref),taken=newCode!==oldCode&&(await tx.get(to)).exists();
    if(!d.exists())throw new Error(oldCode+' was removed or renamed meanwhile. Open the Store again.');
    if(taken)throw new Error('Code '+newCode+' already exists.');
    was=d.data();out=_storeClean({...change(JSON.parse(JSON.stringify(was))),code:newCode});
    tx.set(to,out);
    if(newCode!==oldCode)tx.delete(ref);
  });
  return{was,now:out};
}
// The record to save: only what the person changed (snap = the item when the form opened, form = the form now). Stock that was not touched
// keeps what it is now; stock that was typed is only taken if nobody issued or received that item (or that size) since the form opened.
function _storeItemEdited(live,snap,form){
  const out={...live},same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  ['name','category','unit','lowStockThreshold','imageUrl'].forEach(f=>{if(!same(form[f],snap[f]))out[f]=form[f];});
  const moved=what=>new Error(`the stock of ${what} changed while this was open. Close it, open it again, and type the new count.`);
  const num=v=>v==null?null:_storeNum(v),a=snap.sizes||{},b=form.sizes||{},now=live.sizes||{};
  if(form.sizeSpecific!==!!snap.sizeSpecific){
    if(!!live.sizeSpecific!==!!snap.sizeSpecific||_storeNum(getBalance(live))!==_storeNum(getBalance(snap)))throw moved(snap.code);
    out.sizeSpecific=form.sizeSpecific;
    if(form.sizeSpecific){out.sizes=b;delete out.balance;}else{out.balance=form.balance;delete out.sizes;}
  }else if(!!live.sizeSpecific!==form.sizeSpecific)return out;   // somebody else switched it: this person did not touch the stock
  else if(form.sizeSpecific){
    const sizes={};   // the order on the form; a size that was added meanwhile stays
    for(const z of new Set([...Object.keys(b),...Object.keys(now)])){
      const touched=num(a[z])!==num(b[z]);
      if(touched&&num(now[z])!==num(a[z]))throw moved(`${snap.code} size ${z}`);
      const v=touched?b[z]:now[z];
      if(v!=null)sizes[z]=v;
    }
    out.sizes=sizes;
  }else if(form.balance!==_storeNum(snap.balance)){
    if(_storeNum(live.balance)!==_storeNum(snap.balance))throw moved(snap.code);
    out.balance=form.balance;
  }
  return out;
}

async function _renameStoreItemCode(oldCode,newCode,change){
  // The movement history is lazy now, and this migrates every row carrying
  // the old code. Renaming against an unloaded array would report "0
  // transactions migrated" and leave the history pointing at a dead code.
  if(!await _storeEnsureTransactions())throw new Error('Could not load the movement history — rename aborted so no transactions are orphaned.');
  const{was,now}=await _storeItemWrite(oldCode,newCode,change);
  let txCount=0;
  for(const tx of allTransactions){
    if((tx.itemCode||'').toUpperCase()===oldCode.toUpperCase()){
      tx.itemCode=newCode;
      try{if(tx._id)await fsSet('store_transactions',tx._id,tx);}catch(_){}
      txCount++;
    }
  }
  let tplCount=0;const tplBad=[];
  try{allTemplates=await fsList('trim_templates');_storeTplAt=Date.now();}catch(e){console.warn('[store] the trim lists were not read again:',e);}   // someone may have changed one since this page loaded
  for(const t of allTemplates.slice()){
    if(!(t.items||[]).some(i=>trimKey(_trimSwap(i,oldCode,newCode))!==trimKey(i)))continue;
    try{await trimTplWrite(t._id,was=>was&&[(was.items||[]).map(i=>_trimSwap(i,oldCode,newCode))]);tplCount++;}
    catch(e){console.warn('[store] rename in the trims of '+t.productCode+':',e);tplBad.push(t.productCode);}
  }
  return{was,now,txCount,tplCount,tplBad};
}

window.editStoreItem=function(code){
  const item=allItems.find(i=>i.code===code);if(!item)return;
  const snap=JSON.parse(JSON.stringify(item));let sizesWere='';
  _buildItemModal('Edit Item — '+code,item,async()=>{
    if(document.getElementById('_im-img-status')?.value==='uploading')return showToast('Image still uploading…',true);
    const name=document.getElementById('_im-name').value.trim();
    const newCode=(document.getElementById('_im-code')?.value||'').trim().toUpperCase();
    const origCode=(document.getElementById('_im-orig-code')?.value||code).toUpperCase();
    if(!name){showToast('Name is required.',true);return;}
    if(!newCode){showToast('Code is required.',true);return;}
    const renaming=newCode!==origCode;
    if(renaming){
      if(allItems.some(i=>(i.code||'').toUpperCase()===newCode))return showToast('Code '+newCode+' already exists.',true);
      if(!confirm(`Rename ${origCode} → ${newCode}?\n\nAll matching transactions and trim templates will be updated to the new code, and the old document will be removed. This can take a few seconds for items with lots of history.`))return;
    }
    const sized=document.getElementById('_im-sized').checked;
    const imageUrl=document.getElementById('_im-img-url')?.value||'';
    const form={name,category:document.getElementById('_im-cat').value,unit:document.getElementById('_im-unit').value,lowStockThreshold:_parseThreshold(document.getElementById('_im-thresh').value,_STORE_DEFAULT_LOW),sizeSpecific:sized,imageUrl};
    const typed=document.getElementById('_im-sizes').value;
    if(sized)form.sizes=typed===sizesWere&&snap.sizeSpecific?snap.sizes||{}:_parseSizesInput(typed);
    else form.balance=_storeNum(document.getElementById('_im-bal').value);
    const change=live=>_storeItemEdited(live,snap,form);
    return _storeOnce(async()=>{try{
      if(renaming){
        const{was,now,txCount,tplCount,tplBad}=await _renameStoreItemCode(code,newCode,change);
        const idx=allItems.findIndex(i=>i.code===code);
        if(idx>=0)allItems[idx]={...now,_id:newCode};
        await logActivity('Item renamed',`${origCode} → ${newCode} (${txCount} tx, ${tplCount} tpl)`);
        if(session.role==='store')await _notifyInventoryChange('edit',was,now);
        document.getElementById('_item-modal').remove();
        showToast(`Renamed ✓ ${txCount} transactions migrated.`+(tplBad.length?` The trims of ${tplBad.join(', ')} could not be changed. Open them and pick ${newCode} by hand.`:''),!!tplBad.length);
      }else{
        const{was,now}=await _storeItemWrite(code,code,change);
        _storeHold(code,now);
        if(session.role==='store')await _notifyInventoryChange('edit',was,now);
        document.getElementById('_item-modal').remove();
        showToast('Item updated ✓');
      }
      window.showPage('store-inventory');
    }catch(e){showToast('Save failed: '+e.message,true);}});
  });
  sizesWere=document.getElementById('_im-sizes').value;
};

window.deleteStoreItem=async function(code){
  const item=allItems.find(i=>i.code===code);if(!item)return;
  if(!confirm(`Delete ${code} — ${item.name}?\n\nThis cannot be undone.`))return;
  try{
    await fsDelete('store_items',code);
    if(session.role==='store')await _notifyInventoryChange('delete',item,null);
    allItems=allItems.filter(i=>i.code!==code);
    showToast('Item deleted');
    window.showPage('store-inventory');
  }catch(e){showToast('Delete failed: '+e.message,true);}
};

async function _notifyInventoryChange(action,oldItem,newItem){
  const changes={};
  if(action==='edit'){
    ['name','category','unit','balance','sizeSpecific','sizes','lowStockThreshold'].forEach(f=>{
      if(JSON.stringify(oldItem[f])!==JSON.stringify(newItem[f]))changes[f]={old:oldItem[f],new:newItem[f]};
    });
  }else{changes.deletedItem=oldItem;}
  await fsAdd('store_notifications',{
    type:action==='edit'?'inventory_edit':'inventory_delete',
    itemCode:oldItem.code,itemName:oldItem.name,action,
    changedBy:session.name,changedAt:Date.now(),changes,
    status:'unread',dismissedBy:null,dismissedAt:null,
  });
}

// ── Notification system (owners only) ──
async function loadStoreNotifications(){
  if(session.role!=='owner')return;
  try{
    const docs=await fsQueryWhere('store_notifications','status','unread',50);
    storeNotifications=docs;renderNotifBadge();
  }catch(_){}
}
function renderNotifBadge(){
  const badge=document.getElementById('notif-badge');if(!badge)return;
  const count=storeNotifications.filter(n=>n.status==='unread').length;
  if(count>0){badge.style.display='flex';badge.textContent=count>9?'9+':count;}
  else{badge.style.display='none';}
}
function _timeAgo(ts){
  const d=Date.now()-ts;
  if(d<60000)return'just now';if(d<3600000)return Math.floor(d/60000)+'m ago';
  if(d<86400000)return Math.floor(d/3600000)+'h ago';return Math.floor(d/86400000)+'d ago';
}
function renderNotifList(){
  const el=document.getElementById('notif-list');if(!el)return;
  const list=storeNotifications.filter(n=>n.status==='unread');
  if(!list.length){el.innerHTML='<div style="padding:32px;text-align:center;color:var(--muted);font-size:14px">No pending notifications ✓</div>';return;}
  el.innerHTML=list.map(n=>{
    let changesHTML='';
    if(n.action==='edit'&&n.changes){
      const parts=Object.entries(n.changes).map(([f,v])=>`<span style="font-size:12px;background:var(--surface-2);padding:2px 6px;border-radius:4px">${f}: <span style="color:var(--accent-urgent)">${JSON.stringify(v.old)}</span> → <span style="color:var(--green)">${JSON.stringify(v.new)}</span></span>`);
      if(parts.length)changesHTML=`<div style="margin-top:5px;display:flex;flex-wrap:wrap;gap:4px">${parts.join('')}</div>`;
    }else if(n.action==='delete'){
      changesHTML=`<div style="font-size:12px;color:var(--muted);margin-top:3px">Item snapshot saved</div>`;
    }
    return`<div style="padding:14px 16px;border-bottom:1px solid var(--border)">
      <div style="display:flex;align-items:flex-start;gap:10px">
        <span style="font-size:21px;flex-shrink:0">${n.action==='edit'?'✏️':'🗑️'}</span>
        <div style="flex:1;min-width:0">
          <div style="font-weight:600;font-size:14px">${n.action==='edit'?'Edited':'Deleted'}: ${n.itemCode} — ${n.itemName}</div>
          ${changesHTML}
          <div style="font-size:12px;color:var(--muted);margin-top:5px">${_timeAgo(n.changedAt)} · by ${n.changedBy}</div>
        </div>
      </div>
      <button onclick="window.dismissNotif('${n._id}')" style="margin-top:10px;width:100%;padding:7px;border:1px solid var(--border);border-radius:7px;background:var(--surface);cursor:pointer;font-size:13px;color:var(--muted);font-family:inherit">Dismiss</button>
    </div>`;
  }).join('');
}
window.toggleNotifPanel=function(){
  const p=document.getElementById('notif-panel');if(!p)return;
  const open=p.style.display==='none'||!p.style.display;
  p.style.display=open?'block':'none';
  if(open)renderNotifList();
};
window.dismissNotif=async function(id){
  const n=storeNotifications.find(x=>x._id===id);if(!n)return;
  const{_id,...data}=n;
  try{
    await fsSet('store_notifications',id,{...data,status:'read',dismissedBy:session.name,dismissedAt:Date.now()});
    storeNotifications=storeNotifications.filter(x=>x._id!==id);
    renderNotifBadge();renderNotifList();
  }catch(e){showToast('Dismiss failed: '+e.message,true);}
};

// ══════════════════════════════════════════
// STORE ANALYTICS — read-only digest of allTransactions + allItems
// ══════════════════════════════════════════
function renderStoreAnalytics(){
  const txns=allTransactions;
  const received=txns.filter(t=>t.type==='received');
  const issued=txns.filter(t=>t.type==='issued');

  // KPI totals
  const totalRcvQty=received.reduce((s,t)=>s+(parseInt(t.qty)||0),0);
  const totalIssQty=issued.reduce((s,t)=>s+(parseInt(t.qty)||0),0);
  const poLinked=issued.filter(t=>t.poRef||t.poId).length;
  const poLinkPct=issued.length?Math.round(100*poLinked/issued.length):0;
  const lastTxn=txns.length?txns.reduce((a,b)=>((a.ts||0)>(b.ts||0)?a:b)):null;
  const lastDate=lastTxn?new Date(lastTxn.ts).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'—';

  // Data quality
  const noRecipient=issued.filter(t=>!String(t.issuedTo||'').trim()).length;
  const noPurpose=issued.filter(t=>!String(t.purpose||'').trim()).length;
  const noDate=txns.filter(t=>!t.date).length;
  const noPO=issued.filter(t=>!(t.poRef||t.poId)).length;

  // Top items issued (by qty)
  const issMap={};
  for(const t of issued){
    const k=t.itemCode||'?';
    if(!issMap[k])issMap[k]={code:k,name:t.itemName||k,qty:0,count:0};
    issMap[k].qty+=(parseInt(t.qty)||0);issMap[k].count++;
  }
  const topIssued=Object.values(issMap).sort((a,b)=>b.qty-a.qty).slice(0,10);

  // Top items received (by qty)
  const rcvMap={};
  for(const t of received){
    const k=t.itemCode||'?';
    if(!rcvMap[k])rcvMap[k]={code:k,name:t.itemName||k,qty:0,count:0};
    rcvMap[k].qty+=(parseInt(t.qty)||0);rcvMap[k].count++;
  }
  const topReceived=Object.values(rcvMap).sort((a,b)=>b.qty-a.qty).slice(0,10);

  // Issued-to breakdown
  const toMap={};
  for(const t of issued){
    const k=String(t.issuedTo||'(no recipient)').trim()||'(no recipient)';
    toMap[k]=(toMap[k]||0)+(parseInt(t.qty)||0);
  }
  const topTo=Object.entries(toMap).sort((a,b)=>b[1]-a[1]).slice(0,8);

  // By-person (who enters records)
  const byMap={};
  for(const t of txns){const k=t.by||'—';byMap[k]=(byMap[k]||0)+1;}
  const topBy=Object.entries(byMap).sort((a,b)=>b[1]-a[1]).slice(0,6);

  // Monthly trend (last 12 months)
  const monthMap={};
  for(const t of txns){
    if(!t.date)continue;
    const m=String(t.date).slice(0,7);// YYYY-MM
    if(!monthMap[m])monthMap[m]={month:m,in:0,out:0};
    if(t.type==='received')monthMap[m].in+=(parseInt(t.qty)||0);
    if(t.type==='issued')monthMap[m].out+=(parseInt(t.qty)||0);
  }
  const months=Object.values(monthMap).sort((a,b)=>a.month.localeCompare(b.month)).slice(-12);

  // Items never issued (in stock, never had an outbound entry)
  const issuedCodes=new Set(issued.map(t=>t.itemCode));
  const neverIssued=allItems.filter(i=>!issuedCodes.has(i.code)&&getBalance(i)>0);

  const kpi=(label,val,sub,color='var(--dark)')=>`<div style="background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:14px;text-align:center">
    <div style="font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">${label}</div>
    <div style="font-size:23px;font-weight:700;color:${color}">${val}</div>
    ${sub?`<div style="font-size:11px;color:var(--muted);margin-top:2px">${sub}</div>`:''}
  </div>`;

  const sec=(title,body)=>`<div class="card" style="margin-bottom:14px"><div class="card-title">${title}</div>${body}</div>`;

  const tableRow=(a,b,c,bold=false)=>`<div style="display:flex;gap:8px;padding:6px 0;border-bottom:1px solid var(--border);font-size:13px;${bold?'font-weight:700':''}">
    <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${a}</span>
    <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted)">${b}</span>
    <span style="flex-shrink:0;font-weight:600">${c}</span>
  </div>`;

  const qualityScore=100-Math.round(100*(noRecipient+noPurpose+noDate)/(3*Math.max(txns.length,1)));

  return`<div class="page-head" style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px">
    <div><div class="page-title">Store Analytics</div>
    <div class="page-sub">${txns.length} total movements · ${received.length} inbound · ${issued.length} outbound</div></div>
  </div>

  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:14px">
    ${kpi('Receipts',received.length,totalRcvQty.toLocaleString()+' units received','var(--green)')}
    ${kpi('Issues',issued.length,totalIssQty.toLocaleString()+' units issued','var(--red)')}
    ${kpi('PO-linked',poLinkPct+'%',poLinked+' of '+issued.length+' issues',poLinkPct>=70?'var(--green)':'var(--amber)')}
    ${kpi('Last movement',lastDate,lastTxn?lastTxn.itemCode:'')}
    ${kpi('Data quality',qualityScore+'%','completeness score',qualityScore>=90?'var(--green)':qualityScore>=70?'var(--amber)':'var(--red)')}
  </div>

  ${sec('Data Quality Issues',`
    ${noRecipient?`<div class="info-row"><span>⚠ Issues with no "Issued To"</span><span class="badge badge-red">${noRecipient}</span></div>`:''}
    ${noPurpose?`<div class="info-row"><span>⚠ Issues with no Purpose/Notes</span><span class="badge badge-amber">${noPurpose}</span></div>`:''}
    ${noPO?`<div class="info-row"><span>ℹ Issues with no PO reference</span><span class="badge badge-amber">${noPO}</span></div>`:''}
    ${noDate?`<div class="info-row"><span>⚠ Transactions with no Date</span><span class="badge badge-red">${noDate}</span></div>`:''}
    ${(!noRecipient&&!noPurpose&&!noPO&&!noDate)?'<div class="empty" style="padding:1rem">All records look complete ✓</div>':''}
  `)}

  ${sec('Monthly Trend (last 12 months)',months.length?`
    <div style="overflow-x:auto">
      <table style="width:100%;border-collapse:collapse;font-size:13px;min-width:400px">
        <thead><tr>
          <th style="text-align:left;padding:6px 4px;border-bottom:2px solid var(--border);font-size:11px;color:var(--muted)">Month</th>
          <th style="text-align:right;padding:6px 4px;border-bottom:2px solid var(--border);font-size:11px;color:var(--green)">▲ Received</th>
          <th style="text-align:right;padding:6px 4px;border-bottom:2px solid var(--border);font-size:11px;color:var(--red)">▼ Issued</th>
          <th style="text-align:right;padding:6px 4px;border-bottom:2px solid var(--border);font-size:11px;color:var(--muted)">Net</th>
        </tr></thead>
        <tbody>${months.map(m=>{const net=m.in-m.out;return`<tr style="border-bottom:1px solid var(--border)">
          <td style="padding:6px 4px;font-weight:600">${m.month}</td>
          <td style="padding:6px 4px;text-align:right;color:var(--green)">+${m.in.toLocaleString()}</td>
          <td style="padding:6px 4px;text-align:right;color:var(--red)">-${m.out.toLocaleString()}</td>
          <td style="padding:6px 4px;text-align:right;color:${net>=0?'var(--green)':'var(--red)'};font-weight:600">${net>=0?'+':''}${net.toLocaleString()}</td>
        </tr>`}).join('')}</tbody>
      </table>
    </div>`:'<div class="empty" style="padding:1rem">No dated transactions yet.</div>')}

  <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px">
    ${sec('Top 10 Most Issued (by qty)',topIssued.length?
      topIssued.map((r,i)=>tableRow(`${i+1}. ${r.code}`,r.name,r.qty.toLocaleString()+' '+allItems.find(x=>x.code===r.code)?.unit||'pcs')).join('')
      :'<div class="empty" style="padding:1rem">No issues yet.</div>')}
    ${sec('Top 10 Most Received (by qty)',topReceived.length?
      topReceived.map((r,i)=>tableRow(`${i+1}. ${r.code}`,r.name,r.qty.toLocaleString())).join('')
      :'<div class="empty" style="padding:1rem">No receipts yet.</div>')}
  </div>

  <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px">
    ${sec('Issued To (top recipients)',topTo.length?
      topTo.map(([k,qty])=>tableRow(k,'',qty.toLocaleString()+' units')).join('')
      :'<div class="empty" style="padding:1rem">No issue records.</div>')}
    ${sec('Data entry by person',topBy.length?
      topBy.map(([k,n])=>tableRow(k,'',n+' records')).join('')
      :'<div class="empty" style="padding:1rem">No records.</div>')}
  </div>

  ${neverIssued.length?sec(`Items in stock but never issued (${neverIssued.length})`,`
    <div style="font-size:12px;color:var(--muted);margin-bottom:8px">These items have received stock but zero outbound records — may be dead stock or used outside the system.</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px">
      ${neverIssued.slice(0,30).map(i=>`<span style="background:var(--surface-2);padding:3px 8px;border-radius:6px;font-size:12px;font-weight:600">${i.code}</span>`).join('')}
      ${neverIssued.length>30?`<span style="font-size:12px;color:var(--muted)">+${neverIssued.length-30} more</span>`:''}
    </div>
  `):''}

  <div style="height:80px"></div>`;
}

// ── HRM: Dashboard widgets, Employees page, increment workflow ──
