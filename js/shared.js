/* Groovy Operations — shared.js
   Plain global JS (NO modules). Loaded via <script src>. Firebase globals
   (db, auth, rtdb, setDoc, doc, collection, query, ...) are provided on
   window by the bootstrap module in index.html before __bootApp() runs.
   Code is byte-identical to the original single-file index.html. */


/* runTransaction for the whole app (index.html hands the SDK's own in: gvSafeTx(runTransaction,getDoc)).
   The SDK runs a transaction again when the answer to a save is lost on a weak connection, though the server may have saved it: stock then left
   twice for one issue. Here a lost answer is looked up first. Saved: done. Not saved: again. Not known: an error that says so.
   Everything else (what is retried, how often, which errors reach the caller) is as in the SDK. */
function gvSafeTx(run,get,wait){
  wait=wait||(ms=>new Promise(r=>setTimeout(r,ms)));
  const has=(want,got)=>{   // everything we wrote is in what is stored
    if(want===undefined)return true;
    if(want===null||typeof want!=='object')return want===got||want!==want&&got!==got;
    if(!got||typeof got!=='object')return false;
    if(want instanceof Date)return want.getTime()===(got.toMillis?got.toMillis():+got);
    if(Array.isArray(want))return Array.isArray(got)&&want.length===got.length&&want.every((x,i)=>has(x,got[i]));
    return Object.keys(want).every(k=>has(want[k],got[k]));
  };
  const at=(d,path)=>path.split('.').reduce((x,k)=>x==null?undefined:x[k],d);
  async function saved(writes){   // true, false, or null when it cannot be known
    for(const w of writes.slice().sort((a,b)=>(a.k==='set'?0:1)-(b.k==='set'?0:1))){   // a new record says it best
      let s;try{s=await get(w.ref);}catch(e){continue;}   // not everyone may read every record: the next one
      if(!s||s.metadata&&s.metadata.fromCache)continue;
      if(w.k==='delete')return!s.exists();
      if(!s.exists())return false;
      const d=s.data()||{};
      return w.k==='set'?has(w.data,d):Object.keys(w.data).every(k=>has(w.data[k],at(d,k)));
    }
    return null;
  }
  const again=/^(?:firestore\/)?(aborted|failed-precondition|already-exists|cancelled|unknown|deadline-exceeded|resource-exhausted|internal|unavailable|unauthenticated)$/,
    lost=/^(?:firestore\/)?(cancelled|unknown|deadline-exceeded|internal|unavailable)$/;
  return async function(d,fn,opts){
    const max=opts&&opts.maxAttempts||5;let looked=false;
    for(let n=1;;n++){
      let writes=[],ready=false,out;
      try{
        return await run(d,async tx=>{
          writes=[];ready=false;
          const t={get:r=>tx.get(r),
            set(ref,data,o){o===undefined?tx.set(ref,data):tx.set(ref,data,o);writes.push({k:'set',ref,data});return t;},
            update(ref,data,...more){tx.update(ref,data,...more);writes.push({k:'update',ref,data:typeof data==='string'?{[data]:more[0]}:data});return t;},
            delete(ref){tx.delete(ref);writes.push({k:'delete',ref});return t;}};
          out=await fn(t);ready=true;return out;
        },{maxAttempts:1});
      }catch(e){
        const code=e&&e.name==='FirebaseError'?String(e.code||''):'';
        // Refused by the rules on saving: somebody may have been a moment earlier. Once more, so the app's own check can say so.
        if(ready&&!looked&&/^(?:firestore\/)?permission-denied$/.test(code)){looked=true;continue;}
        if(!again.test(code))throw e;
        await wait(Math.min(200*2**n,4000)*(0.5+Math.random()));
        if(ready&&writes.length&&lost.test(code)){
          const was=await saved(writes);
          if(was)return out;
          if(was===null)throw Object.assign(new Error('The connection dropped while saving, so it is not known if it was saved. Look first, before you save it again.'),{code:'unavailable',unsure:true});
        }
        if(n>=max)throw e;
      }
    }
  };
}

const STAGES=[
  {key:'cutting',  label:'Cutting',    owner:'Kashif', color:'#111111'},
  {key:'printing', label:'Embellishment QC',owner:'Asghar',color:'#111111'},
  {key:'bundling', label:'Bundling',   owner:'Zohaib',color:'#111111'},
  {key:'stitching',label:'Stitching',  owner:'Waqas', color:'#111111'},
  {key:'washing',  label:'Washing',    owner:'Abbas', color:'#111111'},
  {key:'qc',       label:'Final QC',   owner:'Haris', color:'#111111'},
];
const STAGE_KEYS=STAGES.map(s=>s.key);

const PRODUCT_CATALOG=[
  {code:'GB001',name:"CORE Tees | ACID Washed Blank"},
  {code:'GB002',name:"Fade Washed Blank"},
  {code:'GB003',name:"Oil Fade Blank"},
  {code:'GB004',name:"CORE Tees | Electric Blue Raglan"},
  {code:'GB005',name:"CORE Tees | Black Raglan"},
  {code:'GB006',name:"CORE Tees | Mocha Brown Raglan"},
  {code:'GB007',name:"CORE Tees | Racing Green Raglan"},
  {code:'GB008',name:"CORE Tees | Essential Slate Blue"},
  {code:'GB009',name:"CORE Tees | Mocha Brown"},
  {code:'GB010',name:"CORE Tees | Stone Grey"},
  {code:'GB011',name:"CORE Tees | Maroon"},
  {code:'GB012',name:"CORE Tees | Essential White"},
  {code:'GB013',name:"CORE Tees | Essential Black"},
  {code:'GB014',name:"Deep Blue Washed Blank"},
  {code:'GB015',name:"Mocha Brown Washed Blank"},
  {code:'GB016',name:"Slate Grey Washed Blank"},
  {code:'GB017',name:"Shadow Grey Washed Blank"},
  {code:'GB018',name:"Rust Orange Washed Blank"},
  {code:'GB019',name:"Emerald Green Washed Blank"},
  {code:'GB020',name:"Crimson Washed Blank"},
  {code:'GB021',name:"Cream Washed Blank"},
  {code:'GS001',name:"White Cuban Shirt"},
  {code:'GS002',name:"Black Cuban Shirt"},
  {code:'GS003',name:"Grey Cuban Shirt"},
  {code:'GS004',name:"Geto | Jujutsu Kaisen Cuban Shirt"},
  {code:'GS005',name:"The GTA Shirt - Maroon"},
  {code:'GS006',name:"Fugazi Shirt - Black"},
  {code:'GS007',name:"The Weyz - Black"},
  {code:'GS008',name:"The Weyz - Beige"},
  {code:'GS009',name:"The Boneless Wash Denim Shirt - Black"},
  {code:'GS010',name:"The Diesel shirt - ICE Blue"},
  {code:'GS011',name:"Star Applique Denim Shirt - Washed Blue"},
  {code:'GS012',name:"Pike Washed Cropped Shirt - Green"},
  {code:'GS013',name:"Pike Washed Cropped Shirt - Black"},
  {code:'GS014',name:"Washed Shirt Sunfaded"},
  {code:'GS015',name:"Cropped Pocket Shirt - White"},
  {code:'GS016',name:"The Cherub Faded Shirt"},
  {code:'GS017',name:"Seeking Redemption Shirt"},
  {code:'GS018',name:"Solar Button Shirt"},
  {code:'GS019',name:"Deep Candy Button Up Shirt"},
  {code:'GS020',name:"Classic Green Check Shirt"},
  {code:'GS022',name:"The Wanted Shirt"},
  {code:'GP001',name:"REBIRTH"},
  {code:'GP002',name:"ZORO | One Piece"},
  {code:'GP003',name:"ROLLER TEE"},
  {code:'GP004',name:"Afterdark Piping Top"},
  {code:'GP005',name:"GROOVY Studios"},
  {code:'GP006',name:"5 Way Stitch Top"},
  {code:'GP007',name:"GRVY FLAMES"},
  {code:'GP008',name:"VENOM Jersey"},
  {code:'GP009',name:"96 Double Layer Jersey – Mocha"},
  {code:'GP010',name:"96 Double Layer Jersey – Electric Blue"},
  {code:'GP011',name:"96 Double Layer Jersey – Racing Green"},
  {code:'GP012',name:"96 Double Layer Jersey – Frost Blue"},
  {code:'GP013',name:"Allover GRVY – Frost Blue"},
  {code:'GP014',name:"GRVY Energy Washed"},
  {code:'GP015',name:"Metallica"},
  {code:'GP016',name:"The Creator Tee"},
  {code:'GP017',name:"Jujutsu Kaisen | GOJO"},
  {code:'GP018',name:"Superman Full Sleeves Tee"},
  {code:'GP019',name:"Young & Turnt Tee"},
  {code:'GP020',name:"GRVYBirds | Puff Printed"},
  {code:'GP021',name:"MONEY LOVES ENERGY"},
  {code:'GP022',name:"Athletic Department Raglan"},
  {code:'GP023',name:"IGRIS | Solo Leveling"},
  {code:'GP024',name:"GREEN HUMMINGBIRD"},
  {code:'GP025',name:"SOLO LEVELING"},
  {code:'GP026',name:"Heart Ashtray Tee"},
  {code:'GP027',name:"Project Rebirth"},
  {code:'GP028',name:"Naruto (Pain)"},
  {code:'GP029',name:"DICES GRVY"},
  {code:'GP030',name:"Tanjiro Full Sleeves"},
  {code:'GP031',name:"BE THE PROBLEM"},
  {code:'GP032',name:"Institute Of GRVY Black"},
  {code:'GP033',name:"GRVY Shark"},
  {code:'GP034',name:"Hunter X Hunter Tee"},
  {code:'GP035',name:"The Best Is Yet To Come 2.0"},
  {code:'GP036',name:"HARSH & CRUEL #7"},
  {code:'GP037',name:"Chainsaw Man | Denji"},
  {code:'GP038',name:"GRVY Community"},
  {code:'GP039',name:"Alpha Jersey – Mocha Brown"},
  {code:'GP040',name:"Institute Of GRVY LB/DB"},
  {code:'GP041',name:"Keep That Same Energy"},
  {code:'GP042',name:"Thunder Bite Tee | GRVYEffect"},
  {code:'GP043',name:"Naruto Uzumaki"},
  {code:'GP044',name:"Fate In Motion T-Shirt"},
  {code:'GP045',name:"Never Stopping Culture T-Shirt"},
  {code:'GP046',name:"Money Over Your Feelings Tee"},
  {code:'GP047',name:"Dept. of Visionaries"},
  {code:'GP048',name:"Hell Star"},
  {code:'GP049',name:"Sanctuary"},
  {code:'GP050',name:"Zero To One"},
  {code:'GP051',name:"Motorhead"},
  {code:'GP052',name:"We Need Art In Our Lives"},
  {code:'GP053',name:"The Final Dance"},
  {code:'GP054',name:"Never Give Up"},
  {code:'GP055',name:"LA Lakers"},
  {code:'GP056',name:"Chill Out"},
  {code:'GP057',name:"ASAP Rocky"},
  {code:'GP058',name:"Burning Butterfly"},
  {code:'GP059',name:"Legacy Is The Vision"},
  {code:'GP060',name:"Chicago Bulls Black"},
  {code:'GP061',name:"Chicago Bulls White"},
  {code:'GP062',name:"Dropout T-Shirt"},
  {code:'GP063',name:"Death Note"},
  {code:'GP064',name:"Demon Slayer Zenitsu"},
  {code:'GP065',name:"Initial Assembly"},
  {code:'GP066',name:"South Side"},
  {code:'GP067',name:"Racer Tee V2"},
  {code:'GP068',name:"96 Double Layer Jersey – Black"},
  {code:'GP069',name:"Cold Blooded (Green)"},
  {code:'GP070',name:"Cold Blooded (Black)"},
  {code:'GTT001',name:"Legacy Club Sando"},
  {code:'GTT002',name:"Thunder Bite Sando | GRVYEffect"},
  {code:'GTT003',name:"WORLDWIDE Mint Green Sando"},
  {code:'GTT004',name:"Young & Turnt Sando"},
  {code:'GJ001',name:"Chrome Hearts Full Sleeves Jersey"},
  {code:'GJ002',name:"TIMELESS Basketball Jersey"},
  {code:'GJ003',name:"Allstars Basketball Jersey"},
  {code:'GJ004',name:"Outlaw Mesh Jersey"},
  {code:'GJ005',name:"Oreo Dunk Basketball Jersey"},
  {code:'GJ006',name:"88 Athletics Basketball Jersey"},
  {code:'GJ007',name:"The 69’ Baller Jersey"},
  {code:'GJ008',name:"#25 Basketball Jersey"},
  {code:'GJ009',name:"Star Basketball Jersey"},
  {code:'GBT001',name:"Basic Babytee – Black"},
  {code:'GBT002',name:"Basic Babytee – Electric Blue"},
  {code:'GBT003',name:"Basic Babytee – Mocha Brown"},
  {code:'GBT004',name:"Basic Babytee – Green"},
  {code:'GBT005',name:"Process Babytee"},
  {code:'GBT006',name:"Cherry Babytee"},
  {code:'GBT007',name:"Broken Souls Babytee"},
  {code:'GBT008',name:"Anime Girl Babytee"},
  {code:'GBT009',name:"LA Babytee"},
  {code:'GBT010',name:"Pulp Fiction Top"},
  {code:'GBT011',name:"GRVY Flowers Babytee"},
  {code:'GBT012',name:"Me & Bae Babytee"},
  {code:'GBT013',name:"Ditch Toxic People"},
  {code:'GBT014',name:"Main Character Babytee"},
  {code:'GBT015',name:"Top Tier Yapper Babytee"},
  {code:'GBT016',name:"Cosmic Cowgirl"},
  {code:'GBT017',name:"Y2K Star Babytee"},
  {code:'GBT018',name:"Batwoman Babytee"},
  {code:'GBT019',name:"GROOVY Girl | Babytee"},
  {code:'GH001',name:"Black Hoodie"},
  {code:'GH002',name:"Navy Blue hoodie"},
  {code:'GH003',name:"Hunter Green Hoodie"},
  {code:'GH004',name:"Light Grey Hoodie"},
  {code:'GH005',name:"Dark Grey Hoodie"},
  {code:'GH006',name:"Mocha Brown Hoodie"},
  {code:'GH007',name:"Cream Hoodie"},
  {code:'GH008',name:"Light Blue Hoodie"},
  {code:'GH009',name:"Camel Brown"},
  {code:'GH010',name:"Teal Blue"},
  {code:'GH011',name:"Dark Green"},
  {code:'GH012',name:"School Ruins Creativity"},
  {code:'GH013',name:"Blade Hoodie Foam"},
  {code:'GH014',name:"Dropout – Class of ’25 Edition"},
  {code:'GH015',name:"White Beard – One Piece"},
  {code:'GH016',name:"Naruto Pain (Hoodie)"},
  {code:'GH017',name:"Never Stopping Culture"},
  {code:'GH018',name:"Hunter X Hunter Hoodie"},
  {code:'GH019',name:"Straw Hat Club"},
  {code:'GH020',name:"Eden Made"},
  {code:'GH021',name:"Sanctuary Hoodie"},
  {code:'GH022',name:"Make Your Own Luck"},
  {code:'GH023',name:"I Hate Maths"},
  {code:'GH024',name:"All Hustle No Luck"},
  {code:'GH025',name:"Chicago Black"},
  {code:'GH026',name:"(Washed) Black Hoodie"},
  {code:'GH027',name:"Pastel Pink Hoodie"},
  {code:'GH028',name:"Electric Blue Hoodie"},
  {code:'GH029',name:"The Initial Hoodie"},
  {code:'GH030',name:"The Combat Washed Hoodie"},
  {code:'GH031',name:"Fade Washed Hoodie"},
  {code:'GH032',name:"#55 Frost Hoodie"},
  {code:'GH033',name:"The Floral Hoodie"},
  {code:'GH034',name:"Eden Made 2.0"},
  {code:'GH035',name:"Own Lane Own Pace"},
  {code:'GH037',name:"5 Way Stitch Hoodie"},
  {code:'GH038',name:"Chicago White"},
  {code:'GH039',name:"The Cult Classic"},
  {code:'GH040',name:"LA Lakers Hoodie"},
  {code:'GH041',name:"Charcoal Heather Grey Hoodie"},
  {code:'GSH001',name:"Money Over Your Feelings (Sweatshirt)"},
  {code:'GSH002',name:"Berserk"},
  {code:'GSH003',name:"Hidden In Plain Sight | Black"},
  {code:'GSH004',name:"Hidden In Plain Sight | Arctyc White"},
  {code:'GHZ001',name:"One Piece Fire Fist Zipper"},
  {code:'GHZ002',name:"The Good Attitude Club 2.0"},
  {code:'GHZ003',name:"Emerald Green Washed Zipper"},
  {code:'GHZ004',name:"Shadow Grey Washed Zipper"},
  {code:'GHZ005',name:"Ethereal Blue Washed Zipper"},
  {code:'GHZ006',name:"(GOJO) Jujutsu Kaisen Zipper"},
  {code:'GHZ007',name:"Flying Predator Zipper Hoodie"},
  {code:'GHZ008',name:"Racing Green | Essential Zipper"},
  {code:'GHZ009',name:"Plum | Essential Zipper"},
  {code:'GHZ010',name:"Maple Brown | Essential Zipper"},
  {code:'GHZ011',name:"Granite | Essential Zipper"},
  {code:'GHZ012',name:"The Utility Top | Lilac"},
  {code:'GHZ013',name:"The Utility Top | Granite Grey"},
  {code:'GHZ014',name:"The Utility Top | Arctyc White"},
  {code:'GHZ015',name:"The Utility Top | Heather Green"},
  {code:'GHZ016',name:"The Heritage Top | Wine Red"},
  {code:'GHZ017',name:"The Heritage Top | Black"},
  {code:'GHZ018',name:"The Heritage Top | Frost Blue"},
  {code:'GHZ019',name:"The Utility Top | Black"},
  {code:'GHZ020',name:"Black | Essential Zipper"},
  {code:'GHZ021',name:"Dark Heather Grey | Essential Zipper"},
  {code:'GHZ022',name:"The Illusion Zipper"},
  {code:'GCO001-T',name:"The Utility Set | Lilac | Top"},
  {code:'GCO002-T',name:"The Utility Set | Light Grey | Top"},
  {code:'GCO003-T',name:"The Utility Set | Heather Grey | Top"},
  {code:'GCO004-T',name:"The Utility Set | Heather Green | Top"},
  {code:'GCO005-T',name:"The Heritage Set | Wine Red | Top"},
  {code:'GCO006-T',name:"The Heritage Set | Black | Top"},
  {code:'GCO007-T',name:"The Heritage Set | Slate Blue | Top"},
  {code:'GCO001-B',name:"The Utility Set | Lilac | Bottom"},
  {code:'GCO002-B',name:"The Utility Set | Light Grey | Bottom"},
  {code:'GCO003-B',name:"The Utility Set | Heather Grey | Top"},
  {code:'GCO004-B',name:"The Utility Set | Heather Green | Top"},
  {code:'GCO005-B',name:"The Heritage Set | Wine Red | Bottom"},
  {code:'GCO006-B',name:"The Heritage Set | Black | Bottom"},
  {code:'GCO007-B',name:"The Heritage Set | Slate Blue | Bottom"},
  {code:'GCO008-T',name:"Utility Zip Hoodie | Black | Top"},
  {code:'GCO008-B',name:"Utility Zip Hoodie | Black | Bottom"},
  {code:'GO001',name:"Racer-Jacket"},
  {code:'GO002',name:"The Coach Jacket"},
  {code:'GO003',name:"The Heritage Jacket"},
  {code:'GD001',name:"CORE Denim | Black"},
  {code:'GD002',name:"CORE Denim | Stone Grey"},
  {code:'GD003',name:"CORE Denim | Washed Black"},
  {code:'GD004',name:"CORE Denim | Washed Blue"},
  {code:'GD005',name:"Rage Denim"},
  {code:'GD006',name:"Carpenter Washed Black Denim"},
  {code:'GD007',name:"Star Denim"},
  {code:'GD008',name:"Jorts | Hard Washed Grey"},
  {code:'GD009',name:"Fade Washed Denim"},
  {code:'GD010',name:"Project Rebirth Denim"},
  {code:'GD011',name:"Cross Star Denim Blue"},
  {code:'GD012',name:"Carpenter Dark Grey Denim"},
  {code:'GD013',name:"Carpenter Light Grey Denim"},
  {code:'GD014',name:"CORE Denim | Dark Stone"},
  {code:'GD015',name:"CORE Denim | White Stone"},
  {code:'GC001',name:"Utility V1 | Black Cargos"},
  {code:'GC002',name:"Utility V1 | Mocha Brown Cargos"},
  {code:'GC003',name:"Utility V1 | Grey Cargos"},
  {code:'GC004',name:"Utility V1 | Cream Cargos"},
  {code:'GC005',name:"Black VII Cargo"},
  {code:'GC006',name:"Slate Grey VII Cargo"},
  {code:'GC007',name:"Mint Chalk VII Cargo"},
  {code:'GC008',name:"Military Green VII Cargo"},
  {code:'GC009',name:"Utility V1 | Mint Green Cargos"},
  {code:'GC010',name:"The Tactical Cargo | Camo"},
  {code:'GC011',name:"Deep Blue Cargo Trousers"},
  {code:'GC012',name:"Olive Green Cargo Trousers"},
  {code:'GC013',name:"VII Cargo | Mocha Brown"},
  {code:'GC014',name:"VII Cargo | Dark Grey"},
  {code:'GST001',name:"Baggy Trousers | Black"},
  {code:'GST002',name:"Baggy Trousers | Cream"},
  {code:'GST003',name:"Baggy Trousers | Sage Green"},
  {code:'GST004',name:"Baggy Trousers | Mocha Brown"},
  {code:'GST005',name:"Baggy Trousers | Slate Blue"},
  {code:'GST006',name:"Piping Trouser | Black"},
  {code:'GST007',name:"Piping Trouser | Cream"},
  {code:'GST008',name:"Piping Trouser | Sage Green"},
  {code:'GST009',name:"Unity V1 – Slate Blue (winters)"},
  {code:'GST010',name:"Unity V1 – Mocha Brown"},
  {code:'GST011',name:"Unity V1 – Sandstone (winter)"},
  {code:'GST012',name:"Fade Washed Trouser"},
  {code:'GST013',name:"STAR Trouser | Black"},
  {code:'GST014',name:"Straight Fit Trouser | Slate Blue"},
  {code:'GST015',name:"Straight Fit Trouser | Cream"},
  {code:'GST016',name:"Slate Grey Essential Trouser (Winter)"},
  {code:'GST017',name:"Black Essential Trouser (winter)"},
  {code:'GST018',name:"Unity V1 – Slate Blue (Summers)"},
  {code:'GST019',name:"Unity V1 – Black (Winter)"},
  {code:'GST020',name:"The Heritage Pants | Wine Red"},
  {code:'GST021',name:"The Heritage Pants | Frost Blue"},
  {code:'GST022',name:"The Utility Sweats | Arctyc White"},
  {code:'GST023',name:"The Utility Sweats | Lilac"},
  {code:'GST024',name:"The Utility Sweats | Heather Green"},
  {code:'GST025',name:"The Utility Sweats | Granite Grey"},
  {code:'GST026',name:"Essential Trousers | Chalk"},
  {code:'GST027',name:"The Heritage Pants | Black"},
  {code:'GST028',name:"Heather Striped Trousers (Winters)"},
  {code:'GST029',name:"Navy Blue Trouser"},
  {code:'GST030',name:"The Utility Sweats | Black"},
  {code:'GST031',name:"Reverse Washed Cargo Pants"},
  {code:'GST032',name:"Baggy Trousers | Steel Grey"},
  {code:'GST033',name:"SCRIPT SWEATS | DEEP BLUE"},
  {code:'GST034',name:"SCRIPT SWEATS | GRAPHITE"},
  {code:'GST035',name:"SCRIPT SWEATS | DEEP GREEN"},
  {code:'GST036',name:"ON THE GO JOGGERS | PLUM"},
  {code:'GST037',name:"ON THE GO JOGGERS | DEEP GREEN"},
  {code:'GST038',name:"STRIPER CARGO | DEEP BLUE"},
  {code:'GST039',name:"STRIPER CARGO | PLUM"},
  {code:'GST040',name:"STRIPER CARGO | WINE RED"},
  {code:'GST041',name:"THE HERITAGE PANTS | KHAKI"},
  {code:'GST042',name:"THE WAVE PANT | Chocolate Brown"},
  {code:'GST043',name:"THE WAVE PANT | STEALTH"},
  {code:'GST044',name:"THE WAVE PANT | Heather Grey"},
  {code:'GST045',name:"Pintuck Baggy | Heather Grey"},
  {code:'GST046',name:"R1 Cargo | Khaki"},
  {code:'GST047',name:"R1 Cargo | Military Green"},
  {code:'GST048',name:"R1 Cargo | Cool Grey"},
  {code:'GST049',name:"Sigilism Trouser | Graphite Grey"},
  {code:'GSO001',name:"Aim Shorts | Ash Grey"},
  {code:'GSO002',name:"Aim Shorts | Deep Green"},
  {code:'GSO003',name:"Aim Shorts | Heather Grey"},
  {code:'GSO004',name:"Aim Shorts | Military Green"},
  {code:'GSO005',name:"Aim Shorts | Chocolate Brown"},
  {code:'GSO006',name:"Aim Shorts | Black"},
  {code:'GSO007',name:"Aim Shorts | Red Wine"},
  {code:'GSO008',name:"Aim Shorts | Cool Grey"},
  {code:'GSO009',name:"Aim Shorts | Cream"},
  {code:'GSO010',name:"Aim Shorts | Mocha Brown"},
  {code:'GSO011',name:"Aim Shorts | Deep Blue"},
  {code:'GSO012',name:"Aim Shorts | Plum"},
  {code:'GSO013',name:"Aim Shorts | Graphite Grey"},
  {code:'GSO014',name:"Aim Shorts | Stone Muave"},
  {code:'GSO015',name:"MF Shorts - Arctyc White"},
  {code:'GJO001',name:"Jorts | Hard Washed Grey"},
  {code:'CJ001',name:"Racing Blue Full Sleeves Jersey"},
  {code:'CJ002',name:"Racing Green Full Sleeves Jersey"},
  {code:'CJ003',name:"Racing Gold Full Sleeves Jersey"},
  {code:'CB001',name:"Charcoal Washed Blank"},
  {code:'CB002',name:"Ethereal Blue Washed Blank"},
  {code:'CB003',name:"Hunter Green Washed Blank"},
  {code:'CP001',name:"Champions (94)"},
  {code:'CP002',name:"Utopia"},
  {code:'CP003',name:"Jujutsu Kaisen (GETO)"},
  {code:'CP004',name:"Grow Back"},
  {code:'CP005',name:"Travis Scott (Raglan)"},
  {code:'CP006',name:"Blurred Acid"},
  {code:'CP007',name:"Attack On Titan (LEVI)"},
  {code:'CP008',name:"Fear Of God"},
  {code:'CP009',name:"Dreaming For Peace"},
  {code:'CP010',name:"Kanye West (DONDA)"},
  {code:'CP011',name:"Kendrick Lamar DAMN!"},
  {code:'CP012',name:"Destiny Club"},
  {code:'CP013',name:"Hunter X Hunter"},
  {code:'CP014',name:"Berserk"},
  {code:'CP015',name:"Wish Is Granted"},
  {code:'CP016',name:"Demon Slayer (Zenitsu)"},
  {code:'CP017',name:"Dragon Ball Z"},
  {code:'CP018',name:"The Weeknd"},
  {code:'CS001',name:"Cultured Legacy Posiedon"},
  {code:'CS002',name:"Cultured Legacy Made"},
  {code:'CH001',name:"CL Racing Hoodie"},
  {code:'CH002',name:"Life Is Such A Blessing"},
  {code:'CH003',name:"BLOODLINE Hoodie"},
  {code:'CH004',name:"Raw Seams Hoodie"},
  {code:'CH005',name:"Sorry Honey Hoodie"},
  {code:'CH006',name:"Cultured Art Dept."},
  {code:'CH007',name:"The Cultured Hoodie"},
  {code:'CH008',name:"Cultured URDU Hoodie"},
  {code:'CH009',name:"LightGrey Hoodie"},
  {code:'CH010',name:"Black Hoodie"},
  {code:'CH011',name:"Dark Grey Hoodie"},
  {code:'CH012',name:"Cream Hoodie"},
  {code:'CH013',name:"Camel Brown Hoodie"},
  {code:'CH014',name:"Wine Red Hoodie"},
  {code:'CH015',name:"Slate Grey Hoodie"},
  {code:'CH016',name:"Plum Plum Hoodie"},
  {code:'CD001',name:"12 Pockets Iced Cargo Jeans"},
  {code:'CD002',name:"CL Avante Garde Jeans"},
  {code:'CC001',name:"Assembly V2 Cargo"},
  {code:'CC002',name:"Liberty V1 Washed Cargo"},
  {code:'CC003',name:"Utility Black Cargo"},
  {code:'CC004',name:"Utility Moss Green Cargo"},
  {code:'AP001',name:"Imma Bloodystar"},
  {code:'AP002',name:"Fight Club"},
  {code:'AP003',name:"Nothing To Do (Raglan)"},
  {code:'AP004',name:"Fake News"},
  {code:'AP005',name:"Cowboy Bebop"},
  {code:'AP006',name:"Billionaire Nerds Club"},
  {code:'AP007',name:"In God We Trust"},
  {code:'AP008',name:"There’s No Planet B"},
  {code:'AP009',name:"Berserk"},
  {code:'AP010',name:"Lucid Ascension"},
  {code:'AP011',name:"Red Fever (SICK)"},
  {code:'AP012',name:"Rick & Morty"},
  {code:'AP013',name:"Club Hellboys"},
  {code:'AP014',name:"God Will Never Fail You"},
  {code:'AP015',name:"Jester’s Peace"},
  {code:'AP016',name:"Dark Uprising"},
  {code:'AP017',name:"Jujutsu Kaisen (GETO)"},
  {code:'AP018',name:"No Friends In The Industry"},
  {code:'AP019',name:"No Luck All God"},
  {code:'ATT001',name:"Glock-Proof (Vest)"},
  {code:'ATT002',name:"Attack On Titan (Vest)"},
  {code:'ATT003',name:"Off Script (Vest)"},
  {code:'AD001',name:"Sidewalk Scar Denim"},
  {code:'AD002',name:"Drifted Denim"},
  {code:'AD003',name:"Grey Matter Jorts"},
  {code:'AD004',name:"Cross-Fire Jorts"},
  {code:'AD005',name:"Noir-Cross Pants"},
  {code:'AST001',name:"Core Black Trousers"},
  {code:'AST002',name:"Core Grey Trousers"},
  {code:'AST003',name:"Black Straight-Fit Trouser"},
  {code:'AST004',name:"Camel Brown Straight-Fit Trouser"},
  {code:'AST005',name:"Slate Grey Straight-Fit Trouser"},
  {code:'AST006',name:"Dark Grey Straight-Fit Trouser"},
  {code:'AST007',name:"Cream Straight-Fit Trouser"},
  {code:'AH001',name:"BlackHoodie"},
  {code:'AH002',name:"Cream Hoodie"},
  {code:'AH003',name:"Slate Grey Hoodie"},
  {code:'AH004',name:"Dark Grey Hoodie"},
  {code:'AH005',name:"Charcoal Ash Hoodie"},
  {code:'AH006',name:"Navy Blue Hoodie"},
  {code:'AH007',name:"Camel Brown Hoodie"}
];

