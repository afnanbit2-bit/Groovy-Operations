/* Gate Pass date filter (js/gp-datefilter.js, its hooks in js/gp-nav.js and js/gatepass.js, the gatepass-datefilter CSS block).
   Plain node, the harness stubs, fake fixtures only. Proves the LOGIC and the markup text; the layout fragments in
   tests/smoke-layout.js and the 390px check in tests/smoke-app-phone.js measure how it paints.
   Held: the preset ranges (pure, PKT, month / year / leap edges), inclusive string compare, a day that cannot be read, Custom
   (From after To refused with a message and the last good range kept, open-ended, not a real day), Out now (filters on the day the
   pass went out; totals, chips and the overdue count follow it; the tab badge keeps the true count; combines with party / process /
   overdue-only; empty result is a message with Clear; the state survives a repaint and a tab switch), Returns (outstanding by the
   pass's out day, history by the return's recorded day with the PKT day of ts as fallback, combined with the find box, void and
   old-shape returns stay where they were), the caption, the removable chip, and source scans.
   NOT proved: a real screen or phone, real Firestore. */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const U=(u,role)=>({uid:'x-'+u,u,name:u[0].toUpperCase()+u.slice(1),role:role||(u==='afnan'||u==='ammar'?'owner':u==='abbas'?'worker':'manager'),email:u+'@groovy.op'});
const pkt=n=>new Date(Date.now()+5*3600000+n*86400000).toISOString().slice(0,10);
const P=(id,dest,ago,o)=>Object.assign({id,dest,date:pkt(-ago),gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:100,ts:Date.now()-ago*86400000,article:'Art '+id,spec:'s',name:'Abbas',issuer:'Abbas',items:[{size:'M',bundles:[50,50],bundleCount:2,units:100}]},o||{});
const R=(id,gp,day,qty,o)=>Object.assign({id,gpNum:gp,date:day,returnedQty:qty,unit:'pcs',sentQty:100,cumulative:qty,status:'Partial',receivedBy:'Raza',vendor:'Mill A',article:'Art',ts:Date.now()},o||{});
const FILES=['js/gp-core.js','js/gatepass.js','js/gp-parties.js','js/gp-edit.js','js/gp-load.js','js/gp-nav.js','js/gp-datefilter.js'];
function mk(passes,returns,o){
  o=o||{};
  return loadApp({files:FILES,currentPage:'gatepass',session:U(o.user||'abbas'),globals:Object.assign({db:{},allPasses:passes||[],allReturns:returns||[],allGPEditRequests:[],allFabricIn:[],allFabricInventory:[],allFabricMovements:[],gpActiveTab:'out',gpPage:1,gpRowIdx:0,_posLoadFailed:o.failed===undefined?[]:o.failed},o.globals||{})});
}
const BASE=()=>[
  P('GP-101','Mill A',40,{expectedBack:pkt(-33)}),     // overdue, went out 40 days ago
  P('GP-102','Mill A',12,{totalUnits:75}),
  P('GP-104','Kilo Works',9),
  P('GP-106','Lima',3,{qtyUnit:'m',totalUnits:60}),
  P('GP-107','Lima',2),
  P('GP-108','Mill A',0,{expectedBack:pkt(-1)}),       // went out today, already overdue
  P('GP-109','Mill A',1,{voided:{at:Date.now(),by:'afnan',byName:'Afnan',reason:'test'}})
];
const idsOut=a=>a.run('gpnOutList().map(r=>r.p.id)');
const shown=a=>(a.run('gpnOutBodyHtml()').match(/data-id="([^"]+)"/g)||[]).map(x=>x.slice(9,-1));

