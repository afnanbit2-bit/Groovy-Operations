/* The names job of the Shopify live sync: netlify/lib/sx-catalog.js (docs/claude/shopify-live-sync.md), run against made-up
   products and the fake database of sx-fake.js. NOT proven here: the real shop's answers (test 6.6) and real Firestore. */
'use strict';
const path=require('path'),fs=require('fs'),Module=require('module');
const {suite,ROOT}=require('./harness');
const lib=f=>path.join(ROOT,'netlify/lib',f),FILE=lib('sx-catalog.js'),J=JSON.stringify;
const load0=Module._load;Module._load=function(r,...a){return r==='firebase-admin'?{apps:[1]}:load0.call(this,r,...a);}; // not installed in CI
let S,C,G,F;
for(const k of Object.keys(require.cache))if(/netlify[\\/]lib[\\/](shopify|sx)-/.test(k))delete require.cache[k];
try{G=require(lib('shopify-gql.js'));C=require(lib('sx-count.js'));S=require(lib('sx-sync.js'));F=require('./sx-fake.js');}finally{Module._load=load0;}
const load=src=>{const m=new Module(FILE);m.filename=FILE;m.paths=[];m._compile(src,FILE);return m.exports;};
const written=new Set();
const SUM='shopify_article_summary/',NAMES=SUM+'names',FIRST=SUM+'first';

function world(N,count){
  const w={t:1766700000,list:[],page:null,calls:0},clock={now:()=>w.t,sleep:async s=>{w.t+=s;}};
  w.db=F.fakeDb();
  const post=async(query,v)=>{
    w.calls++;const f=w.page&&w.page(v,w.calls);if(f)return f;
    const i=v.after?+v.after:0,nodes=w.list.slice(i,i+v.first);
    return{data:{productVariants:{nodes:structuredClone(nodes),pageInfo:{hasNextPage:i+v.first<w.list.length,endCursor:String(i+v.first)}}}};
  };
  w.add=(id,title,size,sku,status)=>w.list.push({legacyResourceId:String(id),title:size,sku:sku===undefined?'G-'+id:sku,product:{title,status:status||'ACTIVE'}});
  w.pack=(p,o)=>w.db.doc(p).set({z:C.pack(C.text(o))});
  w.stock=()=>w.pack(S.STOCK,Object.fromEntries(w.list.filter(n=>n.legacyResourceId!==C.TIP).map(n=>[n.legacyResourceId,[1,0]])));
  w.env=()=>({fs:S.store(w.db),clock,cfg:{namesPage:w.first||10},sh:G.shopify({post,clock})});
  w.run=async()=>{w.db.log.length=0;try{return await N.names(w.env());}catch(e){return{error:e.message};}finally{w.db.log.forEach(p=>written.add(p));}};
  w.get=p=>{const d=w.db.data(p);return d&&C.unpack(d.z);};
  w.both=()=>J([w.get(NAMES),w.get(FIRST)]);
  for(let i=0;i<(count===undefined?35:count);i++)w.add(1000+i,'Product '+(i>>2),['S','M','L','XL'][i%4]);
  return w;
}
const httpError=()=>{throw Object.assign(new Error('shopify: HTTP 502'),{retry:true});};

async function halfList(N){ // a list cut after its first page must not replace the whole one
  const w=world(N);await w.stock();await w.run();const was=w.both();
  w.page=v=>({data:{productVariants:{nodes:w.list.slice(0,10),pageInfo:{hasNextPage:false,endCursor:null}}}});
  const r=await w.run();return{r,ok:!!r.error&&w.both()===was&&!w.db.log.length};
}
async function killed(N){ // the process dies before or after any save, or at any page: both records old, or both new
  const out=[];
  for(const [step,arm] of [
    ...[1,2,3,4].map(n=>['page '+n,w=>{w.page=(v,c)=>{if(c===n)throw new Error('KILLED');};}]),
    ['before the save',w=>{w.db.hook=when=>{if(when==='before')throw new Error('KILLED');};}],
    ['after the save',w=>{w.db.hook=when=>{if(when==='after')throw new Error('KILLED');};}]]){
    const w=world(N);await w.stock();await w.run();const was=w.both();
    w.list[0].product.title='Renamed';const clean=world(N);clean.list=w.list;await clean.stock();await clean.run();
    w.calls=0;arm(w);const r=await w.run(),now=w.both();
    const whole=r.error==='KILLED'&&now===(step==='after the save'?clean.both():was);
    w.page=null;w.db.hook=null;await w.run();
    out.push([step,whole&&w.both()===clean.both()]);
  }
  return out;
}