let session=null,allPOs=[],allPasses=[],currentPage='',viewingPO=null,editingPO=null,gpRowIdx=0,loginInProgress=false,gpPage=1;
// Custom products created at runtime (persisted in Firestore `products`),
// merged with the static PRODUCT_CATALOG for search/select. See getProductCatalog().
let allCustomProducts=[],_productsLoaded=false;
let stageWorkPO=null,stageWorkStage=null,currentBundles=[],cutState={poId:null,actualQty:{},pendingBundles:[]};
let gpActiveTab='outward',allReturns=[],allFabricIn=[],fabRollIdx=0;
let allGPEditRequests=[],_gpEditRowIdx=0;
let allFabricInventory=[],allFabricMovements=[];
let _fabInvFilter='in_stock',_fabInvSearchQ='',_fabInvDrillKey=null;
let _gpOutwardFabRolls=[];
let bundleDamage={};
// ── Store state ──
let allItems=[],allTransactions=[],allTemplates=[],allRequests=[],allActivePOs=[];
let allStoreCategories=[];
let allPoIssueRequests=[],allPoEditRequests=[],allPoShortfalls=[];
let _issueViewingId=null;
let _miLines=[{itemCode:'',qty:''}];
let _invFilterCat='all',_invSearchQ='',_invSort='category';
let _rcvNewMode=false;
// ── HRM state ──
let allEmployees=[],allIncrementLogs=[],hrmPolicies=null,hrmDataLoaded=false;
let _empFilterQ='',_empFilterDept='',_empFilterPay='',_empFilterPending=false,_empViewingId=null;
// ── Payroll state ──
let allPayrollRuns=[],allPayslips=[],payrollDataLoaded=false;
let _payrollMonth=new Date().toISOString().slice(0,7);
let _payrollComputed=null; // cached calc result for current view
let _payslipViewingId=null;
// ── HRM Session 4 state — advances, loans, policy log, notifications ──
let allAdvances=[],allLoans=[],allPolicyChanges=[],allHRMNotifs=[],hrmS4DataLoaded=false;
let _advTab='pending',_advSearchQ='';
let _loanFilter='active';
let _hrmNotifPanelOpen=false;
// ── Bug Tracker state ──
let allBugs=[],bugsLoaded=false;
let _bugFilter='all',_bugSort='severity',_bugExpanded={};
let _bugTab='bugs';
let _bugExportSeverities=null,_bugExportCategories=null;
// ── Mustafa's task list — items raised by owners that need his attention ──
const MUSTAFA_TASKS=[
  {id:'set-join-dates',num:1,label:'Set join dates',detail:'31 employees were seeded with a placeholder date. Replace with each person\'s real joining date.',resolver:'pending-join-date'}
];
// ── Attendance state ──
let attendanceDate=new Date().toISOString().split('T')[0];
let attendanceTab='daily',attendanceMonth=new Date().toISOString().slice(0,7);
let liveAttendanceData={},dailyAttendanceData={},monthlyAttendanceCache={};
let _attLiveUnsub=null,_attDayUnsub=null,_attMonthSummary=null;
let _ilPage=1,_ilQ='',_ilPO='',_ilDir='';
let _tplRowIdx=0,_tplProdCode='',_tplProdName='',_tplEditId=null,_tplPage=1;
const TPL_PER=15;
let _poIssueData=null,_txFilterQ='',_txFilterType='';
const IL_PER=15,IL_MAX_PAGES=1000;   // effectively uncapped — page through all loaded movements
// A long message stays up long enough to be read (~60ms a character, 3.2s
// to 9s), and a new toast cancels the old one's timer — otherwise an earlier
// toast's timeout hides the newer one early.
let _toastTimer=null;
function showToast(msg,isErr=false){const t=document.getElementById('toast');t.textContent=msg;t.className='toast show'+(isErr==='warn'?' warn':isErr?' err':'');clearTimeout(_toastTimer);_toastTimer=setTimeout(()=>t.className='toast',Math.min(9000,Math.max(3200,String(msg==null?'':msg).length*60)));}

// ── Silent version swap (no bar, no banner, no button) ──
// Netlify serves /version.json = {"build":"<id>","min":"<id|number>"}, written at build time by scripts/write-version.mjs
// (never cached: netlify.toml headers, and sw.js passes it straight to the network). The tab remembers the build it first
// saw (= the build it is running) and compares every later answer by INEQUALITY, so a Netlify rollback (older version.json)
// swaps too. Polled every 30 s while visible, on visible, on focus and on navigation. Offline / non-ok / non-JSON = no
// information, never an update. A different build: registration.update(), wait for the new worker to be active (so the
// reload cannot be answered from the old precache), then reload at the first SAFE moment: the next page switch (the
// page is being left anyway), or at once when the page is idle (no field edited, no dialog, no save loader). Never over
// half-typed data. Running build below `min`: same rules, retried every 5 s. Pure decision: _gvUpdDecide (tests/version-swap.test.js).
//   gv-upd-pure:start
function _gvUpdParse(text){
  let j;try{j=JSON.parse(text);}catch(e){return null;}
  if(!j||typeof j!=='object'||typeof j.build!=='string'||!/^[\w.-]{1,64}$/.test(j.build))return null;
  const m=(typeof j.min==='string'||typeof j.min==='number')?String(j.min).trim():'';
  return{build:j.build,min:/^[\w.-]{0,64}$/.test(m)?m:''};
}
function _gvUpdLead(id){const m=/^(\d+)/.exec(String(id||''));return m?Number(m[1]):NaN;}
function _gvUpdForced(running,min){
  const lo=_gvUpdLead(running),hi=_gvUpdLead(min);
  return !!min&&hi>0&&lo<hi;
}
function _gvUpdDecide(c){   // c.typing: numbers of a cut are typed and not saved: not even a page switch reloads then
  const s=c.served;
  if(!s||!c.running||s.build===c.running)return{pending:false,forced:false,swap:false};
  const safe=!c.dirty&&!c.dialog&&!c.busy;
  return{pending:true,forced:_gvUpdForced(c.running,s.min),swap:c.ready!==false&&!c.typing&&(!!c.navigating||safe)};
}
//   gv-upd-pure:end
let _gvUpdRunning=null,_gvUpdServed=null,_gvUpdDirty=false,_gvUpdSwReady=false,_gvUpdSwAsked=false,_gvUpdFlight=false,_gvUpdForceTimer=null;
const _GV_UPD_FIELD='input,textarea,select,[contenteditable=""],[contenteditable="true"]';
function _gvUpdDialogOpen(){
  const q=document.querySelectorAll('[role="dialog"],.hrm-modal-back,.ma-modal-back,.modal.open');
  for(let i=0;i<q.length;i++)if(q[i].getClientRects().length>0)return true;
  return false;
}
function _gvUpdCtx(navigating){
  return{running:_gvUpdRunning,served:_gvUpdServed,dirty:_gvUpdDirty,dialog:_gvUpdDialogOpen(),busy:(typeof _gvBufCount==='number'&&_gvBufCount>0),navigating:!!navigating,typing:typeof poeTyping==='function'&&poeTyping(),ready:_gvUpdSwReady};
}
function _gvUpdTry(navigating){
  const d=_gvUpdDecide(_gvUpdCtx(navigating));
  if(d.forced&&!_gvUpdForceTimer)_gvUpdForceTimer=setInterval(()=>_gvUpdTry(false),5000);
  if(d.swap&&navigator.onLine!==false){try{location.reload();}catch(e){}return true;}
  return false;
}
// Ask the browser for the new worker and mark ready once it is active (or when there is none to wait for).
function _gvUpdPrepare(){
  if(_gvUpdSwAsked||!('serviceWorker' in navigator)){if(!('serviceWorker' in navigator))_gvUpdSwReady=true;return;}
  _gvUpdSwAsked=true;
  const done=()=>{_gvUpdSwReady=true;_gvUpdTry(false);};
  navigator.serviceWorker.getRegistration().then(reg=>{
    if(!reg)return done();
    const watch=w=>{if(!w)return false;if(w.state==='activated'){done();return true;}w.addEventListener('statechange',()=>{if(w.state==='activated')done();});return true;};
    return Promise.resolve(reg.update()).then(()=>{if(!watch(reg.installing||reg.waiting))done();},done);
  }).catch(done);
  setTimeout(()=>{if(!_gvUpdSwReady)done();},15000); // a stuck install must not block the swap for ever
}
function _gvUpdPoll(){
  if(_gvUpdFlight||navigator.onLine===false)return;
  _gvUpdFlight=true;
  fetch('/version.json',{cache:'no-store',credentials:'same-origin'})
    .then(r=>r.ok?r.text():null)
    .then(t=>{
      const v=t==null?null:_gvUpdParse(t);
      if(!v)return;
      if(_gvUpdRunning==null){_gvUpdRunning=v.build;return;}
      _gvUpdServed=v;
      if(v.build!==_gvUpdRunning){_gvUpdPrepare();_gvUpdTry(false);}
      else{_gvUpdSwAsked=false;_gvUpdSwReady=false;}
    })
    .catch(()=>{})
    .then(()=>{_gvUpdFlight=false;});
}
function _gvUpdStart(){
  if(typeof document==='undefined'||_gvUpdStart.done)return;
  _gvUpdStart.done=true;
  const mark=e=>{if(e.target&&e.target.matches&&e.target.matches(_GV_UPD_FIELD))_gvUpdDirty=true;};
  document.addEventListener('input',mark,true);
  document.addEventListener('change',mark,true);
  setInterval(()=>{if(document.visibilityState==='visible')_gvUpdPoll();},30000);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){_gvUpdPoll();_gvUpdTry(false);}});
  window.addEventListener('focus',()=>{_gvUpdPoll();_gvUpdTry(false);});
  _gvUpdPoll();
}
_gvUpdStart();

// ════════════════════════════════════════════════════════════════════════
//  Global loading system — one set of loaders for every section:
//   • Blocking buffer  (showLoader/hideLoader/withLoader) — for saves/submits
//   • Top progress bar (auto) — background reads + page navigation
//   • Skeleton         (gvSkeleton) — first paint of a section
//   • Button busy      (gvBtnBusy/gvBtnDone) — a single button's own action
//  Every blocking / section / button loader shows the animated G wing logo
//  (assets/groovy-loader.webp, animated WebP with soft alpha), BARE: no box behind it, no visible text.
//  Auto-wired to every Firestore op in __bootApp so any slow action shows
//  feedback with NO per-callsite changes; also exposed for explicit use.
// ════════════════════════════════════════════════════════════════════════
let _gvBufCount=0,_gvBufTimer=null,_gvEscTimer=null,_gvEscOk=false,_gvOpCount=0,_gvBarTimer=null;
// The G wing loader as HTML: the bare animated WebP plus a visually hidden label (role=status) for screen readers.
// px = rendered width (the WebP is 480x300, 8:5); inline=true sizes by HEIGHT instead, for beside-a-label use.
function gvLoaderHtml(px,srLabel,inline){
  const lbl=String(srLabel||'Loading').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const n=Math.max(8,Math.round(Number(px)||(inline?22:64)));
  return '<span class="gv-loader'+(inline?' gv-loader-in':'')+'"'+(inline?'':' role="status"')+' style="--gv-ld:'+n+'px"><img class="gv-loader-img" src="/assets/groovy-loader.webp" alt="" decoding="async">'+(inline&&!srLabel?'':'<span class="gv-sr">'+lbl+'</span>')+'</span>';
}
// Section placeholder: the loader centred on its own, nothing else around it.
function gvLoaderSection(srLabel,px){return '<div class="gv-loader-sec">'+gvLoaderHtml(px||64,srLabel)+'</div>';}
function _gvEnsureNodes(){
  if(!document.getElementById('gv-progress')){
    const b=document.createElement('div');b.id='gv-progress';b.innerHTML='<div class="gv-bar"></div>';document.body.appendChild(b);
  }
  if(!document.getElementById('gv-overlay')){
    const o=document.createElement('div');o.id='gv-overlay';
    o.innerHTML='<div class="gv-buffer">'+gvLoaderHtml(96,'Working…').replace('<span class="gv-sr">','<span class="gv-sr" id="gv-buffer-lbl">')+'</div><button type="button" class="gv-esc" onclick="gvLoaderDismiss()">Still working, tap to close</button>';
    document.body.appendChild(o);
  }
}
// Blocking buffer overlay (ref-counted; 25s safety auto-clear). OPT-IN escape: showLoader(label,{escape:true}) / withLoader(fn,label,{escape:true})
// shows a "tap to close" button after 4s. Only for loads where a repeat tap is harmless (libraries, reads, navigation). The default has NO
// escape and so do the automatic "Saving…" overlays of every Firestore write: closing the overlay would free the Save button while the write
// still runs, and a second tap could save money, stock or a number twice. The escape is offered only while every loader on screen opted in.
// Closing only hides the overlay, it never cancels the work.
function gvLoaderDismiss(){hideLoader(true);}
function showLoader(label,opts){
  _gvEnsureNodes();_gvBufCount++;_gvEscOk=(_gvBufCount>1?_gvEscOk:true)&&!!(opts&&opts.escape);
  const l=document.getElementById('gv-buffer-lbl');if(l)l.textContent=label||'Working…';  // hidden label only: the logo is shown bare
  document.getElementById('gv-overlay')?.classList.add('on');
  clearTimeout(_gvBufTimer);_gvBufTimer=setTimeout(()=>{_gvBufCount=0;clearTimeout(_gvEscTimer);document.getElementById('gv-overlay')?.classList.remove('on','esc');},25000);
  clearTimeout(_gvEscTimer);_gvEscTimer=setTimeout(()=>{if(_gvEscOk)document.getElementById('gv-overlay')?.classList.add('esc');},4000);
}
function hideLoader(force){
  _gvBufCount=force?0:Math.max(0,_gvBufCount-1);
  if(_gvBufCount<=0){_gvBufCount=0;clearTimeout(_gvBufTimer);clearTimeout(_gvEscTimer);document.getElementById('gv-overlay')?.classList.remove('on','esc');}
}
async function withLoader(fn,label,opts){
  showLoader(label,opts);
  try{return await(typeof fn==='function'?fn():fn);}
  finally{hideLoader();}
}
// SheetJS (Excel) and jsPDF are big, so they are not loaded with the page: gvLib('xlsx') / gvLib('jspdf') loads one the first time it is
// needed and gives it back. sw.js keeps both files, so this works offline. The CDN copy is the last resort. The loader covers the page
// meanwhile, so a second tap cannot make a second file. The cover clears itself after 25 s, so each address gets 11 s. Not loaded by then:
// it rejects, and the next call tries again (a file that still arrives later is simply there for it).
const _GV_LIBS={
  xlsx:['XLSX','/assets/vendor/xlsx-0.18.5.full.min.js','https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'],
  jspdf:['jspdf','/assets/vendor/jspdf-2.5.1.umd.min.js','https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js']
};
const _gvLibLoading={};
function gvLib(name){
  const [key,...urls]=_GV_LIBS[name];
  if(window[key])return Promise.resolve(window[key]);
  return _gvLibLoading[name]=_gvLibLoading[name]||withLoader(async()=>{
    const slow=setTimeout(()=>showToast('Preparing the file…'),400);
    try{
      for(const url of urls){
        await new Promise(done=>{const s=document.createElement('script');s.src=url;s.onload=s.onerror=()=>{s.remove();done();};setTimeout(s.onload,11000);document.head.appendChild(s);});
        if(window[key])return window[key];
        console.error('[vendor] did not load:',url);
      }
      throw new Error('A part of the app did not load. Check the internet and try again.');
    }finally{clearTimeout(slow);delete _gvLibLoading[name];}
  },'Preparing the file…',{escape:true});
}
// Non-blocking top progress bar (ref-counted).
function _gvProgStart(){
  _gvEnsureNodes();_gvOpCount++;
  document.getElementById('gv-progress')?.classList.add('on');
  clearTimeout(_gvBarTimer);_gvBarTimer=setTimeout(()=>{_gvOpCount=0;document.getElementById('gv-progress')?.classList.remove('on');},25000);
}
function _gvProgStop(){
  _gvOpCount=Math.max(0,_gvOpCount-1);
  if(_gvOpCount<=0){_gvOpCount=0;clearTimeout(_gvBarTimer);document.getElementById('gv-progress')?.classList.remove('on');}
}
function _gvProgPulse(ms){_gvProgStart();setTimeout(_gvProgStop,ms||450);}
// Skeleton rows (shimmering placeholders) for a section's first paint.
function gvSkeleton(rows){
  rows=rows||4;const w1=[58,46,64,52,60,48],w2=[30,38,26,34,28,36];let out='';
  for(let i=0;i<rows;i++)out+='<div style="display:flex;gap:12px;align-items:center;padding:11px 2px;border-bottom:1px solid #f5f5f5"><div class="gv-skel" style="width:34px;height:34px;border-radius:9px;flex-shrink:0"></div><div style="flex:1"><div class="gv-skel" style="height:11px;width:'+w1[i%6]+'%;margin-bottom:7px"></div><div class="gv-skel" style="height:9px;width:'+w2[i%6]+'%"></div></div><div class="gv-skel" style="height:15px;width:54px;flex-shrink:0"></div></div>';
  return '<div class="card" style="padding:8px 14px">'+out+'</div>';
}
// Inline button spinner: lock a button + show a spinner while its action runs.
function gvBtnBusy(btn,label){
  if(!btn)return;btn.disabled=true;btn.dataset.gvHtml=btn.innerHTML;
  btn.innerHTML=gvLoaderHtml(22,label?'':'Working…',true)+(label?' '+label:'');  // the button keeps its own label, the logo sits beside it
}
function gvBtnDone(btn){
  if(!btn)return;btn.disabled=false;if(btn.dataset.gvHtml!=null){btn.innerHTML=btn.dataset.gvHtml;delete btn.dataset.gvHtml;}
}
window.showLoader=showLoader;window.hideLoader=hideLoader;window.withLoader=withLoader;
// Same thing as DOM nodes, for modules that never assign innerHTML (they build with createElement / textContent).
function gvLoaderNode(srLabel,px){
  const w=document.createElement('div');w.className='gv-loader-sec';
  const l=document.createElement('span');l.className='gv-loader';l.setAttribute('role','status');l.style.setProperty('--gv-ld',Math.round(Number(px)||64)+'px');
  const i=document.createElement('img');i.className='gv-loader-img';i.src='/assets/groovy-loader.webp';i.alt='';
  const t=document.createElement('span');t.className='gv-sr';t.textContent=String(srLabel||'Loading');
  l.appendChild(i);l.appendChild(t);w.appendChild(l);return w;
}
window.gvLoaderHtml=gvLoaderHtml;window.gvLoaderNode=gvLoaderNode;window.gvLoaderSection=gvLoaderSection;
window.gvSkeleton=gvSkeleton;window.gvBtnBusy=gvBtnBusy;window.gvBtnDone=gvBtnDone;
// Auto-write buffer: a save that runs >260ms raises the blocking buffer; fast
// writes show nothing (no flicker). Skipped while the Fabric section's own
// overlay is up, so the two never stack — and skipped whenever
// _gvSilentSaveCount>0, the same opt-out generalised for any module whose
// writes are frequent/ambient (a canvas autosaving on every drag, say) and
// that owns its own lightweight save-status UI instead. A module wraps
// just its own write calls with _gvSilentSaveStart()/_gvSilentSaveStop() —
// never globally for a whole page visit — so writes elsewhere still get
// the normal blocking "Saving…" feedback.
//
// "Saving…" means YOU saved something (Afnan, 27 Sept: it flashed up as the
// app opened, before anyone had saved anything). The app writes on its own
// when it starts — the sign-in log, the profile row, The Board's last-seen
// time — and a slow one of those raised the blocking overlay. So a write is
// ALSO silent when (a) it happens in the first seconds after the app opens
// (_gvQuietUntil, set by startApp via window._gvQuietFor), or (b) nobody has
// tapped or typed in the last 5s — a write nobody asked for is ambient.
let _gvWr=0,_gvWrTimer=null,_gvWrShown=false,_gvSilentSaveCount=0,_gvQuietUntil=0,_gvLastInput=0;
function _gvWriteAmbient(now){return now<_gvQuietUntil||now-_gvLastInput>5000;}
window._gvQuietFor=function(ms){_gvQuietUntil=Math.max(_gvQuietUntil,Date.now()+(ms||0));};
// keyup, not keydown: The Board counts the document's keydown listeners.
try{['pointerdown','keyup'].forEach(t=>document.addEventListener(t,()=>{_gvLastInput=Date.now();},{capture:true,passive:true}));}catch(_){}
function _gvWriteStart(){
  _gvWr++;
  if(_gvWr===1){clearTimeout(_gvWrTimer);_gvWrTimer=setTimeout(()=>{
    const silent=(typeof _fabBusy!=='undefined'&&_fabBusy)||_gvSilentSaveCount>0||_gvWriteAmbient(Date.now());
    if(_gvWr>0&&!silent){_gvWrShown=true;showLoader('Saving…');_gvWriteOfflineNote();}
  },260);}
}
// The loader is a bare logo, so without a connection it says nothing about why it stays. Said once per save, also when the connection goes while it runs.
function _gvWriteOfflineNote(){
  if(_gvWrShown&&typeof navigator!=='undefined'&&navigator.onLine===false)showToast('No internet. Your change is not saved yet. Keep the app open and check it when the connection is back.',true);
}
try{window.addEventListener('offline',_gvWriteOfflineNote);}catch(_){}
function _gvWriteStop(){
  _gvWr=Math.max(0,_gvWr-1);
  if(_gvWr<=0){_gvWr=0;clearTimeout(_gvWrTimer);if(_gvWrShown){_gvWrShown=false;hideLoader();}}
}
function _gvSilentSaveStart(){_gvSilentSaveCount++;}
function _gvSilentSaveStop(){_gvSilentSaveCount=Math.max(0,_gvSilentSaveCount-1);}
window._gvSilentSaveStart=_gvSilentSaveStart;window._gvSilentSaveStop=_gvSilentSaveStop;

