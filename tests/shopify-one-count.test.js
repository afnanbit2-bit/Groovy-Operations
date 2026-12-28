/* One answer everywhere to "what to restock and how many": the Restock card and its bell row, the card in Production Ops, Needs Attention, the SKU Table and an article's page
   show the numbers of the shared plan (js/stock-calc.js) and nothing of their own. On the invented shop of stock-plan-screens. Also: the "not ready" state, who sees what,
   the old lead times that are only shown, and that no name of the retired rules is left. "break" changes one rule and requires the named check to FAIL. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness'),{app}=require('./stock-plan-screens.test.js');
const J=JSON.stringify,F=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8'),SI=F('js/shopify.js'),SP=F('js/stock-plan.js');
const DAY='2026-12-25',P={uid:'u',u:'mustafa',name:'x',role:'manager'},DAN={uid:'u',u:'daniyal',name:'x',role:'csr_lead'},UMA={uid:'u',u:'umair',name:'x',role:'fulfillment'};
const GONE='_siNaQty|suggestedQty|reorderPoint|_siAxLeadTime|_siAxLt[A-Z]\\w*|_siAxSetLt\\w*|_siAxResetLt\\w*|_SI_LT_\\w+|leadTimeSet|_siNaWinter|_siNaInWindow|_siNaSeasonInfo|_siNaLegacyActive|_siNaClosest|_siNaOnOrder|_siMarkdownCandidates|_siWeeksOfSupply|_siAdvancedSection|_siDropPerformance|_siReturnsTable|_siPlanLine|_siRestockPick|_siRestockOpen|_siRestockCanSee|_siAxSizeSplit|_siAxSizeGuide|_siAxRoundShares|_siTs[A-Z]\\w*|_SI_TS_\\w+|_siSeasonCtlHtml|_siNaViewFor|_siAxOvTile|_SI_OV_TILES|si-lt|si-ts-|si-ov-tile|si-plan-line';
const old=t=>t.match(new RegExp('(?<![\\w-])(?:'+GONE+')','g'))||[];
async function ready(o){const a=app(o);a.R('_siLinesFull=true;_siPlanBrief()');await a.tick();await a.tick();return a;}
const txt=h=>h.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
async function checks(si,sp){
  const o={},X=p=>ready(Object.assign({si,sp},p));
  const a=await X(),R=a.R,plan=R('stkPlanNow()'),it=plan.by.get('GH901'),k=plan.by.get('GH902');
  const codes=plan.make.now.map(i=>i.code),pcs=i=>{a.A.ctx.__i=i;return R('stkpPcs(__i)');},all=R('stkpSum(stkPlanNow().make.now).pcs'),IT=pcs(it),K=pcs(k);
  // ── the same number in every place ──
  const card=R('_siRestockCardHtml()'),snap=JSON.parse(a.ls['groovy-si-restock-last']),bell=R('_siRestockPlan(_siRestockState(),"'+DAY+'")');
  const rows=R('_siComputeSkuTable()'),skus=c=>rows.filter(r=>r.sku.startsWith(c+'-'));
  o['card: the first five of Make next in its order, with its pieces']=J([...card.matchAll(/make\/now\/p\/(\w+)"/g)].map(m=>m[1]))===J(codes.slice(0,5))&&plan.make.now.slice(0,5).every(i=>card.includes(pcs(i).n+' pieces'))&&card.includes('See all '+codes.length+' in Make next');
  o['card: the one that loses most a day stands first and says what it loses']=codes[0]==='GH901'&&/losing up to PKR [\d,]+ a day/.test(card);
  o['bell: the same count and pieces, three people, one id a day, and it opens Make next']=bell.length===3&&bell[0].title.startsWith('Restock: '+codes.length+' products, '+all+' pieces')&&bell[0].message.includes('GH902 ')===codes.slice(0,5).includes('GH902')&&bell[0].message.includes('make '+IT.n+' ('+Object.entries(IT.sizes).map(x=>x.join(' ')).join(', ')+')')&&bell[0].id==='restock_'+DAY+'_afnan'&&SI.includes("actionUrl:'#inventory/make/now'");
  o['Production Ops: the saved list has the same numbers']=snap.n===codes.length&&snap.pcs===all&&J(snap.rows.map(r=>r.make))===J(plan.make.now.slice(0,5).map(i=>pcs(i).n))&&snap.wait==='';
  o['SKU Table: Suggested of every size is the pieces of that size, and its days left the same pace']=['GH901','GH902','GT901'].every(c=>plan.by.get(c).sizes.every(z=>{const r=skus(c).find(x=>x.size===z.z);return r.make===(pcs(plan.by.get(c)).sizes[z.z]||(z.make==null?null:0))&&(!(z.q>0&&z.pace>0)||r.daysLeft===Math.round(z.lasts));}));
  o['SKU Table: a product with no season has days left when it sells, never a suggested number']=skus('GP902').every(r=>r.make===null);
  o['an ignored product has no number to make in the SKU Table or on its page, as it is in no list']=plan.by.get('GP901').ignored&&skus('GP901').every(r=>r.make===null)&&!/To make: /.test(R('_siAxSizesCardHtml(_siAxIndex().map.get("GP901"))'));
  const head=txt(R('_siSkuHeadCells()'));
  o['SKU Table: no Reorder Pt; first sold, last sold and returned came over from Advanced']=!/Reorder/.test(head)&&/Suggested/.test(head)&&/First sold/.test(head)&&/Last sold/.test(head)&&/Returned/.test(head)&&/New drops/.test(R('_siSkuTableSection(_siComputeSkuTable())'));
  const page=c=>{a.A.ctx.__c=c;return R('_siAxSel=__c,_siAxSearchBody()');},pk=page('GH902');
  o['article page: the verdict and the sizes card show the same pieces, in all and per size']=pk.includes('Make '+K.n+' pieces')&&Object.entries(K.sizes).every(([z,n])=>pk.includes('<b>'+z+'</b> '+n+'</span>'))&&K.fit.layers>0&&/#inventory\/make\/now\/p\/GH902/.test(pk)&&/Compare/.test(pk)&&/Stock vs sales/.test(pk);
  o['article page: no lead time to edit; the marker is the making time of the count']=!/Edit<\/button>|Lead time/.test(pk)&&pk.includes('Making takes '+k.making.days+' days');
  const na=R('_siNaSectionHtml()');
  o['Needs Attention: one line each for what to make and what is left, with the counts of the plan and a link']=/id="si-na-make" href="#inventory\/make\/now"/.test(na)&&na.includes(plan.T.now.n+' products to make now, '+all+' pieces')&&/id="si-na-left" href="#inventory\/sell\/end"/.test(na)&&na.includes((plan.T.end.pcs+plan.T.long.pcs)+' pieces left over');
  o['Needs Attention: its chips are signals only']=J(R('_SI_NA_FILTER_KEYS'))===J(['all','returns','saleloss','demand','data'])&&!/Urgent restocks|Overstocked|Dead stock|critical/i.test(na.replace(/si-na-stock[\s\S]*?<\/section>/,''));
  const advice=['make','sell'].map(s=>R('_siNaAdvice(stkPlanNow().by.get("GH901"),"'+s+'")'));
  R('stkpRoute("make","now/p/GH901")');const pg=R('stkpSectionHtml("make")');
  o['What each person does: on the product pages, with the same pieces, and another text for what to clear']=/id="stkp-do"/.test(pg)&&pg.includes('Make '+IT.n+' pieces')&&/Raees/.test(advice[0])&&/Promote it/.test(advice[1])&&advice[0]!==advice[1];
  o['the situation of a product opens from the count too']=R('window._siNaOpen("GH902","make")')===true&&R('_siNaSectionHtml()').includes('Make '+K.n+' pieces');
  R('_siNaSel="";_siNaPart=""');
  // ── high returns: the line of the shared count ──
  R('__b=_siAxIndex().map.get("GH902");__b.xdaily=new Map([["'+DAY.slice(0,8)+'10",{v:0,r:230}]]);_siNaMemo=null');
  const ret=R('_siNaRet90(__b,"'+DAY+'")'),hit=()=>R('_siNaBuild([_siNaRow(__b)],Object.assign(_siNaCtx(),{returnsSynced:true})).reasons.returns.length');
  const over=hit();R('__b.xdaily.get("'+DAY.slice(0,8)+'10").r=220');
  o['high returns: flagged from 35% of at least 20 pieces, as in Make next, and not under it']=ret.ref===230&&ret.rate>=.35&&over===1&&R('_siNaRet90(__b,"'+DAY+'").rate')<.35&&hit()===0&&R('STK.retHigh')===.35;
  // ── a PO comes off everywhere; an old-style one nowhere, and is said ──
  const b=await X();b.R('_siPoByCode=new Map([["GH902",[{id:"PO1",qty:102,day:"2026-12-24",start:"",got:null,legacy:false}]],["GT901",[{id:"OLD1",qty:500,day:"2026-12-20",start:"",got:null,legacy:true}]]]);_siPoAll=_siPoByCode;_siPoVer++;_siPoMemo=null');
  const p2=b.R('stkPlanNow()');
  o['an open PO is taken off in every place']=p2.by.get('GH902').onOrder===102&&!b.R('_siRestockCardHtml()').includes('GH902')&&b.R('_siComputeSkuTable()').filter(r=>r.sku.startsWith('GH902')).reduce((s,r)=>s+r.make,0)===b.R('stkpPcs(stkPlanNow().by.get("GH902")).n')&&b.R('_siPoChipHtml("GH902")').includes('On order: 102 pcs');
  o['an old-style PO is in no quantity, and its chip says so']=p2.by.get('GT901').make===plan.by.get('GT901').make&&b.R('_siPoChipHtml("GT901")').includes('1 old PO, 500 pcs, not counted');
  // ── not ready: seasons are not in the library yet ──
  const strip='for(const c in _plibD.art)if(c!=="GT901"){delete _plibD.art[c].seasons;}_plibD=Object.assign({},_plibD);_plibM=null;_stkdMemo=null;_siNaMemo=null;';
  const n=await X({session:P});n.R(strip);const nb=n.R('_siPlanBrief()'),nc=n.R('_siRestockCardHtml()'),np=n.R('_siRestockPlan(_siRestockState(),"'+DAY+'")'),ns=JSON.parse(n.ls['groovy-si-restock-last']);
  o['not ready: more than half without a season, so the card says so with the number and the link, never "nothing to make"']=nb.ready===false&&/Restock count not ready: 6 products have no season yet\./.test(txt(nc))&&/href="#library"/.test(nc)&&!/Nothing to make/.test(nc);
  o['not ready: what is empty and was selling is still listed, with its sizes and pace and no quantity']=/Empty and selling, season missing/.test(nc)&&/GH901/.test(nc)&&/S is empty, sells [\d.]+ a day/.test(nc)&&!/GH901[^<]*<\/a><strong>/.test(nc)&&!/GH902/.test(nc);
  o['not ready: what is counted stands under "Counted so far"']=/Counted so far/.test(nc)&&/GT901/.test(nc);
  o['not ready: the bell row says it too, to all three, under its own id so that the real row can still come']=np.length===3&&np[1].id==='restock_'+DAY+'_wait_ammar'&&np[0].title==='Restock count not ready: 6 products have no season yet'&&/GH901/.test(np[0].message)&&np[0].priority==='high';
  o['not ready: Production Ops, the tile, Needs Attention and the SKU Table say it as well']=ns.wait==='6 products have no season yet'&&ns.noSeason===6&&ns.blind[0].code==='GH901'&&/not ready/.test(txt(n.R('_siNaSectionHtml()')))&&/not ready/.test(txt(n.R('_siSkuTableSection(_siComputeSkuTable())')))&&/Not counted yet|counted so far/.test(n.R('_siOverviewAttnTiles()'));
  o['not ready: an article without a season says so and gives no pieces']=/Empty and selling, season missing/.test(n.R('_siAxActionOf(_siAxIndex().map.get("GH901")).label'))&&n.R('_siComputeSkuTable()').filter(r=>r.sku.startsWith('GH902')).every(r=>r.make===null&&r.daysLeft>0);
  // ── not ready for a reason on this device ──
  const d=await X({session:P,lib:false,fail:true}),dc=d.R('_siRestockCardHtml()'),dp=d.R('_siRestockPlan(_siRestockState(),"'+DAY+'")');
  o['no copy of the library on this device: said, only the person who is there is told, the empty ones are still listed']=/Restock count not ready: the product list is not on this device/.test(txt(dc))&&dp.length===1&&dp[0].forUser==='mustafa'&&/GH901/.test(dc);
  const h=await X({session:P,hist:'idle'});h.R('_siHistState="error"');const hp=h.R('_siRestockPlan(_siRestockState(),"'+DAY+'")');
  o['the stock history cannot be read: said with Retry, and the bell row says it, never silence']=/Restock count not ready: the stock history could not be read/.test(txt(h.R('_siRestockCardHtml()')))&&/stkp-retry-hist/.test(h.R('_siRestockCardHtml()'))&&hp.length===1&&/not ready/.test(hp[0].title);
  h.R('_siHistState="loading"');o['still loading: no row is written yet']=(await h.R('_siRestockRaise()')).skipped==='loading';
  o['a count that is not split by size says so, in words']=/<small>by size not known<\/small>/.test(d.R('_siRestockRowHtml({code:"X1",name:"x",make:5,sizes:[{z:"S",make:null}]})'));
  // ── people without Make next ──
  let ok=true,units=true;
  for(const s of [DAN,UMA]){const u=await X({session:s}),x=u.R('_siNaSectionHtml()'),t=u.R('_siOverviewAttnTiles()');
    if(u.R('_siRestockCardHtml()')!==''||(await u.R('_siRestockRaise()')).raised!==0||/#inventory\/(make|sell)|#library/.test(x+t+u.R('_siSkuTableSection(_siComputeSkuTable())')+u.R('_siAxSel="GH902",_siAxSearchBody()')+u.R('_siAxOverviewBody()')))ok=false;
    if(!/<details class="si-na-sl" id="si-na-make">/.test(x)||!x.includes('Make '+K.n+' pieces')||u.R('window._siNaOpen("GH902","make")')!==true||!u.R('_siNaSectionHtml()').includes('Make '+K.n+' pieces')||u.R('_siComputeSkuTable()').filter(r=>r.sku.startsWith('GH902')).reduce((q,r)=>q+r.make,0)!==K.n)ok=false;
    if(s===UMA&&/PKR|Rs/.test(x+t))units=false;}
  o['people without Make next: a plain list with the same numbers, no card, no bell row, no link they cannot open']=ok;
  o['the units-only role sees no rupee in it']=units;
  // ── old lead times ──
  const LS={'groovy-si-leadtimes':J({tops:14}),'groovy-si-leadtimes-article':J({GH902:40,GT901:9})},v=await X({session:P,ls:LS});v.R('stkpRoute("make","now")');const vh=v.R('stkpSectionHtml("make")');
  o['lead times typed on this device: one line with the list on Make next, in no number, and the stored keys stay as they were']=/You typed 3 lead times here before/.test(vh)&&/GH902<\/a> 40 days/.test(vh)&&/All tees and tops: 14 days/.test(vh)&&v.R('stkPlanNow().by.get("GH902").make')===k.make&&Object.keys(LS).every(q=>v.ls[q]===LS[q]);
  const v0=await X({session:P});v0.R('stkpRoute("make","now")');o['nothing typed: no such line']=!/lead times? here before/.test(v0.R('stkpSectionHtml("make")'));
  o['the places read nothing from the database and write nothing to the marks']=a.names.length===0&&a.A.state.writes.every(w=>/"restock_daily"/.test(J(w)))&&!/_siTsSet|setDoc\(doc\(db,'inventory_article_meta'[\s\S]{0,80}(type|season):/.test(si);
  return o;
}
module.exports=async function(){
  const s=suite('one restock count');s.section('the same number everywhere');
  const o=await checks(SI,SP);Object.keys(o).forEach(k=>s.ok(k,o[k]===true));
  s.section('the old rules are gone');
  for(const f of fs.readdirSync(path.join(__dirname,'../js')).filter(f=>f.endsWith('.js')).map(f=>'js/'+f).concat('css/main.css','index.html')){const l=old(F(f));if(l.length)s.ok(f+' has no name of a retired rule',false,[...new Set(l)].join(', '));}
  s.ok('no name of a retired rule is left in js, css or index.html',true);
  s.ok('the check finds such a name when there is one',old('x=_siNaQty(1);').length===1&&old('.si-lt-row{').length===1);
  s.ok('the three who get the bell row are the three of Make next and of Production Ops',(app0=>J(app0.R('[..._SI_RESTOCK_USERS].sort()'))===J(app0.R('[..._PLIB_USERS].sort()')))(app())&&F('js/ph-data.js').includes("const _PH_MANAGE_USERS=Object.freeze("+SI.match(/_SI_RESTOCK_USERS=Object\.freeze\((\[[^\]]*\])\)/)[1]+')'));
  s.section('each rule broken once');
  const brk=async(name,from,to,label)=>{
    const inSp=SP.split(from).length===2;if(!inSp&&SI.split(from).length!==2){s.ok('break "'+name+'": its text stands once',false);return;}
    let r;try{r=await checks(inSp?SI:SI.replace(from,()=>to),inSp?SP.replace(from,()=>to):SP);}catch(e){s.ok('break "'+name+'" is caught',true,'threw: '+e.message);return;}
    const k=Object.keys(r).find(x=>x.startsWith(label));s.ok('break "'+name+'" is caught',!!k&&r[k]!==true,label);
  };
  await brk('the card stays silent when the count is not ready',"    body=stkpNotReady(b);\n","    body='';\n",'not ready: more than half');
  await brk('the empty ones without a season are not listed',"stkpBlindHtml(b.plan,_SI_RESTOCK_TOP)","''",'not ready: what is empty');
  await brk('not ready is taken for ready',"ready:lib&&no*2<=p.T.all-p.T.ignored","ready:true",'not ready: more than half');
  await brk('the waiting row takes the id of the real one',"(b.ready?'':'_wait')+'_'","'_'",'not ready: the bell row');
  await brk('everyone gets the links',"</div>`:'':can?`<a class=\"si-na-sl\"","</div>`:'':true?`<a class=\"si-na-sl\"",'people without Make next');
  await brk('the SKU Table counts for itself',"{make:mk.n==null?null:mk.sizes[z.z]||(z.make==null?null:0),","{make:Math.max(0,60-(z.q||0)),",'SKU Table: Suggested');
  await brk('an old-style PO is counted',"(p.legacy?out.legacy:out.open)","(out.open)",'an old-style PO');
  return s;
};
