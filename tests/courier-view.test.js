/* The Couriers section (js/courier-view.js): its states, its numbers, and that the page is the old one while the switch is off. Made-up data. */
'use strict';
const fs=require('fs'),path=require('path'),{loadApp,suite,ROOT}=require('./harness');
const SRC=fs.readFileSync(path.join(ROOT,'js/courier-view.js'),'utf8'),ON=SRC.replace('const CRV_ON=false;','const CRV_ON=true;');
const NOW=Date.now(),ymd=ms=>new Date(ms+5*3600000).toISOString().slice(0,10),ago=n=>ymd(NOW-n*86400000);
const day=(sent,del,ref,later,back,moving,quiet,t)=>[sent,del,ref,later,back,moving,quiet].concat(Array.from({length:21},(_,i)=>(t||{})[i]||0));
const DATA=o=>Object.assign({start:ago(80),from:ago(66),noCourier:0,missing:0,stillMore:0,
  days:{[ago(50)]:{PostEx:day(100,80,15,2,1,2,1,{3:50,6:32}),Bridge:day(10,5,2,0,0,3,3,{2:5})},[ago(10)]:{PostEx:day(40,1,0,0,0,39,0,{2:1})}},
  cities:{'2025-01':{Lahore:[30,20,5],Karachi:[40,30,9],Multan:[3,1,1]}},
  still:[{c:'PostEx',n:'PX<1>',o:'#11',city:'Lahore',s:ago(50),u:ago(40),b:1},{c:'Bridge',n:'KHI22',o:'EX22',city:'',s:ago(30),u:ago(20),b:0}]},o);