async function logActivity(action,detail=''){
  if(!session)return;
  // `u` (the username) is written alongside the display name because a
  // display name is now something a person can change on their Profile —
  // Monitor tiers people by matching a.user against USER_DEFS, and a rename
  // would silently drop someone into "Everyone else". Rows written before
  // this have no `u` and Monitor still falls back to matching by name.
  try{await addDoc(collection(db,'activity'),{user:session.name,u:session.u,role:session.title,action,detail,ts:Date.now(),date:new Date().toLocaleDateString('en-GB'),...(window.aaActor?window.aaActor():{})});}catch(e){}   // actedBy while an owner is acting as this person (js/actas.js)
}

// `opts.floor` (optional, Oct 2026): never hand out a number at or below it.
// With no `opts` this is byte-for-byte what it always was, so every existing
// caller is unchanged. NOTE what it does NOT do: it commits the counter in
// its OWN transaction, so a caller that writes its document afterwards still
// burns a number whenever that write fails. A caller that creates a document
// with the number should use createWithNextId() below instead.
async function getNextId(field,opts){
  const ref=doc(db,'counters','main');
  const floor=Math.max(0,Math.floor(Number(opts&&opts.floor))||0);
  let next=1;
  await runTransaction(db,async tx=>{
    const snap=await tx.get(ref);
    const cur=snap.exists()?(snap.data()[field]||0):0;
    next=Math.max(cur,floor)+1;
    if(snap.exists())tx.update(ref,{[field]:next});
    else tx.set(ref,{pos:0,gatepasses:0,bundles:0,[field]:next});
  });
  return next;
}

// Mint the next number from counters/main AND create the document that
// carries it, in ONE transaction (B12/B13, Oct 2026).
//
// getNextId() commits the counter on its own; the caller then writes its
// document in a second, unrelated write. Two failures follow, and both were
// reachable on the PO path:
//   * the second write fails (a refused write, or no connection — a
//     transaction cannot use the offline cache) and the number is spent for
//     nothing, so the next PO jumps (PO-007, then PO-009);
//   * counters/main is missing or was reset, the counter restarts at 1 and
//     `setDoc(doc(db,'pos','PO-001'))` — which does not check — OVERWRITES
//     the first PO.
// Here the counter read, the existence check and both writes sit in one
// transaction, so a write that does not land never moves the counter and an
// existing document is never replaced.
//
//   field       the counters/main field ('pos')
//   collection  where the document goes ('pos')
//   idFor(n)    document id for number n ('PO-'+pad(n))
//   build(n,id,pre) the record to write — pure, it may run more than once if
//               Firestore retries the transaction. `pre` is what reads()
//               returned (undefined when there is no reads())
//   floor       optional: never mint at or below this (the highest number
//               the caller already knows exists), so a counter that was
//               reset can still never hand out a number that is taken
//   reads(tx)   optional (Oct 2026): extra documents the caller must read to
//               decide its other writes — runs AFTER the counter and the
//               target id were read and BEFORE the first write, so a
//               transaction's reads-before-writes rule holds. Its result
//               is handed to build() and writes() as `pre`
//   writes(tx,{n,id,record,pre})  optional: the caller's OTHER writes
//               (a gate pass updated with the return, the PO that carries the
//               transfer), buffered in the SAME transaction after the counter
//               and the document. With neither hook this is byte-for-byte
//               what it was
//
// Resolves {n,id,record}. Rejects, having written nothing, if the id already
// exists — the caller shows the message and the person reloads.
async function createWithNextId(opts){
  opts=opts||{};
  const field=opts.field,colName=opts.collection;
  if(!field||!colName||typeof opts.idFor!=='function'||typeof opts.build!=='function'){
    throw new Error('createWithNextId: field, collection, idFor and build are all required');
  }
  let made=null;
  await runTransaction(db,async tx=>{
    made=null;
    const m=await mintNextIdInTx(tx,opts);
    const pre=typeof opts.reads==='function'?await opts.reads(tx):undefined;
    const record=opts.build(m.n,m.id,pre);
    m.write(record);
    if(typeof opts.writes==='function')opts.writes(tx,{n:m.n,id:m.id,record,pre});
    made={n:m.n,id:m.id,record};
  });
  return made;
}

// The floor to mint above for a numbered document the page may not have
// loaded (Oct 2026; the same rule as _gpFloorNow / _poFloorNow, once, for the
// flows that have no list of their own to write):
//   collection  the Firestore collection ('returns')
//   loaded      the numbers/ids the page already holds (flat list; each is
//               passed to numberOf)
//   numberOf(v) the number inside an id such as 'RET-012', or null
//   also        extra fields of a server document that carry a number ('no')
//   what        how the error names the list ('return')
// With something loaded the highest of it is the floor. With NOTHING loaded
// (a failed or never-run loader — which would otherwise let a reset counter aim
// at a document that exists) the ids are read from the server once; a read that
// failed or was served from the offline cache cannot be trusted, so it refuses
// BEFORE any write and says to reload.
async function numberFloorNow(opts){
  opts=opts||{};
  const numberOf=opts.numberOf;
  const maxOf=vals=>{let m=0;vals.forEach(v=>{const n=numberOf(v);if(n&&n>m)m=n;});return m;};
  const loaded=Array.isArray(opts.loaded)?opts.loaded:[];
  if(loaded.length)return maxOf(loaded);
  let snap=null;
  try{snap=await getDocs(collection(db,opts.collection));}catch(e){snap=null;}
  if(!snap||(snap.metadata&&snap.metadata.fromCache===true)){
    throw new Error('The '+opts.what+' list did not load, so the next '+opts.what+' number cannot be checked. Reload the page first. Nothing was saved.');
  }
  const vals=[];
  (snap.docs||[]).forEach(d=>{
    vals.push(d.id);
    const x=(d.data&&d.data())||{};
    vals.push(x.id);
    (opts.also||[]).forEach(f=>vals.push(x[f]));
  });
  return maxOf(vals);
}

// The in-transaction half of createWithNextId (Oct 2026), so a caller that
// already runs ITS OWN transaction — the fabric engine's roll take
// (_fabInvUpsert, js/gatepass.js) — can mint the number in that same
// transaction instead of burning one first.
//
// Call it INSIDE runTransaction, before the transaction's first write: it
// reads counters/main and checks the target id is free (throwing, having
// written nothing, if it is taken). It returns {n,id,dref,write(record)};
// `write` buffers the counter move and the document in the caller's
// transaction — call it once, after every read the caller has to make. If the
// transaction never commits, the counter never moves.
// opts.count (default 1) takes that many numbers in a row with ONE counter write;
// `more` = [{n,id,dref}] of the others, whose documents the caller writes itself
// in the same transaction (a second mint would read the same number again).
async function mintNextIdInTx(tx,opts){
  opts=opts||{};
  const field=opts.field,colName=opts.collection;
  if(!field||!colName||typeof opts.idFor!=='function'){
    throw new Error('mintNextIdInTx: field, collection and idFor are required');
  }
  const floor=Math.max(0,Math.floor(Number(opts.floor))||0);
  const cref=doc(db,'counters','main');
  // Every read before every write — a transaction requires it.
  const csnap=await tx.get(cref);
  const has=!!csnap&&typeof csnap.exists==='function'&&csnap.exists();
  const cur=has?(Number((csnap.data()||{})[field])||0):0;
  const count=Math.max(1,Math.floor(Number(opts.count))||1),made=[];
  for(let n=Math.max(cur,floor)+1;made.length<count;n++){
    const id=opts.idFor(n),dref=doc(db,colName,id);
    const dsnap=await tx.get(dref);
    if(dsnap&&typeof dsnap.exists==='function'&&dsnap.exists()){
      throw new Error(id+' already exists, so nothing was created and nothing was overwritten. Reload the page and try again.');
    }
    made.push({n,id,dref});
  }
  const{n,id,dref}=made[0],last=made[count-1].n;
  return{n,id,dref,more:made.slice(1),write(record){
    if(has)tx.update(cref,{[field]:last});
    else tx.set(cref,{pos:0,gatepasses:0,bundles:0,[field]:last});
    tx.set(dref,record);
  }};
}

async function reserveBundleIds(n){
  const ref=doc(db,'counters','main');
  let start=1;
  await runTransaction(db,async tx=>{
    const snap=await tx.get(ref);
    const cur=snap.exists()?(snap.data().bundles||0):0;
    start=cur+1;
    if(snap.exists())tx.update(ref,{bundles:cur+n});
    else tx.set(ref,{pos:0,gatepasses:0,bundles:n});
  });
  return start;
}

async function uploadToCloudinary(file){
  const fd=new FormData();
  fd.append('file',file);
  fd.append('upload_preset','groovy-ops');
  const r=await fetch('https://api.cloudinary.com/v1_1/deww4lpym/image/upload',{method:'POST',body:fd});
  const d=await r.json();
  if(!d.secure_url)throw new Error(d.error?.message||'Cloudinary upload failed');
  return d.secure_url;
}

// ── The Sales Team ▸ (Sept 2026) ──
// A collapsible parent of SUB-AREAS, each with its own list of pages —
// an array, not a hardcoded menu, because more sub-areas are coming. Each
// sub-area supplies its own pages (Marketing: mktNavItems() in
// js/marketing.js), so a new page is added there, not here.
function _salesTeamGroups(){
  const groups=[];
  if(typeof mktNavItems==='function'){const it=mktNavItems();if(it.length)groups.push({label:'Marketing',items:it});}
  return groups;
}
function _salesTeamNavHTML(groups){
  if(!groups.length)return'';
  const open=String(currentPage||'').startsWith('mkt-')||(session&&session.role==='creator_content_ops_lead');
  const count=groups.reduce((n,g)=>n+g.items.length,0);
  const h=count*40+groups.length*30+8;
  return`
    <div class="nav-divider"></div>
    <div class="nav-item" id="nav-sales-toggle" onclick="window.toggleSalesNav()" style="display:flex;justify-content:space-between;align-items:center">
      <span>The Sales Team</span><span id="sales-nav-arrow" style="font-size:11px;transition:transform .2s">${open?'▾':'▸'}</span>
    </div>
    <div id="sales-subnav" data-h="${h}" style="overflow:hidden;transition:max-height .2s;max-height:${open?h+'px':'0'}">
      ${groups.map(g=>`<div class="nav-group-label" style="padding:8px 12px 4px 22px;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)">${g.label}</div>
        ${g.items.map(i=>`<div class="nav-item" id="nav-${i.id}" onclick="window.showPage('${i.id}')" style="padding-left:30px;font-size:13px">${i.label}</div>`).join('')}`).join('')}
    </div>`;
}

// ── Master Accounts ▸ (Sept 2026) ──
// Afnan and Ammar only (maNavItems() in js/master-accounts.js, which loads
// AFTER this file — hence typeof, failing CLOSED). Labelled "Master
// Accounts" because the Store section already carries an "Accounts" item.
function _maNavSectionHTML(){
  const items=typeof maNavItems==='function'?maNavItems():[];
  if(!items.length)return'';
  const open=String(currentPage||'').startsWith('ma-');
  const h=items.length*40+8;
  return`
    <div class="nav-divider"></div>
    <div class="nav-item" id="nav-ma-toggle" onclick="window.toggleMaNav()" style="display:flex;justify-content:space-between;align-items:center">
      <span>Master Accounts</span><span id="ma-nav-arrow" style="font-size:11px;transition:transform .2s">${open?'▾':'▸'}</span>
    </div>
    <div id="ma-subnav" data-h="${h}" style="overflow:hidden;transition:max-height .2s;max-height:${open?h+'px':'0'}">
      ${items.map(i=>`<div class="nav-item" id="nav-${i.id}" onclick="window.showPage('${i.id}')" style="padding-left:22px;font-size:13px">${i.label.replace(/&/g,'&amp;')}</div>`).join('')}
    </div>`;
}

// ── Accounts (30 Dec 2026): Vendors for Afnan, Ammar and Mustafa (vnaCanSee, js/vendor-accounts.js), Fabric suppliers for Afnan and Ammar (fspCanSee, js/fabric-suppliers.js). Both load after this file: typeof, fails closed ──
const _vnaNavItems=()=>[['vendor-accounts','Vendors',typeof vnaCanSee==='function'&&vnaCanSee()],['fabric-suppliers','Fabric suppliers',typeof fspCanSee==='function'&&fspCanSee()]].filter(x=>x[2]);
function _vnaNavSectionHTML(){
  const items=_vnaNavItems(),h=items.length*48;
  if(!h)return'';
  const open=items.some(x=>x[0]===currentPage);
  return`
    <div class="nav-divider"></div>
    <div class="nav-item" id="nav-vna-toggle" onclick="window.toggleVendorNav()" style="display:flex;justify-content:space-between;align-items:center">
      <span>Accounts</span><span id="vna-nav-arrow" style="font-size:11px;transition:transform .2s">${open?'▾':'▸'}</span>
    </div>
    <div id="vna-subnav" data-h="${h}" style="overflow:hidden;transition:max-height .2s;max-height:${open?h:0}px">
      ${items.map(([id,name])=>`<div class="nav-item" id="nav-${id}" onclick="window.showPage('${id}')" style="padding-left:22px;font-size:13px">${name}</div>`).join('')}
    </div>`;
}

// ── Auth ──
/* ── Creative Hub staged rollout (Sept 2026) ───────────────────────────
   ONE list, six call sites. Notes + Mood Boards are gated by USERNAME — not
   by a role and not by isOwner() — the same shape as the isMustafa()-style
   per-person grants elsewhere in this app, so that adding somebody is a
   deliberate act rather than a side effect of their role.

   It used to be six copies of `session.u==='afnan'`, which made widening the
   audience a six-file edit with a partial rollout as the failure mode: one
   route open and another shut, with nothing on screen to say which. The
   routes are the four nav pushes below, the "Me" page button in js/hrm.js,
   and the deep-link guard in js/boards.js — all of which call this.

   js/shared.js loads FIRST and these are classic scripts sharing one
   lexical scope, so hrm.js and boards.js reach it by bare name. Callers in
   those files still guard with `typeof`, which fails CLOSED (the hub stays
   hidden) if this file ever fails to parse.

   To roll out to everyone: return true. This is a NAV-ONLY gate —
   firestore.rules already lets any signed-in user create and read pages. */
const _CREATIVE_HUB_USERS=['afnan','ammar','sami','mustafa','abbas','daniyal','claude'];
/* Gate Pass in the navigation (12 Dec 2026): EVERY account reaches it on desktop AND on the phone, except the QA harness (not a person; the rules
   refuse it every write, and its showPage scope is the Board and Mood Boards). ONE predicate, read by every sidebar and every phone surface
   below, so desktop and phone cannot drift apart again. NAVIGATION ONLY: no permission is widened (firestore.rules decides who may create or
   manage a pass; the page's own gates, _gpCanForceDelete and friends, are unchanged). tests/gatepass-nav.test.js drives every USER_DEFS account. */
const _GATEPASS_NAV_EXCLUDED_ROLES=['denim_partner'];   // 17 Dec 2026: the QA harness sees every page now; the Project Denim external logins (outside Groovy, Dec 2026) see no Gate Pass
function _canSeeGatePass(){
  return !!(typeof session!=='undefined'&&session&&_GATEPASS_NAV_EXCLUDED_ROLES.indexOf(session.role)<0);
}
function _gpNavItemHTML(on,pad){
  return'<div class="nav-item'+(on?' on':'')+'" id="nav-gatepass" onclick="window.showPage(\'gatepass\')">Gate Pass</div>';
}
function _canSeeCreativeHub(){
  return !!(typeof session!=='undefined'&&session&&_CREATIVE_HUB_USERS.indexOf(session.u)>-1);
}
/* Every page id the hub is made of. A role whose showPage scope rewrites
   ids (the Marketing lead's) has to let ALL of these through, not just
   'creative-hub' -- otherwise the hub opens and then throws the person out
   the moment they open a note or a board. */
const _CREATIVE_HUB_PAGES=['creative-hub','notes','note-detail','boards','boards-all','board-canvas'];
/* The Board's sidebar entry (Sept 2026). Five routes render it: the main
   sidebar, the Marketing lead's sidebar, the designer's sidebar, the
   owner/manager More sheet and the designer's phone nav. One builder, so
   they cannot drift apart -- the mistake the Creative Hub gate cost six
   edits to undo.

   isBoardUser() lives in js/auth.js, which loads AFTER this file, so every
   caller guards with typeof and FAILS CLOSED: an auth.js that did not parse
   hides the tab rather than opening a side door. */
function _canSeeTheBoard(){
  return !!(typeof isBoardUser==='function' && isBoardUser());
}
function _tbNavLabel(){ return (typeof TB_NAME!=='undefined'&&TB_NAME)||'The Board'; }
function _tbNavHome(){  return (typeof TB_HOME!=='undefined'&&TB_HOME)||'tb-dash'; }
/* The unread badge (spec s2) is filled in phase 4; the span ships now so
   the count has somewhere to land and CSS hides it while it is empty. */
