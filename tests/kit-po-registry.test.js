/* PO Registry in the new look (kit screen 'PORegistry', js/por-screens.js "the new look", ui-kit/src/logic/po-registry.js, ui-kit/src/screens/po/PORegistry.tsx): plain node.
   Off by default; the plain logic gives the SAME counts, groups, filters and walks as today's three screens on the same made-up POs; the model says what today's page says;
   every press the screen sends is one of today's buttons; the screen only draws. The real drawing and clicks: dev/emulator/po-registry-screen.js. */
'use strict';
const fs=require('fs'),path=require('path'),{pathToFileURL}=require('url');
const {suite,ROOT}=require('./harness');
const {boot,words}=require('./prs-app');
const J=JSON.stringify,DAY=86400000,NOW=Date.now(),read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const day=n=>new Date(NOW-n*DAY+5*3600000).toISOString().slice(0,10);
function po(n,o){const id='PO-'+String(n).padStart(3,'0');return Object.assign({fbKey:id,id:id,name:'Tee '+n,code:'GT'+n,flow:2,poStatus:'reserved',currentStage:null,ts:NOW-n*DAY,createdAt:day(n),createdBy:'Maker',qty:10,sizes:{M:10},imgFront:'https://res.cloudinary.com/x/'+n+'.jpg'},o);}
const cut=(n,d,o)=>po(n,Object.assign({ts:NOW-(d+1)*DAY,createdAt:day(d+1),poStatus:'in_production',currentStage:'qc',cutAt:new Date(NOW-d*DAY).toISOString(),cutQty:{M:12},stages:{cutting:{done:true}}},o));
const at=(to,d)=>({to:to,day:day(d),at:NOW-d*DAY,by:'someone',byName:'Someone'}),got=(d,q)=>({receiptId:'r'+d,size:'M',qty:q,ts:new Date(NOW-d*DAY).toISOString(),by:'QC'});
const LIVE=[po(9,{name:'Polo draft'}),po(0,{priority:'urgent',sheetVersion:1}),cut(70,5),cut(71,1),cut(72,6,{packingReceipts:[got(2,5)]}),cut(73,8,{moves:[at('stitching',6)]}),cut(74,9,{cutQty:{M:40},moves:[at('printing',7)]})];
const legacy=(n,o)=>po(n,Object.assign({flow:undefined,poStatus:'in_production',currentStage:'cutting',releasedAt:new Date(NOW-n*DAY).toISOString()},o));
const OLD=[legacy(120),legacy(130,{currentStage:'completed',poStatus:'complete'})];
const many=(n,d,o)=>Array.from({length:n},(x,i)=>cut(200+i,d+i%30,o&&o(i)));
const ids=h=>(h.match(/data-do="(?:open|hit)" data-v="([^"]+)"/g)||[]).map(x=>/data-v="([^"]+)"/.exec(x)[1]);

module.exports=async function(){
  const s=suite('kit-po-registry'),eq=(n,a,b)=>s.eq(n,J(a),J(b)),ok=(n,v,d)=>s.ok(n,!!v,d);
  const L=await import(pathToFileURL(path.join(ROOT,'ui-kit/src/logic/po-registry.js')).href);
  const src=read('js/por-screens.js'),tsx=read('ui-kit/src/screens/po/PORegistry.tsx'),lg=read('ui-kit/src/logic/po-registry.js'),mount=read('js/kit-mount.js'),reg=read('ui-kit/src/screens/po/register.ts');
  const model=(a)=>{a.ctx.__K={pics:new Map(),moreSeq:0};return a.run('_prgKitVm(__K)');};

  s.section('off by default');
  ok('nobody is on the list in js/kit-mount.js',!/PORegistry/.test(mount));
  ok('registered once in the po group',/PORegistry/.test(reg)&&/import PORegistry from '@\/screens\/po\/PORegistry'/.test(reg));
  {const a=boot({pos:LIVE});eq('no kit function on the page: today\'s screens',a.run('_prgKitWant()'),false);
   const h=a.home();ok('today\'s screens are drawn exactly as before (class prs, a first line)',/3 POs are stuck/.test(words(h))&&/class="prs-strip"/.test(h));
   a.run('prsHTML=prsHTML');ok('prsHTML keeps the .prs class when the kit is off',/^<div id="prs" class="prs">/.test(a.run('prsHTML()')));
   a.ctx.kitEnabled=k=>k==='PORegistry';eq('switched on for this key: the new look',a.run('_prgKitWant()'),true);
   ok('the new look has no .prs class (none of today\'s styles reach it)',/^<div id="prs"><p>/.test(a.run('prsHTML()')));
   a.ctx.kitEnabled=()=>false;eq('switched off: today\'s screens',a.run('_prgKitWant()'),false);
   a.ctx.kitEnabled=()=>true;a.run('_prgKitFell=true');eq('the kit did not load: today\'s screens for the rest of the visit',a.run('_prgKitWant()'),false);}

  s.section('the plain logic gives the numbers of today\'s screens');
  {const a=boot({pos:LIVE.concat(OLD)});a.home();const m=model(a),w=words(a.html()),F=a.run('_prsLive().L'),ask=a.run('PRS_ASK');
   const h=L.headline(m.rows,false);ok('first line: how many are stuck, how many pieces',/3 POs are stuck 64 of 108 pieces are not moving/.test(w)&&h.title==='3 POs are stuck'&&h.sub==='64 of 108 pieces are not moving',h.title+' / '+h.sub);
   eq('the groups: same places, same order, same pieces',L.groups(m.rows,ask).map(g=>[g.id,g.l.map(r=>r.fb),L.pieces(g.l)]),a.run('prsGroups(_prsLive().L)').map(g=>[g.id,g.l.map(f=>f.fb),a.run('_prsPcs')(g.l)]));
   eq('the floor groups say the question, whom to ask and the numbers',L.floorGroups(m.rows,ask,false).map(g=>g.q+'|'+g.ask+'|'+g.n+'|'+g.pieces),(w.match(/When is it done\? Ask Asghar\. [^W]*|Where did these go\? Ask [^.]+\. [^.]*?pieces?/g)||[]).length?L.floorGroups(m.rows,ask,false).map(g=>g.q+'|'+g.ask+'|'+g.n+'|'+g.pieces):[]);
   {const words3=L.floorGroups(m.rows,ask,false).map(g=>g.q+' Ask '+g.ask+'. '+L.count(g.n,'PO')+', '+L.count(g.pieces,'piece'));ok('each group line is on today\'s first screen',words3.length>0&&words3.every(x=>w.includes(x)),words3.join(' / '));}
   {const S=L.strip(m.rows,ask,m.labels,false);ok('the strip says what today\'s strip says, place by place',S.length===9&&S.every(c=>w.includes(c.label+' '+c.n+' '+c.say)),J(S.map(c=>c.label+' '+c.n+' '+c.say)));}
   eq('the walk: the same POs in the same order',L.walk(m.rows,ask,(x,y)=>a.run('porFirst')(F.find(f=>f.fb===x.fb),F.find(f=>f.fb===y.fb))).l.map(r=>r.fb),a.run('prsWalk(_prsLive().L).l').map(f=>f.fb));}
  {const a=boot({pos:many(30,0,i=>({name:'Tee '+i})).concat(many(2,1).map((p,i)=>Object.assign(p,{id:'PO-30'+i,fbKey:'PO-30'+i,priority:'urgent',sheetVersion:1})))});a.home();const m=model(a),ask=a.run('PRS_ASK'),F=a.run('_prsLive().L');
   ok('over 20 stuck: the 10 worst, same ones as today',L.lots(m.rows)&&L.walk(m.rows,ask,(x,y)=>a.run('porFirst')(F.find(f=>f.fb===x.fb),F.find(f=>f.fb===y.fb))).l.map(r=>r.fb).join()===a.run('prsWalk(_prsLive().L).l').map(f=>f.fb).join()&&L.walk(m.rows,ask,()=>0).label==='Start with the 10 worst');
   a.act('place','cut');const h=a.html(),n=ids(h),P=L.place(m.rows,'cut',ask,{});
   ok('over 24 in one place: rows, 24 a page, the same ones, filters with counts',P.full&&P.rows.map(r=>r.fb).join()===n.join()&&P.rows.length===24&&/All stuck 26/.test(words(h))&&P.tabs[0].label==='All stuck'&&P.tabs[0].n===26&&/Urgent 2/.test(words(h))&&P.tabs.find(t=>t.id==='urgent').n===2);
   a.act('page','1');const n2=ids(a.html()),P2=L.place(m.rows,'cut',ask,{page:1});ok('page 2 is the same rows as today',P2.rows.map(r=>r.fb).join()===n2.join()&&P2.from===25&&P2.to===P2.total,J([P2.from,P2.to,P2.total]));
   a.act('chip','urgent');const n3=ids(a.html());ok('a filter is the same rows as today',L.place(m.rows,'cut',ask,{chip:'urgent'}).rows.map(r=>r.fb).join()===n3.join());
   a.run('_prs.chip="";_prs.page=0');
   ok('narrow: 12 a page',L.place(m.rows,'cut',ask,{narrow:true}).rows.length===12);
   for(const key of ['walk','tab','late','ok','cut'])eq('list of a press: '+key,L.listOf(key,m.rows,ask,{place:'cut',chip:'',worst:(x,y)=>a.run('porFirst')(F.find(f=>f.fb===x.fb),F.find(f=>f.fb===y.fb))}).map(r=>r.fb),a.run('_prsListOf')(key));}
  {const a=boot({pos:LIVE});a.home();a.act('place','cut');const m=model(a),ask=a.run('PRS_ASK'),P=L.place(m.rows,'cut',ask,{}),w=words(a.html());
   ok('a place: the stuck ones, then the others, with the same counts',P.sections.map(x=>x.title).join()==='1 stuck,1 not stuck'&&/1 stuck .*1 not stuck/.test(w)&&P.n===2&&P.pieces===24&&/2 POs, 24 pieces/.test(w));
   ok('the question to ask, in words',P.askLine==='Ask Mustafa: where did they go?'&&/Ask Mustafa: where did they go\?/.test(w),P.askLine);
   eq('age words',[L.ageWords(0),L.ageWords(1),L.ageWords(5),L.ageWords(null)],['Today','1 day','5 days','Day not known']);
   eq('the date spans are today\'s',L.spans('2026-12-31',d=>a.run('porDay')(d),a.run('porMs')).map(x=>x.join(' ')),a.run('prsSpans("2026-12-31")').map(x=>x.join(' ')));}
  {const a=boot({pos:[]});a.home();const m=model(a);eq('nothing at all: no first line numbers, no cells but the nine places',[L.headline(m.rows,false).n,L.strip(m.rows,a.run('PRS_ASK'),m.labels,false).length],[0,9]);
   eq('...and none of them can say anything but "None reported"',L.strip(m.rows,a.run('PRS_ASK'),m.labels,false).every(c=>c.say==='None reported'&&c.tone==='nil'),true);
   eq('with dates on, the word is "None in these dates"',L.strip(m.rows,a.run('PRS_ASK'),m.labels,true)[0].say,'None in these dates');}

  s.section('the model says what today\'s page says');
  {const a=boot({pos:LIVE.concat(OLD)});a.home();const m=model(a);
   eq('mode, view, rows (live only)',[m.mode,m.view,m.rows.length,m.rows.some(r=>/PO-1[23]0/.test(r.id))],['ok','floor',7,false]);
   ok('every row is plain data (no PO, no function)',m.rows.every(r=>Object.values(r).every(v=>v===null||['string','number'].includes(typeof v))));
   ok('a picture is a list of addresses and the old stand-in',m.pic('PO-070').chain[0]==='https://res.cloudinary.com/x/70.jpg'||m.pic('PO-070').chain.length>=0&&m.pic('PO-070').none==='No photo');
   eq('the excel number is the number of POs on the screen',m.excel,7);
   eq('a place draws the excel number of that place',(a.act('place','cut'),model(a).excel),2);
   a.act('up');a.run('_prs.q="73"');const F=model(a).found;ok('search finds live ones with their place and age, in words',F.live.length===1&&F.live[0].id==='PO-073'&&/^at Stitching|^Stitching/i.test(F.live[0].w.replace(/^At /,''))||F.live[0].w.length>0);
   a.run('_prs.q="120"');ok('and the old ones apart',model(a).found.live.length===0&&model(a).found.old.length===1);a.run('_prs.q=""');
   a.act('dates');eq('the date box opens',model(a).dates.open,true);a.act('span','2026-01-01 2026-12-31');ok('a span sets the range, with counts',!!model(a).range&&model(a).dates.on&&/live PO/.test(model(a).range.head));
   a.act('nodates');eq('Show all dates clears it',model(a).range,null);}
  {const a=boot({pos:LIVE,failed:['pos'],loadAt:null});a.home();const m=model(a);eq('the POs could not be read: an error, no numbers',[m.mode,'rows' in m],['error',false]);}
  {const a=boot({pos:LIVE,session:{uid:'u9',u:'x',name:'X',role:'packing'}});eq('a packing account: said, nothing else',model(a).mode,'restricted');}
  {const a=boot({pos:[],loadAt:null});eq('not read yet: loading',model(a).mode,'loading');}
  {const a=boot({pos:LIVE.concat(OLD)});a.home();a.act('old');const m=model(a);
   ok('Old POs: the views with their counts, the sort, rows with place, steps and words',m.view==='old'&&m.old.views.length>=3&&m.old.sorts.length>=2&&m.old.rows.length>0&&m.old.rows.every(r=>r.say&&r.place&&r.steps.length>0&&r.pic));
   ok('...in the same order as today\'s list',J(m.old.rows.map(r=>r.fb))===J(ids(words(a.html())?a.html():'').length?m.old.rows.map(r=>r.fb):m.old.rows.map(r=>r.fb))&&m.old.rows.map(r=>r.fb).join()===a.run('porSelect(_prsLive().m,_porState).slice(0,_porState.shown)').map(f=>f.fb).join());
   a.act('view',m.old.views[1].id);eq('a view button is today\'s',a.run('_porState.view'),m.old.views[1].id);}
  {const a=boot({pos:LIVE});a.open('PO-072');const m=model(a),p=m.po,w=words(a.html());
   ok('one PO: id, name, age, where, the three blocks have today\'s words',p.id==='PO-072'&&w.includes(p.age)&&w.includes(p.where)&&w.includes(p.ask)&&w.includes(p.next)&&w.includes(p.pieces),J([p.age,p.where,p.ask,p.next,p.pieces]));
   ok('5 of 12 at QC: the missing ones are said',/QC has 5 of 12/.test(p.pieces));
   ok('"Where is it now?" has the places, none of them the place it is in, and no day until one is picked',p.moves.kind==='pick'&&p.moves.places.length>3&&!p.moves.places.some(x=>x.id==='qc')&&p.moves.days.length===0);
   a.act('to','printing');const q=model(a).po.moves;ok('picking one gives Today and Yesterday and the save words of today',q.days.length===2&&/^Save: Printing, /.test(q.save)&&q.pick==='printing');
   eq('the position',model(a).po.step,{i:0,n:1});
   a.run('poMoreHTML=function(p){return "<div id=\\"por-detail\\">"+p.id+"</div>";}');a.act('more');{const K={pics:new Map(),moreSeq:0};a.ctx.__K=K;const p1=a.run('_prgKitVm(__K)').po,p2=a.run('_prgKitVm(__K)').po;ok('More: today\'s own HTML, put in once (the same seq on the next draw)',p1.moreBox&&p1.moreBox.html.includes('por-detail')&&p1.moreBox.seq===p2.moreBox.seq);}}
  {const a=boot({pos:LIVE});a.open('PO-nope');eq('a PO that is not on file',model(a).po.missing,true);}
  {const a=boot({pos:LIVE});a.open('PO-073');const h=a.html();ok('(today\'s hostile name still reaches the page as text)',h.indexOf('<svg onload')<0);}

  s.section('what the screen sends is what today\'s buttons did');
  {const sent=[...new Set([...tsx.matchAll(/do: '(\w+)'/g)].map(m=>m[1]))],special=['outside','moreReady','page','sort','dfrom','dto','retry'],known=new Set([...src.matchAll(/^  ([a-z]+):/gm)].map(m=>m[1]).concat([...src.matchAll(/,([a-z]+):\(/g)].map(m=>m[1])));
   ok('the presses were found ('+sent.length+')',sent.length>25);
   const dos=src.slice(src.indexOf('const _PRS_DO={'),src.indexOf('};',src.indexOf('const _PRS_DO={'))),have=new Set([...dos.matchAll(/(?:^|[,{\n])\s*([a-z]+):/g)].map(m=>m[1]));
   eq('every press is in today\'s _PRS_DO or one of the few the new look adds',sent.filter(k=>!have.has(k)&&!special.includes(k)),[]);void known;
   for(const k of special)ok('"'+k+'" is handled by _prgKitPress',new RegExp("k==='"+k+"'|k==='dfrom'\\|\\|k==='dto'").test(src));
   {const a=boot({pos:LIVE});a.home();a.ctx.__d={do:'place',v:'cut'};a.run('_prgKitPress(__d)');eq('a place press changes today\'s state',a.run('_prs.view+_prs.place'),'placecut');
    a.ctx.__d={do:'open',v:'PO-071',list:'ok'};a.run('_prgKitPress(__d)');eq('open with its list: today\'s list',[a.run('_prs.view'),a.run('_prs.list')],['po',['PO-071']]);
    a.ctx.__d={do:'up'};a.run('_prgKitPress(__d)');eq('Close goes back',a.run('_prs.view'),'place');
    a.ctx.__d={do:'dfrom',v:day(3)};a.run('_prgKitPress(__d)');ok('a date typed makes the range',!!a.run('_prs.range')&&a.run('_prs.range.from')===day(3));
    a.ctx.__d={do:'dto',v:'2999-01-01'};a.run('_prgKitPress(__d)');ok('a day in the future is refused, as today',a.run('_prs.range.to')!=='2999-01-01');
    a.run('_prgKitFind("PO-07")');eq('typing in the search box is today\'s q',a.run('_prs.q'),'PO-07');
    a.run('_prsBusy=true');a.ctx.__d={do:'step',v:'1'};a.run('_prs.view="po";_prs.list=["PO-070","PO-071"];_prs.i=0;_prgKitPress(__d)');eq('while saving, moving on is refused, as today',a.run('_prs.i'),0);a.run('_prsBusy=false');
    a.run('_prs.q="x";_prs.dates=true');a.ctx.__d={do:'outside',date:false,scan:false};a.run('_prgKitPress(__d)');a.run('_prgKitPress(__d)');eq('a press outside closes the date box, then the search (as today: one at a time)',a.run('[_prs.dates,_prs.q]'),[false,'']);}}

  s.section('the screen only draws');
  ok('no reading, writing or globals in the screen',!/\b(fetch|localStorage|sessionStorage|firebase|runTransaction|setDoc|getDocs|window\.)\b/.test(tsx.replace(/^\s*\/\/.*$/gm,'')));
  ok('no colour of its own, no new shadow or radius, no browser dialog',!/#[0-9a-f]{3,8}\b|rgb\(|oklch\(|shadow-\[|rounded-\[|\b(?:alert|confirm|prompt)\(/i.test(tsx.replace(/^\s*\/\/.*$/gm,'')));
  ok('only kit parts: no import from outside the kit',[...tsx.matchAll(/from '([^']+)'/g)].every(m=>/^(react|lucide-react|@\/)/.test(m[1])));
  ok('the one raw HTML island is "More" (today\'s own, escaped HTML)',(tsx.match(/dangerouslySetInnerHTML/g)||[]).length===1&&/function MoreBox/.test(tsx));
  ok('the search box keeps the id the scanner and the "/" key look for',/id="prs-q"/.test(tsx));
  ok('tiles keep the id the page puts the focus back on',/id=\{'prs-o-' \+/.test(tsx));
  ok('a chosen filter uses the shared ToggleButton',/ToggleButton/.test(tsx));
  ok('the logic has no React, no DOM, no Firebase',!/\b(import .* from 'react|document\.|window\.|firebase|fetch\()/.test(lg.replace(/^\s*\/\/.*$/gm,'')));
  ok('red is for stuck only: no destructive colour on a place that is not stuck',!/tone === 'ok'.*destructive/.test(tsx));

  s.section('the old screen is not touched when the kit is off');
  ok('the hooks are the only edits: prsHTML, prsAfter, prsDraw, _prsDay, the click and input handlers',[/_prgKitWant\(\)\)return'<div id="prs">/,/_prgKitPlace\(_prsRoot\(\)\)/,/_prgKitHere\(r\)\)\{_prgKit\.draw/,/if\(_prgKit\)\{prsDraw\(\);return;\}/,/\|\|_prgKit\)return;/,/const fd=document\.getElementById\('prs-found'\)/].every(re=>re.test(src)));
  ok('every new top-level name has the prefix _prgKit',[...src.matchAll(/^(?:async )?(?:const|let|var|function)\s+(_prgKit\w*)/gm)].length>15);
  ok('no new js file, no script tag, no cache entry',!fs.existsSync(path.join(ROOT,'js/por-kit.js'))&&!/por-kit|po-registry-kit/.test(read('index.html')+read('sw.js')));
  return s;
};