module.exports=async function(){
  const s=suite('courier-view');
  const files=['js/scan-box.js','js/parcel-stage.js','js/fulfillment.js'];

  s.section('switch off: the page as it was');
  {const a=loadApp({files}),b=loadApp({files:files.concat('js/courier-view.js')}),page="(()=>{const o=[];['reporting','postex','couriers'].forEach(x=>{window.switchFulfillSection(x);o.push(_fulfillSection,_renderFulfillmentPage());});window.showFulfillTab('couriers');o.push(_fulfillSection,_renderFulfillmentPage());return o.join('|');})()";
    s.ok('the switch is off in the repo',/const CRV_ON=false;/.test(SRC)&&b.run('crvCanSee()')===false);
    s.ok('every section is byte for byte the page without this file',a.run(page)===b.run(page));s.ok('and it says nothing of Couriers',!/couriers/i.test(b.run('_renderFulfillmentPage()')));}

  const open=async(doc,o)=>{   // the section, opened with this answer from the database
    o=o||{};const st={reads:0,prints:[],copied:'',opened:''};
    const app=loadApp({files,session:o.session,globals:Object.assign({olkCanSee:()=>o.olk!==false,olkOpen:x=>{st.opened=x;},doc:(db,...p)=>p.join('/'),getDoc:async p=>{st.reads++;st.path=p;if(o.fail)throw o.fail;return{exists:()=>!!doc,data:()=>doc,metadata:{fromCache:!!o.cache}};}},o.globals)});
    app.run(ON);app.ctx.navigator.onLine=o.online!==false;app.ctx.navigator.clipboard={writeText:async t=>{st.copied=t;}};app.ctx.window.printDocument=async x=>{st.prints.push(x);};
    app.ctx.__now=NOW;if(o.before)app.run(o.before);
    await app.run('crvLoad()');
    return{app,st,html:()=>app.run('crvHTML()'),run:x=>app.run(x)};
  };
  const good=(o,d)=>open(Object.assign({v:1,at:NOW,data:JSON.stringify(DATA(d))},o));

  s.section('who sees it, when it is on');
  {const t=await good();s.ok('whoever sees Courier Performance',t.run('crvCanSee()'));s.ok('the button and the section are there',/Couriers/.test(t.run('_fulfillSectionBar()'))&&t.run("window.switchFulfillSection('couriers');_renderFulfillmentPage()").includes('id="crv"'));
    t.run("session={u:'x',role:'worker',name:'X'}");s.ok('nobody else',!t.run('crvCanSee()'));
    s.eq('one read, of the one document',t.st.reads+t.st.path,'1postex_sync_meta/couriers');}

  s.section('each state is said, never as zeros');
  const no=async(what,t,re)=>{const h=t.html();s.ok(what,re.test(h)&&!/crv-card|crv-t /.test(h),h.replace(/<[^>]+>/g,' ').slice(0,200));};
  await no('no document yet',await open(null),/Nothing has been counted yet/);
  await no('the first count failed',await open({error:'x',errorAt:NOW}),/The first count failed on/);
  await no('no permission',await open(null,{fail:{code:'permission-denied'}}),/may not read the courier count/);
  await no('no internet',await open(null,{fail:{code:'unavailable'}}),/No internet/);
  await no('no internet and nothing kept on the device',await open(null,{cache:true}),/No internet. The courier count could not be read/);
  await no('a damaged count',await open({v:1,at:NOW,data:'{"da'}),/could not be read/);
  {const t=await open({v:1,at:NOW,data:JSON.stringify(DATA())},{cache:true});s.ok('no internet, the kept copy: shown, and said',/last count this device has/.test(t.html())&&/crv-card/.test(t.html()));}
  {const H=3600000;s.ok('35 hours old: no warning',!/These numbers are/.test((await good({at:NOW-35*H})).html()));s.ok('37 hours old: a warning',/These numbers are old/.test((await good({at:NOW-37*H})).html()));
    s.ok('the last count failed: said, the old numbers stay',/The last count failed on/.test((await good({error:'x',errorAt:NOW})).html()));}

  s.section('compare');
  {const t=await good(),sum=(w,k,a,b)=>JSON.parse(t.run(`JSON.stringify((()=>{const r=crvRange(${JSON.stringify(k)},'${ago(0)}','${a||''}','${b||''}'),x=crvSum(_crv.data.days,${JSON.stringify(w)},r);return{r,sent:x.sent,done:x.done,ref:x.ref,rate:x.rate,young:x.young,open:x.open,mid:x.mid,weeks:x.weeks.length};})())`));
    const p=sum('PostEx','90');s.eq('the rate: refused / (delivered + refused), a later return was delivered',[p.ref,p.done,p.rate.toFixed(1)].join(),'15,97,15.5');s.eq('90 settled days end 35 days ago',p.r.to+p.r.from,ago(35)+ago(124));
    s.eq('no result yet is said, not counted as delivered',p.open,3);s.eq('middle delivery time',p.mid,3);
    const q=sum('PostEx','dates',ago(5),ago(60));s.eq('dates in any order; younger parcels are not in the rate',[q.sent,q.young,q.done,q.weeks].join(),'140,40,97,1');
    s.eq('under 20 with a result: no rate',sum('Bridge','90').rate,null);s.ok('and the card says so',/Too few to say/.test(t.html()));
    s.eq('last month is whole',t.run("JSON.stringify(crvRange('last','2026-03-05'))"),'{"from":"2026-02-01","to":"2026-02-28","settled":"2026-01-29"}');
    s.ok('days from before the count are said',/The count starts on/.test(t.html()));
    s.ok('orders with no courier data are said',/3 orders have no courier data/.test((await good({},{noCourier:3})).html()));}

  s.section('no update');
  {const t=await good();t.run("_crv.tab='still'");const h=t.html();
    s.ok('the count on the tab, the days on the row',/No update<span class="crv-count">2</.test(h)&&/40 days/.test(h)&&/20 days/.test(h));s.ok('a name from outside is only text',h.includes('PX&lt;1&gt;')&&!h.includes('PX<1>'));
    s.ok('Bridge gives no city: said',/Not given/.test(h));s.eq('search: parcel, order, city, and a scan with # or spaces',['khi 22','#11','lahore','zzz'].map(q=>t.run(`crvFind(_crv.data.still,'',${JSON.stringify(q)}).length`)).join(),'1,1,1,0');
    t.run("_crv.q='zzz'");s.ok('not on the list: said',/Not on this list/.test(t.html()));t.run("_crv.q=''");
    await t.run("_crvCopy('Bridge')");s.eq('copy: one courier, a number a line',t.st.copied,'KHI22');s.ok('and it says so',/1 Bridge number copied/.test(t.html()));
    await t.run("_crvPrint('PostEx')");const p=t.st.prints[0];s.ok('print: one courier, its own paper',p.type==='courier-list'&&p.data.rows.length===1&&p.data.rows[0][0]==='PX<1>'&&!JSON.stringify(p).includes('KHI22'));
    s.ok('the widths of a paper add up to one',Math.abs(p.data.cols.reduce((a,c)=>a+c[1],0)-1)<1e-9);
    t.run("_crvClick({target:{closest:()=>({dataset:{k:'order',v:'EX22'}})}})");s.eq('a row opens its order',t.st.opened,'EX22');
    s.ok('more than the list holds: said',/5 more parcels are/.test((await good({},{stillMore:5}).then(x=>{x.run("_crv.tab='still'");return x;})).html()));
    const shut=await open({v:1,at:NOW,data:JSON.stringify(DATA())},{olk:false,before:"_crv.tab='still'"});s.ok('no Order Lookup for this person: no button',!/data-k="order"/.test(shut.html()));
    s.ok('nothing stuck is good news',/Nothing is stuck/.test((await open({v:1,at:NOW,data:JSON.stringify(DATA({still:[]}))},{before:"_crv.tab='still'"})).html()));}

  s.section('cities');
  {const t=await good();t.run("_crv.tab='cities'");const h=t.html();s.ok('most refused first',h.indexOf('Karachi')<h.indexOf('Lahore')&&h.indexOf('Lahore')<h.indexOf('Multan'));s.ok('rate, and too few under 20',/23\.1%/.test(h)&&/Too few to say/.test(h));s.ok('Bridge has no city: said',/Bridge gives no city/.test(h));
    const u=await open({v:1,at:NOW,data:JSON.stringify(DATA({cities:{[ago(0).slice(0,7)]:{Lahore:[9,1,1]}}}))},{before:"_crv.tab='cities'"});s.ok('a month that is not settled: said',/is not settled yet/.test(u.html()));}
  return s;
};