function _tbNavItemHTML(on){
  return'<div class="nav-item'+(on?' on':'')+'" id="nav-'+_tbNavHome()+'" onclick="window.showPage(\''+_tbNavHome()+'\')">'
    +_tbNavLabel()+'<span class="tb-navbadge" id="tb-nav-badge"></span></div>';
}
// HRM entry (19 Dec 2026): every signed-in user EXCEPT the external partner logins (Project Denim, role denim_partner: people outside Groovy have
// no employee record; Ammar, 19 Dec 2026). ONE predicate for the sidebar item, the phone-bar buttons, the More-sheet entries and openHRMPortal.
const _HRM_EXCLUDED_ROLES=['denim_partner'];
// Visible label for the HRM entry: "Human Resources" plus a small animated orange icon (css/main.css .hrl-*). Markup only; every render path inserts it as HTML.
const _HRL_LABEL='<span class="hrl-label">Human Resources<svg class="hrl-ico" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><g class="pc"><circle cx="12" cy="4.6" r="2.1"/><path d="M8.6 11.2a3.4 3.4 0 0 1 6.8 0z"/></g><g class="pl"><circle cx="5.2" cy="7.4" r="1.6"/><path d="M2.3 12.6a2.9 2.9 0 0 1 5.8 0z"/></g><g class="pr"><circle cx="18.8" cy="7.4" r="1.6"/><path d="M15.9 12.6a2.9 2.9 0 0 1 5.8 0z"/></g><g class="hand"><rect x="1" y="15.2" width="3.6" height="7.6" rx="1"/><path d="M5.8 16.2h4.2l2.6-.9c1.6-.5 3.4-.2 3.4 1.2 0 .7-.5 1.2-1.2 1.4l-2.9.6h4.9l3.6-2.6c1.1-.8 2.4.5 1.5 1.5l-4.4 4.9c-.6.7-1.5 1-2.4 1H5.8z"/></g></g></svg></span>';
function _canSeeHRM(){
  return !!(typeof session!=='undefined'&&session&&_HRM_EXCLUDED_ROLES.indexOf(session.role)<0);
}
// Desktop sidebar item, appended to each role-scoped sidebar and the main one.
function _hrmNavHTML(){
  return _canSeeHRM()?`
    <div class="nav-divider"></div>
    <div class="nav-item" id="nav-hrm-link" onclick="window.openHRMPortal()">${_HRL_LABEL}</div>`:'';
}
function _hrmNavAppend(){
  const sb=document.getElementById('sidebar');
  if(sb&&String(sb.innerHTML).indexOf('id="nav-hrm-link"')<0)sb.innerHTML+=_hrmNavHTML();
}
// Phone bar for role-scoped roles that have no More sheet: one more button, grid widened to fit.
function _hrmMobAppend(mob){
  if(!mob||!_canSeeHRM()||String(mob.innerHTML).indexOf('id="mobnav-hrm"')>=0)return;
  mob.innerHTML+=_mobNavBtn('hrm','people',_HRL_LABEL,'window.openHRMPortal()');
  const n=(String(mob.innerHTML).match(/class="mob-nav-btn"/g)||[]).length;
  mob.className=n<5?'cols-'+n:'';   // cols-2/3/4 exist in main.css; five is the default grid
  mob.style.gridTemplateColumns=n>5?'repeat('+n+',1fr)':'';
}
const _HRM_MORE_ITEM={iconName:'people',label:_HRL_LABEL,onClick:'window.closeMobSheet();window.openHRMPortal()'};
function buildNav(){
  _qaNormalizeSession();
  // Creator & Content Operations Lead — The Sales Team ▸ Marketing plus a
  // view-only Inventory Intel. Scoped in showPage below as well; the page
  // list itself comes from the same groups the owners see.
  if(session.role==='creator_content_ops_lead'){
    const sb=document.getElementById('sidebar');
    // The Board sits FIRST for him too -- it is the same tab everyone else
    // sees, not a Marketing sub-page.
    const tbTop=_canSeeTheBoard()?_tbNavItemHTML(String(currentPage||'').startsWith('tb-'))+'<div class="nav-divider"></div>':'';
    if(sb)sb.innerHTML=tbTop+_salesTeamNavHTML(_salesTeamGroups()).replace(/^\s*<div class="nav-divider"><\/div>/,'')
      +`<div class="nav-divider"></div><div class="nav-item" id="nav-shopify-intel" onclick="window.showPage('shopify-intel')">Inventory Intel</div>`
      +(_canSeeGatePass()?_gpNavItemHTML():'')
      +(_canSeeCreativeHub()?`<div class="nav-item" id="nav-creative-hub" onclick="window.showPage('creative-hub')">Milanote</div>`:'');
    _hrmNavAppend();
    _renderMobNav({isOwner:false,isWorker:false,isViewer:false,isStore:false,om:false,canPO:false});
    return;
  }
  // CSR Team Lead (Sami) — six read-mostly pages; scoped in showPage too.
  if(session.role==='csr_lead'){
    const sb=document.getElementById('sidebar');
    const item=(id,label)=>`<div class="nav-item${id==='dashboard'?' on':''}" id="nav-${id}" onclick="window.showPage('${id}')">${label}</div>`;
    if(sb)sb.innerHTML=item('dashboard','Dashboard')+item('qc-disposition','QC Disposition')+item('bstock','B-Stock')
      +item('fabric-inventory','Fabric Inventory')+item('shopify-intel','Inventory Intel')
      +(typeof olkCanSee==='function'&&olkCanSee()?item('order-lookup','Order Lookup'):'')
      +(_canSeeGatePass()?item('gatepass','Gate Pass'):'')
      +(_canSeeCreativeHub()?item('creative-hub','Milanote'):'');
    _hrmNavAppend();
    _renderMobNav({isOwner:false,isWorker:false,isViewer:false,isStore:false,om:false,canPO:false});
    return;
  }
  // Project Denim external login (Babar / accounts / restock): ONE sidebar item and a one-button phone bar; the tabs inside the page are PDV2RL_TABS (js/pdv2-roles.js).
  if(session.role==='denim_partner'){
    const sb=document.getElementById('sidebar');
    if(sb)sb.innerHTML='<div class="nav-item on" id="nav-project-denim" onclick="window.showPage(\'project-denim\')">Project Denim</div>';
    _renderMobNav({isOwner:false,isWorker:false,isViewer:false,isStore:false,om:false,canPO:false});
    return;
  }
  // Designer (Saim) — a single-purpose nav: the board and nothing else.
  // Scoped in showPage too. If he is ever given Creative Hub, add `saim` to
  // _CREATIVE_HUB_USERS and a second item here.
  if(session.role==='designer'){
    const sb=document.getElementById('sidebar');
    if(sb)sb.innerHTML=(_canSeeTheBoard()?_tbNavItemHTML(true)
      :'<div class="nav-item on">no pages</div>')+(_canSeeGatePass()?_gpNavItemHTML():'');
    _hrmNavAppend();
    _renderMobNav({isOwner:false,isWorker:false,isViewer:false,isStore:false,om:false,canPO:false});
    return;
  }
  // Fulfilment account (Umair) — a single-purpose nav: Daily Performance only.
  if(session.role==='fulfillment'){
    const sb=document.getElementById('sidebar');
    // Accounts (customer purchases, js/warehouse-sales.js) is a SECTION of
    // the one page this role is scoped to, so the showPage scope below
    // stays exactly as it is. typeof-guarded, fails closed.
    const acc=typeof whsCanView==='function'&&whsCanView();
    // Phase D: Purchases (employee purchases, js/purchases.js — another SECTION of the same page, typeof-guarded) and Inventory Intel (units
    // only: js/shopify.js hides every money figure for this role; the showPage scope below lets this one page id through).
    const pur=typeof pbuyCanSee==='function'&&pbuyCanSee();
    // Returns (courier returns received at the warehouse, js/warehouse-returns.js): another SECTION of the same page, typeof-guarded, fails closed.
    const ret=typeof wrtCanSee==='function'&&wrtCanSee();
    if(sb)sb.innerHTML=`<div class="nav-item on" id="nav-fulfillment" onclick="window.showFulfillTab('analytics')">Courier Performance</div>`
      +(acc?`<div class="nav-item" id="nav-fulfillment-accounts" onclick="window.showFulfillTab('accounts')">Accounts</div>`:'')
      +(pur?`<div class="nav-item" id="nav-fulfillment-purchases" onclick="window.showFulfillTab('purchases')">Purchases</div>`:'')
      +(ret?`<div class="nav-item" id="nav-fulfillment-returns" onclick="window.showFulfillTab('returns')">Returns</div>`:'')
      +(typeof whrCanSave==='function'&&whrCanSave()?`<div class="nav-item" id="nav-fulfillment-receive" onclick="window.showFulfillTab('receive')">Receive stock</div>`:'')
      +`<div class="nav-item" id="nav-shopify-intel" onclick="window.showPage('shopify-intel')">Inventory</div>`
      +(typeof olkCanSee==='function'&&olkCanSee()?`<div class="nav-item" id="nav-order-lookup" onclick="window.showPage('order-lookup')">Order Lookup</div>`:'')
      +(_canSeeGatePass()?_gpNavItemHTML():'');
    _hrmNavAppend();
    _renderMobNav({isOwner:false,isWorker:false,isViewer:false,isStore:false,om:false,canPO:false});
    return;
  }
  // Packing/dispatch account (Faizan) — Packing + B-stock cartons.
  if(session.role==='packing'){
    const sb=document.getElementById('sidebar');
    // Phase 4: with the QC Department, Packing / B-Stock are its tabs and no longer separate entries (the pages stay as aliases).
    const qcdHas=typeof qcdCanSee==='function'&&qcdCanSee()===true;
    if(sb)sb.innerHTML=(qcdHas?`<div class="nav-item on" id="nav-qc-dept" onclick="window.showPage('qc-dept')">QC Department</div>`
      :`<div class="nav-item on" id="nav-packing" onclick="window.showPage('packing')">Packing</div>
      <div class="nav-item" id="nav-bstock" onclick="window.showPage('bstock')">B-Stock</div>`)
      +(_canSeeGatePass()?_gpNavItemHTML():'');
    _hrmNavAppend();
    _renderMobNav({isOwner:false,isWorker:false,isViewer:false,isStore:false,om:false,canPO:false});
    return;
  }
  const isOwner=session.role==='owner',canPO=session.canPO,isWorker=session.role==='worker',isViewer=session.role==='viewer',isStore=session.role==='store';
  const om=isOwner||session.role==='manager';
  const mainItems=[];
  // Production Ops floor user (Kashif / uzaib): PO Registry, Pattern updates and Fabric Inventory live INSIDE Production Ops as
  // rail tabs (js/ph-mod-classic.js), so their sidebar entries are skipped. phCanSee/phCanManage load AFTER this file: typeof
  // guarded, and any failure fails OPEN to the old sidebar. The pages stay reachable by deep link and bell (no showPage scope).
  let phFloor=false;
  try{phFloor=typeof phCanSee==='function'&&typeof phCanManage==='function'&&phCanSee()===true&&phCanManage()!==true;}catch(e){phFloor=false;}
  // The Board is the FIRST item in the sidebar (spec s2) -- above Dashboard,
  // deliberately. It is rendered from _tbNavItemHTML rather than as a plain
  // mainItems entry because it carries the unread badge.
  if(_canSeeTheBoard())mainItems.push({id:_tbNavHome(),label:_tbNavLabel(),html:_tbNavItemHTML(currentPage===_tbNavHome())});
  if(!isWorker&&!isStore)mainItems.push({id:'dashboard',label:'Dashboard'});
  if(canPO)mainItems.push({id:'po-create',label:'New PO'});
  if(!isWorker&&!isStore&&!phFloor)mainItems.push({id:'po-registry',label:'PO Registry'});
  if((isWorker||isViewer)&&!(typeof poeCanEnter==='function'&&poeCanEnter(session.u)))mainItems.push({id:'my-work',label:'My Work'});   // Kashif's work is Production Ops, one line below
  // Garment QC disposition — owners/managers without the QC Department (Arfat); the department's people reach it through its tabs.
  // Phase 4: people WITH the QC Department (afnan, ammar, mustafa, faizan, haris, shahmeer: all equal) reach Disposition / B-Stock through its tabs; Arfat (manager, no department) keeps both.
  const _qcdHas=typeof qcdCanSee==='function'&&qcdCanSee()===true;
  if(!_qcdHas&&om)mainItems.push({id:'qc-disposition',label:'QC Disposition'});
  // QC Department (16 Dec 2026, phase 2; M2: faizan and haris have equal rights): afnan, ammar, mustafa, faizan, haris, shahmeer by USERNAME (qcdCanSee, js/qc-dept.js: typeof, fails closed). Arfat shares Mustafa's role and gets none.
  if(typeof qcdCanSee==='function'&&qcdCanSee()===true)mainItems.push({id:'qc-dept',label:'QC Department'});
  // B-stock carton inventory — owners/managers view/manage.
  if(om&&!_qcdHas)mainItems.push({id:'bstock',label:'B-Stock'});
  if(_canSeeGatePass())mainItems.push({id:'gatepass',label:'Gate Pass'});   // every account but the QA harness (store role included, 12 Dec 2026)
  // No icon — deliberate, per Afnan's ask. Audience: _CREATIVE_HUB_USERS.
  if(_canSeeCreativeHub())mainItems.push({id:'creative-hub',label:'Milanote'});
  if(typeof plibCanSee==='function'&&plibCanSee())mainItems.push({id:'library',label:'Product Library'});   // js/product-library.js loads after this file: typeof, fails closed
  // Production Ops (Oct 2026): afnan, ammar, mustafa, uzaib by username (phCanSee, js/ph-data.js, which loads AFTER this
  // file -- hence typeof, which fails CLOSED). Uzaib is a viewer with no More sheet, so the sidebar and his Me page are his routes.
  if(typeof phCanSee==='function'&&phCanSee())mainItems.push({id:'prod-ops',label:'Production Ops'});
  // Project Denim (Dec 2026): afnan, ammar, mustafa by username (pdCanSee, js/project-denim.js, loaded LAST -- typeof fails CLOSED).
  if(typeof pdCanSee==='function'&&pdCanSee())mainItems.push({id:'project-denim',label:'Project Denim'});
  if(!phFloor&&(om||session.canFabric))mainItems.push({id:'fabric-inventory',label:'Fabric Inventory'});
  if(om)mainItems.push({id:'fulfillment',label:'Courier Performance'});
  if(typeof olkCanSee==='function'&&olkCanSee())mainItems.push({id:'order-lookup',label:'Order Lookup'});   // Support order lookup (js/order-lookup.js, loads after this file: typeof, fails closed; flag OLK_PILOT_USERS)
  if(om)mainItems.push({id:'bug-tracker',label:'🐛 Bug Tracker'});   // QA reads bug_reports (isQaRead); its Report Bug button is refused
  // Inventory Intel: owners + Mustafa (Sept 2026 grant, by username — he's
  // Ecom Manager; mirrors the other isMustafa()-style per-person grants, not
  // role-wide, so Arfat doesn't get it too).
  if(isOwner||session.u==='mustafa')mainItems.push({id:'shopify-intel',label:'Inventory Intel'});
  if(isOwner)mainItems.push({id:'activity',label:'Activity Log'});
  if(isOwner)mainItems.push({id:'monitor',label:'Monitor'});
  if(isOwner)mainItems.push({id:'users',label:'Users'});

  // HRM: ONE sidebar/phone entry that leaves for the HRM portal (/hrm/), shown to EVERY signed-in user (19 Dec 2026, Ammar; was owners + managers only, 18 Dec, Afnan).
  // Non-owner/manager roles open the portal as a worker and see only their own records (netlify/lib/hrm-gate.mjs).
  // The old in-app pages (attendance, hrm-*) are untouched and still open by hash route / showPage; they just have no nav entry.
  // Printing module nav items (worker-aware; used for mobile bottom nav)
  const printItems=[];
  if(om||session.u==='ammar'||isQCWorker()||isPrintWorker())printItems.push({id:'recipe-directory',label:'Recipe Directory'});
  if(om||['asghar','zohaib','waqas','haris','shahmeer'].includes(session.u))printItems.push({id:'printing-jobs',label:'Embellishment Jobs'});
  if(om)printItems.push({id:'observer-tower',label:'Observer Tower'});
  if(canManageRecipes()||isQCWorker()||qaCanLook())printItems.push({id:'color-library',label:'Color Library'});

  // Store: owners, managers and the store role. Workers and viewers never
  // (25 Sept 2026 — Uzaib, a viewer, was getting the whole section on
  // desktop because this used to test !isWorker alone).
  const storeSubItems=[];
  if(!isWorker&&!isViewer){
    storeSubItems.push({id:'store-dashboard',label:'Dashboard'});
    if(typeof _canViewCash==='function'&&_canViewCash())storeSubItems.push({id:'acct-ledger',label:'Accounts'});
    storeSubItems.push({id:'store-inventory',label:'Inventory'});
    storeSubItems.push({id:'store-receive',label:'Receive Stock'});
    storeSubItems.push({id:'store-issue',label:'Issue Stock'});
    storeSubItems.push({id:'store-log',label:'Stock Log'});
    storeSubItems.push({id:'store-analytics',label:'Analytics'});
    storeSubItems.push({id:'store-templates',label:'Trim Templates'});
    storeSubItems.push({id:'po-issue-list',label:'PO Issue Requests'});
    if(typeof _canApproveEdits==='function'&&_canApproveEdits())storeSubItems.push({id:'po-edit-inbox',label:'Edit Inbox'});
  }

  // Desktop sidebar uses the same worker-aware list as the mobile "More" sheet
  // so workers (asghar, zohaib, waqas, haris) see the printing pages they're
  // entitled to instead of a navless sidebar.
  const printSubItems=isStore?[]:printItems;

  // An item may supply its own `html` (The Board does, for its unread
  // badge); everything else renders the plain row it always did.
  const mainNav=mainItems.map(i=>i.html||`<div class="nav-item" id="nav-${i.id}" onclick="window.showPage('${i.id}')">${i.label}</div>`).join('');
  const storeOpen=currentPage.startsWith('store-')||isStore;
  // Workers have very few printing items, so default the section open for them
  // (one extra tap to discover their only printing-jobs link feels punitive).
  const printOpen=isWorker||['recipe-directory','printing-jobs','observer-tower','recipe-create','recipe-detail','printing-job-detail','qc-report-page','billing-detail','color-library'].includes(currentPage)||currentPage.startsWith('recipe-')||currentPage.startsWith('printing-')||currentPage==='observer-tower';
  const storeNav=storeSubItems.length?`
    <div class="nav-divider"></div>
    <div class="nav-item" id="nav-store-toggle" onclick="window.toggleStoreNav()" style="display:flex;justify-content:space-between;align-items:center">
      <span>Store</span><span id="store-nav-arrow" style="font-size:11px;transition:transform .2s">${storeOpen?'▾':'▸'}</span>
    </div>
    <div id="store-subnav" style="overflow:hidden;transition:max-height .2s;max-height:${storeOpen?(storeSubItems.length*48+8)+'px':'0'}">
      ${storeSubItems.map(i=>`<div class="nav-item" id="nav-${i.id}" onclick="window.showPage('${i.id}')" style="padding-left:22px;font-size:13px">${i.label}</div>`).join('')}
    </div>`:'';
  const printNav=printSubItems.length?`
    <div class="nav-divider"></div>
    <div class="nav-item" id="nav-print-toggle" onclick="window.togglePrintNav()" style="display:flex;justify-content:space-between;align-items:center">
      <span>Embellishments Department</span><span id="print-nav-arrow" style="font-size:11px;transition:transform .2s">${printOpen?'▾':'▸'}</span>
    </div>
    <div id="print-subnav" style="overflow:hidden;transition:max-height .2s;max-height:${printOpen?(printSubItems.length*40+8)+'px':'0'}">
      ${printSubItems.map(i=>`<div class="nav-item" id="nav-${i.id}" onclick="window.showPage('${i.id}')" style="padding-left:22px;font-size:13px">${i.label}</div>`).join('')}
    </div>`:'';

  const hrmNav=_hrmNavHTML();

  const salesNav=_salesTeamNavHTML(_salesTeamGroups());

  document.getElementById('sidebar').innerHTML=mainNav+_maNavSectionHTML()+_vnaNavSectionHTML()+salesNav+printNav+storeNav+hrmNav;
  // ── Mobile bottom nav: 5-button "More" pattern (3 buttons for workers) ──
  _renderMobNav({isOwner,isWorker,isViewer,isStore,om,canPO,printItems,storeSubItems,mainItems});
}

// Inline SVG icon set — monochrome line icons that inherit colour from
// the surrounding element. 24×24 viewBox, currentColor stroke.
function _icon(name,size){
  size=size||20;
  const svgs={
    home:    '<path d="M3 11l9-8 9 8v10a2 2 0 01-2 2h-4v-7h-6v7H5a2 2 0 01-2-2V11z"/>',
    po:      '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 11h8M8 15h5"/>',
    door:    '<path d="M5 3h10v18H5zM15 12h5"/><circle cx="12" cy="12" r="0.6"/>',
    people:  '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><circle cx="17" cy="9" r="2.5"/><path d="M22 19c0-2.5-2-4.5-4.5-4.5"/>',
    more:    '<circle cx="6" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18" cy="12" r="1.5"/>',
    plus:    '<path d="M12 5v14M5 12h14"/>',
    box:     '<path d="M3 7l9-4 9 4v10l-9 4-9-4V7zM3 7l9 4 9-4M12 11v10"/>',
    tray:    '<path d="M3 13h6l1 2h4l1-2h6v6H3zM3 13l3-8h12l3 8"/>',
    clock:   '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    money:   '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9v6M18 9v6"/>',
    list:    '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    gear:    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3h0a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5h0a1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8v0a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
    user:    '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/>',
    palette: '<path d="M12 3a9 9 0 100 18 3 3 0 003-3 1.5 1.5 0 011.5-1.5H18a3 3 0 003-3A9 9 0 0012 3z"/><circle cx="7.5" cy="10.5" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16.5" cy="10.5" r="1"/>',
    print:   '<rect x="6" y="3" width="12" height="6"/><path d="M6 17H4a2 2 0 01-2-2v-3a2 2 0 012-2h16a2 2 0 012 2v3a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="7"/>',
    shop:    '<path d="M3 9h18l-2 11H5L3 9z"/><path d="M8 9V6a4 4 0 018 0v3"/>',
    activity:'<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    eye:     '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'
  };
  const inner=svgs[name]||'';
  return`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

function _mobNavBtn(id,iconName,label,onclick){
  return`<button class="mob-nav-btn" id="mobnav-${id}" data-mob-id="${id}" onclick="${onclick}"><span class="icon">${_icon(iconName,22)}</span><span>${label}</span></button>`;
}

function _renderMobNav(ctx){
  const{isOwner,isWorker,isViewer,isStore,om,canPO}=ctx;
  const mob=document.getElementById('mob-nav');
  if(!mob)return;
  let html='',cols=5;

  if(session&&session.role==='fulfillment'){
    // Fulfilment (Umair): Analytics · Record · Log · Accounts — and, with employee purchases (Phase D), the five-button bar
    // Analytics · Record · Accounts · Purchases · More (Log, Inventory); #mob-nav's own 5-column default.
    const acc=typeof whsCanView==='function'&&whsCanView();
    const pur=typeof pbuyCanSee==='function'&&pbuyCanSee();
    if(pur){
      mob.className='';
      mob.style.gridTemplateColumns='';
      mob.innerHTML=_mobNavBtn('fulfillment','activity','Analytics',"window.showFulfillTab('analytics')")
                   +_mobNavBtn('fulfillment-entry','plus','Record',"window.showFulfillTab('entry')")
                   +(acc?_mobNavBtn('fulfillment-accounts','money','Accounts',"window.showFulfillTab('accounts')"):'')
                   +_mobNavBtn('fulfillment-purchases','box','Purchases',"window.showFulfillTab('purchases')")
                   +_mobNavBtn('more','more','More','window.openFulfillMoreSheet()');   // Gate Pass is inside More (the bar is full)
      _updateMobNavActive(currentPage);
      return;
    }
    const gpb=_canSeeGatePass();
    mob.className=(acc&&gpb)?'':(acc||gpb)?'cols-4':'cols-3';
    mob.style.gridTemplateColumns='';
    mob.innerHTML=_mobNavBtn('fulfillment','activity','Analytics',"window.showFulfillTab('analytics')")
                 +_mobNavBtn('fulfillment-entry','plus','Record',"window.showFulfillTab('entry')")
                 +_mobNavBtn('fulfillment-log','list','Log',"window.showFulfillTab('log')")
                 +(acc?_mobNavBtn('fulfillment-accounts','money','Accounts',"window.showFulfillTab('accounts')"):'')
                 +(gpb?_mobNavBtn('gatepass','door','Gate Pass',"window.showPage('gatepass')"):'');
    _hrmMobAppend(mob);
    _updateMobNavActive(currentPage);
    return;
  }
  if(session&&session.role==='creator_content_ops_lead'){
    // Five buttons — #mob-nav's own 5-column default.
    mob.className='';
    mob.style.gridTemplateColumns='';
    // #mob-nav is a fixed 5-column grid, so adding the board means Intel
    // moves behind a More sheet rather than becoming a squeezed sixth
    // button. Nothing he could reach before is unreachable now.
    mob.innerHTML=_mobNavBtn('mkt-creators','people','Creators',"window.showPage('mkt-creators')")
                 +_mobNavBtn('mkt-dispatches','box','Dispatches',"window.showPage('mkt-dispatches')")
                 +_mobNavBtn('mkt-paid-pr','money','Paid PR',"window.showPage('mkt-paid-pr')")
                 +_mobNavBtn('mkt-reports','activity','Reports',"window.showPage('mkt-reports')")
                 +_mobNavBtn('more','more','More','window.openMktMoreSheet()');
    _updateMobNavActive(currentPage);
    return;
  }
  if(session&&session.role==='csr_lead'){
    // CSR Team Lead: Home · QC · B-Stock · Fabric · More (Intel, Creative Hub).
    mob.className='';
    mob.style.gridTemplateColumns='';
    mob.innerHTML=_mobNavBtn('dashboard','home','Home',"window.showPage('dashboard')")
                 +_mobNavBtn('qc-disposition','list','QC',"window.showPage('qc-disposition')")
                 +_mobNavBtn('bstock','tray','B-Stock',"window.showPage('bstock')")
                 +_mobNavBtn('fabric-inventory','box','Fabric',"window.showPage('fabric-inventory')")
                 +_mobNavBtn('more','more','More','window.openCsrMoreSheet()');
    _updateMobNavActive(currentPage);
    return;
  }
  if(session&&session.role==='denim_partner'){
    mob.className='cols-3';
    mob.style.gridTemplateColumns='';
    mob.innerHTML=_mobNavBtn('project-denim','list','Project Denim',"window.showPage('project-denim')");
    _updateMobNavActive(currentPage);
    return;
  }
  if(session&&(session.role==='designer'||session.role==='qa')){
    // Spec s7: on a phone the Board's four screens ARE the bottom tab bar.
    // The QA harness gets the same bar as Saim (its Mood Boards entry is
    // the sidebar's; the phone run exercises the Board).
    // For everyone else those four live in the in-page .tb-rail, which docks
    // as a horizontal scroller at phone width -- the app's own #mob-nav
    // already carries their other modules and cannot give up a slot.
    const gpb=_canSeeGatePass();   // the designer gets a fifth button; the QA harness stays at four
    mob.className=gpb?'':'cols-4';
    mob.style.gridTemplateColumns='';
    mob.innerHTML=_mobNavBtn('tb-dash','home','The Board',"window.showPage('tb-dash')")
                 +_mobNavBtn('tb-calendar','clock','Calendar',"window.showPage('tb-calendar')")
                 +_mobNavBtn('tb-lists','list','Lists',"window.showPage('tb-lists')")
                 +_mobNavBtn('tb-inbox','tray','Inbox',"window.showPage('tb-inbox')")
                 +(gpb?_mobNavBtn('gatepass','door','Gate Pass',"window.showPage('gatepass')"):'');
    _hrmMobAppend(mob);
    _updateMobNavActive(currentPage);
    return;
  }
  if(session&&session.role==='packing'){
    // Packing (Faizan): Packing + B-stock (Ready-to-Barcode arrives later).
    const gpb=_canSeeGatePass();
    const qcd=typeof qcdCanSee==='function'&&qcdCanSee()===true;   // QC Department (phase 2)
    const nb=qcd?1+(gpb?1:0):2+(gpb?1:0);   // Phase 4: the department replaces Packing / B-Stock
    mob.className=nb>=5?'':'cols-'+nb;
    mob.style.gridTemplateColumns='';
    mob.innerHTML=(qcd?_mobNavBtn('qc-dept','list','QC Dept',"window.showPage('qc-dept')")
                    :_mobNavBtn('packing','box','Packing',"window.showPage('packing')")+_mobNavBtn('bstock','tray','B-Stock',"window.showPage('bstock')"))
                 +(gpb?_mobNavBtn('gatepass','door','Gate Pass',"window.showPage('gatepass')"):'');
    _hrmMobAppend(mob);
    _updateMobNavActive(currentPage);
    return;
  }

  if(isWorker||isViewer){
    // Workers/viewers: 3-button nav. Haris (QC) gets a QC button in place of
    // Gate Pass so the garment-QC disposition page is reachable on mobile.
    cols=4;   // My Work · (QC|Gate Pass) · Me · HRM (19 Dec 2026)
    const qcdNav=typeof qcdCanSee==='function'&&qcdCanSee()===true&&session&&(session.u==='haris'||session.u==='shahmeer');   // QC Department (phase 2): a fourth button for Haris
    html=_mobNavBtn('my-work','home','My Work',"window.showPage('my-work')")
        +(qcdNav?_mobNavBtn('qc-dept','list','QC Dept',"window.showPage('qc-dept')")   // Phase 4: one QC button (the department; Disposition is its tab)
          :session&&(session.u==='haris'||session.u==='shahmeer')
            ?_mobNavBtn('qc-disposition','list','QC',"window.showPage('qc-disposition')")
            :_mobNavBtn('gatepass','door','Gate Pass',"window.showPage('gatepass')"))
        +_mobNavBtn('me','user','Me',"window.showPage('me')")
        +_mobNavBtn('hrm','people',_HRL_LABEL,'window.openHRMPortal()');
  } else if(isStore){
    // Store role (Raees): 5-button store-focused
    cols=5;
    html=_mobNavBtn('store-dashboard','home','Home',"window.showPage('store-dashboard')")
        +_mobNavBtn('store-inventory','box','Inventory',"window.showPage('store-inventory')")
        +_mobNavBtn('store-receive','plus','Receive',"window.showPage('store-receive')")
        +_mobNavBtn('store-issue','tray','Issue',"window.showPage('store-issue')")
        +_mobNavBtn('more','more','More','window.openStoreMoreSheet()');
  } else {
    // Owner / Manager: 5-button with More pattern
    cols=5;
    html=_mobNavBtn('dashboard','home','Home',"window.showPage('dashboard')")
        +_mobNavBtn('po','po','PO','window.openPOSheet()')
        +_mobNavBtn('gatepass','door','Gate Pass',"window.showPage('gatepass')")
        +_mobNavBtn('hrm','people',_HRL_LABEL,'window.openHRMPortal()')
        +_mobNavBtn('more','more','More','window.openMoreSheet()');
  }
  mob.className=cols===3?'cols-3':cols===4?'cols-4':'';
  mob.innerHTML=html;
  _updateMobNavActive(currentPage);
}

function _updateMobNavActive(pageId){
  document.querySelectorAll('#mob-nav .mob-nav-btn').forEach(b=>b.classList.remove('active'));
  // Direct page → button mapping
  const direct=document.querySelector(`#mob-nav [data-mob-id="${pageId}"]`);
  if(direct){direct.classList.add('active');return;}
  // Group mappings (page belongs to a sheet group)
  const groups={
    'po-create':'po','po-registry':'po','po-detail':'po','po-edit':'po','stage-work':'po',
    'attendance':'hrm','hrm-employees':'hrm','hrm-payroll':'hrm','hrm-leave':'hrm','hrm-exits':'hrm','hrm-advances':'hrm','hrm-loans':'hrm','hrm-policy':'hrm',
    'recipe-directory':'more','recipe-create':'more','recipe-detail':'more','recipe-draft':'more','recipe-draft-review':'more','printing-jobs':'more','printing-job-detail':'more','observer-tower':'more','qc-report-page':'more','billing-detail':'more','color-library':'more',
    'store-dashboard':'more','store-inventory':'more','store-receive':'more','store-issue':'more','store-log':'more','store-analytics':'more','store-templates':'more','po-issue-list':'more','po-issue-detail':'more','po-edit-inbox':'more','acct-ledger':'more','acct-vendors':'more','acct-vendor':'more','acct-category':'more','acct-runner':'more','acct-consumables':'more','acct-review':'more',
    'activity':'more','monitor':'more','users':'more','bug-tracker':'more','shopify-intel':'more','fulfillment':'more','library':'more','prod-ops':'more','project-denim':'more','qc-dept':'more','order-lookup':'more',
    'mkt-creators':'more','mkt-dispatches':'more','mkt-paid-pr':'more','mkt-reports':'more','mkt-import':'more',
    'ma-overview':'more','ma-money':'more','ma-holder':'more','ma-in':'more','ma-out':'more','ma-parties':'more','ma-party':'more','ma-ledger':'more','ma-close':'more','vendor-accounts':'more','fabric-suppliers':'more',
    'creative-hub':'more','notes':'more','note-detail':'more','boards':'more','boards-all':'more','board-canvas':'more',
    // The Board: on the owner/manager phone nav it lives behind More; the
    // designer has direct buttons, which _updateMobNavActive matches first.
    'tb-dash':'more','tb-calendar':'more','tb-lists':'more','tb-inbox':'more',
    'gatepass':'more',   // direct button first (owner/manager, worker, viewer, designer, packing); else the More sheet
    'my-work':'my-work'
  };
  const grp=groups[pageId];
  if(grp){
    const btn=document.querySelector(`#mob-nav [data-mob-id="${grp}"]`);
    if(btn)btn.classList.add('active');
  }
}

