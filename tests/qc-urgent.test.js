/* tests/qc-urgent.test.js: the look-only tab "Urgent units" of the QC Department (js/qc-urgent.js) over Stitching's own rules and reads (js/urgent-core.js, js/urgent-save.js) and the in-memory Firestore
   of the QC suites: QC's two counts, who sees it, that nothing of it saves, and a list that cannot be read. The database rule itself is tested in tests/rules-emulator-urgent.js. Not proven here: the look. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite,ROOT}=require('./harness');
const {world,person,CLOCK,DAY,domkit,J}=require('./qc-dye-kit');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8'),sleep=n=>new Promise(r=>setTimeout(r,n||40));
const FILES=['js/gvd-core.js','js/gvd-io.js','js/urgent-core.js','js/urgent-save.js','js/ph-mod-urgent.js','js/qc-urgent.js'],SEVEN=['live','urgent','dye','barcode','bstock','disposition','older'];
const T=CLOCK.t,H=36e5,iso=ms=>new Date(ms).toISOString();
let n=0;
const line=(id,code,units,x)=>Object.assign({id,code,name:code+' tee',units,note:'',at:T-50*H,by:'umair',byName:'Umair',open:true},x);
const row=(kind,size,qty,ago,x)=>Object.assign({id:'D'+(++n),kind,size,qty,ts:iso(T-ago*H),by:'Haris'},x),sent=(size,qty,ago,x)=>Object.assign({id:'STN-'+(++n)+'-'+size,transferId:'STN-'+n,size,qty,ts:iso(T-ago*H),by:'Faizan'},x);
const po=(id,x)=>Object.assign({id,fbKey:id,flow:2,code:'TST1',name:'Tee',qty:100,sizes:{S:50,M:50},cutQty:{S:50,M:50},cutAt:iso(T-9*DAY),poStatus:'in_production',currentStage:'qc',ts:T-10*DAY,packingReceipts:[],qcDispositions:[],stockTransfers:[]},x);

async function page(S,u){
  const d=await person(S,u,{files:FILES}),c=d.app.ctx,store={};c.localStorage={getItem:k=>k in store?store[k]:null,setItem(k,v){store[k]=String(v);},removeItem(k){delete store[k];}};
  const dom=domkit.install(c);
  d.app.run("phI18nSetLang('en');currentPage='qc-dept';_gppPassState=()=>({ok:true});phqcLoadPos=async()=>_qcd.pos;_qcd.pos={state:'ok',rows:allPOs};");
  const all=f=>dom.all(dom.body,f),P={d,dom,run:x=>d.app.run(x),txt:()=>dom.body.textContent,all,rows:()=>all(k=>/qcu-row/.test(k.className||'')).map(k=>k.textContent),
    nums:()=>all(k=>/qcu-row/.test(k.className||'')).map(r=>dom.all(r,k=>k.className==='qcu-num').map(k=>k.childNodes[0].textContent)),buttons:()=>dom.all(c.document.getElementById('qcu'),k=>k.tagName==='BUTTON').map(b=>b.textContent),
    async tab(t){d.app.run("_qcd.detail='';_qcd.tab="+J(t||'urgent')+";qcdRenderPage(document.getElementById('main-content'))");await sleep();}};
  return P;
}
module.exports=async function(){
  const s=suite('qc-urgent');
  const d=await person(world(),'haris',{files:FILES}),calc=(f,...a)=>{d.app.ctx.__a=a;return JSON.parse(d.app.run('JSON.stringify('+f+'(...__a))'));};
  const plan=(l,p)=>calc('qcuPlan',l,p),show=l=>l.map(r=>r.line.id+' '+r.n.passed+' '+r.n.sent).join(', ');

  s.section('what counts as passed and as sent');
  {
    const L=line('a','TST1',40);
    s.eq('repairs and B-stock are not passed; a repaired piece that passed is',show(plan([L],[po('PO-1',{qcDispositions:[row('passed','S',10,5),row('rafu','S',6,5),row('washing','S',2,5),row('alteration','M',3,5),row('bstock','M',4,5),row('rework_to_bstock','S',1,4),row('rework_to_barcode','S',2,3)]})])),'a 12 0');
    const p=row('passed','S',10,8),q=row('passed','S',7,4);
    s.eq('a sorting that was taken back is out, the right one',show(plan([line('a','TST1',40,{at:T-6*H})],[po('PO-1',{qcDispositions:[p,q,row('passed','S',-10,2,{id:'QCV-'+p.id,voidOf:'x'})]})])),'a 7 0');
    s.eq('a minus that names no row comes off the newest',J(calc('qcuPassed',po('PO-1',{qcDispositions:[p,q,row('passed','S',-9,2)]})).map(r=>r.n)),'[8]');
    s.eq('only what was written after the line',show(plan([L],[po('PO-1',{qcDispositions:[row('passed','S',10,60),row('passed','S',5,9)],stockTransfers:[sent('S',3,55),sent('S',4,2)]})])),'a 5 4');
    s.eq('passed before the line and sent after it: it did pass',show(plan([L],[po('PO-1',{qcDispositions:[row('passed','S',10,60)],stockTransfers:[sent('S',8,2)]})])),'a 8 8');
    s.eq('by size: one never fills another',J(plan([line('a','TST1',20,{sizes:{S:5,M:15}})],[po('PO-1',{qcDispositions:[row('passed','S',30,5),row('passed','M',4,5)]})])[0].by.passed),'{"S":5,"M":4}');
    s.eq('never more than the line wants',show(plan([line('a','TST1',6)],[po('PO-1',{qcDispositions:[row('passed','S',30,5)],stockTransfers:[sent('S',30,2)]})])),'a 6 6');
    s.eq('a row with no time that can be read fills nothing',show(plan([L],[po('PO-1',{qcDispositions:[row('passed','S',30,5,{ts:''})]})])),'a 0 0');
    s.eq('an old-style PO is left out, as in Stitching',plan([L],[po('PO-1',{flow:undefined,qcDispositions:[row('passed','S',30,5)]})])[0].pos.length,0);
  }

  s.section('garment dye');
  {
    const dye=(x,log)=>po('PO-1',Object.assign({work:{dye:{vendor:'Febknit'}},packingReceipts:[{receiptId:'R1',size:'S',qty:50,ts:iso(T-40*H)}],qcLog:log||[]},x)),L=line('a','TST1',40),after=n=>({id:'L'+n,what:'after',sizes:{S:n},at:T-6*H,by:'haris'});
    s.eq('counted at QC and out at the dyer: not passed',show(plan([L],[dye()])),'a 0 0');
    s.eq('a sorting written before the count after the dye does not count',show(plan([L],[dye({qcDispositions:[row('passed','S',30,30)]})])),'a 0 0');
    s.eq('only as many as QC counted after the dye',show(plan([L],[dye({qcDispositions:[row('passed','S',30,3)]},[after(18)])])),'a 18 0');
    s.eq('that count taken back: none again',show(plan([L],[dye({qcDispositions:[row('passed','S',18,3)]},[after(18),{id:'U',what:'undo',undo:'L18',why:'wrong',at:T-H}])])),'a 0 0');
  }

  s.section('where the pieces are');
  {
    const w=x=>calc('qcuWhere',x,[],T),st=(id,sizes,ago)=>({id,what:'out',lot:'sew',sizes,at:T-ago*H,by:'raees',byName:'Raees',day:'2026-12-15'}),inn={id:'I',what:'in',lot:'sew',sizes:{},at:T-60*H,by:'raees',byName:'Raees',day:'2026-12-13'};
    s.ok('sent by stitching and not counted yet is said',/QC has 30 from stitching not counted/.test(w(po('PO-1',{stitch:[inn,st('A',{S:30},5)]}))),w(po('PO-1',{stitch:[inn,st('A',{S:30},5)]})));
    s.ok('finished: nothing more',w(po('PO-1',{currentStage:'completed',qcReconClosedAt:iso(T)}))==='Finished');
    const g=world();s.ok('a garment dye PO says its step',/not counted|QC has 0/.test(w(g.get('pos/PO-501'))),w(g.get('pos/PO-501')));
  }

  s.section('two lines never share a piece');
  {
    const P=po('PO-1',{qcDispositions:[row('passed','S',50,5)],stockTransfers:[sent('S',30,2)]}),A=line('a','TST1',40,{at:T-90*H}),B=line('b','TST1',40,{at:T-80*H,due:'2026-12-20'});
    s.eq('one article: the earliest date is filled first, then the oldest line',show(plan([A,B],[P])),'b 40 30, a 10 0');
    s.eq('no dates: the oldest line first',show(plan([line('a','TST1',40,{at:T-90*H}),line('c','TST1',40,{at:T-70*H})],[P])),'a 40 30, c 10 0');
    const two=[P,po('PO-2',{qcDispositions:[row('passed','S',40,4)],stockTransfers:[sent('S',40,3)]})];
    s.eq('a PO that another line names is left for that line',J(plan([line('a','TST1',40,{due:'2026-12-20'}),line('b','TST1',30,{poId:'PO-1'})],two).map(r=>[r.line.id,r.n.passed,r.n.sent])),'[["a",40,40],["b",30,30]]');
    const came=Object.assign({},A,{id:'z',open:false,done:{at:T-H,by:'umair',byName:'Umair'}});
    s.eq('a line that arrived keeps its pieces: the next one gets the rest, and it is not in the list',show(plan([came,line('n','TST1',40,{at:T-80*H})],[P])),'n 10 0');
    s.eq('what came after it arrived is free',show(plan([Object.assign({},came,{done:{at:T-6*H,by:'umair'}}),line('n','TST1',40,{at:T-80*H})],[P])),'n 40 30');
    s.eq('one PO on both lines',show(plan([line('a','TST1',40,{at:T-90*H,poId:'PO-1'}),line('b','TST1',40,{at:T-80*H,poId:'PO-1'})],[P])),'a 40 30, b 10 0');
    let seed=7;const rnd=k=>(seed=(seed*16807)%2147483647)%k;let bad='';
    for(let i=0;i<400&&!bad;i++){
      const pos=[1,2,3].map(k=>{const pass=[0,1,2].map(()=>row('passed','SM'[rnd(2)],1+rnd(20),1+rnd(90)));return po('PO-'+k,{qcDispositions:pass,stockTransfers:pass.filter(()=>rnd(2)).map(x=>sent(x.size,1+rnd(x.qty),Math.max(0,(T-Date.parse(x.ts))/H-rnd(20))))});});
      const ls=[0,1,2,3].map(k=>{const z=rnd(3)?undefined:{S:1+rnd(15),M:1+rnd(15)};return line('l'+k,'TST1',z?z.S+z.M:1+rnd(40),Object.assign({at:T-rnd(95)*H},z?{sizes:z}:{},rnd(3)?{}:{poId:'PO-'+(1+rnd(3))},rnd(2)?{due:'2026-12-1'+rnd(9)}:{},k===3?{open:false,done:{at:T-rnd(20)*H,by:'umair'}}:{}));});
      const r=plan(ls,pos),sum=k=>r.reduce((t,x)=>t+x.n[k],0),has=k=>pos.reduce((t,p)=>t+p[k].reduce((a,x)=>a+x.qty,0),0);
      if(sum('passed')>has('qcDispositions')||sum('sent')>has('stockTransfers')||r.some(x=>x.n.sent>x.n.passed||x.n.passed>x.line.units))bad=J([i,ls,r.map(x=>x.n)]).slice(0,600);
    }
    s.eq('400 made-up mixes: never more than there are, never more sent than passed',bad,'');
  }

  s.section('not known is never 0');
  {
    const r=plan([line('a','TST1',4)],null)[0];s.eq('no POs: no number',J([r.n,r.left]),'[{},null]');
  }

  const stock=()=>{
    const S=world(),put=l=>S.put('urgent_units/'+l.id,(({id,...x})=>x)(l));S.put('pos/PO-1',po('PO-1',{qcDispositions:[row('passed','S',12,5),row('rafu','M',3,5)],stockTransfers:[sent('S',5,2)],packingReceipts:[{receiptId:'R',size:'S',qty:20,ts:iso(T-9*H)}]}));
    put(line('a','TST1',40,{note:'<b>shop</b>',due:'2026-12-01',poId:'PO-1',sizes:{S:30,M:10}}));put(line('b','ZZZ9',7));put(line('c','TST1',5,{open:false,back:{at:T,by:'umair',byName:'Umair',why:'x'}}));return S;
  };
  s.section('the tab, for QC and the test login');
  for(const u of['haris','faizan','shahmeer','claude']){
    const S=stock(),p=await page(S,u),was=J([...S.colKeys('urgent_units')].map(k=>S.get(k)));await p.tab('live');
    s.ok(u+': one tab, with the number of open lines, before it is opened',p.all(k=>k.getAttribute&&k.getAttribute('data-qcd-tab')==='urgent').map(k=>k.textContent).join()==='Urgent units2',p.txt().slice(0,300));
    await p.tab();const t=p.rows();
    s.ok(u+': article, pieces, sizes, day, note, PO, place',t.length===2&&/TST1 tee/.test(t[0])&&/S 30 · M 10/.test(t[0])&&/for PO-1/.test(t[0])&&/Late, needed by 1 Dec/.test(t[0])&&t[0].includes('<b>shop</b>')&&/PO-1/.test(t[0])&&/At QC. QC has .*3 in repair, 7 passed and not sent/.test(t[0]),t[0]);
    s.eq(u+': wanted, passed, sent',J(p.nums()),'[["40","12","5"],["7","0","0"]]');
    s.ok(u+': an article with no PO says so',/any size · any PO/.test(t[1])&&/No open PO of this article/.test(t[1]));
    s.eq(u+': nothing to press but reading again, no box to type in',J([p.buttons(),p.dom.all(p.d.app.ctx.document.getElementById('qcu'),k=>/^(INPUT|SELECT|TEXTAREA|FORM)$/.test(k.tagName||'')).length]),'[["Refresh"],0]');
    s.ok(u+': no money on it',!/Rs|PKR|price|cost/i.test(p.d.app.ctx.document.getElementById('qcu').textContent));
    p.run("globalThis.__w=0;runTransaction=setDoc=updateDoc=addDoc=async()=>{__w++;throw new Error('a write');};");p.dom.click(p.all(k=>k.getAttribute&&k.getAttribute('data-qdy')==='urgent-refresh')[0]);await sleep();
    s.eq(u+': and nothing was written',J([p.run('__w'),J([...S.colKeys('urgent_units')].map(k=>S.get(k)))===was]),'[0,true]');
    s.ok(u+": Stitching's own saves refuse as well",p.run('urgCanAdd()')===false&&p.run('urgCanBack(urgState().lines[0])')===false);
  }
  {
    const p=await page(stock(),'mustafa');await p.tab();s.ok('a manager keeps his right, in Stitching: here he only looks too',p.run('urgCanAdd()')===true&&J(p.buttons())==='["Refresh"]');
    const src=read('js/qc-urgent.js');
    s.ok('the file calls no save of any kind',!/urgAdd|urgClose|urgDraft|urgRow|runTransaction|setDoc|updateDoc|addDoc|deleteDoc|_phuClose|_phuSave|phuTab|qcsSave/.test(src));
    s.ok('typed text never goes in as HTML',!/innerHTML|insertAdjacentHTML/.test(src));
    const html=read('index.html'),at=f=>html.indexOf('/js/'+f);s.ok('on the page after what it needs, and precached',at('urgent-save.js')>0&&at('urgent-save.js')<at('qc-urgent.js')&&at('qc-dye.js')<at('qc-urgent.js')&&read('sw.js').includes("'/js/qc-urgent.js'"));
    const css=read('css/main.css'),b=css.slice(css.indexOf('/* qc-urgent START'),css.indexOf('/* qc-urgent END'));s.ok('its colours are the Studio variables',b.length>500&&!/#[0-9a-f]{3,8}\b/i.test(b.replace(/#main-content/g,'')));
  }

  {
    const S=stock();S.put('urgent_units/d',{code:'TST1',name:'Tee',units:8,note:'',at:T-60*H,by:'umair',byName:'Umair',open:false,done:{at:T-H,by:'umair',byName:'Umair'}});const p=await page(S,'haris');await p.tab();
    s.eq('a line that arrived is read along: its 8 pieces are not given to the next line',J(p.nums()[0]),'["40","4","0"]');
  }

  s.section('the list cannot be read');
  for(const [why,msg,says]of[['the rule is not live','Missing or insufficient permissions.',/the database does not allow it yet\. The other tabs work as usual/],['no internet','Failed to get document because the client is offline.',/Check the internet and try again\. The other tabs work as usual/]]){
    const S=stock(),p=await page(S,'haris');p.run("globalThis.__bad=true;globalThis.__gd=getDocs;getDocs=async q=>{if(__bad&&q.path==='urgent_units')throw Object.assign(new Error("+J(msg)+"),{code:'x'});return __gd(q);};");
    await p.tab('live');s.ok(why+': Live POs opens, the tab shows no number',/PO-1/.test(p.txt())&&p.all(k=>k.getAttribute&&k.getAttribute('data-qcd-tab')==='urgent')[0].textContent==='Urgent units',p.txt().slice(0,400));
    await p.tab();s.ok(why+': the tab says so',says.test(p.txt())&&!p.rows().length&&!/Nothing is urgent/.test(p.txt()),p.txt().slice(0,500));
    for(const t of SEVEN.filter(t=>!['urgent'].includes(t))){p.run('qcdSetTab('+J(t)+')');await sleep(10);s.ok(why+': '+t+' still opens',p.run('_qcd.tab')===t&&(h=>h.childNodes.length>0||String(h.innerHTML).length>50)(p.d.app.ctx.document.getElementById('qcd-host')),p.d.app.ctx.document.getElementById('qcd-host').innerHTML);}
    p.run('qcdSetTab("urgent")');await sleep();s.eq(why+': there is a button to try again',J(p.buttons()),'["Try again"]');p.run('__bad=false');p.dom.click(p.all(k=>k.getAttribute&&k.getAttribute('data-qdy')==='urgent-refresh')[0]);await sleep();s.eq(why+': it reads',p.rows().length,2);
    p.run('__bad=true;_urg.lines=null;_urg.at=0;qcdSetTab("live");qcdSetTab("urgent")');await sleep();const none=p.rows().length;p.run('__bad=false;qcdSetTab("live");qcdSetTab("urgent")');await sleep();s.eq(why+': opening the tab again reads too, with nothing pressed',J([none,p.rows().length]),'[0,2]');
    p.run('__bad=true');p.dom.click(p.all(k=>k.getAttribute&&k.getAttribute('data-qdy')==='urgent-refresh')[0]);await sleep();s.ok(why+', later: the older list stays and says it may be old',/This list may be old/.test(p.txt())&&p.rows().length===2);
  }
  {
    const p=await page(stock(),'haris');p.run("_qcd.pos={state:'error',rows:null}");await p.tab();
    s.ok('the POs cannot be read: the lines stay, the counts are not known, never 0',J(p.nums())==='[["40","?","?"],["7","?","?"]]'&&/the counts are not known/.test(p.txt())&&!/No open PO/.test(p.txt()),p.txt().slice(0,500));
    p.run("_qcd.pos={state:'ok',rows:allPOs};_gppPassState=()=>({ok:false});qcuPaint()");s.ok('the gate passes are not read: the place is not known, the counts are',/the place is not known/.test(p.txt())&&p.nums()[0][1]==='12');
    p.run("_gppPassState=()=>({ok:true});urgPlan=()=>{throw new Error('x');};qcuPaint()");s.ok('a fault in it stays in this tab',/could not be shown\. The other tabs work as usual/.test(p.txt())&&p.run('qcdSetTab("live")')===true&&(await sleep(),/PO-1/.test(p.txt())),p.txt().slice(0,500));
  }
  return s;
};