module.exports=async function(){
  const s=suite('gp-datefilter');

  s.section('presets (pure, PKT days)');
  {
    const a=mk([],[]);
    const rg=(p,t,f,to)=>a.run('gpdRange('+J({preset:p,from:f||'',to:to||''})+','+J(t)+')');
    s.eq('All has no range',rg('all','2026-12-11').active,false);
    s.eq('Today is one day',J([rg('today','2026-12-11').from,rg('today','2026-12-11').to]),J(['2026-12-11','2026-12-11']));
    s.eq('Yesterday is one day, the day before',J([rg('yesterday','2026-12-11').from,rg('yesterday','2026-12-11').to]),J(['2026-12-10','2026-12-10']));
    s.eq('Last 7 days is today and the 6 days before (7 days)',J([rg('7','2026-12-11').from,rg('7','2026-12-11').to]),J(['2026-12-05','2026-12-11']));
    s.eq('Last 7 days crosses a year end',rg('7','2026-01-03').from,'2025-12-28');
    s.eq('Yesterday on 1 January is 31 December',rg('yesterday','2026-01-01').from,'2025-12-31');
    s.eq('Yesterday on 1 March 2028 is the leap day',rg('yesterday','2028-03-01').from,'2028-02-29');
    s.eq('This month is the 1st to today',J([rg('month','2026-12-11').from,rg('month','2026-12-11').to]),J(['2026-12-01','2026-12-11']));
    s.eq('This month on the 1st is that one day',J([rg('month','2026-03-01').from,rg('month','2026-03-01').to]),J(['2026-03-01','2026-03-01']));
    s.ok('the label names the days',/Last 7 days \(2026-12-05 to 2026-12-11\)/.test(rg('7','2026-12-11').label));
    s.eq('custom both ends',J([rg('custom','x','2026-12-02','2026-12-04').from,rg('custom','x','2026-12-02','2026-12-04').to]),J(['2026-12-02','2026-12-04']));
    s.eq('custom From only is open ended',J([rg('custom','x','2026-12-02','').from,rg('custom','x','2026-12-02','').to,rg('custom','x','2026-12-02','').active]),J(['2026-12-02','',true]));
    s.eq('custom To only is open ended',rg('custom','x','','2026-12-02').label,'Up to 2026-12-02');
    s.eq('custom with nothing picked filters nothing',rg('custom','x').active,false);
    s.ok('custom From after To is an error, not a filter',rg('custom','x','2026-12-05','2026-12-02').active===false&&/after/.test(rg('custom','x','2026-12-05','2026-12-02').err));
    s.ok('custom with a day that is not real is an error',/real date/.test(rg('custom','x','2026-02-30','').err)&&/real date/.test(rg('custom','x','','2026-13-01').err));
    s.eq('an unknown preset means All',rg('bogus','2026-12-11').active,false);
    const inn=(d,r)=>a.run('gpdIn('+J(d)+','+J(r)+')');
    const r7=rg('7','2026-12-11');
    s.ok('both ends are inclusive',inn('2026-12-05',r7)&&inn('2026-12-11',r7));
    s.ok('one day outside either end is out',!inn('2026-12-04',r7)&&!inn('2026-12-12',r7));
    s.ok('a day that cannot be read is out of any range',!inn('',r7)&&!inn('11/12/2026',r7)&&!inn(undefined,r7));
    s.ok('with no range everything stays, even an unreadable day',inn('',rg('all','2026-12-11'))&&inn(undefined,rg('all','2026-12-11')));
  }

  s.section('PKT edges: 23:30 and 00:30 around midnight');
  {
    // 2026-12-10 23:30 PKT = 18:30 UTC the same day; 2026-12-11 00:30 PKT = 19:30 UTC on the 10th.
    const late=Date.UTC(2026,11,10,18,30),early=Date.UTC(2026,11,10,19,30);
    const a=mk([],[R('RET-1','GP-1',undefined,5,{date:'',ts:late}),R('RET-2','GP-1',undefined,5,{date:'',ts:early})]);
    s.eq('a return with no date at 23:30 PKT is the 10th',a.run('gpdRetDay(allReturns[0])'),'2026-12-10');
    s.eq('a return with no date at 00:30 PKT is the 11th (not the device day)',a.run('gpdRetDay(allReturns[1])'),'2026-12-11');
    const rY=a.run('gpdRange({preset:"yesterday"},"2026-12-11")'),rT=a.run('gpdRange({preset:"today"},"2026-12-11")');
    s.ok('on the 11th, Yesterday holds the 23:30 return and Today the 00:30 one',a.run('gpdIn(gpdRetDay(allReturns[0]),'+J(rY)+')')&&!a.run('gpdIn(gpdRetDay(allReturns[1]),'+J(rY)+')')&&a.run('gpdIn(gpdRetDay(allReturns[1]),'+J(rT)+')'));
    s.eq('a return with its own date uses that string',a.run('gpdRetDay({date:"2026-11-02",ts:'+late+'})'),'2026-11-02');
    // the same under other device zones: the helper reads the shifted instant with UTC getters
    const cp=require('child_process');
    const code='const l=require('+J(path.join(ROOT,'js/gp-load.js'))+');process.stdout.write(l.gplDayOfMs('+late+')+" "+l.gplDayOfMs('+early+'))';
    ['Asia/Karachi','UTC','America/Los_Angeles','Pacific/Kiritimati'].forEach(tz=>{
      const o=cp.spawnSync(process.execPath,['-e',code],{env:Object.assign({},process.env,{TZ:tz}),encoding:'utf8'});
      s.eq('TZ '+tz+': the two instants fall on the 10th and the 11th',o.stdout,'2026-12-10 2026-12-11');
    });
  }

  s.section('Out now: filters on the day the pass went out');
  {
    const a=mk(BASE());
    s.eq('no filter: the usual list (void left out)',J(idsOut(a)),J(['GP-101','GP-108','GP-102','GP-104','GP-106','GP-107']));
    s.ok('no bar caption and no chip when nothing is chosen',!/gpd-chip/.test(a.run('gpnOutBodyHtml()'))&&!/Showing/.test(a.run('gpnOutBodyHtml()')));
    a.run('window.gpdSet("out","7")');
    s.eq('Last 7 days keeps the passes that went out 0 to 6 days ago',J(shown(a).sort()),J(['GP-106','GP-107','GP-108']));
    let h=a.run('gpnOutBodyHtml()');
    s.ok('the caption says what is counted and that the badge is the overall count',/Showing 3 of 6 passes out that went out Last 7 days \(/.test(h)&&/Out now tab badge always counts all 6/.test(h),h.replace(/<[^>]*>/g,' ').slice(0,400));
    s.ok('the active filter is a removable chip',/class="gpd-chip"[^>]*onclick="window.gpdClear\('out'\)"/.test(h)&&/Went out: Last 7 days/.test(h));
    s.ok('the summary line follows the filtered rows (3 passes out)',/gpn-sum-n">3<\/span> passes out/.test(h));
    s.ok('the totals follow the filtered rows: m and pcs of those three only',/60 m/.test(h)&&!/175/.test(h.replace(/<[^>]*>/g,'')));
    s.ok('the overdue count follows the filtered rows: only GP-108 is overdue',/>1 overdue</.test(h));
    a.run('window.gpdSet("out","today")');
    s.eq('Today keeps only today',J(shown(a)),J(['GP-108']));
    a.run('window.gpdSet("out","yesterday")');
    s.eq('Yesterday with nothing yesterday shows an empty message, not zeros',/No passes in this range/.test(a.run('gpnOutBodyHtml()')),true);
    s.ok('the empty message has a Clear button',/onclick="window.gpdClear\('out'\)"[^>]*>Clear the date filter/.test(a.run('gpnOutBodyHtml()')));
    s.ok('the empty message is not "Nothing is out" and has no zero summary',!/Nothing is out/.test(a.run('gpnOutBodyHtml()'))&&!/gpn-sum-n">0</.test(a.run('gpnOutBodyHtml()')));
    a.run('window.gpdClear("out")');
    s.eq('Clear restores the whole list',idsOut(a).length,6);
    a.run('window.gpdSet("out","month")');
    const monthStart=pkt(0).slice(0,8)+'01';
    s.eq('This month matches the string compare from the 1st',J(shown(a).sort()),J(BASE().filter(p=>!p.voided&&p.date>=monthStart).map(p=>p.id).filter(id=>idsOut(a).indexOf(id)>=0).sort()));
  }

  s.section('Out now: the badge keeps the true count; combines with the other filters');
  {
    const a=mk(BASE());
    a.run('window.gpdSet("out","7")');
    a.el('gpn-count-out');a.run('gpnPaintTabs()');
    s.eq('the Out now badge still says 6 (painted, not a stub default)',a.el('gpn-count-out').textContent,'6');
    s.eq('gpnOutList() itself is not filtered',idsOut(a).length,6);
    a.run('_gpn.outMax=150;window.gpdSet("out","7")');
    s.eq('changing the range puts the Out now Show more counter back to its page size',a.run('_gpn.outMax'),a.run('GPN_OUT_PAGE'));
    a.run('window.gpnOutSet("overdue","")');
    s.eq('Overdue only inside Last 7 days',J(shown(a)),J(['GP-108']));
    s.ok('the caption counts after every filter (1 of 6)',/Showing 1 of 6 passes out/.test(a.run('gpnOutBodyHtml()').replace(/<[^>]*>/g,'')));
    a.run('window.gpnOutSet("overdue","")');
    const key=a.run('gpnOutList().find(r=>r.p.id==="GP-107").key');
    a.run('window.gpnOutSet("party",'+J(key)+')');
    s.eq('a party chip inside Last 7 days',J(shown(a)),J(['GP-106','GP-107']));
    s.ok('party chip counts follow the date filter (Lima 2, Mill A 1)',/Lima \(2\)/.test(a.run('gpnOutBodyHtml()'))&&/Mill A \(1\)/.test(a.run('gpnOutBodyHtml()')));
    a.run('window.gpnOutSet("all","")');
    s.eq('state survives repainting the pane (a tab switch rebuilds it)',a.run('(window.switchGPTab("out"),gpdRangeOf("out").label)').slice(0,11),'Last 7 days');
    s.ok('the pressed button is the active preset',/aria-pressed="true" onclick="window.gpdSet\('out','7'\)"/.test(a.run('gpnOutBodyHtml()')));
  }

  s.section('Out now: empty book, loading and failed read are untouched');
  {
    const e=mk([]);
    e.run('window.gpdSet("out","7")');
    s.ok('nothing out at all still says Nothing is out (no bar to filter)',/Nothing is out/.test(e.run('gpnOutBodyHtml()'))&&!/gpd-bar/.test(e.run('gpnOutBodyHtml()')));
    const f=mk(BASE(),[],{failed:['gatepasses']});
    s.ok('a failed read names the collection, with no date filter drawn',/gatepasses/.test(f.run('gpnOutBodyHtml()'))&&!/gpd-bar/.test(f.run('gpnOutBodyHtml()')));
    const l=mk(BASE(),[],{failed:null});
    s.ok('loading says loading',/Loading gate passes/.test(l.run('gpnOutBodyHtml()')));
  }

  s.section('Custom range');
  {
    const a=mk(BASE());
    a.run('window.gpdSet("out","custom")');
    s.ok('Custom shows two labelled date inputs',/<label class="gpd-field" for="gpd-out-from">/.test(a.run('gpnOutBodyHtml()'))&&/for="gpd-out-to"/.test(a.run('gpnOutBodyHtml()'))&&/type="date" id="gpd-out-from"/.test(a.run('gpnOutBodyHtml()')));
    s.eq('Custom with nothing picked filters nothing',idsOut(a).length,shown(a).length);
    a.el('gpd-out-from');a.el('gpd-out-to');
    a.el('gpd-out-from').value=pkt(-10);a.el('gpd-out-to').value=pkt(-3);
    a.run('window.gpdCustom("out")');
    s.eq('From and To are inclusive (GP-102 went out 12 days ago, so it is out)',J(shown(a).sort()),J(['GP-104','GP-106']));
    s.ok('the chip names the range',new RegExp('Went out: '+pkt(-10)+' to '+pkt(-3)).test(a.run('gpnOutBodyHtml()')));
    a.el('gpd-out-from').value=pkt(-1);a.el('gpd-out-to').value=pkt(-5);
    a.run('window.gpdCustom("out")');
    const h=a.run('gpnOutBodyHtml()');
    s.ok('From after To is refused with a message',/class="gpd-err" role="alert">From \(.*\) is after To \(.*\)\. The filter was not changed\./.test(h));
    s.eq('the last good range is kept',J(shown(a).sort()),J(['GP-104','GP-106']));
    s.eq('the stored dates were not overwritten',a.run('_gpd.out.from+"|"+_gpd.out.to'),pkt(-10)+'|'+pkt(-3));
    a.el('gpd-out-from').value=pkt(-10);a.el('gpd-out-to').value=pkt(-3);a.run('window.gpdCustom("out")');
    s.ok('a good change clears the message',!/gpd-err/.test(a.run('gpnOutBodyHtml()')));
    a.el('gpd-out-from').value='';a.el('gpd-out-to').value=pkt(-5);a.run('window.gpdCustom("out")');
    s.eq('To only: everything up to that day',J(shown(a).sort()),J(['GP-101','GP-102','GP-104']));
    a.el('gpd-out-from').value='2026-02-30';a.run('window.gpdCustom("out")');
    s.ok('a day that is not real is refused',/not a real date/.test(a.run('gpnOutBodyHtml()')));
    s.eq('the preset buttons carry words',(a.run('gpnOutBodyHtml()').match(/class="gpd-btn[^"]*"[^>]*>[^<]+<\/button>/g)||[]).map(x=>x.replace(/.*>([^<]+)<\/button>/,'$1')).filter(x=>x!=='Clear the date filter').join('|'),'All|Today|Yesterday|Last 7 days|This month|Custom');
  }

  s.section('Returns: outstanding by the day the pass went out, history by the day the return was recorded');
  {
    const rets=[R('RET-1','GP-102',pkt(-1),20),R('RET-2','GP-104',pkt(-8),10),R('RET-3','GP-106',pkt(-2),5,{voided:{at:1,by:'afnan',byName:'Afnan',reason:'typo'}}),R('RET-4','GP-101',pkt(-30),5,{unit:''})];
    const a=mk(BASE(),rets,{globals:{gpActiveTab:'returns'}});
    const el=a.el('gp-tab-content');el.innerHTML=a.run('renderReturnsTab()');
    ['gp-outstanding','ret-list-body','gpd-ret-host','gpd-cap-ret'].forEach(id=>a.el(id));
    const outIds=()=>(a.el('gp-outstanding').innerHTML.match(/gpPickReturn\('(GP-\d+)'\)/g)||[]).map(x=>x.slice(14,-2)).sort();
    const retIds=()=>(a.el('ret-list-body').innerHTML.match(/gp-ret-row/g)||[]).length;
    a.run('_gpRenderOutstanding();renderReturnsList()');
    const allOut=outIds(),allRet=retIds();
    s.ok('no filter: every outstanding pass and all 4 returns (void and old-shape included, as before)',allOut.length===6&&allRet===4,J([allOut,allRet]));
    const tabHtml=a.run('renderReturnsTab()');
    s.ok('the Returns tab opens with the bar, above the outstanding card, and no chip',/id="gpd-bar-ret"/.test(tabHtml)&&tabHtml.indexOf('gpd-ret-host')<tabHtml.indexOf('Outstanding')&&!/gpd-chip/.test(tabHtml));
    a.run('window.gpdSet("ret","7")');
    s.eq('outstanding follows the day the pass went out (last 7 days)',J(outIds()),J(['GP-106','GP-107','GP-108']));
    s.eq('history follows the day the return was recorded (RET-1 and RET-3 are in the last 7 days)',retIds(),2);
    s.ok('the void return stays visible and struck through',/Voided/.test(a.el('ret-list-body').innerHTML));
    const cap=a.el('gpd-cap-ret').innerHTML;
    s.ok('the caption counts both lists',/Outstanding: 3 of 6 passes/.test(cap)&&/Returns history: 2 of 4 returns/.test(cap),cap);
    s.ok('the chip is removable',/onclick="window.gpdClear\('ret'\)"/.test(a.el('gpd-ret-host').innerHTML));
    a.run('window.gpdSet("ret","custom")');a.el('gpd-ret-from').value=pkt(-20);a.el('gpd-ret-to').value=pkt(-20);a.run('window.gpdCustom("ret")');
    s.ok('A day with nothing in either list says so, with Clear, no zero card',/No passes in this range/.test(a.el('gp-outstanding').innerHTML)&&/No returns in this range/.test(a.el('ret-list-body').innerHTML)&&/gpdClear\('ret'\)/.test(a.el('gp-outstanding').innerHTML));
    a.run('window.gpdSet("ret","7")');
    a.run('allPasses.push('+J(P('GP-130','Lima',1))+');_gpRenderOutstanding()');
    s.ok('a background refresh repaints the caption with the new pass (4 of 7)',/Outstanding: 4 of 7 passes/.test(a.el('gpd-cap-ret').innerHTML),a.el('gpd-cap-ret').innerHTML);
    a.run('allPasses.pop()');
    a.run('_gpOutMax=150;_gpRetMax=150;window.gpdSet("ret","today")');
    s.ok('changing the range puts the Show more counters back to 50',a.run('_gpOutMax')===50&&a.run('_gpRetMax')===50);
    a.run('window.gpdSet("ret","7")');
    a.run('window.gpFindReturn("GP-107")');
    s.eq('the find box combines with the date filter',J(outIds()),J(['GP-107']));
    a.run('window.gpFindReturn("GP-101")');
    s.ok('a pass outside the range is not found through the box while the range is on',/No pass matches/.test(a.el('gp-outstanding').innerHTML)||outIds().length===0);
    a.run('window.gpFindReturn("")');
    a.run('window.gpdClear("ret")');
    s.ok('Clear restores everything',outIds().length===6&&retIds()===4);
    a.run('window.gpdSet("ret","custom")');
    a.el('gpd-ret-from').value=pkt(-9);a.el('gpd-ret-to').value=pkt(-1);a.run('window.gpdCustom("ret")');
    s.eq('Custom range on Returns: history by recorded day (RET-2, RET-3 and RET-1; RET-4 is 30 days ago)',retIds(),3);
    // the tab is rebuilt on every visit: the choice must survive that
    a.run('window.switchGPTab("returns")');
    s.eq('the range survives a tab switch (the tab is rebuilt)',a.run('gpdRangeOf("ret").label'),pkt(-9)+' to '+pkt(-1));
    s.ok('and its pressed button is still Custom',/aria-pressed="true" onclick="window.gpdSet\('ret','custom'\)"/.test(a.el('gpd-ret-host').innerHTML));
    a.run('window.gpdSet("out","today")');
    s.ok('Out now and Returns keep separate choices',a.run('gpdRangeOf("ret").label')===pkt(-9)+' to '+pkt(-1)&&a.run('gpdRangeOf("out").label').indexOf('Today')===0);
  }

  s.section('Returns: a failed read is not hidden by the filter');
  {
    const a=mk(BASE(),[],{failed:['returns'],globals:{gpActiveTab:'returns'}});
    a.el('gp-tab-content').innerHTML=a.run('renderReturnsTab()');['gp-outstanding','ret-list-body','gpd-cap-ret'].forEach(id=>a.el(id));
    a.run('window.gpdSet("ret","7")');
    s.ok('the error card is still shown, the caption is empty',/returns/.test(a.el('ret-list-body').innerHTML)&&a.el('gpd-cap-ret').innerHTML==='');
  }

  s.section('wiring and source scans');
  {
    const src=read('js/gp-datefilter.js'),css=read('css/main.css'),idx=read('index.html'),sw=read('sw.js');
    s.ok('script tag in index.html (once)',(idx.match(/\/js\/gp-datefilter\.js\?v=/g)||[]).length===1);
    s.ok('precached in sw.js (once)',(sw.match(/'\/js\/gp-datefilter\.js'/g)||[]).length===1);
    s.ok('the filter file loads after fabric.js (the Stage 7 and 8 tag-order tests want gp-edit, gp-nav, gp-reports, fabric adjacent); every call across files is at runtime behind typeof',idx.indexOf('fabric.js')<idx.indexOf('gp-datefilter.js')&&idx.indexOf('gp-datefilter.js')<idx.indexOf('production.js'));
    s.ok('no toISOString().slice on a local date (PKT helpers only, one guarded fallback allowed)',(src.match(/toISOString\(\)\.slice/g)||[]).length<=1);
    s.ok('no emoji, no Urdu, no native dialog',!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(src)&&!/[؀-ۿ]/.test(src)&&!/\b(alert|confirm|prompt)\(/.test(src));
    const blk=css.slice(css.indexOf('gatepass-datefilter START'),css.indexOf('gatepass-datefilter END'));
    s.ok('the CSS block exists and holds only .gpd- selectors',blk.length>200&&blk.split('\n').slice(1).filter(l=>/^[.@]/.test(l)||/^\s*\.gpd/.test(l)).every(l=>/^@media|^\.gpd-/.test(l.trim())));
    s.ok('tokens only (no literal colour)',!/#[0-9a-fA-F]{3,6}\b|rgba?\(/.test(blk));
    s.ok('controls are at least 40px tall',(blk.match(/min-height:40px/g)||[]).length>=3);
    s.ok('the date inputs are labelled with for=',/for="gpd-' \+ key \+ '-from"/.test(src)&&/for="gpd-' \+ key \+ '-to"/.test(src));
    s.ok('hooks in gatepass.js are typeof-guarded',/typeof gpdRetHost==='function'/.test(read('js/gatepass.js'))&&/typeof gpdFilter==='function'/.test(read('js/gatepass.js')));
    s.ok('the Reports tab and the Registry are untouched (no gpd in them)',!/gpd/.test(read('js/gp-reports.js'))&&!/gpd/.test(read('js/gatepass.js').split('function renderGPRegistry')[1].split('function _gpRegRender')[0]));
  }
  return s.done?s.done():s;
};