window.toggleStoreNav=function(){
  const sub=document.getElementById('store-subnav');
  const arrow=document.getElementById('store-nav-arrow');
  if(!sub)return;
  const open=sub.style.maxHeight!=='0px'&&sub.style.maxHeight!=='0';
  sub.style.maxHeight=open?'0':((sub.scrollHeight||0)>0?sub.scrollHeight+'px':'600px');   // measured, so a longer list is never clipped
  if(arrow)arrow.textContent=open?'▸':'▾';
};
window.togglePrintNav=function(){
  const sub=document.getElementById('print-subnav');
  const arrow=document.getElementById('print-nav-arrow');
  if(!sub)return;
  const open=sub.style.maxHeight!=='0px'&&sub.style.maxHeight!=='0';
  sub.style.maxHeight=open?'0':'300px';
  if(arrow)arrow.textContent=open?'▸':'▾';
};
window.toggleSalesNav=function(){
  const sub=document.getElementById('sales-subnav');
  const arrow=document.getElementById('sales-nav-arrow');
  if(!sub)return;
  const open=sub.style.maxHeight!=='0px'&&sub.style.maxHeight!=='0';
  sub.style.maxHeight=open?'0':((sub.dataset&&sub.dataset.h)||300)+'px';
  if(arrow)arrow.textContent=open?'▸':'▾';
};
window.toggleVendorNav=function(){
  const sub=document.getElementById('vna-subnav'),arrow=document.getElementById('vna-nav-arrow');
  if(!sub)return;
  const open=sub.style.maxHeight!=='0px';
  sub.style.maxHeight=open?'0px':sub.dataset.h+'px';
  if(arrow)arrow.textContent=open?'▸':'▾';
};
window.toggleMaNav=function(){
  const sub=document.getElementById('ma-subnav');
  const arrow=document.getElementById('ma-nav-arrow');
  if(!sub)return;
  const open=sub.style.maxHeight!=='0px'&&sub.style.maxHeight!=='0';
  sub.style.maxHeight=open?'0':((sub.dataset&&sub.dataset.h)||300)+'px';
  if(arrow)arrow.textContent=open?'▸':'▾';
};
// Mobile: "Master Accounts ›" in the owner More sheet opens its pages.
window.openMaSheet=function(){
  const items=(typeof maNavItems==='function'?maNavItems():[]).map(i=>({iconName:'money',label:i.label,pageId:i.id}));
  window.openMobSheet('Master Accounts',items);
};
// Mobile: "The Sales Team ›" in the More sheet opens every sub-area's pages.
window.openSalesSheet=function(){
  const items=[];
  _salesTeamGroups().forEach(g=>g.items.forEach(i=>items.push({iconName:i.iconName||'list',label:g.label+' · '+i.label,pageId:i.id})));
  window.openMobSheet('The Sales Team',items);
};
// ── Mobile bottom-sheet menu ──
window.openCsrMoreSheet=function(){
  const items=[{iconName:'shop',label:'Inventory Intel',pageId:'shopify-intel'}];
  if(typeof olkCanSee==='function'&&olkCanSee())items.push({iconName:'list',label:'Order Lookup',pageId:'order-lookup'});
  if(_canSeeGatePass())items.push({iconName:'door',label:'Gate Pass',pageId:'gatepass'});
  if(_canSeeCreativeHub())items.push({label:'Milanote',pageId:'creative-hub'});
  if(_canSeeHRM())items.push(_HRM_MORE_ITEM);
  window.openMobSheet('More',items);
};
// Umair's phone More sheet (Phase D): Log (a tab of the fulfilment page) and Inventory Intel (units only for this role).
window.openFulfillMoreSheet=function(){
  const items=[];
  // Returns (js/warehouse-returns.js) sits first: it is the daily scan job, and the five-button phone bar has no room for a sixth entry.
  if(typeof wrtCanSee==='function'&&wrtCanSee())items.push({iconName:'box',label:'Returns',onClick:"window.showFulfillTab('returns');window.closeMobSheet()"});
  if(typeof whrCanSave==='function'&&whrCanSave())items.push({iconName:'box',label:'Receive stock',onClick:"window.showFulfillTab('receive');window.closeMobSheet()"});
  items.push({iconName:'list',label:'Log',onClick:"window.showFulfillTab('log');window.closeMobSheet()"});
  items.push({iconName:'shop',label:'Inventory',pageId:'shopify-intel'});
  if(typeof olkCanSee==='function'&&olkCanSee())items.push({iconName:'list',label:'Order Lookup',pageId:'order-lookup'});
  if(_canSeeGatePass())items.push({iconName:'door',label:'Gate Pass',pageId:'gatepass'});
  if(_canSeeHRM())items.push(_HRM_MORE_ITEM);
  window.openMobSheet('More',items);
};
window.openMobSheet=function(title,items){
  const sheet=document.getElementById('mob-sheet');
  const back=document.getElementById('mob-sheet-backdrop');
  const titleEl=document.getElementById('mob-sheet-title');
  const itemsEl=document.getElementById('mob-sheet-items');
  if(!sheet||!back||!itemsEl)return;
  titleEl.textContent=title||'';
  titleEl.style.display=title?'block':'none';
  itemsEl.innerHTML=items.map(it=>{
    const active=it.pageId&&currentPage===it.pageId?' active':'';
    const handler=it.onClick?it.onClick:`window.showPage('${it.pageId}');window.closeMobSheet()`;
    const iconHTML=it.iconName?_icon(it.iconName,20):(it.icon||'');
    return`<button class="mob-sheet-item${active}" onclick="${handler}"><span class="icon">${iconHTML}</span><span>${it.label}</span></button>`;
  }).join('');
  // Force reflow for transition
  back.classList.add('open');
  requestAnimationFrame(()=>sheet.classList.add('open'));
};
window.closeMobSheet=function(){
  const sheet=document.getElementById('mob-sheet');
  const back=document.getElementById('mob-sheet-backdrop');
  if(sheet)sheet.classList.remove('open');
  if(back)back.classList.remove('open');
};
// Close sheet on Escape

window.openPOSheet=function(){
  const items=[];
  if(session.canPO)items.push({iconName:'plus',label:'New PO',pageId:'po-create'});
  items.push({iconName:'po',label:'PO Registry',pageId:'po-registry'});
  window.openMobSheet('Production Orders',items);
};

// HRM lives in the portal now: a full same-tab navigation. /hrm/ is gated at the edge; /hrm/enter.html does the session hand-off.
window.openHRMPortal=function(){
  if(!_canSeeHRM())return;   // any signed-in user except the external partner roles (19 Dec 2026): the portal gate maps non-owner/manager roles to worker
  window.location.assign('/hrm/');
};

window.openMktMoreSheet=function(){
  const items=[{iconName:'shop',label:'Inventory Intel',pageId:'shopify-intel'}];
  if(_canSeeGatePass())items.push({iconName:'door',label:'Gate Pass',pageId:'gatepass'});
  if(_canSeeTheBoard())items.unshift({label:_tbNavLabel(),pageId:_tbNavHome()});
  if(_canSeeCreativeHub())items.push({label:'Milanote',pageId:'creative-hub'}); // no icon — see buildNav()
  if(_canSeeHRM())items.push(_HRM_MORE_ITEM);
  window.openMobSheet('More',items);
};

window.openMoreSheet=function(){
  const isOwner=session.role==='owner';
  const om=isOwner||session.role==='manager';
  const items=[];
  // First in the sheet, as it is first in the sidebar. No icon -- same
  // deliberate choice as Creative Hub.
  if(_canSeeTheBoard())items.push({label:_tbNavLabel(),pageId:_tbNavHome()});
  if(session.canPO)items.push({iconName:'plus',label:'New PO',pageId:'po-create'});
  items.push({iconName:'po',label:'PO Registry',pageId:'po-registry'});
  if(typeof qcdCanSee==='function'&&qcdCanSee()===true)items.push({iconName:'list',label:'QC Department',pageId:'qc-dept'});   // QC Department (phase 2): afnan/ammar/mustafa/faizan/haris by username
  if(_canSeeGatePass())items.push({iconName:'door',label:'Gate Pass',pageId:'gatepass'});   // also a bottom-bar button; listed here too so the sheet is complete (12 Dec 2026)
  if(om||session.canFabric)items.push({iconName:'box',label:'Fabric Inventory',pageId:'fabric-inventory'});
  if(_canSeeCreativeHub())items.push({label:'Milanote',pageId:'creative-hub'}); // staged rollout, no icon — see buildNav()
  if(typeof plibCanSee==='function'&&plibCanSee())items.push({iconName:'list',label:'Product Library',pageId:'library'});
  if(typeof phCanSee==='function'&&phCanSee())items.push({label:'Production Ops',pageId:'prod-ops'}); // no icon — see buildNav()
  if(typeof pdCanSee==='function'&&pdCanSee())items.push({label:'Project Denim',pageId:'project-denim'}); // no icon — see buildNav()
  if(om)items.push({iconName:'activity',label:'Courier Performance',pageId:'fulfillment'});
  if(typeof olkCanSee==='function'&&olkCanSee())items.push({iconName:'list',label:'Order Lookup',pageId:'order-lookup'});   // Support order lookup (flagged)
  if(typeof maNavItems==='function'&&maNavItems().length)items.push({iconName:'money',label:'Master Accounts ›',onClick:'window.openMaSheet()'});
  _vnaNavItems().forEach(([pageId,name])=>items.push({iconName:'money',label:'Accounts, '+name,pageId}));
  if(_salesTeamGroups().length)items.push({iconName:'people',label:'The Sales Team ›',onClick:'window.openSalesSheet()'});
  // Embellishments dept items (visible to owners/managers + relevant workers)
  if(om||session.u==='ammar'||(typeof isQCWorker==='function'&&isQCWorker())||(typeof isPrintWorker==='function'&&isPrintWorker()))items.push({iconName:'palette',label:'Recipe Directory',pageId:'recipe-directory'});
  if(om||['asghar','zohaib','waqas','haris','shahmeer'].includes(session.u))items.push({iconName:'print',label:'Embellishment Jobs',pageId:'printing-jobs'});
  if(om)items.push({iconName:'eye',label:'Observer Tower',pageId:'observer-tower'});
  if(typeof canManageRecipes==='function'&&(canManageRecipes()||qaCanLook()||(typeof isQCWorker==='function'&&isQCWorker())))items.push({iconName:'palette',label:'Color Library',pageId:'color-library'});
  // Store — opens a full sub-menu (Dashboard, Cash Ledger, Inventory, …)
  items.push({iconName:'shop',label:'Store ›',onClick:'window.openStoreSubSheet()'});
  // Owner-only
  if(om)items.push({iconName:'list',label:'Bug Tracker',pageId:'bug-tracker'});
  if(isOwner||session.u==='mustafa')items.push({iconName:'shop',label:'Inventory Intel',pageId:'shopify-intel'});
  if(isOwner)items.push({iconName:'activity',label:'Activity Log',pageId:'activity'});
  if(isOwner)items.push({iconName:'eye',label:'Monitor',pageId:'monitor'});
  if(isOwner)items.push({iconName:'user',label:'Users',pageId:'users'});
  window.openMobSheet('More',items);
};

// Full Store sub-menu — reached by tapping "Store ›" in the main More sheet,
// so every store page (incl. Cash Ledger) is reachable on mobile.
window.openStoreSubSheet=function(){
  const items=[
    {iconName:'home',label:'Store Dashboard',pageId:'store-dashboard'},
    {iconName:'box',label:'Inventory',pageId:'store-inventory'},
    {iconName:'plus',label:'Receive Stock',pageId:'store-receive'},
    {iconName:'tray',label:'Issue Stock',pageId:'store-issue'},
    {iconName:'activity',label:'Stock Log',pageId:'store-log'}
  ];
  if(typeof _canViewCash==='function'&&_canViewCash())items.push({iconName:'activity',label:'Accounts',pageId:'acct-ledger'});
  items.push(
    {iconName:'activity',label:'Analytics',pageId:'store-analytics'},
    {iconName:'list',label:'Trim Templates',pageId:'store-templates'},
    {iconName:'tray',label:'PO Issue Requests',pageId:'po-issue-list'}
  );
  if(typeof _canApproveEdits==='function'&&_canApproveEdits())items.push({iconName:'list',label:'Edit Inbox',pageId:'po-edit-inbox'});
  if(_canSeeCreativeHub())items.push({label:'Milanote',pageId:'creative-hub'}); // staged rollout, no icon — see buildNav()
  window.openMobSheet('Store',items);
};

window.openStoreMoreSheet=function(){
  const items=[];
  if(_canSeeGatePass())items.push({iconName:'door',label:'Gate Pass',pageId:'gatepass'});
  if(typeof _canViewCash==='function'&&_canViewCash())items.push({iconName:'activity',label:'Accounts',pageId:'acct-ledger'});
  if(typeof plibCanSee==='function'&&plibCanSee())items.push({iconName:'list',label:'Product Library',pageId:'library'});   // Raees looks after the trims there
  items.push(
    {iconName:'activity',label:'Stock Log',pageId:'store-log'},
    {iconName:'activity',label:'Analytics',pageId:'store-analytics'},
    {iconName:'list',label:'Trim Templates',pageId:'store-templates'},
    {iconName:'tray',label:'PO Issue Requests',pageId:'po-issue-list'}
  );
  if(typeof _canApproveEdits==='function'&&_canApproveEdits())items.push({iconName:'list',label:'Edit Inbox',pageId:'po-edit-inbox'});
  if(_canSeeCreativeHub())items.push({label:'Milanote',pageId:'creative-hub'}); // staged rollout, no icon — see buildNav()
  if(_canSeeHRM())items.push(_HRM_MORE_ITEM);
  window.openMobSheet('More',items);
};

