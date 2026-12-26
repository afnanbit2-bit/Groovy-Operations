/* js/product-library-load.js: a tag file is read whole or not at all, the check writes nothing, the load writes only what the file says and only where
   no person saved something else, twice is the same as once, and a stop or a lost connection leaves a list that can be finished. Invented products. */
'use strict';
const {suite}=require('./harness'),{app,store}=require('./product-library.test.js');
const J=JSON.stringify,tags={color:['Navy'],fabric:'Cotton',gsm:220,design:['Printed'],washed:['Garment dye','Faded'],wearer:'Unisex'};
const P=(id,code,title,set)=>({id,code,title,set:Object.assign({seasons:['spring','summer'],group:'Tops',kind:'T-shirts',style:'Round neck',colour:'Slate',tags},set)});
const file=(products,x)=>J(Object.assign({type:'groovy-product-tags',v:1,products},x));
// The sample store of the library's own test, with real-looking Shopify numbers, and products that have no record yet.
function make(more){
  const S=store(),shop=(c,id,title)=>{S.shopify_articles[c]={status:'active',size_axis:'alpha',image_url:'',product_titles:[title],product_ids:[id],sizes_seen:['M']};};
  delete S.shopify_articles.GP050;S.articles.GP001.approved={by:'afnan',at:'2026-01-01'};S.articles.GP001.active=false;
  shop('GP001','10001','Orbit Lantern Tee');shop('GS010','10002','Green Check Shirt');shop('GH001','10003',S.articles.GH001.name);
  for(let i=70;i<95;i++)shop('GP0'+i,'200'+i,'Sample Comet '+i);shop('GBT007','30007','Sample Baby Comet');
  S.tac_categories.GP={prefix:'GP',nextNumber:12};more&&more(S);return app({store:S});
}
const pick=async(A,text)=>{A.ctx.__f={name:'tags.json',size:text.length,text:async()=>text};await A.run('_plibLdFile(__f)');return A.run('_plib.ld.err||""');};
const check=A=>A.run("(()=>{const R=_plibLdCheck(_plib.ld.list,_plib.ld.use);return{go:R.go.map(j=>j.code),same:R.same.map(p=>p.code),skip:R.skip.map(x=>x.p.code),why:R.skip.map(x=>x.why),clash:R.clash.map(c=>[c.id,c.was,c.file]),fresh:R.go.filter(j=>j.fresh).map(j=>j.code)};})()");
const load=A=>A.run('plibLoadTags()'),page=A=>A.run("_plib.r={tab:'tags',a:['load']};_plibTagsTab(_plibModel(),'load')");