module.exports=async function(){
  const s=suite('sx-catalog');const src=fs.readFileSync(FILE,'utf8'),N=load(src);let w,r,was;
  s.ok('sx-sync.js allows the two records',S.WRITES.some(re=>re.test(NAMES))&&S.WRITES.some(re=>re.test(FIRST)));

  s.section('names and first');
  w=world(N,0);w.add(3,'Denim','30','D-30');w.add(1,'Shirt','Black / S','');w.add(2,'Shirt','Black / M',null);w.add(4,'Old','S','O','ARCHIVED');w.add(5,'New','S','N','DRAFT');w.add(C.TIP,'Tip','Tip');
  r=await w.run();
  s.eq('no stock record yet: nothing asked, nothing written',J([r,w.calls,w.db.log.length]),J([{skipped:'no stock record yet'},0,0]));
  await w.stock();r=await w.run();
  s.eq('active sizes only, no tip, no SKU = empty',J(w.get(NAMES)),J({1:['Shirt','Black / S',''],2:['Shirt','Black / M',''],3:['Denim','30','D-30']}));
  s.eq('no pace yet: by variant number',J(w.get(FIRST)),J([['1','Shirt','Black / S'],['2','Shirt','Black / M'],['3','Denim','30']]));
  s.eq('fields of the records',J([Object.keys(w.db.data(NAMES)).sort(),Object.keys(w.db.data(FIRST)).sort(),w.db.data(NAMES).n]),J([['made','n','z'],['made','z'],3]));
  await w.pack(S.PACE,{3:[0,0,900],2:[0,0,1200],none:[0,0,5000],4:[0,0,4000]});r=await w.run();
  s.eq('highest pace first; only `first` is written',J([w.get(FIRST).map(x=>x[0]),w.db.log]),J([['2','3','1'],[FIRST]]));
  r=await w.run();
  s.eq('nothing new: nothing written',J([r.writes,w.db.log]),J([0,[]]));

  s.section('renamed, new, deleted');
  w=world(N);await w.stock();await w.run();
  w.list[0].product.title='Renamed';w.add(5000,'Brand new','S');await w.run();
  s.eq('new name, new size',J([w.get(NAMES)[1000][0],w.get(NAMES)[5000]]),J(['Renamed',['Brand new','S','G-5000']]));
  w.list.splice(1,1);r=await w.run();
  s.eq('gone in Shopify, still in stock: the old name stays',J([w.get(NAMES)[1001],r.kept]),J([['Product 0','M','G-1001'],1]));
  await w.stock();await w.run();
  s.eq('gone from stock too: gone',w.get(NAMES)[1001],undefined);
  w.list[1].product.status='ARCHIVED';await w.run();
  s.eq('taken off sale: gone',w.get(NAMES)[w.list[1].legacyResourceId],undefined);

  s.section('a page fails, half a list');
  w=world(N);await w.stock();await w.run();was=w.both();w.list[0].product.title='Renamed';
  w.calls=0;w.page=(v,c)=>c===2&&httpError();r=await w.run();
  s.ok('one page fails once: asked again, whole list',!r.error&&w.get(NAMES)[1000][0]==='Renamed'&&Object.keys(w.get(NAMES)).length===35);
  w.list[0].product.title='Again';was=w.both();
  w.page=v=>v.after&&httpError();r=await w.run();
  s.ok('a page that keeps failing: error, old records stay',/502/.test(r.error)&&w.both()===was&&!w.db.log.length);
  w.page=v=>v.after?{data:{productVariants:{nodes:[],pageInfo:{hasNextPage:false}}}}:null;r=await w.run();
  s.ok('an empty page: error, old records stay',/empty page/.test(r.error)&&w.both()===was);
  r=await halfList(N);
  s.ok('a list cut after one page: '+r.r.error,r.ok);

  s.section('killed at each step');
  for(const [step,ok] of await killed(N))s.ok(step+': whole records, and the next run ends the same',ok);

  s.section('3 and 10 times as many sizes');
  const words='Maple Brown Essential Zipper Midnight Washed Baggy Denim Olive Heavy Cotton Oversized Tee Charcoal Relaxed Cargo Stone Pleated Trouser Ivory Knit Polo Rust Corduroy Overshirt'.split(' ');
  let seed=7;const rnd=n=>(seed=(seed*1103515245+12345)%2147483648)%n;
  for(const k of[1,3,10]){
    w=world(N,0);w.first=250;
    for(let i=0,title='';i<2345*k;i++){if(i%4===0)title=Array.from({length:5},()=>words[rnd(words.length)]).join(' ')+' '+rnd(9999);w.add(40000000000000+i*32768+rnd(30000),title,'Black / '+['S','M','L','XL'][i%4],'G'+rnd(99999)+'-'+i%4);}
    await w.stock();r=await w.run();
    const a=w.db.data(NAMES).z.length,b=w.db.data(FIRST).z.length;
    s.ok(k+'x: '+r.n+' sizes, '+w.calls+' calls, names '+a+' bytes, first '+b+' bytes',r.n===2345*k&&a<900000&&b<900000&&w.get(FIRST).length===200);
  }
  was=w.both();for(const n of w.list)n.product.title=require('crypto').randomBytes(60).toString('base64');r=await w.run();
  s.ok('a record that would be too big is refused, old records stay',/too big/.test(r.error)&&w.both()===was);

  s.section('planted breaks are caught');
  const plant=(from,to)=>{s.ok('the line is there',src.includes(from));return load(src.replace(from,to));};
  s.ok('a half list replaces a whole one: caught',!(await halfList(plant('missing.length > sizes.length * MISSING','false'))).ok);
  s.ok('two saves in place of one: caught',(await killed(plant('await fs.commit(ops)','for (const o of ops) await fs.commit([o])'))).some(x=>!x[1]));

  s.section('the old catalogue is not touched');
  s.ok('one save, through the guarded store, and no other way to the database',src.split('fs.commit(').length===2&&!/\.(doc|batch|collection|runTransaction)\(|shopify_products|mutation/.test(src));
  s.eq('every record written in all the tests above',J([...written].sort()),J([FIRST,NAMES]));
  return s;
};