// The QR on an old Pattern Hub sticker opens #pattern=<id>: say that it was removed. Also called at the end of startApp (js/auth.js).
function _oldPatternLink(){
  if(!session||!/^#pattern=/.test(location.hash))return;
  history.replaceState(null,'',location.pathname+location.search);window.showPage('pattern-removed');
}
window.addEventListener('hashchange',_oldPatternLink);

window._hrmNotifAction=function(url){
  if(!url)return;
  // A Mood Boards notification carries a #board=…&card=… deep link. The
  // hashchange listener in js/boards.js opens it; the same hash twice fires
  // no hashchange, so that case is handed over directly.
  if(url.charAt(0)==='#'){
    if(location.hash===url){if(typeof _boardsConsumeDeepLink==='function')_boardsConsumeDeepLink();}
    else location.hash=url;
    return;
  }
  const colonIdx=url.indexOf(':');
  if(colonIdx>-1){
    const page=url.slice(0,colonIdx);
    const id=url.slice(colonIdx+1);
    if(page==='qc-dept'){qcdGoPO(id);return;}
    if(page==='po-entry'||/^PIR-PO-/.test(id)){ponBellOpen(page,id);return;}   // it looks first if the PO is still there (js/po-new.js)
    if(id)_issueViewingId=id;
    window.showPage(page);
  }else{
    window.showPage(url);
  }
};

// Pages every account can reach whatever its role, because they are reached
// from the app CHROME — the topbar avatar, the notification panel — and not
// from the sidebar. A role-scoped nav never offers them, so a role-scoped
// REDIRECT must never swallow them either.
//
// This list exists because of a real bug: the fulfilment redirect below
// rewrote EVERY id, so clicking the profile avatar as Umair silently became
// showPage('fulfillment') — the page did not change, nothing was logged, no
// request was made, and there was no way for the person in front of it to
// tell the difference between "blocked" and "broken". Anything new that is
// reachable from the chrome rather than the sidebar belongs here.
const _CHROME_PAGES=['profile','bug-tracker'];
window.showPage=async function(id){
  if(id==='my-work'&&session&&typeof poeCanEnter==='function'&&poeCanEnter(session.u)){id=PH_PAGE_ID;_phUiTab='cutting';}   // Kashif's work is the Cutting tab; an old PO is cut from its own page
  if(_gvUpdTry(true))return; // a newer build is waiting: the page switch is the safe moment to load it
  _gvUpdDirty=false;_gvUpdPoll();
  _qaNormalizeSession();
  // Fulfilment account is scoped to Daily Performance — ignore any nav to
  // other pages (e.g. the topbar logo's dashboard link) EXCEPT the chrome
  // pages above, which are for everyone.
  // (Phase D: 'shopify-intel' is the one other page this role reaches — Inventory Intel in its units-only view, js/shopify.js.)
  if(session&&session.role==='fulfillment'&&id!=='fulfillment'&&id!=='shopify-intel'&&id!=='gatepass'&&id!=='order-lookup'&&_CHROME_PAGES.indexOf(id)<0)id='fulfillment';
  // Creator & Content Operations Lead: the Sales Team pages and a
  // view-only Inventory Intel, plus the chrome pages. Inventory Intel is
  // allowed ONLY because that page never writes — if it ever gains a write
  // action this grant must be revisited (logged in the Inventory
  // Intelligence change request). Creative Hub's pages get through only
  // for someone ON the hub list (_canSeeCreativeHub), never for the role.
  if(session&&session.role==='creator_content_ops_lead'&&!String(id).startsWith('mkt-')&&!String(id).startsWith('tb-')&&id!=='shopify-intel'&&id!=='gatepass'&&_CHROME_PAGES.indexOf(id)<0
     &&!(_CREATIVE_HUB_PAGES.indexOf(id)>-1&&_canSeeCreativeHub()))id='mkt-creators';
  // Project Denim external login: the Denim page and the profile page, nothing else (same rewrite-the-id shape as the scopes above).
  if(session&&session.role==='denim_partner'&&id!=='project-denim'&&id!=='profile')id='project-denim';
  // Designer (Saim): the board and the chrome pages, nothing else. Same
  // rewrite-the-id shape as the scopes above.
  if(session&&session.role==='designer'&&!String(id).startsWith('tb-')&&id!=='gatepass'&&_CHROME_PAGES.indexOf(id)<0)id='tb-dash';
  // QA harness (17 Dec 2026, Ammar approved; widened 28 Dec 2026): it may SEE every page (qaCanLook), so there is no allow-list.
  // Master Accounts too (Ammar, 28 Dec 2026: the tester must see it), look only; its data needs the ma_* read rules for QA.
  // Bug Tracker and Notes were closed here until their rules took isQaRead(); both open now.
  // CSR Team Lead: CSR_LEAD_PAGES (js/auth.js, which loads after this file —
  // hence typeof; an unparsed auth.js fails CLOSED to the dashboard).
  if(session&&session.role==='csr_lead'&&_CHROME_PAGES.indexOf(id)<0
     &&!(typeof CSR_LEAD_PAGES!=='undefined'&&CSR_LEAD_PAGES.indexOf(id)>-1))id='dashboard';
  // Milanote opens straight onto Mood Boards (29 Sept 2026, Afnan): the hub
  // grid of Notes / SOPs / Storage / Chat is not in use yet, so the nav's
  // one Milanote entry lands on Home. Notes is reached from Home's menu.
  // QC Department phase 4: for the people who have the department, the old QC Disposition / B-Stock / Packing pages are ALIASES of its tabs
  // (saved links, bug-tracker rows and notification actions keep working). typeof: fails closed to the standalone page.
  if(typeof qcdAliasTab==='function'){const _qt=qcdAliasTab(id);if(_qt&&qcdAliasPrepare(_qt))id='qc-dept';}
  if(id==='creative-hub')id='boards';
  if(id==='po-registry'&&typeof prsHome==='function')prsHome();   // the menu opens it at its first screen; a refresh does not
  currentPage=id;
  document.querySelectorAll('.nav-item,.mob-nav-item').forEach(n=>n.classList.remove('on'));
  document.getElementById('nav-'+id)?.classList.add('on');
  if(_CREATIVE_HUB_PAGES.indexOf(id)>-1)document.getElementById('nav-creative-hub')?.classList.add('on');
  document.getElementById('mobnav-'+id)?.classList.add('on');
  if(typeof _updateMobNavActive==='function')_updateMobNavActive(id);
  if(typeof closeMobSheet==='function')window.closeMobSheet();
  // Auto-open dropdowns when navigating to sub-pages
  if(id.startsWith('store-')||id.startsWith('acct-')||id.startsWith('po-issue-')||id==='po-edit-inbox'){
    const sub=document.getElementById('store-subnav');
    const arrow=document.getElementById('store-nav-arrow');
    if(sub&&sub.style.maxHeight==='0px'){sub.style.maxHeight='300px';if(arrow)arrow.textContent='▾';}
  }
  if(id.startsWith('ma-')){
    const sub=document.getElementById('ma-subnav');
    const arrow=document.getElementById('ma-nav-arrow');
    if(sub&&sub.style.maxHeight==='0px'){sub.style.maxHeight=((sub.dataset&&sub.dataset.h)||300)+'px';if(arrow)arrow.textContent='▾';}
  }
  if((id==='vendor-accounts'||id==='fabric-suppliers')&&(document.getElementById('vna-subnav')||{style:{}}).style.maxHeight==='0px')window.toggleVendorNav();
  if(id.startsWith('mkt-')){
    const sub=document.getElementById('sales-subnav');
    const arrow=document.getElementById('sales-nav-arrow');
    if(sub&&sub.style.maxHeight==='0px'){sub.style.maxHeight=((sub.dataset&&sub.dataset.h)||300)+'px';if(arrow)arrow.textContent='▾';}
  }
  if(id.startsWith('recipe-')||id.startsWith('printing-')||id==='observer-tower'||id==='qc-report-page'||id==='billing-detail'){
    const sub=document.getElementById('print-subnav');
    const arrow=document.getElementById('print-nav-arrow');
    if(sub&&sub.style.maxHeight==='0px'){sub.style.maxHeight='300px';if(arrow)arrow.textContent='▾';}
  }
  // Lazy-load store data on first store page visit. _storeDataLoaded() rather
  // than !allItems.length, so a read that FAILED does not re-run the whole
  // loader on every subsequent navigation.
  if((id.startsWith('store-')||id.startsWith('acct-')||id.startsWith('po-issue-')||id==='po-edit-inbox')
     &&!(typeof _storeDataLoaded==='function'?_storeDataLoaded():allItems.length)){await loadStoreData();}
  // The movement history is thousands of documents. Only the three pages that
  // actually read it pay for it, and the Dashboard — which renders the last
  // TEN — asks for a shallow read rather than the whole history.
  // See "the Store's REST reads" in CLAUDE.md.
  if(typeof loadStoreTransactions==='function'){
    if(id==='store-log'||id==='store-analytics')await loadStoreTransactions('full');
    else if(id==='store-dashboard')await loadStoreTransactions('recent');
  }
  if(currentPage!==id)return;   // another page was opened while this one was loading (a link to the Product Library, for Raees)
  renderPage(id);
};

function renderPage(id){
  if(id!=='po-create'&&typeof ponLeave==='function')ponLeave();   // New PO: its clock and its moving row stop with the page, what was typed is kept
  const m=document.getElementById('main-content');
  if(id==='dashboard'){m.innerHTML=renderDashboard(); if(typeof _hrmPopulateDashboard==='function')setTimeout(_hrmPopulateDashboard,0); if(typeof _fulfillDashboardInject==='function')setTimeout(_fulfillDashboardInject,0); if(typeof _monitorPopulateDashboard==='function')setTimeout(_monitorPopulateDashboard,0); if(typeof _mktPopulateDashboard==='function')setTimeout(_mktPopulateDashboard,0); if(typeof _maPopulateDashboard==='function')setTimeout(_maPopulateDashboard,0);}
  else if(id==='po-create'){m.innerHTML=renderPOCreate();ponStart();}
  else if(id==='po-registry')m.innerHTML=renderRegistry();
  else if(id==='my-work'){m.innerHTML=renderMyWork(); if(typeof _populateWorkerHRMWidget==='function')setTimeout(_populateWorkerHRMWidget,0);}
  else if(id==='me'){m.innerHTML=renderMePage(); if(typeof _populateWorkerHRMWidget==='function')setTimeout(_populateWorkerHRMWidget,0); if(typeof hleaveMeAfterRender==='function')setTimeout(hleaveMeAfterRender,0);}
  else if(id==='gatepass'){gpPage=1;m.innerHTML=renderGatePass();window.switchGPTab(gpActiveTab||'outward');}
  else if(id==='fabric-inventory'){_fabInvDrillKey=null;m.innerHTML=renderFabricPage();window.switchFabTab('stock');}
  else if(id==='packing')m.innerHTML=renderPacking();
  else if(id==='order-lookup'){if(typeof olkRenderPage==='function')olkRenderPage(m);else m.textContent='';}   // Support order lookup (js/order-lookup.js: typeof, fails closed)
  else if(id==='vendor-accounts'){if(typeof vnaRenderPage==='function')vnaRenderPage(m);else m.textContent='';}   // Accounts > Vendors (js/vendor-accounts.js)
  else if(id==='fabric-suppliers'){if(typeof fspRenderPage==='function')fspRenderPage(m);else m.textContent='';}   // Accounts > Fabric suppliers (js/fabric-suppliers.js)
  else if(id==='library'){if(typeof plibRenderPage==='function')plibRenderPage(m);else m.textContent='';}   // Product Library (js/product-library.js)
  else if(id==='qc-dept'){if(typeof qcdRenderPage==='function')qcdRenderPage(m);else m.textContent='';}   // QC Department (js/qc-dept.js, loads after this file: typeof, fails closed)
  else if(id==='qc-disposition')m.innerHTML=renderQCDisposition();
  else if(id==='bstock'){if(!_bstockLoaded){m.innerHTML='<div class="empty" style="padding:12px;text-align:center">Reading B-stock…</div>'+gvSkeleton(6);loadBstockData().then(()=>{if(currentPage===id)m.innerHTML=renderBstock();});}else m.innerHTML=renderBstock();}
  else if(id==='fulfillment'){if(!fulfillReportsLoaded){m.innerHTML=gvSkeleton(6);loadFulfillmentData().then(()=>{if(currentPage===id)m.innerHTML=renderFulfillmentPage();});}else m.innerHTML=renderFulfillmentPage();}
  else if(id==='activity'){loadActivity();return;}
  else if(id==='monitor'){loadMonitor();return;}
  else if(id==='users')m.innerHTML=renderUsers();
  else if(id==='bug-tracker'){
    if(!bugsLoaded){m.innerHTML=gvSkeleton(6);loadBugReports().then(()=>{if(currentPage===id)m.innerHTML=renderBugTrackerPage();}).catch(e=>{if(currentPage===id)m.innerHTML='<div class="empty">Could not load bug reports: '+(e.message||'permission denied')+'</div>';});}
    else m.innerHTML=renderBugTrackerPage();
  }
  else if(id==='profile'){if(!profilesLoaded){m.innerHTML=gvSkeleton(3);loadProfiles().then(()=>{if(currentPage===id){m.innerHTML=renderProfilePage();_profileHydrate();}});}else{m.innerHTML=renderProfilePage();_profileHydrate();}}
  // ── The Sales Team ▸ Marketing ──
  // Every mkt-* page goes through mktRenderPage (js/marketing.js), so a new
  // Marketing page never needs a line here. Its loader cannot reject; a
  // failed read renders its own error card with Retry.
  else if(id.startsWith('mkt-')){if(typeof mktRenderPage==='function')mktRenderPage(id);else m.innerHTML='<div class="empty">The Marketing module did not load — refresh the page.</div>';}
  // Every ma-* page goes through maRenderPage (js/master-accounts.js).
  else if(id.startsWith('ma-')){if(typeof maRenderPage==='function')maRenderPage(id);else m.innerHTML='<div class="empty">The Master Accounts module did not load — refresh the page.</div>';}
  else if(id==='creative-hub')m.innerHTML=renderCreativeHub();
  // Every tb-* page goes through tbRenderPage (js/theboard.js), so The Board
  // never needs another line in this file for a screen added later -- the
  // rule js/marketing.js already follows. The module
  // re-checks the audience itself; a deep link is not a way in.
  else if(id.startsWith('tb-')){if(typeof tbRenderPage==='function')tbRenderPage(id);else m.innerHTML='<div class="empty">The Board did not load — refresh the page.</div>';}
  // Old bell messages and sticker links still name Pattern Hub pages (removed 26 Dec 2026).
  else if(id.startsWith('pattern-'))m.innerHTML='<div class="empty">Pattern Hub was removed.'+(typeof plibCanSee==='function'&&plibCanSee()?' <a href="#library">Open the Product Library</a>':'')+'</div>';
  // Production Ops (js/ph-ui.js): ONE line; the module re-checks the audience itself and draws its own takeover.
  else if(id==='prod-ops'){if(typeof phRenderPage==='function')phRenderPage(id);else m.innerHTML='<div class="empty">The Production Ops module did not load — refresh the page.</div>';}
  // Project Denim (js/project-denim.js): ONE line; the module re-checks the audience itself.
  else if(id==='project-denim'){if(typeof pdRenderPage==='function')pdRenderPage(id);else m.innerHTML='<div class="empty">The Project Denim module did not load — refresh the page.</div>';}
  else if(id==='notes'){if(!notesLoaded){m.innerHTML=gvSkeleton(6);loadNotesData().then(()=>{if(currentPage===id)m.innerHTML=renderNotesPage();});}else m.innerHTML=renderNotesPage();}
  else if(id==='note-detail'){_notesOpenDetail();return;}
  // Mood Boards' home is a BOARD, not a list — boardsOpenHome resolves (or
  // creates) this person's Home and hands off to the canvas page. It owns
  // its own loading and its own failure: if Home can't be reached it falls
  // back to rendering the flat list right here, so nobody is left without
  // navigation. The flat list lives on its own page now.
  else if(id==='boards'){window.boardsOpenHome();}
  else if(id==='boards-all'){if(!boardsLoaded){m.innerHTML=gvSkeleton(6);loadBoardsData().then(()=>{if(currentPage===id)m.innerHTML=renderBoardsGallery();});}else m.innerHTML=renderBoardsGallery();}
  else if(id==='board-canvas'){_boardsOpenCanvas();return;}
  else if(id==='po-detail')renderDetailPage();
  else if(id==='po-edit')m.innerHTML=renderPOEditPage();
  else if(id==='stage-work')renderStageWorkPage();
  // ── Store pages ──
  else if(id==='store-dashboard')m.innerHTML=renderStoreDashboard();
  else if(id==='store-inventory')m.innerHTML=renderInventory();
  else if(id==='store-receive'){m.innerHTML=renderStoreReceive();onRcvItemChange();}
  else if(id==='store-issue'){m.innerHTML=renderStoreIssue();onIssItemChange();loadActivePOs();}
  else if(id==='store-templates'){m.innerHTML=renderStoreTemplates();const _si=document.getElementById('tpl-prod-search');if(_si){_si.addEventListener('input',()=>filterTplProd(_si.value));_si.addEventListener('focus',()=>filterTplProd(_si.value));}}
  else if(id==='store-log'){_ilPage=1;_ilQ='';_ilPO='';m.innerHTML=renderStoreLog();refreshIssueLog();}
  else if(id==='store-analytics')m.innerHTML=renderStoreAnalytics();
  // Store Accounts — every acct-* page routes through one function (js/store-accounts.js).
  else if(id.startsWith('acct-'))acctRenderPage(id,m);
  else if(id==='po-issue-list'){if(!allItems.length){m.innerHTML=gvSkeleton(6);loadStoreData().then(()=>{if(currentPage===id)m.innerHTML=renderPoIssueList();});}else m.innerHTML=renderPoIssueList();}
  else if(id==='po-issue-detail'){if(!allItems.length){m.innerHTML=gvSkeleton(6);loadStoreData().then(()=>{if(currentPage===id)m.innerHTML=renderPoIssuePickList();});}else m.innerHTML=renderPoIssuePickList();}
  else if(id==='po-edit-inbox'){if(!allItems.length){m.innerHTML=gvSkeleton(6);loadStoreData().then(()=>{if(currentPage===id)m.innerHTML=renderPoEditInbox();});}else m.innerHTML=renderPoEditInbox();}
  // ── Printing module pages ──
  else if(id==='recipe-directory'){if(!printingDataLoaded)loadPrintingData().then(()=>{if(currentPage===id)m.innerHTML=renderRecipeDirectory();});else m.innerHTML=renderRecipeDirectory();}
  else if(id==='recipe-create')m.innerHTML=renderRecipeCreatePage();
  else if(id==='recipe-detail')renderRecipeDetailPage();
  else if(id==='recipe-draft'){if(!printingDataLoaded)loadPrintingData().then(()=>{if(currentPage===id)m.innerHTML=renderRecipeDraftPage();});else m.innerHTML=renderRecipeDraftPage();}
  else if(id==='recipe-draft-review'){if(!printingDataLoaded)loadPrintingData().then(()=>{if(currentPage===id)renderRecipeDraftReviewPage();});else renderRecipeDraftReviewPage();}
  else if(id==='printing-jobs'){if(!printingDataLoaded)loadPrintingData().then(()=>{if(currentPage===id)m.innerHTML=renderPrintingJobsPage();});else m.innerHTML=renderPrintingJobsPage();}
  else if(id==='printing-job-detail')renderPrintingJobDetailPage();
  else if(id==='observer-tower'){if(!printingDataLoaded)loadPrintingData().then(()=>{if(currentPage===id)m.innerHTML=renderObserverTower();});else m.innerHTML=renderObserverTower();}
  else if(id==='qc-report-page')renderQCReportPage();
  else if(id==='billing-detail')renderBillingDetailPage();
  else if(id==='color-library'){if(!printingDataLoaded)loadPrintingData().then(()=>{if(currentPage===id)m.innerHTML=renderColorLibraryPage();});else m.innerHTML=renderColorLibraryPage();}
  // ── HRM module pages ──
  else if(id==='shopify-intel'){
    if(!_siLoaded){m.innerHTML=_siLoadingSkeleton();const _siProm=loadShopifyData();Promise.race([_siProm,new Promise((_,rej)=>setTimeout(()=>rej(new Error('Load timed out')),600000))]).then(()=>{if(currentPage===id)m.innerHTML=renderShopifyDashboard();}).catch(e=>{_siLoadError=(e.message||e);if(currentPage===id)m.innerHTML=renderShopifyDashboard();_siProm.then(()=>{if(currentPage===id&&_siLoaded){_siLoadError=null;m.innerHTML=renderShopifyDashboard();}}).catch(()=>{});});}
    else m.innerHTML=renderShopifyDashboard();
  }
  else if(id==='hrm-employees'){if(!hrmDataLoaded)loadHRMData().then(()=>{if(currentPage===id)m.innerHTML=renderHRMEmployeesPage();});else m.innerHTML=renderHRMEmployeesPage();}
  else if(id==='attendance'){if(!hrmDataLoaded)loadHRMData().then(()=>{if(currentPage===id){m.innerHTML=renderAttendancePage();_attendanceAfterRender();}});else{m.innerHTML=renderAttendancePage();_attendanceAfterRender();}}
  else if(id==='hrm-payroll'){
    if(!_canViewPayroll()){m.innerHTML='<div class="empty">Payroll is restricted to Afnan, Ammar and Mustafa.</div>';}
    else if(!hrmDataLoaded||!payrollDataLoaded){Promise.all([hrmDataLoaded?null:loadHRMData(),payrollDataLoaded?null:loadPayrollData()]).then(()=>{if(currentPage===id){m.innerHTML=renderPayrollPage();_payrollAfterRender();}});}
    else {m.innerHTML=renderPayrollPage();_payrollAfterRender();}
  }
  else if(id==='hrm-leave'){
    if(typeof hleaveCanManage!=='function'||!hleaveCanManage()){m.innerHTML='<div class="empty">Leave is restricted to Afnan, Ammar and Mustafa.</div>';}
    else if(!hrmDataLoaded){loadHRMData().then(()=>{if(currentPage===id){m.innerHTML=renderLeavePage();hleaveAfterRender();}});}
    else{m.innerHTML=renderLeavePage();hleaveAfterRender();}
  }
  else if(id==='hrm-exits'){
    if(typeof hexitCanManage!=='function'||!hexitCanManage()){m.innerHTML='<div class="empty">Employee exit is restricted to Afnan, Ammar and Mustafa.</div>';}
    else if(!hrmDataLoaded){loadHRMData().then(()=>{if(currentPage===id){m.innerHTML=renderExitsPage();hexitAfterRender();}});}
    else{m.innerHTML=renderExitsPage();hexitAfterRender();}
  }
  else if(id==='hrm-advances'){
    if(!_canViewHRMOps()){m.innerHTML='<div class="empty">Restricted to Afnan, Ammar and Mustafa.</div>';}
    else if(!hrmDataLoaded||!hrmS4DataLoaded){Promise.all([hrmDataLoaded?null:loadHRMData(),hrmS4DataLoaded?null:loadHRMSession4Data()]).then(()=>{if(currentPage===id)m.innerHTML=renderAdvancesPage();});}
    else m.innerHTML=renderAdvancesPage();
  }
  else if(id==='hrm-loans'){
    if(!_canViewHRMOps()){m.innerHTML='<div class="empty">Restricted to Afnan, Ammar and Mustafa.</div>';}
    else if(!hrmDataLoaded||!hrmS4DataLoaded){Promise.all([hrmDataLoaded?null:loadHRMData(),hrmS4DataLoaded?null:loadHRMSession4Data()]).then(()=>{if(currentPage===id)m.innerHTML=renderLoansPage();});}
    else m.innerHTML=renderLoansPage();
  }
  else if(id==='hrm-policy'){
    if(!_canViewHRMOps()){m.innerHTML='<div class="empty">Restricted to Afnan, Ammar and Mustafa.</div>';}
    else if(!hrmDataLoaded||!hrmS4DataLoaded){Promise.all([hrmDataLoaded?null:loadHRMData(),hrmS4DataLoaded?null:loadHRMSession4Data()]).then(()=>{if(currentPage===id)m.innerHTML=renderPolicyEnginePage();});}
    else m.innerHTML=renderPolicyEnginePage();
  }
}

// ── Dashboard — extended in Chunk 5 with printing KPI strip ──

const BUG_PAGE_NAMES={
  'qc-dept':'QC Department',
  'order-lookup':'Order Lookup',
  'vendor-accounts':'Accounts, Vendors',
  'fabric-suppliers':'Accounts, Fabric suppliers',
  'dashboard':'Dashboard',
  'po-create':'New PO',
  'po-registry':'PO Registry',
  'po-detail':'PO Detail',
  'po-edit':'Edit PO',
  'stage-work':'Stage Work',
  'my-work':'My Work',
  'me':'Worker Me',
  'gatepass':'Gate Pass',
  'fabric-inventory':'Fabric Inventory',
  'fulfillment':'Courier Performance',
  'library':'Product Library',
  'prod-ops':'Production Ops',
  'project-denim':'Project Denim',
  'attendance':'HRM Attendance',
  'hrm-employees':'HRM Employees',
  'hrm-payroll':'HRM Payroll',
  'hrm-leave':'HRM Leave',
  'hrm-exits':'HRM Exits',
  'hrm-advances':'HRM Advances',
  'hrm-loans':'HRM Loans',
  'hrm-policy':'HRM Policy Engine',
  'store-dashboard':'Store Dashboard',
  'store-inventory':'Store Inventory',
  'store-receive':'Store Receive',
  'store-issue':'Store Issue',
  'store-templates':'Trim Templates',
  'store-log':'Store Log',
  'acct-ledger':'Accounts',
  'acct-vendors':'Accounts · Vendors',
  'acct-vendor':'Accounts · Vendor',
  'acct-category':'Accounts · Category',
  'acct-runner':'Accounts · Runner',
  'acct-consumables':'Accounts · Consumables',
  'acct-review':'Accounts · Review',
  'recipe-directory':'Recipe Directory',
  'recipe-create':'Recipe Create',
  'recipe-detail':'Recipe Detail',
  'printing-jobs':'Embellishment Jobs',
  'printing-job-detail':'Embellishment Job Detail',
  'observer-tower':'Observer Tower',
  'qc-report-page':'QC Report',
  'billing-detail':'Billing Detail',
  'color-library':'Color Library',
  'bug-tracker':'Bug Tracker',
  'shopify-intel':'Inventory Intel',
  'ma-overview':'Master Accounts · Today',
  'ma-money':'Master Accounts · Money',
  'ma-holder':'Master Accounts · Holder',
  'ma-in':'Master Accounts · Money in',
  'ma-out':'Master Accounts · Money out',
  'ma-parties':'Master Accounts · Parties',
  'ma-party':'Master Accounts · Party',
  'ma-ledger':'Master Accounts · Ledger',
  'ma-close':'Master Accounts · Close & audit',
  'mkt-creators':'Marketing — Creator Database',
  'mkt-dispatches':'Marketing — Dispatch Log',
  'mkt-paid-pr':'Marketing — Paid PR Approvals',
  'mkt-reports':'Marketing — Reports',
  'mkt-import':'Marketing — Sheet import',
  'creative-hub':'Milanote',
  'notes':'Notes',
  'note-detail':'Note Detail',
  'tb-dash':'The Board — Dashboard',
  'tb-calendar':'The Board — Calendar',
  'tb-lists':'The Board — Lists',
  'tb-inbox':'The Board — Inbox',
  'boards':'Mood Boards (Home)',
  'boards-all':'Mood Boards — All boards',
  'board-canvas':'Mood Board Canvas',
  'activity':'Activity Log',
  'monitor':'Monitor',
  'users':'Users'
};
function getCurrentPageName(){ return BUG_PAGE_NAMES[currentPage]||currentPage||'Unknown Page'; }

async function loadBugReports(){
  try{
    const snap=await getDocs(query(collection(db,'bug_reports'),orderBy('reportedAt','desc'))).catch(()=>({docs:[]}));
    allBugs=snap.docs.map(d=>({...d.data(),_id:d.id}));
    bugsLoaded=true;
    if(typeof _populateOwnerBugBanner==='function')_populateOwnerBugBanner();
  }catch(e){console.warn('loadBugReports failed:',e.message);}
}

// ── Bug report modal (any signed-in user) ──
window.openBugReportModal=function(){
  document.getElementById('hrm-modal-back')?.remove();
  const pageName=getCurrentPageName();
  const device=window.innerWidth<600?'Mobile':'Desktop';
  const back=document.createElement('div');
  back.className='hrm-modal-back';back.id='hrm-modal-back';
  back.onclick=ev=>{ if(ev.target===back)window.closeBugReportModal(); };
  back.innerHTML=`<div class="hrm-modal" onclick="event.stopPropagation()" style="max-width:520px;padding:0;overflow:hidden">
    <div style="background:#1A1A2E;color:white;padding:16px 20px;display:flex;justify-content:space-between;align-items:center;gap:8px">
      <div style="min-width:0">
        <div style="font-size:12px;letter-spacing:.06em;opacity:.6">REPORT A BUG · بگ رپورٹ</div>
        <div style="margin:4px 0 0;font-size:19px;font-weight:700">Help us improve Groovy Ops</div>
      </div>
      <button onclick="window.closeBugReportModal()" style="background:none;border:none;color:white;font-size:25px;cursor:pointer;line-height:1">×</button>
    </div>
    <div style="padding:20px">
      <div style="background:var(--surface-2);padding:10px 12px;border-radius:8px;margin-bottom:14px;font-size:12px;color:var(--muted);line-height:1.7">
        📍 Page: <strong style="color:var(--text)">${pageName}</strong><br>
        👤 Reporter: ${session.name} · ${session.role}<br>
        💻 Device: ${device}
      </div>
      <div class="field" style="margin-bottom:12px"><label>What went wrong? *</label><input id="bug-title" placeholder="e.g. Save button doesn't work on PO form"></div>
      <div class="field" style="margin-bottom:12px"><label>Describe what happened</label><textarea id="bug-description" rows="3" placeholder="e.g. Clicked save, got an error message" style="width:100%;padding:9px 11px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px;background:var(--surface-2);resize:vertical"></textarea></div>
      <div class="field" style="margin-bottom:12px"><label>What did you expect to happen?</label><textarea id="bug-expected" rows="2" placeholder="e.g. The PO should have been saved" style="width:100%;padding:9px 11px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px;background:var(--surface-2);resize:vertical"></textarea></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px">
        <div class="field"><label>Category</label><select id="bug-category">
          <option value="ui">🎨 UI / Design</option>
          <option value="data">📊 Wrong data</option>
          <option value="permission">🔒 Permission</option>
          <option value="calculation">🧮 Wrong calc</option>
          <option value="missing-feature">✨ Missing feature</option>
          <option value="other">📝 Other</option>
        </select></div>
        <div class="field"><label>How urgent?</label><select id="bug-severity">
          <option value="critical">🔴 Critical — blocks work</option>
          <option value="high">🟠 High — causes problems</option>
          <option value="medium" selected>🟡 Medium — annoying</option>
          <option value="low">🟢 Low — nice to fix</option>
        </select></div>
      </div>
      <div class="field" style="margin-bottom:6px"><label>Screenshot (optional, very helpful)</label><input id="bug-screenshot" type="file" accept="image/*" onchange="window._bugPreviewImg(this)"></div>
      <div id="bug-screenshot-preview" style="display:none;margin-top:6px"><img style="max-width:100%;border-radius:6px;border:1px solid var(--border)" /></div>
      <div id="bug-screenshot-status" style="font-size:12px;color:var(--muted);margin-top:4px"></div>
    </div>
    <div style="padding:14px 20px;border-top:1px solid var(--border);background:var(--surface-2);display:flex;gap:10px">
      <button class="btn-outline" style="flex:1" onclick="window.closeBugReportModal()">Cancel</button>
      <button class="btn-primary" style="flex:2;width:auto;margin-top:0;padding:10px" onclick="window.submitBugReport()">Submit Bug Report</button>
    </div>
  </div>`;
  document.body.appendChild(back);
};

window.closeBugReportModal=function(){
  document.getElementById('hrm-modal-back')?.remove();
};

window._bugPreviewImg=function(input){
  const wrap=document.getElementById('bug-screenshot-preview');
  if(!wrap)return;
  const file=input.files&&input.files[0];
  if(!file){wrap.style.display='none';return;}
  const img=wrap.querySelector('img');
  img.src=URL.createObjectURL(file);
  wrap.style.display='block';
};

window.submitBugReport=async function(){
  const title=document.getElementById('bug-title')?.value?.trim()||'';
  if(!title)return showToast('Please describe what went wrong.',true);
  const desc=document.getElementById('bug-description')?.value?.trim()||'';
  const exp=document.getElementById('bug-expected')?.value?.trim()||'';
  const category=document.getElementById('bug-category')?.value||'other';
  const severity=document.getElementById('bug-severity')?.value||'medium';
  const fileInput=document.getElementById('bug-screenshot');
  const statusEl=document.getElementById('bug-screenshot-status');
  let screenshotUrl='';
  if(fileInput&&fileInput.files&&fileInput.files[0]){
    if(statusEl)statusEl.textContent='Uploading screenshot…';
    try{
      screenshotUrl=await uploadToCloudinary(fileInput.files[0]);
      if(statusEl)statusEl.textContent='';
    }catch(e){
      if(statusEl)statusEl.textContent='Screenshot upload failed; submitting without it.';
      screenshotUrl='';
    }
  }
  const ref=doc(collection(db,'bug_reports'));
  const data={
    id:ref.id,
    reportedBy:session.u,
    reporterRole:session.role,
    reporterName:session.name,
    reportedAt:Date.now(),
    pageWhereOccurred:getCurrentPageName(),
    pageUrl:window.location.href,
    deviceType:window.innerWidth<600?'mobile':'desktop',
    browserInfo:(navigator.userAgent||'').slice(0,200),
    title,
    description:desc,
    expectedBehavior:exp,
    stepsToReproduce:'',
    screenshotUrl,
    category,
    severity,
    status:'open',
    priority:3,
    assignedTo:'',
    resolvedBy:'',
    resolvedAt:0,
    resolution:'',
    duplicateOfBugId:'',
    comments:[],
    upvotes:[]
  };
  try{
    await setDoc(ref,data);
    allBugs.unshift({...data,_id:ref.id});
    // Notify owners (high priority for critical)
    if(typeof _hrmNotify==='function'){
      await _hrmNotify({
        type:'bug_report',
        title:`New bug: ${title}`,
        message:`${session.name} (${session.role}) reported a ${severity} bug on ${data.pageWhereOccurred}.`,
        forRole:'owner',
        relatedTo:ref.id,
        priority:severity==='critical'?'high':'normal',
        actionRequired:severity==='critical',
        actionUrl:'bug-tracker'
      });
    }
    await logActivity('Bug reported',`${title} (${severity}) on ${data.pageWhereOccurred}`);
    if(typeof _populateOwnerBugBanner==='function')_populateOwnerBugBanner();
    showToast('Bug reported. Thank you for the feedback! 🐛');
    window.closeBugReportModal();
    if(currentPage==='bug-tracker'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderBugTrackerPage();}
  }catch(e){
    if(statusEl)statusEl.textContent='';
    showToast('Submit failed: '+e.message+' — Likely Firestore rules need publishing.',true);
  }
};

// ── Bug Tracker page ──
function renderBugTrackerPage(){
  const isOM=session&&['owner','manager'].includes(session.role);
  if(!isOM&&session.role!=='worker')return'<div class="empty">Restricted.</div>';
  // Workers see only their own bugs
  const visible=isOM?allBugs.slice():allBugs.filter(b=>b.reportedBy===session.u);
  const open=visible.filter(b=>b.status==='open'||b.status==='investigating');
  const critical=open.filter(b=>b.severity==='critical').length;
  const high=open.filter(b=>b.severity==='high').length;
  const investigating=visible.filter(b=>b.status==='investigating').length;
  const weekAgo=Date.now()-7*86400000;
  const fixedThisWeek=visible.filter(b=>b.status==='fixed'&&(b.resolvedAt||0)>weekAgo).length;
  const stats=`<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin-bottom:20px" class="bug-stats-strip">
    <div class="card" style="padding:14px;background:var(--accent-urgent-soft)"><div style="font-size:11px;text-transform:uppercase;color:var(--accent-urgent);letter-spacing:.06em">🔴 Critical</div><div style="font-size:25px;font-weight:700;color:var(--accent-urgent);margin-top:4px">${critical}</div></div>
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">🟠 High</div><div style="font-size:25px;font-weight:700;margin-top:4px">${high}</div></div>
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">🟡 Open</div><div style="font-size:25px;font-weight:700;margin-top:4px">${open.length}</div></div>
    <div class="card" style="padding:14px;background:var(--accent-success-soft)"><div style="font-size:11px;text-transform:uppercase;color:var(--accent-success);letter-spacing:.06em">✅ Fixed (week)</div><div style="font-size:25px;font-weight:700;color:var(--accent-success);margin-top:4px">${fixedThisWeek}</div></div>
    <div class="card" style="padding:14px"><div style="font-size:11px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">Total</div><div style="font-size:25px;font-weight:700;margin-top:4px">${visible.length}</div></div>
  </div>`;

  // Tabs (owners/managers only — workers don't need Fix Sessions)
  const tabs=isOM?`<div style="display:flex;gap:4px;border-bottom:1px solid var(--border);margin-bottom:16px">
    <button onclick="window.bugSetTab('bugs')" style="padding:10px 16px;background:none;border:none;border-bottom:2px solid ${_bugTab==='bugs'?'var(--text)':'transparent'};font-weight:${_bugTab==='bugs'?'700':'500'};color:${_bugTab==='bugs'?'var(--text)':'var(--muted)'};cursor:pointer;font-family:inherit;font-size:14px">🐛 Bugs</button>
    <button onclick="window.bugSetTab('sessions')" style="padding:10px 16px;background:none;border:none;border-bottom:2px solid ${_bugTab==='sessions'?'var(--text)':'transparent'};font-weight:${_bugTab==='sessions'?'700':'500'};color:${_bugTab==='sessions'?'var(--text)':'var(--muted)'};cursor:pointer;font-family:inherit;font-size:14px">📦 Fix Sessions</button>
  </div>`:'';

  const head=`<div class="page-head" style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px">
    <div>
      <div class="page-title">🐛 Bug Tracker</div>
      <div class="page-sub">${isOM?'Internal bug reports across the app':'Your reported bugs'}</div>
    </div>
    <button class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" onclick="window.openBugReportModal()">+ Report Bug</button>
  </div>
  ${stats}${tabs}`;

  if(isOM&&_bugTab==='sessions')return head+_renderFixSessionsList(visible);

  // Bugs tab
  const filters=['all','open','critical','high','investigating','fixed'];
  const filterLabels={all:'All',open:'Open',critical:'🔴 Critical',high:'🟠 High',investigating:'🔍 Investigating',fixed:'✅ Fixed'};
  const exportableCount=isOM?_getExportableBugs(visible).length:0;
  const exportBtn=isOM?`<button class="btn-outline" onclick="window.exportBugsForFix()" style="display:flex;align-items:center;gap:6px;margin-left:auto;padding:6px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface);font-size:13px;cursor:pointer;font-family:inherit">📤 Export for Fix <span id="export-count-badge" style="background:#E94560;color:white;font-size:11px;padding:2px 6px;border-radius:10px;font-weight:700">${exportableCount}</span></button>`:'';
  const filterBar=`<div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap;align-items:center">
    ${filters.map(f=>`<button class="filter-chip ${_bugFilter===f?'active':''}" onclick="window.bugSetFilter('${f}')">${filterLabels[f]}</button>`).join('')}
    ${exportBtn}
    <select id="bug-sort" onchange="window.bugSetSort(this.value)" style="${isOM?'':'margin-left:auto;'}padding:6px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;background:var(--surface)">
      <option value="severity" ${_bugSort==='severity'?'selected':''}>Sort by Severity</option>
      <option value="newest" ${_bugSort==='newest'?'selected':''}>Newest First</option>
      <option value="oldest" ${_bugSort==='oldest'?'selected':''}>Oldest First</option>
      <option value="upvotes" ${_bugSort==='upvotes'?'selected':''}>Most Reported</option>
    </select>
  </div>`;
  return head+filterBar+`<div id="bug-list">${_renderBugList(visible)}</div>`;
}

// Bugs eligible for export = currently filtered visible bugs, excluding fixed/wont-fix/duplicate
function _getExportableBugs(visible){
  let list=(visible||allBugs).slice();
  if(_bugFilter==='open')list=list.filter(b=>b.status==='open'||b.status==='investigating');
  else if(_bugFilter==='critical')list=list.filter(b=>b.severity==='critical');
  else if(_bugFilter==='high')list=list.filter(b=>b.severity==='high');
  else if(_bugFilter==='investigating')list=list.filter(b=>b.status==='investigating');
  else if(_bugFilter==='fixed')list=list.filter(b=>b.status==='fixed');
  return list.filter(b=>b.status!=='fixed'&&b.status!=='wont-fix'&&b.status!=='duplicate');
}

window.bugSetTab=function(t){
  _bugTab=t;
  const m=document.getElementById('main-content');
  if(m)m.innerHTML=renderBugTrackerPage();
};

function _renderBugList(visible){
  let list=visible.slice();
  if(_bugFilter==='open')list=list.filter(b=>b.status==='open'||b.status==='investigating');
  else if(_bugFilter==='critical')list=list.filter(b=>b.severity==='critical');
  else if(_bugFilter==='high')list=list.filter(b=>b.severity==='high');
  else if(_bugFilter==='investigating')list=list.filter(b=>b.status==='investigating');
  else if(_bugFilter==='fixed')list=list.filter(b=>b.status==='fixed');
  const sevRank={critical:0,high:1,medium:2,low:3};
  if(_bugSort==='severity')list.sort((a,b)=>(sevRank[a.severity]??99)-(sevRank[b.severity]??99)||(b.reportedAt||0)-(a.reportedAt||0));
  else if(_bugSort==='newest')list.sort((a,b)=>(b.reportedAt||0)-(a.reportedAt||0));
  else if(_bugSort==='oldest')list.sort((a,b)=>(a.reportedAt||0)-(b.reportedAt||0));
  else if(_bugSort==='upvotes')list.sort((a,b)=>(b.upvotes?.length||0)-(a.upvotes?.length||0));
  if(!list.length)return'<div class="empty">No bugs match this filter.</div>';
  return list.map(b=>_bugCardHTML(b)).join('');
}

function _bugCardHTML(b){
  const sevColor={critical:'var(--accent-urgent)',high:'#C2410C',medium:'var(--accent-warning)',low:'var(--accent-success)'}[b.severity]||'var(--muted)';
  const sevIcon={critical:'🔴',high:'🟠',medium:'🟡',low:'🟢'}[b.severity]||'⚪';
  const expanded=!!_bugExpanded[b._id];
  const upCount=Array.isArray(b.upvotes)?b.upvotes.length:0;
  const upActive=Array.isArray(b.upvotes)&&b.upvotes.includes(session.u);
  const isOM=session&&['owner','manager'].includes(session.role);
  const comments=Array.isArray(b.comments)?b.comments:[];
  const commentsHTML=comments.length?comments.map(c=>`<div style="background:var(--surface-2);padding:8px 10px;border-radius:6px;margin-bottom:4px"><div style="font-size:12px;color:var(--muted)">${c.by||'—'} · ${_hrmTimeAgo(c.at)}</div><div style="font-size:14px;margin-top:2px">${(c.text||'').replace(/[<>]/g,'')}</div></div>`).join(''):'';
  const screenshotHTML=b.screenshotUrl?`<div style="margin-bottom:14px"><img src="${b.screenshotUrl}" style="max-width:100%;border-radius:8px;border:1px solid var(--border);cursor:pointer" onclick="window.open('${b.screenshotUrl}','_blank')"></div>`:'';
  const expectedHTML=b.expectedBehavior?`<div style="margin-bottom:14px"><div style="font-size:12px;text-transform:uppercase;color:var(--muted);margin-bottom:4px">Expected</div><div style="font-size:15px">${(b.expectedBehavior||'').replace(/[<>]/g,'')}</div></div>`:'';
  // Auto-fix detection — show badge if any comment starts with [CLAUDE_CODE_FIXED]
  const ccComment=comments.find(c=>(c.text||'').startsWith('[CLAUDE_CODE_FIXED]'));
  const ccBadge=ccComment?`<div style="background:var(--accent-success-soft);padding:8px 12px;border-radius:6px;font-size:13px;color:var(--accent-success);display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap">
    <span>🤖 Fixed by Claude Code · ${_hrmTimeAgo(ccComment.at)}</span>
    ${b.verified?`<span style="background:#1D9E75;color:white;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700">VERIFIED</span>`:(isOM?`<button class="btn-sm" style="margin-left:auto" onclick="event.stopPropagation();window.verifyFix('${b._id}')">Verify Fix</button>`:'')}
  </div>`:'';
  const ownerActions=isOM?`<div style="display:flex;gap:6px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border);margin-top:10px">
    <button class="btn-outline" style="font-size:12px;padding:5px 10px" onclick="window.bugAssign('${b._id}')">📌 Assign</button>
    <button class="btn-outline" style="font-size:12px;padding:5px 10px" onclick="window.bugUpdateStatus('${b._id}','investigating')">🔍 Investigating</button>
    <button class="btn-outline" style="font-size:12px;padding:5px 10px;color:var(--accent-success);border-color:var(--accent-success)" onclick="window.bugUpdateStatus('${b._id}','fixed')">✅ Mark Fixed</button>
    <button class="btn-outline" style="font-size:12px;padding:5px 10px" onclick="window.bugUpdateStatus('${b._id}','wont-fix')">❌ Won't Fix</button>
    <button class="btn-outline" style="font-size:12px;padding:5px 10px" onclick="window.bugMarkDuplicate('${b._id}')">🔗 Duplicate</button>
  </div>`:'';
  return`<div class="card bug-card ${expanded?'expanded':''}" style="padding:16px;margin-bottom:10px;border-left:3px solid ${sevColor}" id="bug-card-${b._id}">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;cursor:pointer;gap:10px;flex-wrap:wrap" onclick="window.bugToggleCard('${b._id}')">
      <div style="flex:1;min-width:200px">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span class="severity-badge ${b.severity}">${sevIcon} ${b.severity}</span>
          <span class="bug-status-badge ${b.status}">${b.status}</span>
          <span class="bug-cat-badge">${b.category||'other'}</span>
        </div>
        <div style="font-weight:600;font-size:16px;margin-top:8px">${(b.title||'').replace(/[<>]/g,'')}</div>
        <div style="font-size:13px;color:var(--muted);margin-top:4px">Reported by ${b.reporterName||'—'} (${b.reporterRole||'—'}) · ${_hrmTimeAgo(b.reportedAt)} · on <strong>${b.pageWhereOccurred||'—'}</strong></div>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <button onclick="event.stopPropagation();window.bugUpvote('${b._id}')" style="background:${upActive?'var(--accent-success-soft)':'var(--surface)'};border:1px solid ${upActive?'var(--accent-success)':'var(--border)'};border-radius:20px;padding:4px 10px;font-size:13px;cursor:pointer;color:${upActive?'var(--accent-success)':'var(--text)'}">👍 ${upCount}</button>
        <span class="bug-arrow">▼</span>
      </div>
    </div>
    <div class="bug-card-expanded" style="display:${expanded?'block':'none'};margin-top:16px;padding-top:16px;border-top:1px solid var(--border)">
      ${ccBadge}
      <div style="margin-bottom:14px"><div style="font-size:12px;text-transform:uppercase;color:var(--muted);margin-bottom:4px">Description</div><div style="font-size:15px">${(b.description||'(none)').replace(/[<>]/g,'')}</div></div>
      ${expectedHTML}
      ${screenshotHTML}
      ${b.assignedTo?`<div style="font-size:13px;color:var(--muted);margin-bottom:8px">Assigned to: <strong>${b.assignedTo}</strong></div>`:''}
      ${b.resolution?`<div style="font-size:13px;color:var(--accent-success);margin-bottom:8px">Resolution: ${(b.resolution||'').replace(/[<>]/g,'')}</div>`:''}
      ${b.duplicateOfBugId?`<div style="font-size:13px;color:var(--muted);margin-bottom:8px">Duplicate of: ${b.duplicateOfBugId}</div>`:''}
      ${comments.length?`<div style="margin-bottom:10px"><div style="font-size:12px;text-transform:uppercase;color:var(--muted);margin-bottom:6px">Comments (${comments.length})</div>${commentsHTML}</div>`:''}
      <div style="display:flex;gap:6px;margin-bottom:10px">
        <input type="text" id="bug-comment-${b._id}" placeholder="Add comment…" style="flex:1;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:14px;background:var(--surface-2)">
        <button class="btn-outline" style="font-size:13px;padding:6px 14px" onclick="window.bugAddComment('${b._id}')">Send</button>
      </div>
      ${ownerActions}
    </div>
  </div>`;
}

window.bugSetFilter=function(f){_bugFilter=f;const m=document.getElementById('main-content');if(m)m.innerHTML=renderBugTrackerPage();};
window.bugSetSort=function(s){_bugSort=s;const m=document.getElementById('main-content');if(m)m.innerHTML=renderBugTrackerPage();};

window.bugToggleCard=function(id){
  _bugExpanded[id]=!_bugExpanded[id];
  const card=document.getElementById('bug-card-'+id);
  if(card)card.classList.toggle('expanded',_bugExpanded[id]);
};

// Changes one list on a bug report (comments, upvotes) starting from the list as it is on the server, never this page's copy: that one can be old, and writing it back removed what others had added.
async function _bugListChange(id,field,change){
  return runTransaction(db,async tx=>{
    const ref=doc(db,'bug_reports',id),snap=await tx.get(ref);
    if(!snap.exists())throw new Error('this report no longer exists');
    const cur=snap.data()[field],next=change(Array.isArray(cur)?cur.slice():[]);
    tx.update(ref,{[field]:next});
    return next;
  });
}
window.bugUpvote=async function(id){
  const b=allBugs.find(x=>x._id===id);if(!b)return;
  const me=session.u,on=!(Array.isArray(b.upvotes)&&b.upvotes.includes(me));
  try{
    b.upvotes=await _bugListChange(id,'upvotes',ups=>{const rest=ups.filter(x=>x!==me);return on?rest.concat(me):rest;});
    if(currentPage==='bug-tracker'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderBugTrackerPage();}
  }catch(e){showToast('Upvote failed: '+e.message,true);}
};

window.bugAddComment=async function(id){
  const input=document.getElementById('bug-comment-'+id);
  const text=input?.value?.trim()||'';
  if(!text)return;
  const b=allBugs.find(x=>x._id===id);if(!b)return;
  const mine={by:session.name,at:Date.now(),text};
  try{
    b.comments=await _bugListChange(id,'comments',list=>list.concat(mine));
    if(input)input.value='';
    // Notify the original reporter (unless they're the commenter)
    if(b.reportedBy&&b.reportedBy!==session.u&&typeof _hrmNotify==='function'){
      await _hrmNotify({
        type:'bug_comment',
        title:'New comment on your bug report',
        message:`${session.name}: "${text.slice(0,160)}"`,
        forUser:b.reportedBy,
        relatedTo:id,
        priority:'normal',
        actionUrl:'bug-tracker'
      });
    }
    if(currentPage==='bug-tracker'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderBugTrackerPage();_bugExpanded[id]=true;const c=document.getElementById('bug-card-'+id);if(c)c.classList.add('expanded');}
  }catch(e){showToast('Comment failed: '+e.message,true);}
};

window.bugAssign=async function(id){
  if(!session||!['owner','manager'].includes(session.role))return showToast('Owners/managers only.',true);
  const b=allBugs.find(x=>x._id===id);if(!b)return;
  const who=prompt('Assign this bug to (username):',b.assignedTo||'');
  if(who==null)return;
  try{
    await updateDoc(doc(db,'bug_reports',id),{assignedTo:who.trim()});
    b.assignedTo=who.trim();
    await logActivity('Bug assigned',`${b.title} → ${who.trim()}`);
    showToast('Assigned ✓');
    if(currentPage==='bug-tracker'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderBugTrackerPage();_bugExpanded[id]=true;}
  }catch(e){showToast('Assign failed: '+e.message,true);}
};

window.bugUpdateStatus=async function(id,newStatus){
  if(!session||!['owner','manager'].includes(session.role))return showToast('Owners/managers only.',true);
  const b=allBugs.find(x=>x._id===id);if(!b)return;
  let resolution='';
  if(newStatus==='fixed'||newStatus==='wont-fix'){
    resolution=prompt(newStatus==='fixed'?'What was fixed? (optional)':'Reason for not fixing? (optional)','')||'';
  }
  const update={status:newStatus};
  if(newStatus==='fixed'){update.resolvedBy=session.name;update.resolvedAt=Date.now();update.resolution=resolution;}
  else if(newStatus==='wont-fix'){update.resolution=resolution;update.resolvedBy=session.name;update.resolvedAt=Date.now();}
  try{
    await updateDoc(doc(db,'bug_reports',id),update);
    Object.assign(b,update);
    // Notify reporter
    if(b.reportedBy&&typeof _hrmNotify==='function'){
      const titles={investigating:'Your bug is being investigated',fixed:'Your bug has been fixed! ✅',"wont-fix":'Your bug report has been reviewed','open':'Your bug was reopened'};
      await _hrmNotify({
        type:'bug_status',
        title:titles[newStatus]||`Bug status: ${newStatus}`,
        message:`"${b.title}" — ${newStatus}${resolution?'. '+resolution:''}`,
        forUser:b.reportedBy,
        relatedTo:id,
        priority:newStatus==='fixed'?'normal':'normal',
        actionUrl:'bug-tracker'
      });
    }
    await logActivity('Bug '+newStatus,`${b.title}${resolution?' · '+resolution:''}`);
    showToast(`Marked ${newStatus} ✓`);
    if(typeof _populateOwnerBugBanner==='function')_populateOwnerBugBanner();
    if(currentPage==='bug-tracker'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderBugTrackerPage();}
  }catch(e){showToast('Update failed: '+e.message,true);}
};

window.bugMarkDuplicate=async function(id){
  if(!session||!['owner','manager'].includes(session.role))return showToast('Owners/managers only.',true);
  const b=allBugs.find(x=>x._id===id);if(!b)return;
  const dup=prompt('Duplicate of which bug ID?','');
  if(!dup||!dup.trim())return;
  try{
    await updateDoc(doc(db,'bug_reports',id),{status:'duplicate',duplicateOfBugId:dup.trim(),resolvedBy:session.name,resolvedAt:Date.now()});
    Object.assign(b,{status:'duplicate',duplicateOfBugId:dup.trim(),resolvedBy:session.name,resolvedAt:Date.now()});
    await logActivity('Bug marked duplicate',`${b.title} → ${dup.trim()}`);
    showToast('Marked duplicate ✓');
    if(typeof _populateOwnerBugBanner==='function')_populateOwnerBugBanner();
    if(currentPage==='bug-tracker'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderBugTrackerPage();}
  }catch(e){showToast('Failed: '+e.message,true);}
};

// ── Owner dashboard widget — critical bugs banner + general bug card ──
function _populateOwnerBugBanner(){
  if(!session||session.role!=='owner')return;
  const wrap=document.getElementById('owner-bug-banner');
  if(!wrap)return;
  const openBugs=allBugs.filter(b=>b.status==='open'||b.status==='investigating');
  const openCritical=openBugs.filter(b=>b.severity==='critical').length;
  const exportable=openBugs.filter(b=>!b.exportedForFix||b.status==='open').length;
  let html='';
  if(openCritical>0){
    html+=`<div class="card" style="padding:14px;margin-bottom:14px;background:var(--accent-urgent-soft);border-left:3px solid var(--accent-urgent);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <div>
        <div style="font-size:12px;text-transform:uppercase;color:var(--accent-urgent);letter-spacing:.06em;font-weight:700">⚠ Critical Bugs Open</div>
        <div style="font-size:17px;font-weight:700;margin-top:2px">${openCritical} critical bug${openCritical===1?'':'s'} need attention</div>
      </div>
      <button class="btn-primary" style="background:var(--accent-urgent);width:auto;padding:8px 16px;margin-top:0" onclick="window.showPage('bug-tracker')">View →</button>
    </div>`;
  }
  if(openBugs.length>0){
    const showExport=openBugs.length>=5;
    html+=`<div class="card" style="padding:14px;margin-bottom:16px;background:var(--surface-2)">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div>
          <div style="font-size:12px;text-transform:uppercase;color:var(--muted);letter-spacing:.06em">🐛 Bug Tracker</div>
          <div style="font-size:15px;font-weight:600;margin-top:4px">${openBugs.length} open bug${openBugs.length===1?'':'s'} · ${exportable} ready to export</div>
        </div>
        <div style="display:flex;gap:6px">
          <button class="btn-sm" onclick="window.showPage('bug-tracker')">View All</button>
          ${showExport?`<button class="btn-primary btn-sm" style="padding:5px 10px;font-size:12px;width:auto;margin-top:0" onclick="window.showPage('bug-tracker');setTimeout(()=>window.exportBugsForFix(),50)">Export Now</button>`:''}
        </div>
      </div>
    </div>`;
  }
  wrap.innerHTML=html;
}

// ───────────────────────────────────────────────────────────
// Bug Export & Batch Fix Workflow
// ───────────────────────────────────────────────────────────

window.exportBugsForFix=function(){
  if(!session||!['owner','manager'].includes(session.role))return showToast('Owners/managers only.',true);
  // Initialize filter state from defaults if first time
  if(!_bugExportSeverities)_bugExportSeverities=new Set(['critical','high','medium']);
  if(!_bugExportCategories)_bugExportCategories=new Set(['ui','data','permission','calculation']);
  document.getElementById('hrm-modal-back')?.remove();
  const back=document.createElement('div');
  back.className='hrm-modal-back';back.id='hrm-modal-back';
  back.onclick=ev=>{if(ev.target===back)window.closeBugExportModal();};
  back.innerHTML=_bugExportModalShell();
  document.body.appendChild(back);
  _bugExportRefreshPreview();
};

window.closeBugExportModal=function(){
  document.getElementById('hrm-modal-back')?.remove();
};

function _bugExportModalShell(){
  return`<div class="hrm-modal" onclick="event.stopPropagation()" style="max-width:700px;border-radius:12px;padding:0;overflow:hidden;max-height:90vh;display:flex;flex-direction:column">
    <div style="background:#1A1A2E;color:white;padding:16px 20px;display:flex;justify-content:space-between;align-items:center">
      <div>
        <div style="font-size:12px;letter-spacing:.06em;opacity:.6">EXPORT BUGS FOR CLAUDE CODE</div>
        <h3 id="export-modal-count" style="margin:4px 0 0;font-size:19px;font-weight:700">— bugs ready to fix</h3>
      </div>
      <button onclick="window.closeBugExportModal()" style="background:none;border:none;color:white;font-size:25px;cursor:pointer;line-height:1">×</button>
    </div>
    <div style="padding:20px;flex:1;overflow-y:auto">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:16px">
        <div>
          <label style="font-size:12px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">Severity to include</label>
          <div style="display:flex;gap:10px;margin-top:6px;flex-wrap:wrap;font-size:13px">
            ${[['critical','🔴 Critical'],['high','🟠 High'],['medium','🟡 Medium'],['low','🟢 Low']].map(([v,lab])=>`<label style="cursor:pointer;display:inline-flex;align-items:center;gap:4px"><input type="checkbox" ${_bugExportSeverities.has(v)?'checked':''} onchange="window._bugExportToggleSev('${v}',this.checked)"> ${lab}</label>`).join('')}
          </div>
        </div>
        <div>
          <label style="font-size:12px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">Categories</label>
          <div style="display:flex;gap:10px;margin-top:6px;flex-wrap:wrap;font-size:13px">
            ${[['ui','UI'],['data','Data'],['permission','Permission'],['calculation','Calculation'],['missing-feature','Features'],['other','Other']].map(([v,lab])=>`<label style="cursor:pointer;display:inline-flex;align-items:center;gap:4px"><input type="checkbox" ${_bugExportCategories.has(v)?'checked':''} onchange="window._bugExportToggleCat('${v}',this.checked)"> ${lab}</label>`).join('')}
          </div>
        </div>
      </div>
      <div style="margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <label style="font-size:12px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">Generated Claude Code Prompt</label>
          <button class="btn-sm" onclick="window.copyExportText()">📋 Copy</button>
        </div>
        <textarea id="export-output" rows="20" readonly style="width:100%;padding:12px;border:1px solid var(--border);border-radius:6px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;background:var(--surface-2);color:var(--text);resize:vertical;line-height:1.5"></textarea>
      </div>
      <div style="background:var(--accent-warning-soft);padding:10px 12px;border-radius:6px;font-size:13px;color:var(--accent-warning);line-height:1.5">
        💡 <strong>How to use:</strong> Click "Copy & Mark as Exported", then paste into a fresh Claude Code session. Claude Code will fix the bugs in batches and auto-mark them as fixed in your bug tracker.
      </div>
    </div>
    <div style="padding:16px 20px;border-top:1px solid var(--border);background:var(--surface-2);display:flex;gap:10px">
      <button class="btn-outline" style="flex:1" onclick="window.closeBugExportModal()">Cancel</button>
      <button class="btn-primary" style="flex:2;width:auto;margin-top:0;padding:10px" onclick="window.copyAndMarkExported()">📋 Copy &amp; Mark as Exported</button>
    </div>
  </div>`;
}

window._bugExportToggleSev=function(v,on){
  if(on)_bugExportSeverities.add(v); else _bugExportSeverities.delete(v);
  _bugExportRefreshPreview();
};
window._bugExportToggleCat=function(v,on){
  if(on)_bugExportCategories.add(v); else _bugExportCategories.delete(v);
  _bugExportRefreshPreview();
};

function _bugExportRefreshPreview(){
  const bugs=getFilteredBugsForExport();
  const txt=document.getElementById('export-output');
  if(txt)txt.value=generateExportText(bugs);
  const cnt=document.getElementById('export-modal-count');
  if(cnt)cnt.textContent=`${bugs.length} open bug${bugs.length===1?'':'s'} ready to fix`;
}

function getFilteredBugsForExport(){
  return allBugs.filter(b=>
    (b.status==='open'||b.status==='investigating')&&
    _bugExportSeverities.has(b.severity)&&
    _bugExportCategories.has(b.category||'other')
  );
}

function generateExportText(bugs){
  let txt=`# GROOVY OPERATIONS — BATCH BUG FIX SESSION
Generated: ${new Date().toLocaleString()}
Repo: afnanbit2-bit/Groovy-Operations
Total bugs: ${bugs.length}

## INSTRUCTIONS FOR CLAUDE CODE

You are fixing ${bugs.length} bugs in index.html. Follow this exact protocol:

1. **Read index.html FULLY** before making any changes
2. **Group bugs by module** (PO, HRM, Store, Gate Pass, Attendance, etc.)
3. **Fix one module at a time** — small targeted edits, not rewrites
4. **After each fix**, update the bug document in Firestore collection \`bug_reports\`:
   - Set \`status: "fixed"\`
   - Set \`resolvedBy: "claude-code"\`
   - Set \`resolvedAt: <ISO timestamp>\`
   - Add to \`comments\` array: { by: "claude-code", at: "<ISO>", text: "[CLAUDE_CODE_FIXED] <description of fix>" }
   - Set \`resolution: <what was changed>\`
5. **Commit per module** with message: "Fix bugs: <module name> (<count> bugs)"
6. **Push to main** at the end
7. **Skip bugs you cannot safely fix** — leave their status as "open" and add a comment explaining why

## SEVERITY ORDER
Fix in this order: critical → high → medium → low

## CRITICAL RULES
- Do NOT rewrite existing functions — modify them surgically
- Do NOT remove features
- Do NOT change Firestore schema unless a bug requires it
- Do NOT change Firebase config
- Test mental model: "Will this break X feature that already works?"
- If unsure, skip and comment instead of breaking things

---

## BUGS TO FIX (${bugs.length} total)

`;
  if(bugs.length===0){
    txt+=`\n_No bugs match the current filter. Adjust severity/category checkboxes to include more bugs._\n`;
    return txt;
  }
  const modules=groupBugsByModule(bugs);
  for(const [moduleName,moduleBugs] of Object.entries(modules)){
    txt+=`\n### MODULE: ${moduleName} (${moduleBugs.length} bug${moduleBugs.length===1?'':'s'})\n\n`;
    moduleBugs.forEach(bug=>{
      txt+=`---\n\n`;
      txt+=`**Bug ID:** ${bug._id||bug.id||'—'}\n`;
      txt+=`**Severity:** ${(bug.severity||'medium').toUpperCase()}\n`;
      txt+=`**Category:** ${bug.category||'other'}\n`;
      txt+=`**Page:** ${bug.pageWhereOccurred||'—'}\n`;
      txt+=`**Reported by:** ${bug.reporterName||'—'} (${bug.reporterRole||'—'})\n`;
      txt+=`**Device:** ${bug.deviceType||'—'}\n\n`;
      txt+=`**Title:** ${bug.title||'(no title)'}\n\n`;
      if(bug.description)txt+=`**What happened:**\n${bug.description}\n\n`;
      if(bug.expectedBehavior)txt+=`**Expected:**\n${bug.expectedBehavior}\n\n`;
      if(bug.screenshotUrl)txt+=`**Screenshot:** ${bug.screenshotUrl}\n\n`;
      if(Array.isArray(bug.upvotes)&&bug.upvotes.length>0)txt+=`**Reported by ${bug.upvotes.length} other user${bug.upvotes.length===1?'':'s'}**\n\n`;
      if(Array.isArray(bug.comments)&&bug.comments.length>0){
        txt+=`**Comments:**\n`;
        bug.comments.forEach(c=>{txt+=`- ${c.by||'—'}: ${c.text||''}\n`;});
        txt+=`\n`;
      }
    });
  }
  txt+=`\n---\n\n## END OF BUG LIST\n\nProceed module by module. Mark each bug as fixed in Firestore as you go. Commit and push when complete.\n`;
  return txt;
}

function groupBugsByModule(bugs){
  const modules={'PO Management':[],'HRM':[],'Store':[],'Gate Pass':[],'Attendance':[],'Embellishments':[],'Other':[]};
  bugs.forEach(bug=>{
    const page=(bug.pageWhereOccurred||'').toLowerCase();
    if(page.includes('attendance'))modules['Attendance'].push(bug);
    else if(page.includes('po')||page.includes('stage work'))modules['PO Management'].push(bug);
    else if(page.includes('hrm')||page.includes('payroll')||page.includes('employee')||page.includes('advance')||page.includes('loan')||page.includes('policy')||page.includes('my work')||page.includes('worker me'))modules['HRM'].push(bug);
    else if(page.includes('store')||page.includes('inventory')||page.includes('trim'))modules['Store'].push(bug);
    else if(page.includes('gate'))modules['Gate Pass'].push(bug);
    else if(page.includes('embellishment')||page.includes('printing')||page.includes('recipe')||page.includes('observer')||page.includes('qc')||page.includes('billing')||page.includes('color library'))modules['Embellishments'].push(bug);
    else modules['Other'].push(bug);
  });
  Object.keys(modules).forEach(k=>{if(modules[k].length===0)delete modules[k];});
  return modules;
}

window.copyExportText=async function(){
  const txt=document.getElementById('export-output')?.value||'';
  if(!txt)return showToast('Nothing to copy.',true);
  try{
    await navigator.clipboard.writeText(txt);
    showToast('Copied to clipboard ✓');
  }catch(e){showToast('Copy failed: '+e.message,true);}
};

window.copyAndMarkExported=async function(){
  const txt=document.getElementById('export-output')?.value||'';
  const bugs=getFilteredBugsForExport();
  if(bugs.length===0)return showToast('No bugs match filter.',true);
  try{await navigator.clipboard.writeText(txt);}
  catch(e){showToast('Copy failed: '+e.message+' — bugs not marked.',true);return;}
  const exportSession='export-'+Date.now();
  const exportedAt=new Date().toISOString();
  try{
    const batch=writeBatch(db);
    bugs.forEach(bug=>{
      const ref=doc(db,'bug_reports',bug._id);
      batch.update(ref,{
        exportedForFix:true,
        exportedAt,
        exportSession,
        exportedBy:session.name,
        status:'investigating'
      });
    });
    await batch.commit();
    bugs.forEach(bug=>{
      Object.assign(bug,{exportedForFix:true,exportedAt,exportSession,exportedBy:session.name,status:'investigating'});
    });
    await logActivity('Bugs exported for fix',`${bugs.length} bugs · session ${exportSession}`);
    showToast(`Copied ${bugs.length} bug${bugs.length===1?'':'s'} to clipboard. Paste into Claude Code now.`);
    window.closeBugExportModal();
    if(currentPage==='bug-tracker'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderBugTrackerPage();}
    if(typeof _populateOwnerBugBanner==='function')_populateOwnerBugBanner();
  }catch(e){showToast('Mark-exported failed: '+e.message,true);}
};

// ── Verify a Claude-Code-fixed bug ──
window.verifyFix=async function(id){
  if(!session||!['owner','manager'].includes(session.role))return showToast('Owners/managers only.',true);
  const b=allBugs.find(x=>x._id===id);if(!b)return;
  const ok=confirm(`Verify the fix for "${b.title}"?\n\nClick OK if the fix works.\nClick Cancel to reopen the bug.`);
  if(ok){
    try{
      await updateDoc(doc(db,'bug_reports',id),{verified:true,verifiedBy:session.name,verifiedAt:Date.now()});
      Object.assign(b,{verified:true,verifiedBy:session.name,verifiedAt:Date.now()});
      await logActivity('Bug fix verified',b.title);
      showToast('Verified ✓');
    }catch(e){return showToast('Verify failed: '+e.message,true);}
  } else {
    const reason=prompt('Why is the fix not working?','')||'';
    try{
      const comments=Array.isArray(b.comments)?b.comments.slice():[];
      comments.push({by:session.name,at:Date.now(),text:`[VERIFY FAILED] ${reason||'Fix did not work'}`});
      await updateDoc(doc(db,'bug_reports',id),{status:'open',verified:false,resolvedBy:'',resolvedAt:0,resolution:'',comments});
      Object.assign(b,{status:'open',verified:false,resolvedBy:'',resolvedAt:0,resolution:'',comments});
      await logActivity('Bug reopened (verify failed)',`${b.title}${reason?' · '+reason:''}`);
      showToast('Reopened ✓');
    }catch(e){return showToast('Reopen failed: '+e.message,true);}
  }
  if(currentPage==='bug-tracker'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderBugTrackerPage();}
};

// ── Fix Sessions tab ──
function _renderFixSessionsList(visible){
  const sessionsMap={};
  allBugs.forEach(b=>{
    if(!b.exportSession)return;
    const s=sessionsMap[b.exportSession]||(sessionsMap[b.exportSession]={id:b.exportSession,exportedAt:b.exportedAt||'',exportedBy:b.exportedBy||'',bugs:[]});
    s.bugs.push(b);
  });
  const sessions=Object.values(sessionsMap).sort((a,b)=>(b.exportedAt||'').localeCompare(a.exportedAt||''));
  if(sessions.length===0){
    return`<div class="empty" style="padding:30px;text-align:center;color:var(--muted)">
      <div style="font-size:33px;margin-bottom:8px">📦</div>
      No fix sessions yet.<br>
      <div style="font-size:13px;margin-top:6px">Click "Export for Fix" on the Bugs tab to create your first session.</div>
    </div>`;
  }
  return sessions.map(s=>{
    const total=s.bugs.length;
    const fixedByCC=s.bugs.filter(b=>b.status==='fixed'&&Array.isArray(b.comments)&&b.comments.some(c=>(c.text||'').startsWith('[CLAUDE_CODE_FIXED]'))).length;
    const fixedAny=s.bugs.filter(b=>b.status==='fixed').length;
    const rate=total?Math.round(fixedAny/total*100):0;
    const barColor=rate>=70?'#1D9E75':(rate>=40?'#C2841A':'#E94560');
    const dt=s.exportedAt?new Date(s.exportedAt).toLocaleString():'—';
    return`<div class="card" style="padding:16px;margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
        <div>
          <div style="font-weight:600;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:14px">${s.id}</div>
          <div style="font-size:13px;color:var(--muted);margin-top:2px">Exported ${dt}${s.exportedBy?' · by '+s.exportedBy:''} · ${total} bug${total===1?'':'s'} · ${fixedByCC} fixed by Claude Code</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:25px;font-weight:700;color:${barColor}">${rate}%</div>
          <div style="font-size:12px;color:var(--muted)">Fix rate</div>
        </div>
      </div>
      <div style="margin-top:10px;background:var(--surface-2);height:6px;border-radius:3px;overflow:hidden">
        <div style="background:${barColor};height:100%;width:${rate}%"></div>
      </div>
    </div>`;
  }).join('');
}


// ── App bootstrap (called by index.html module after Firebase bridge) ──
// These blocks were hoisted out of their original positions because they
// execute at load time and depend on cross-file load order / Firebase.
// == QA harness write guard (17 Dec 2026, Ammar approved) ==
// The QA account (claude@groovy.op) may SEE every page, so its session is owner-styled (js/auth.js
// _gvSessionFrom) and every owner-only button renders. This makes the buttons harmless instead of letting them
// reach the network and come back as a rules refusal. A CONVENIENCE: firestore.rules is the real fence and stays
// exactly as it was. Installed by startApp for the harness only (nobody else's writes are touched), and every
// wrapper re-checks isQaSession() at call time. A refused write rejects with code 'permission-denied', the
// same thing the rules would have answered, so existing catch blocks and the Board e2e probes behave the same.
// Collections the rules let the harness WRITE (the Board, Mood Boards, notices for itself) pass straight through
// to the rules; everything else is refused here. A toast ("QA account is read-only") shows at most once per 20 s
// and only for a write somebody just asked for, never for the app's own start-up writes (_gvWriteAmbient).
const _QA_WRITE_OK_ROOTS=['board_lists','board_items','mood_boards','hrm_notifications'];
function _qaWritePathOk(path){return _QA_WRITE_OK_ROOTS.indexOf(String(path||'').split('/')[0])>-1;}
/** THE look-only gate (28 Dec 2026). A page, tab or button whose audience is a list of usernames or a role calls this too, so the QA
 *  harness (claude@groovy.op) OPENS it and reads what the rules let it read; it never opens a way to WRITE: the write guard below
 *  and firestore.rules refuse every save. Never add 'claude' to a name list instead. tests/qa-look-everywhere.test.js fails a page that leaves it out. */
function qaCanLook(){return typeof isQaSession==='function'&&isQaSession()===true;}
function _qaRefPath(ref){try{return (ref&&ref.path)||'';}catch(_){return '';}}
let _qaToastAt=0;
function _qaReadOnlyNotice(){
  const now=Date.now();
  if(now-_qaToastAt<20000||_gvWriteAmbient(now))return;
  _qaToastAt=now;
  try{showToast('QA account is read-only',true);}catch(_){}
}
/** A session still carrying the raw USER_DEFS role 'qa' (only a test builds one: the three sign-in sites go through
 *  _gvSessionFrom) is made the owner-styled, qa:true session in place, so nothing ever sees a half-QA session. */
function _qaNormalizeSession(){
  if(typeof session!=='undefined'&&session&&session.role==='qa'&&session.qa!==true&&typeof _gvSessionFrom==='function')session=_gvSessionFrom(session,session.uid);
}
function _qaDenied(){const e=new Error('QA account is read-only');e.code='permission-denied';return e;}
/** A Firestore REST (or RTDB, or Netlify function) request the harness may not send. Reads that Firestore
 *  spells as a POST (:runQuery and friends) pass; every other non-GET to those hosts is refused. */
function _qaFetchBlocked(url,method){
  const m=String(method||'GET').toUpperCase();
  if(m==='GET'||m==='HEAD'||m==='OPTIONS')return false;
  const u=String(url||'');
  if(/^https?:\/\/(firestore\.googleapis\.com|[^/]*\.firebaseio\.com)\//.test(u)||u.indexOf('/.netlify/functions/')>-1||/^\/.netlify\/functions\//.test(u)){
    // The SDK's own WebChannel (Listen/Write streams) is POST too; its writes are guarded at setDoc & co above, and blocking the channel
    // empties every read (found on the PR preview: every collection came back 0 docs).
    if(u.indexOf('google.firestore.v1.Firestore/')>-1)return false;
    if(/:(runQuery|batchGet|runAggregationQuery|listCollectionIds|listDocuments)(\?|$)/.test(u))return false;
    return true;
  }
  return false;
}
function _gvInstallQaWriteGuard(){
  if(typeof window==='undefined'||window.__qaWriteGuard)return;
  window.__qaWriteGuard=true;
  const W=window,isQa=()=>typeof isQaSession==='function'&&isQaSession();
  const refuse=()=>{_qaReadOnlyNotice();return Promise.reject(_qaDenied());};
  ['setDoc','updateDoc','addDoc','deleteDoc'].forEach(n=>{
    const o=W[n];if(typeof o!=='function')return;
    W[n]=function(ref){return (!isQa()||_qaWritePathOk(_qaRefPath(ref)))?o.apply(this,arguments):refuse();};
  });
  const wb=W.writeBatch;
  if(typeof wb==='function')W.writeBatch=function(){
    const real=wb.apply(this,arguments);
    if(!isQa())return real;
    let blocked=false;
    const w={
      set(ref){if(_qaWritePathOk(_qaRefPath(ref)))real.set.apply(real,arguments);else blocked=true;return w;},
      update(ref){if(_qaWritePathOk(_qaRefPath(ref)))real.update.apply(real,arguments);else blocked=true;return w;},
      delete(ref){if(_qaWritePathOk(_qaRefPath(ref)))real.delete.apply(real,arguments);else blocked=true;return w;},
      commit(){return blocked?refuse():real.commit();}
    };
    return w;
  };
  const rt=W.runTransaction;
  if(typeof rt==='function')W.runTransaction=function(d,fn){
    if(!isQa()||typeof fn!=='function')return rt.apply(this,arguments);
    const rest=Array.prototype.slice.call(arguments,2);
    return rt.apply(this,[d,function(tx){
      const chk=ref=>{if(!_qaWritePathOk(_qaRefPath(ref))){_qaReadOnlyNotice();throw _qaDenied();}};
      const w={get:function(){return tx.get.apply(tx,arguments);},
        set(ref){chk(ref);tx.set.apply(tx,arguments);return w;},
        update(ref){chk(ref);tx.update.apply(tx,arguments);return w;},
        delete(ref){chk(ref);tx.delete.apply(tx,arguments);return w;}};
      return fn(w);
    }].concat(rest));
  };
  // The REST helpers (store.js, store-accounts.js) and the Netlify functions go through fetch.
  const f=W.fetch;
  if(typeof f==='function')W.fetch=function(input,init){
    if(isQa()){
      const url=typeof input==='string'?input:(input&&input.url)||'';
      const method=(init&&init.method)||(input&&typeof input==='object'&&input.method)||'GET';
      if(_qaFetchBlocked(url,method)){
        _qaReadOnlyNotice();
        return Promise.resolve(new Response(JSON.stringify({error:{code:403,status:'PERMISSION_DENIED',message:'QA account is read-only'}}),{status:403,headers:{'Content-Type':'application/json'}}));
      }
    }
    return f.apply(this,arguments);
  };
}

window.__bootApp=function(){
  // ── Auto-wire the global loaders to every Firestore op ──
  // Writes (setDoc/updateDoc/addDoc/deleteDoc/runTransaction/batch.commit)
  // raise the blocking buffer if slow; reads (getDoc/getDocs) drive the top
  // progress bar. No call site changes needed — every section is covered.
  (function(){
    const wrap=(name,start,stop)=>{const o=window[name];if(typeof o!=='function'||o.__gvWrapped)return;
      const w=function(){start();let r;try{r=o.apply(this,arguments);}catch(e){stop();throw e;}
        return Promise.resolve(r).then(v=>{stop();return v;},e=>{stop();throw e;});};
      w.__gvWrapped=true;window[name]=w;};
    ['setDoc','updateDoc','addDoc','deleteDoc','runTransaction'].forEach(n=>wrap(n,_gvWriteStart,_gvWriteStop));
    ['getDoc','getDocs'].forEach(n=>wrap(n,_gvProgStart,_gvProgStop));
    const wb=window.writeBatch;
    if(typeof wb==='function'&&!wb.__gvWrapped){
      const w=function(){const b=wb.apply(this,arguments);
        if(b&&typeof b.commit==='function'&&!b.commit.__gvWrapped){const oc=b.commit.bind(b);
          const nc=function(){_gvWriteStart();return Promise.resolve(oc()).then(v=>{_gvWriteStop();return v;},e=>{_gvWriteStop();throw e;});};
          nc.__gvWrapped=true;b.commit=nc;}
        return b;};
      w.__gvWrapped=true;window.writeBatch=w;
    }
  })();
  // showPage wrap: pulse the progress bar on nav + auto-load printing data
const _origShowPage=window.showPage;
window.showPage=async function(id){
  _gvProgPulse(500);
  // Auto-load printing data when visiting any printing page
  if(['recipe-directory','recipe-create','recipe-detail','printing-jobs','printing-job-detail','observer-tower','qc-report-page','billing-detail'].includes(id)&&!printingDataLoaded){
    await loadPrintingData();
  }
  return _origShowPage(id);
};
  // toggleNotifPanel wrap: merge HRM notifications into the panel
const _origToggleNotifPanel=window.toggleNotifPanel;
window.toggleNotifPanel=function(){
  const p=document.getElementById('notif-panel');if(!p)return;
  const open=p.style.display==='none'||!p.style.display;
  p.style.display=open?'block':'none';
  _hrmNotifPanelOpen=open;
  if(open)_renderHRMNotifPanel();
};
  // close product / gatepass dropdowns on outside click
document.addEventListener('click',e=>{
  const dd=document.getElementById('po-dropdown');
  if(dd&&!e.target.closest('#po-search')&&!e.target.closest('#po-dropdown'))dd.style.display='none';
  const dd2=document.getElementById('gp-article-dd');
  if(dd2&&!e.target.closest('#gp-article')&&!e.target.closest('#gp-article-dd'))dd2.style.display='none';
});
  // mobile sheet: Escape to close + swipe-down to dismiss
document.addEventListener('keydown',e=>{ if(e.key==='Escape')window.closeMobSheet(); });
  // Backspace guard: in some browsers Backspace outside an editable field
  // triggers "navigate back", which leaves this SPA entirely (looks like the
  // app closing) since we don't push history entries. Allow Backspace only
  // inside editable elements; block it everywhere else, across all pages/tabs.
document.addEventListener('keydown',e=>{
  if(e.key!=='Backspace')return;
  const t=e.target;
  if(!t)return;
  const tag=(t.tagName||'').toLowerCase();
  const editable=t.isContentEditable
    ||tag==='textarea'
    ||tag==='select'
    ||(tag==='input'&&!t.disabled&&!t.readOnly
        // date/checkbox/radio/etc. inputs don't consume Backspace as text,
        // but they also don't navigate back, so treat any <input> as editable
      );
  if(!editable)e.preventDefault();
});
// Swipe-down on handle to dismiss
(function(){
  let startY=null;
  document.addEventListener('touchstart',e=>{
    if(!e.target.classList||!e.target.classList.contains('mob-sheet-handle'))return;
    startY=e.touches[0].clientY;
  },{passive:true});
  document.addEventListener('touchend',e=>{
    if(startY==null)return;
    const endY=(e.changedTouches&&e.changedTouches[0]?.clientY)||startY;
    if(endY-startY>40)window.closeMobSheet();
    startY=null;
  });
})();
  // auth state -> start app / show login
onAuthStateChanged(auth,async user=>{
  if(loginInProgress)return;
  if(user&&!session){
    // Who this is comes from the signed-in EMAIL, and whether to let them
    // straight back in is their Remember-me choice — see
    // _authRestoreDecision (js/auth.js). It used to need sessionStorage,
    // which a phone clears whenever the installed app is closed, so
    // "Remember me" never actually kept anyone signed in.
    let saved=null;try{saved=sessionStorage.getItem('u');}catch(_){}
    let d=(typeof _authRestoreDecision==='function')
      ?_authRestoreDecision(user,saved,_authRead('groovy-keep-signed-in'),_authRead('groovy_remembered_user'))
      :{def:saved?USER_DEFS.find(x=>x.u===saved):null,allow:!!saved,cold:false};
    // Not in USER_DEFS: a sign-up account. Resolved from its own user_accounts
    // doc; same keep-signed-in rule as everyone else. No doc or not active
    // = signed out, exactly like an unknown email.
    if(!d.def&&typeof _gvLoadAccountDef==='function'){
      const sdef=await _gvLoadAccountDef(user);
      if(sdef){
        const keep=_authRead('groovy-keep-signed-in')==='1'||(_authRead('groovy-keep-signed-in')==null&&_authRead('groovy_remembered_user')===sdef.u);
        if(saved&&saved===sdef.u)d={def:sdef,allow:true,cold:false};
        else d={def:sdef,allow:keep,cold:true};
      }
    }
    if(d.def&&d.allow){
      session=(typeof _gvSessionFrom==='function')?_gvSessionFrom(d.def,user.uid):{...d.def,uid:user.uid};
      // A fresh open of a kept session on a phone with the fingerprint lock
      // on: nothing renders until the phone says yes. Waiting on a PERSON
      // is not the network wait that blanked the app once — the lock
      // screen is on screen with a way out.
      if(d.cold&&typeof lockEnabledFor==='function'&&lockEnabledFor(user.uid))_lockShow(session,()=>startApp());
      else startApp();
    }
    else{await signOut(auth);document.getElementById('scr-login').style.display='flex';if(typeof authSignupOnLoginShown==='function')authSignupOnLoginShown();if(typeof _loginAutoFinger==='function')_loginAutoFinger();}
  }else if(!user&&!session){
    document.getElementById('scr-login').style.display='flex';if(typeof authSignupOnLoginShown==='function')authSignupOnLoginShown();
    if(typeof _loginAutoFinger==='function')_loginAutoFinger();
  }else if(session&&typeof _authGone==='function')_authGone();   // the sign-in ended, or came back, under an open app
});
};

/* ── Share a generated file to WhatsApp (Oct 2026) ───────────────────────────
   phShareFile(blob, filename, text) -> 'shared' | 'cancelled' | 'downloaded'
   Phones (navigator.canShare({files}) true): the share sheet, the person picks
   the WhatsApp group. Anywhere else: the file is DOWNLOADED, wa.me opens with
   the caption and a toast says to attach it. Nothing here ever claims a message
   was sent. A cancelled share (AbortError) is silent; any other share error is
   toasted and falls back to the download. */
async function phShareFile(blob, filename, text) {
  const nav = (typeof navigator !== 'undefined') ? navigator : null;
  const _dl = function () {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    if (document.body && document.body.appendChild) document.body.appendChild(a);
    a.click();
    if (a.remove) a.remove();
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 4000);
  };
  let file = null;
  try { file = new File([blob], filename, { type: 'application/pdf' }); } catch (e) { file = null; }
  if (file && nav && typeof nav.share === 'function' && typeof nav.canShare === 'function') {
    let can = false;
    try { can = !!nav.canShare({ files: [file] }); } catch (e) { can = false; }
    if (can) {
      try {
        await nav.share({ files: [file], title: filename, text: text || '' });
        return 'shared';
      } catch (e) {
        if (e && e.name === 'AbortError') return 'cancelled';
        showToast('Could not open the share sheet (' + ((e && e.message) || 'unknown') + ') — PDF saved instead, attach it in the group.', true);
        _dl();
        return 'downloaded';
      }
    }
  }
  _dl();
  try { window.open('https://wa.me/?text=' + encodeURIComponent(text || ''), '_blank'); } catch (e) {}
  showToast('PDF saved — attach it in the group');
  return 'downloaded';
}
window.phShareFile = phShareFile;