module.exports=async function(){
  const s=suite('product-library-load'),ok=(c,m)=>s.ok(m,c),eq=(a,b,m)=>s.eq(m,J(a),J(b));let A,r,h;
  s.section('A wrong file');
  A=make();await A.load();const one=set=>file([P('10001','GP001','Orbit Lantern Tee',set)]),T=x=>({tags:Object.assign({},tags,x)});
  ok(/cannot be read/.test(await pick(A,'{"type":')),'a broken file');
  ok(/not a tag file/.test(await pick(A,'[]'))&&/not a tag file/.test(await pick(A,'{"products":[1]}'))&&/not a tag file/.test(await pick(A,file([]))),'another file');
  ok(/newer kind/.test(await pick(A,file([P('10001','GP001','x')],{v:2}))),'a later version');
  const wrong=[T({fabric:'Moon cloth'}),T({color:['Navy','Moon']}),T({color:'Navy'}),T({gsm:'220'}),T({design:['Basic','Printed']}),T({washed:['Faded']}),T({nope:'x'}),T({fabric:{x:1}}),{seasons:['monsoon']},{seasons:[]},{seasons:'spring'},{kind:'Capes'},{group:'constructor',kind:'name'},{style:'Zip-up'},{group:undefined,kind:undefined},{colour:7},{family:'<b>'},{approved:{by:'x'}},{code:'GP002'},{category:'GX'},{log:[]},{name:'x'},JSON.parse('{"__proto__":{"a":1}}')];
  for(const w of wrong){const e=await pick(A,file([P('10002','GS010','Fine'),Object.assign({id:'10001',code:'GP001',title:'x'},{set:Object.keys(w)[0]==='__proto__'?w:P('','','',w).set})]));if(!/^1 mistake in this file/.test(e)||!/GP001/.test(e)||A.run('!!_plib.ld.list'))ok(false,'refused whole: '+J(w)+' '+e);}
  ok(true,wrong.length+' kinds of unknown words and details refuse the whole file and name the product');
  ok(/mistake/.test(await pick(A,file([P('10001','gp1','x')])))&&/mistake/.test(await pick(A,file([P('10001','GP001-M','x')])))&&/mistake/.test(await pick(A,file([P(10001,'GP001','x')])))&&/mistake/.test(await pick(A,file([null]))),'a wrong code or number too');
  A.ctx.__f={name:'x',size:9e9};await A.run('_plibLdFile(__f)');ok(/too large/.test(A.run('_plib.ld.err')),'a huge file is not opened');eq(A.tx.length,0,'nothing was written');

  s.section('The check');
  const many=[];for(let i=70;i<95;i++)many.push(P('200'+i,'GP0'+i,'Sample Comet '+i,{family:'GP070.sample-comet'}));
  const all=[P('10001','GP001','Orbit Lantern Tee'),P('10002','GS010','Green Check Shirt',{kind:'Shirts',style:'Button-up'}),P('99999','GH001','Another Hoodie',{group:'Winter tops',kind:'Hoodies',style:'Pullover'}),P('55555','GP500','Nowhere'),P('30007','GBT007','Sample Baby Comet',{kind:'Baby tees'}),...many];
  A.count();r=await pick(A,file(all));eq(r,'','a good file is taken');eq(A.count(),{},'and costs no reads when the library was just opened');
  r=check(A);eq([r.go.length,r.fresh.length,r.skip],[27,26,['GS010','GH001','GP500']],'what will change, what gets a record, what is skipped');
  ok(/Two names/.test(r.why[0])&&/another product/.test(r.why[1])&&/no product/.test(r.why[2]),'and why');eq(A.tx.length,0,'nothing is written');
  h=page(A);ok(/Load 27 products/.test(h)&&/Next new codes after that: GBT025, GP105/.test(h)&&!/<img src=x/.test(h)&&/New record/.test(h),'the page says so, escaped');
  await pick(A,file([P('20070','GP070','a'),P('20070','GP071','b'),P('20072','GP072','c'),P('20073','GP072','d')]));eq(check(A).skip.length,4,'a number or a code twice in the file: none of them');
  A=make(S=>{delete S.shopify_articles.GP070.product_ids;delete S.shopify_articles.GP071.product_ids;});await A.load();await pick(A,file([P('20070','GP070','Sample Comet 70'),P('20071','GP071','Totally Other')]));eq([check(A).go,check(A).skip],[['GP070'],['GP071']],'where the app does not know the Shopify number, the name must be the same');
  A=make();A.bad.add('shopify_articles');await A.load();ok(/Shopify copy did not load/.test(await pick(A,file(all))),'no check on a list that did not load');

  s.section('The load');
  A=make();A.ls['groovy-plib-draft:afnan']=J({GP001:{colour:{b:null,v:'Half typed'}}});A.run("_plibDrOf=''");await A.load();await pick(A,file(all));eq(await load(A),[],'nothing failed');
  const g=A.S.articles.GP001,n=A.S.articles.GP080;
  eq([g.seasons,g.group,g.kind,g.style,g.colour,g.tags],[['spring','summer'],'Tops','T-shirts','Round neck','Slate',tags],'the fields of the file, in the shape of a hand edit');
  eq([g.approved,g.active,g.code,g.name],[{by:'afnan',at:'2026-01-01'},false,'GP001','Orbit Lantern Tee'],'an approval stays, and nothing else changes');
  eq([n.name,n.category,n.source,n.active,'patternId' in n,!!n.approved,n.family],['Sample Comet 80','GP','library',true,false,false,'GP070.sample-comet'],'a new record is the same as from a first save, and is not approved');
  ok(g.updatedBy==='afnan'&&g.log.length===11&&g.log.every(l=>l.by==='afnan')&&n.log[0].f==='new','with the same lines in the list of changes');
  eq([A.S.tac_categories.GP.nextNumber,A.S.tac_categories.GBT.nextNumber],[105,25],'the counters stand after the last code');eq(A.tx.filter(x=>x.at==='tac_categories/GP').length,1,'and each was written once');
  eq(A.tx.filter(x=>!/^(articles|tac_categories)\//.test(x.at)),[],'nothing else is written');eq(JSON.parse(A.ls['groovy-plib-draft:afnan']).GP001.colour.v,'Half typed','what was half typed is still a draft');
  A.tx.length=0;r=check(A);eq([r.go.length,r.same.length,r.clash.length],[0,27,0],'after it all are the same');await load(A);eq(A.tx.length,0,'a second time writes nothing');
  A.run("_plibM=null;_plibD.art={};_plibD.art.GP001={code:'GP001',name:'Orbit Lantern Tee'}");await load(A);eq(A.tx.length,0,'also when this device does not know that it was saved');

  s.section('What a person saved');
  const own=S=>{Object.assign(S.articles.GP001,{seasons:['winter'],kind:'Jerseys',group:'Tops',style:'Round neck',tags:{fabric:'Terry',genre:['Music'],sure:{x:1}},log:[{at:'1',by:'ammar',f:'colour',from:'Red',to:'empty'}]});S.articles.GP071={code:'GP071',name:'Sample Comet 71',family:'GP071.hand',category:'GP'};};
  A=make(own);await A.load();await pick(A,file(all));r=check(A);
  eq(r.clash.filter(c=>/GP001/.test(c[0])),[['GP001|group','Jerseys','T-shirts'],['GP001|seasons','Winter','Spring, Summer'],['GP001|colour','empty','Slate'],['GP001|tags.fabric','Terry','Cotton']],'every difference is listed, also one that a person emptied');
  await load(A);let a=A.S.articles.GP001;eq([a.kind,a.seasons,a.colour||null,a.tags.fabric,a.tags.genre,a.tags.gsm],['Jerseys',['winter'],null,'Terry',['Music'],220],'and stays; the rest is filled');
  eq(A.S.articles.GP080.family,'GP071.hand','colours that a person joined already keep their group, and the others go to it');
  h=page(A);ok(/Saved differently here: 4/.test(h)&&/Nothing left to load/.test(h),'the page lists them');
  A.run("_plibNewOn({checked:true},{n:'ldt',i:'GP001|tags.fabric'})");await load(A);a=A.S.articles.GP001;eq([a.tags.fabric,a.kind,a.seasons],['Cotton','Jerseys',['winter']],'a ticked line takes the file, only that one');
  A=make();await A.load();await pick(A,file(all));A.S.articles.GP001.seasons=['winter'];r=await load(A);ok(r.length===1&&/Orbit.*GP001.*someone changed season meanwhile/.test(r[0])&&J(A.S.articles.GP001.seasons)==='["winter"]'&&!A.S.articles.GP001.tags,'saved by someone between the check and the load: kept, and named');
  A=make(S=>{S.articles.GP001.fabricTypes=[];});await A.load();await pick(A,file(all));await load(A);ok(!!A.S.articles.GP001.approved,'an approval is not taken away');

  s.section('Stopping');
  A=make();await A.load();await pick(A,file(all));const run=load(A);A.run("_PLIB_DO.ldstop()");await run;const left=A.run('_plib.ld.end.left');ok(left>0&&left<27&&/not tried yet/.test(page(A)),'stopped on the way, and it says how many are left');
  A.tx.length=0;await load(A);eq([check(A).same.length,A.tx.filter(x=>/^articles/.test(x.at)).length],[27,left],'the next load does only the rest');
  A=make();await A.load();await pick(A,file(all));A.box.fail=new Error('net');r=await load(A);ok(r.length<11&&/could not be saved/.test(r[0])&&!/kept here/.test(r[0])&&A.run('_plib.ld.end.left')>15,'no connection: it stops after the first try and does not wait for the rest');A.box.fail=null;eq(await load(A),[],'and can go on');
  A=make();await A.load();await pick(A,file(all));A.box.lost='stop';r=await load(A);eq(r.length,1,'one answer was lost');A.tx.length=0;eq([await load(A),A.tx.length],[[],0],'it was saved, so the next load finds it done');

  s.section('Who');
  A=make();A.run("session={u:'mustafa',name:'M',role:'x'}");await A.load();A.run("_plib.ld={list:[],use:new Set()}");ok(!/plib-ld-f/.test(page(A))&&!/tags\/load/.test(page(A)),'Mustafa has no such page');
  await A.run("(async()=>{_plib.ld={list:[{id:'10001',code:'GP001',title:'x',set:{colour:'Red'}}],use:new Set()};await _PLIB_DO.ldgo();await plibLoadTags();})()");eq(A.tx.length,0,'and cannot load past the screen');
  return s;
};
