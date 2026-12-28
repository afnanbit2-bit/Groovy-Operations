/* Inventory Intel: the open POs are live. A fake onSnapshot drives the real js/shopify.js, calculator and screens (the invented shop of
   tests/stock-plan-screens.test.js, today 2026-12-25). Checked: what each PO state counts as; that a PO created, started, cut, received or cancelled
   somewhere else changes the row, the product page and the quantity by itself; one listener only while the page is open and the tab visible; honest
   states when it fails; bursts; old POs; pieces put on Shopify early. "break" changes one rule and requires the named check to FAIL.
   HAND NUMBERS. GT901: a basic tee, all year, 9 in stock, 2 a day (60 sold in 30 days), nothing returned. Making 10 days, so 45 + 10 + 15 = 70 selling days;
   the 9 are gone before a new PO arrives, so 2 x (70 - 10) = 120 to make. A PO of 100 raised today arrives with it: 120 - 100 = 20. Cut 90: 30.
   Redrawing only what differs (_siPatch) needs a real browser: here the page falls back to a full redraw that puts scroll, focus and typed text back. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness'),{app}=require('./stock-plan-screens.test.js');
const J=JSON.stringify,F=f=>fs.readFileSync(path.join(__dirname,'../js',f),'utf8'),SI=F('shopify.js'),SP=F('stock-plan.js'),AD=F('stock-plan-data.js');
const N0=Date.parse('2026-12-25')/864e5,D=n=>new Date((N0+n)*864e5).toISOString().slice(0,10),MS=n=>Date.parse(D(n)+'T09:00:00Z');
const wait=ms=>new Promise(r=>setTimeout(r,ms));   // ms = the page's own waiting time: timers of the same length fire in the order they were set, however busy the machine is
const PO=(id,n,x)=>Object.assign({id,code:'GT901',qty:100,sizes:{M:100},createdAt:D(n),ts:MS(n),flow:2,poStatus:'in_production',currentStage:'cutting'},x);
const DRAFT={poStatus:'reserved',currentStage:null},CUT=(n,stage)=>({currentStage:stage||'qc',cutAt:D(n)+'T10:00:00Z',cutQty:{M:90}});
const DONE=n=>Object.assign(CUT(n-1),{currentStage:'completed',stages:{qc:{done:true,doneAt:D(n)+'T10:00:00Z'}}});
async function checks(si,sp,ad){
  const o={},open=async p=>{
    const a=app(Object.assign({si,sp,ad,po:'idle'},p));a.R('_SI_PO.burstMs=5;_SI_PO.waitMs='+(p&&p.waitMs||600000)+';_SI_PO.againMs=[15]');a.A.ctx.where=(...w)=>w;a.A.ctx.query=(...w)=>w;a.R('_siPoSync()');
    a.item=()=>a.R('stkPlanNow()').by.get('GT901');a.make=()=>a.item().make;a.send=async l=>{a.pos.send(l);await wait(5);};
    a.page=()=>a.el('si-content').innerHTML;a.see=async h=>{await a.ready();await a.go(h);a.R('stkpPaint()');};
    a.row=()=>{const h=a.page(),i=h.indexOf('id="stkp-r-GT901"');return h.slice(i,h.indexOf('</li>',i)).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ');};
    a.li=id=>{const h=a.page(),i=h.indexOf('id="stkp-po-'+id+'"');return i<0?'':h.slice(i,h.indexOf('</li>',i)).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ');};
    return a;
  };
  // ── the life of one PO, seen on the open page ──
  let a=await open();await a.see('#inventory/make/now');
  o['before the first answer: "Reading the open POs", none taken off, not "None"']=/Reading the open POs/.test(a.page())&&/Open POs Not known/.test(a.row())&&a.item().p.pos===null;
  await a.send([]);
  o['nothing open: 120 to make, Open POs None, and the page says it is live']=a.make()===120&&/Open POs None/.test(a.row())&&/class="stkp-live on"/.test(a.page())&&/Open POs live, no change since 15:00/.test(a.page());
  await a.send([PO('PO-1',0,DRAFT)]);
  const m1=a.make();await a.send([PO('PO-1',0)]);
  o['created: a draft changes nothing; started: its 100 ordered pieces come off by themselves (20 to make)']=m1===120&&a.make()===20;
  o['the row shows the pieces and how many POs, and the mark the time of the change in Pakistan']=(await a.go('#inventory/make/small'),a.R('stkpPaint()'),/Open POs 100 pieces 1 PO, taken off/.test(a.row()))&&/Open POs live, last change 15:00/.test(a.page());
  await a.send([PO('PO-1',0,CUT(0))]);
  o['cut: the 90 cut pieces count (30 to make), and the row moves to the other list']=a.make()===30&&!/stkp-r-GT901/.test(a.page())&&a.R('stkPlanNow()').make.now.some(i=>i.code==='GT901');
  await a.send([PO('PO-1',0,DONE(0))]);const m2=a.make();
  o['received in the app: still counted as coming, because Shopify does not show it yet']=m2===30;
  await a.send([PO('PO-1',0,Object.assign(CUT(0),{poStatus:'cancelled',currentStage:null}))]);
  o['cancelled: nothing at once, 120 again']=a.make()===120;
  await a.send([]);o['a PO that is deleted is gone too']=a.make()===120&&a.R('_siPoAll.size')===0;
  o['nothing is written and nothing else is read']=a.A.state.writes.length===0&&a.reads()===0;
  // ── received: which fields, how long ──
  const left=async(...l)=>{await a.send(l);return a.item().onOrder;};
  o['received 6 days ago still counts; 7 days ago it does not']=await left(PO('PO-1',-20,DONE(-6)))===90&&await left(PO('PO-1',-20,DONE(-7)))===0;
  o['received without a day on record counts until the 45 day limit']=await left(PO('PO-1',-44,{poStatus:'complete',currentStage:'completed'}))===100&&await left(PO('PO-1',-45,{poStatus:'complete',currentStage:'completed'}))===0;
  const st=x=>a.R('_siPoRow("k",'+J(x)+')');
  o['received = every piece on a stock transfer; part of them, or pieces only at QC, is not']=st(PO('P',-9,Object.assign(CUT(-8),{stockTransfers:[{size:'M',qty:60,ts:D(-3)+'T10:00:00Z'},{size:'M',qty:30,ts:D(-2)+'T10:00:00Z'}]}))).got===D(-2)
    &&st(PO('P',-9,Object.assign(CUT(-8),{stockTransfers:[{size:'M',qty:60,ts:D(-3)+'T10:00:00Z'}]}))).st==='cut'&&st(PO('P',-9,Object.assign(CUT(-8),{packingReceipts:[{size:'M',qty:90,ts:D(-3)+'T10:00:00Z'}]}))).st==='cut';
  o['a PO opened again after its QC close is with QC again, not received']=st(PO('P',-9,Object.assign(CUT(-8),{stages:{qc:{done:false,doneAt:D(-2)+'T10:00:00Z'}}}))).st==='cut';
  // ── old and late ──
  const olds=[];for(let i=0;i<30;i++)olds.push(PO('PO-O'+i,-45-i*2,{flow:i%3?2:undefined,poStatus:i%3?'in_production':'reserved',currentStage:i%3?'stitching':null}));
  o['30 POs raised 45 to 103 days ago never lower the quantity to make']=await left(...olds)===0&&a.make()===120;
  await a.go('#inventory/make/now');a.R('window.stkpOpenOld(true);stkpPaint()');
  o['they are listed under the list, with a count, and what is not read is said']=/<b>30 old POs are not counted:<\/b> 10 old style, 20 raised 45 days ago or longer \(a PO that waited as a draft: started\)\. POs raised more than 120 days ago are not read at all/.test(a.page())&&(a.page().match(/id="stkp-old-PO-O/g)||[]).length===30&&/id="stkp-old" open/.test(a.page());
  await a.send([PO('PO-L',-44),...olds]);a.R('stkpPaint()');
  o['44 days old counts, and is said to be late: 34 days past its 10 making days']=a.item().onOrder===100&&/1 PO, taken off , 1 late/.test(a.row());
  // ── the product page ──
  await a.go('#inventory/make/now/p/GT901');
  await a.send([PO('PO-A',0,DRAFT),PO('PO-B',-1),PO('PO-C',-12,CUT(-2,'stitching')),PO('PO-D',-20,DONE(-2)),PO('PO-E',-30,DONE(-9)),PO('PO-F',-3,{poStatus:'cancelled',currentStage:null}),PO('PO-G',-60,{flow:undefined}),PO('PO-H',-5,{qty:0,sizes:{}}),PO('<x>',-2)]);
  o['product page: every PO with its state in words, counted or not, and why']=/raised 25 Dec 100 pieces Draft, not started Not counted until it is started\./.test(a.li('PO-A'))&&/Started, not cut yet Counted, the ordered pieces\./.test(a.li('PO-B'))
    &&/90 pieces Cut, now at Stitching\. Late by 2 days Counted, the cut pieces\./.test(a.li('PO-C'))&&/Received on 23 Dec, waiting to show in Shopify Counted until Shopify shows them, 7 days at most\./.test(a.li('PO-D'))
    &&/Received on 16 Dec Not counted: received 7 days ago or longer/.test(a.li('PO-E'))&&/Cancelled Not counted\./.test(a.li('PO-F'))&&/Started, not cut yet Old PO, not counted\./.test(a.li('PO-G'))&&/Pieces not known .*Not counted: it has no number of pieces/.test(a.li('PO-H'));
  o['product page: the number opens the PO; a strange number is text, never markup or a link']=/<a href="#po=PO-B">PO-B<\/a>/.test(a.page())&&!a.page().includes('<x>')&&/<b>&lt;x&gt;<\/b>/.test(a.page());
  await a.send([PO('PO-W',-60,{releasedAt:MS(-12)}),PO('PO-X',-100,{releasedAt:MS(-45)}),PO('PO-R',-20,{flow:undefined,poStatus:'reserved',currentStage:null}),PO('PO-S',-60,{releasedAt:null}),PO('PO-T',-60,{flow:undefined,releasedAt:MS(-12)})]);
  o['a draft that waited 48 days counts, its age and its delay from the day it was started']=/raised 26 Oct, started 13 Dec 100 pieces Started, not cut yet\. Late by 2 days Counted, the ordered pieces\./.test(a.li('PO-W'))&&a.item().p.pos.find(p=>p.id==='PO-W').age===12;
  o['started 45 days ago: too old, and it says from when']=/Too old, not counted: started 45 days ago or longer\./.test(a.li('PO-X'))&&/Too old, not counted: raised 45 days ago/.test(a.li('PO-S'));
  o['old style on the product page: the state in words and "Old PO, not counted", also when it was started later']=/Not started in the app Old PO, not counted\./.test(a.li('PO-R'))&&/Started, not cut yet Old PO, not counted\./.test(a.li('PO-T'))&&a.item().onOrder===100;
  // ── old-style POs (owner, 26 Dec 2026: "Leave them for now"): said, never counted ──
  const OLD={flow:undefined,qty:150,sizes:{M:150}},note=()=>(/Also [^<]* not counted/.exec(a.page())||[''])[0];
  await a.go('#inventory/make/now');await a.send([PO('PO-Q',-10,OLD)]);a.R('stkpPaint()');const m0=a.make(),r0=a.row(),n0=note();
  await a.send([PO('PO-Q',-10,OLD),PO('PO-Q2',-44,OLD),PO('PO-Q3',-45,OLD)]);const n1=note();
  o['an old-style PO changes no quantity, whatever its age']=m0===120&&a.make()===120&&a.item().onOrder===0;
  o['the row says it in amber, beside "Open POs None"; two are added up; one of 45 days is not on the row']=n0==='Also 1 old PO, 150 pieces, not counted'&&/Open POs None/.test(r0)&&n1==='Also 2 old POs, 300 pieces, not counted'&&/<span class="stkp-chip w">Also 2 old/.test(a.page());
  a.R('stkpPaint()');
  o['the line under the list counts them with the reason']=/<b>3 old POs are not counted:<\/b> 3 old style\. POs raised more than/.test(a.page())&&/150 pieces, old style<\/small>/.test(a.page());
  await a.send([PO('PO-Q',-10,Object.assign({},OLD,{poStatus:'complete',currentStage:'completed'})),PO('PO-Q2',-9,Object.assign({},OLD,{poStatus:'cancelled',currentStage:null}))]);a.R('stkpPaint()');
  o['an old-style PO that is finished or cancelled is not on the row or in that line']=note()===''&&!/id="stkp-oldpo"/.test(a.page());
  await a.send([PO('PO-Q',-10,OLD)]);
  o['the other screens do not count it either, and their chip says so']=a.R('_siPoOpenFor("GT901").qty')===0&&!/On order/.test(a.R('_siPoChipHtml("GT901")'))&&/1 old PO, 150 pcs, not counted/.test(a.R('_siPoChipHtml("GT901")'));
  o['How is this counted says it']=/Only new-style POs count\. An old-style PO lowers no quantity/.test(a.html());
  // which PO a stock jump belongs to: the one raised last before it
  const calc=(pos,ev)=>a.R('J2=_siPoCalc('+J(pos.map(([id,n,qty,legacy])=>({id,day:D(n),qty,legacy})))+','+J(ev.map(([n,r])=>({d:D(n),stock:r,prev:0,sold:0})))+',"'+D(0)+'",true)')&&a.R('["open","legacy","arrived"].map(k=>J2[k].map(p=>p.id).join()).join("|")');
  o['jump: an older old-style PO does not take the upload of the new PO, and the reverse']=calc([['old',-30,100,true],['new',-10,100]],[[-10,100]])==='|old|new'&&calc([['new',-30,100],['old',-10,100,true]],[[-10,100]])==='new||old';
  o['jump: a late upload goes to the PO raised last before it; each PO takes its own when there are two']=calc([['old',-30,100,true],['new',-10,100]],[[-7,100]])==='|old|new'&&calc([['old',-30,100,true],['new',-10,100]],[[-30,100],[-10,100]])==='||old,new';
  o['jump: raised on the same day, the one whose pieces fit takes it; when both fit the new one; a jump for both explains both']=calc([['old',-5,150,true],['new',-5,100]],[[-5,150]])==='new||old'&&calc([['old',-5,100,true],['new',-5,100]],[[-5,100]])==='|old|new'&&calc([['old',-5,150,true],['new',-5,100]],[[-5,250]])==='||new,old';
  // ── pieces that are on Shopify early: stock 9 -> 109 on a day, 2 sold that day: a rise of 102 ──
  const jump=async(from,to)=>{const b=await open();b.R('{const m=_siHist.byCode.get("GT901");for(const[d,v]of m)if(d>="'+D(from)+'")m.set(d,v+'+to+');}_siSnapshot.items[4]={sku:"GT901-M",available:'+(9+to)+'};_siAxCache=null;_siPoMemo=null');return b;};
  let b=await jump(-3,100);await b.send([PO('PO-1',-5)]);
  o['oversold early: the stock went up by the whole PO after it was raised, so its pieces are in the stock and are not taken off a second time']=b.item().onOrder===0&&b.item().stock===109;
  const once=b.make();await b.send([]);o['with that PO or without it the quantity is the same: nothing is subtracted twice']=b.make()===once;
  await b.see('#inventory/make/now/p/GT901');await b.send([PO('PO-1',-5)]);
  o['its page says when Shopify showed it']=/Not counted: Shopify stock rose on 22 Dec, so its pieces are already in the stock/.test(b.li('PO-1'));
  await b.send([PO('PO-1',-3)]);
  o['oversold on the day the PO was raised: its pieces are in the stock, so they are not taken off again']=b.item().onOrder===0&&b.item().stock===109&&b.make()===once&&/Not counted: Shopify stock rose on 22 Dec, so its pieces are already in the stock/.test(b.li('PO-1'));
  b=await jump(-3,40);await b.send([PO('PO-1',-5)]);const p40=b.item().onOrder;b=await jump(-3,60);await b.send([PO('PO-1',-5)]);
  o['KNOWN LIMIT, only a part put up early: under half the whole PO still counts, from half on none of it does']=p40===100&&b.item().onOrder===0;
  // ── for overselling, as New PO stores it: only what is not on Shopify yet comes off ──
  const OV={oversell:true};
  b=await jump(-3,28);await b.send([]);const none=b.make();await b.send([PO('PO-1',-3,OV)]);   // 28 more and 2 sold that day: a load of 30
  o['for overselling, a load of 30 of 100: only the other 70 come off, down to the quantity to make']=b.item().onOrder===70&&b.item().p.pos[0].q===100&&none-b.make()===Math.min(none,70)&&none>0;
  await b.see('#inventory/make/now/p/GT901');await b.send([PO('PO-1',-3,OV)]);
  o['its page says how many count and how many are in the stock already']=/100 pieces Started, not cut yet Counted: 70 pieces\. The other 30 are for overselling and already in the Shopify stock\./.test(b.li('PO-1'));
  await b.send([PO('PO-1',-2,OV)]);
  o['for overselling and never seen: all 100 come off, and its page says so']=b.item().onOrder===100&&/Counted, the ordered pieces\. For overselling, not seen on Shopify yet\./.test(b.li('PO-1'));
  b.R('_siHist.byCode.delete("GT901");_siPoMemo=null;_siPoVer++');await b.send([PO('PO-1',-2,OV),PO('PO-2',-2,{oversell:false})]);
  o['for overselling without stock history: not taken off, and its page says it was not checked; the other PO still is']=b.item().onOrder===100&&/Not counted: it is for overselling, .* Not checked, there is no stock history\./.test(b.li('PO-1'))&&/Counted, the ordered pieces\./.test(b.li('PO-2'));
  b=await jump(-3,60);await b.send([PO('PO-1',-3,{oversell:false})]);
  o['not for overselling: a jump on its first day is not its own, so its 100 pieces still come off']=b.item().onOrder===100;
  // ── the listener: one, only while the page is open and visible ──
  a=await open();await a.send([PO('PO-1',0)]);a.R('_siPoSync();loadShopifyData&&_siPoSync()');
  o['one listener, however often it is asked for']=a.pos.subs.length===1;
  a.R('currentPage="dashboard";window.showPage("dashboard")');
  const off=a.pos.open(),kept=a.make();a.R('currentPage="shopify-intel";window.showPage("shopify-intel")');const back=a.R('[_siPoState,_siPoLive().text]');a.pos.cache([]);
  o['leaving stops it; coming back starts one, and meanwhile the list that was read stays counted, also when the device copy is empty']=off===0&&a.pos.open()===1&&kept===20&&a.make()===20&&back[0]==='ok'&&/looking for changes, last read 15:00/.test(back[1]);
  await a.send([PO('PO-1',0,CUT(0))]);o['after coming back a change is seen again']=a.make()===30;
  a.A.ctx.document.hidden=true;a.A.state.listeners.visibilitychange.forEach(f=>f());const hid=a.pos.open();
  a.A.ctx.document.hidden=false;a.A.state.listeners.visibilitychange.forEach(f=>f());a.A.state.listeners.visibilitychange.forEach(f=>f());
  o['a hidden tab stops it, a visible one starts one again']=hid===0&&a.pos.open()===1&&a.make()===30;
  const q=a.pos.subs.map(s=>J(s.q));o['the same question every time, so coming back costs only what changed']=new Set(q).size===1;
  // ── when it fails ──
  a=await open({waitMs:60});await a.see('#inventory/make/now');a.pos.cache([PO('PO-1',0)]);
  o['the device copy alone is never taken as the list']=a.item().p.pos===null;
  await wait(60);
  o['no answer in time: not known, said, with Retry, and still 120 without a claim that none are open']=a.R('_siPoState')==='error'&&/id="stkp-nopo"/.test(a.page())&&/id="stkp-retry-po"/.test(a.page())&&/Open POs Not known/.test(a.row());
  await a.send([PO('PO-1',0)]);o['a late answer still counts']=a.make()===20;
  a=await open();await a.see('#inventory/make/small');a.pos.fail({code:'permission-denied'});await wait(15);
  const ref=a.pos.subs.length;o['refused: not known, and it does not try again by itself']=ref===1&&a.R('_siPoState')==='error'&&/could not be read/.test(a.page());
  a.R('window.stkpAgain("po")');await a.send([PO('PO-1',0)]);
  o['Retry starts one new listener and the count is right again']=a.pos.subs.length===2&&a.pos.open()===1&&a.make()===20&&/Open POs live/.test(a.page());
  a.pos.fail({code:'unavailable'});
  o['cut off after it was read: the figures stay, and the page says "not live, last read" with Retry']=a.make()===20&&/Open POs not live, last read 15:00/.test(a.page())&&/id="stkp-retry-po"/.test(a.page())&&!/class="stkp-live on"/.test(a.page());
  await wait(15);await a.send([PO('PO-1',0,CUT(0))]);o['after a failure it starts again by itself, once']=a.pos.subs.length===3&&a.pos.open()===1&&a.make()===30;
  a.pos.cache([]);o['the connection drops: not live, and the empty device copy is not taken']=a.make()===30&&/not live/.test(a.R('_siPoLive().text'));
  a.pos.fail(new Error('x'));a.R('currentPage="dashboard";window.showPage("dashboard")');await wait(15);
  o['leaving while it waits to try again: nothing starts']=a.pos.open()===0;
  // ── a burst, and what a redraw keeps ──
  a=await open();await a.see('#inventory/make/small');await a.send([PO('PO-1',0)]);a.R('stkpPaint()');
  a.R('_rs=0;{const f=stkpSectionHtml;stkpSectionHtml=function(s){_rs++;return f(s);};}');const v0=a.R('_siPoVer');
  a.el('main-content').classList.add('si-takeover');a.el('main-content').scrollTop=410;const box=a.el('stkp-slow');box.tagName='INPUT';box.value='4';box.focus();
  for(let i=2;i<22;i++)a.pos.send([PO('PO-1',0,{qty:100-i})]);
  const during=a.R('_rs');await wait(5);
  o['20 changes at once are one redraw, with the last figure']=during===0&&a.R('_rs')===1&&a.R('_siPoVer')===v0+1&&a.item().onOrder===79;
  o['the redraw keeps scroll, focus and the half-typed number']=a.el('main-content').scrollTop===410&&a.A.state.activeElement===box&&box.value==='4';
  await a.send([PO('PO-1',0,{qty:79,note:'x',printLog:[1]})]);
  o['a change that moves no figure counts nothing again']=a.R('_siPoVer')===v0+1;
  // ── the others that use the same list ──
  o['Needs Attention, the Restock card and the chips read the same live list']=a.R('_siPoOpenFor("GT901").qty')===79&&/On order: 79 pcs/.test(a.R('_siPoChipHtml("GT901")'));
  a.R('_siSection="attention";_siNaSel=""');await a.send([PO('PO-1',0,{poStatus:'cancelled'})]);const na=a.page();
  o['another section of the page is redrawn too']=/si-na/.test(na)&&a.R('_siPoChipHtml("GT901")')==='';
  a.R('_siSection="make"');
  o['How is this counted says what is live and what is not']=/Open POs are live: a change shows here by itself\. Stock is not live: it is read from Shopify twice a day, at about 10 am and 10 pm/.test(a.html());
  a.R('_siPoOff()');return o;
}
module.exports=async function(){
  const s=suite('shopify po live');s.section('The open POs are live');
  const o=await checks(SI,SP,AD);Object.keys(o).forEach(k=>s.ok(k,o[k]===true));
  s.section('each rule broken once');
  const brk=[
    ['a draft counts',"r.st==='draft'||r.st==='cancelled'||!r.qty","r.st==='cancelled'||!r.qty",'created'],
    ['a cancelled PO counts',"r.st==='draft'||r.st==='cancelled'||!r.qty","r.st==='draft'||!r.qty",'cancelled'],
    ['received drops at once',"r.st==='draft'||r.st==='cancelled'||!r.qty","r.st==='draft'||r.st==='cancelled'||r.st==='received'||!r.qty",'received in the app'],
    ['received counts for ever',"tn-_siAxDayNum(p.got)>=C.gotDays","false",'received 6 days ago'],
    ['a same-day upload is not seen',"!own.has(p)&&e.d>=p.day","!own.has(p)&&e.d>p.day",'oversold on the day'],
    ['age from the day it was raised',"_siAxDayNum(p.start||p.day)","_siAxDayNum(p.day)",'a draft that waited'],
    ['old POs count',"if(age!=null&&age>=C.expiryDays)","if(false)",'30 POs raised'],
    ['an old-style PO counts',"(p.legacy?out.legacy:out.open)","out.open",'an old-style PO changes'],
    ['the oldest PO takes the jump',"x.day<y.day?1:x.day>y.day?-1:fit(x)","x.day<y.day?-1:x.day>y.day?1:fit(x)",'jump: an older'],
    ['the size of a jump is not looked at',"fit(x)-fit(y)||","",'jump: raised on the same day'],
    ['the new PO has no first claim',"!!x.legacy-!!y.legacy||","!!y.legacy-!!x.legacy||",'jump: raised on the same day'],
    ['a stock jump is not looked at',"if(hit){","if(false){",'oversold early'],
    ['two listeners',"if(S.on||S.againT)return;","",'one listener'],
    ['it goes on when the page is left',"if(_siLoadAlive()&&!_siFrIsHidden()","if(!_siFrIsHidden()",'leaving while'],
    ['it goes on in a hidden tab',"if(_siLoadAlive()&&!_siFrIsHidden()","if(_siLoadAlive()",'a hidden tab'],
    ['the device copy is taken',"if(s&&s.metadata&&s.metadata.fromCache===true)","if(false)",'the device copy alone'],
    ['a failure empties the list',"function _siPoLost(){","function _siPoLost(){_siPoByCode=new Map();_siPoVer++;",'cut off after'],
    ['every change is drawn alone',"},_SI_PO.burstMs);","},_SI_PO.burstMs);if(!first){_siPoApply();_siPoPaint();}",'20 changes'],
    ['the time of the question moves',"(Math.floor(_siNow()/86400000)-C.readDays)*86400000","Math.random()",'the same question'],
    ['the row note is gone',"if(op.length)c.push","if(false)c.push",'the row says it'],
    ['the row note takes finished ones',"filter(o=>o.got==null)","filter(o=>true)",'an old-style PO that is finished'],
    ['the line forgets the old style',"(p.v==='legacy'||p.v==='old')","p.v==='old'",'the line under the list'],
    ['the product page says "too old" only',"old:r.legacy?oldie:","old:",'product page: every PO']
  ],one=async([name,from,to,label])=>{
    const src=[SI,SP,AD],at=src.findIndex(x=>x.split(from).length===2);if(at<0){s.ok('break "'+name+'": its text stands once',false);return;}
    src[at]=src[at].replace(from,to);let r;try{r=await checks(...src);}catch(e){s.ok('break "'+name+'" is caught',true,'threw: '+e.message);return;}
    const k=Object.keys(r).find(x=>x.startsWith(label));s.ok('break "'+name+'" is caught',!!k&&r[k]!==true,label);
  };
  while(brk.length)await Promise.all(brk.splice(0,6).map(one));   // six at a time: all at once is so slow on a busy machine that the "no answer" limit of waitMs passes
  return s;
};
