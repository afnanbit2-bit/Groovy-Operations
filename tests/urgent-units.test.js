/* tests/urgent-units.test.js: Urgent units: the rules (js/urgent-core.js) and the saves (js/urgent-save.js) on a page that has neither the list of POs nor any file of Stitching, and the tab in Stitching
   (js/ph-mod-urgent.js). In-memory Firestore; the rules text is tested in tests/rules-emulator-urgent.js. Not proven here: the look. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite,ROOT}=require('./harness');
const {boot,NOW}=require('./po-entry-ui-kit');
const {kit,live,pass,ev,DAY,J}=require('./stitch-kit');
const {toHtml}=require('./ph-dom');
const tick=()=>new Promise(r=>setTimeout(r,20));
const WHO={umair:{u:'umair',name:'Umair',role:'fulfillment',stages:[]},arfat:{u:'arfat',name:'Arfat',role:'manager',stages:null},waqas:{u:'waqas',name:'Waqas',role:'worker',stages:['stitching']},
  faizan:{u:'faizan',name:'Faizan',role:'packing',stages:[]},uzaib:{u:'uzaib',name:'Kashif',role:'viewer',stages:['cutting']},afnan:{u:'afnan',name:'Afnan',role:'owner',stages:null},mustafa:{u:'mustafa',name:'Mustafa',role:'manager',stages:null}};

module.exports=async function(){
  const s=suite('urgent-units');
  /* the page of the warehouse: no allPOs, no stitching file */
  async function page(u){
    const d=await boot({po:null,who:'waqas',extra:['js/gvd-core.js','js/gvd-io.js','js/product-library.js','js/por-core.js','js/urgent-core.js','js/urgent-save.js']}),a=d.a;
    a.ctx.session=Object.assign({},WHO[u||'umair']);a.run('delete globalThis.allPOs;');
    d.call=(fn,...args)=>{a.ctx.__a=args;const r=a.run(fn+'(...__a)');return r===undefined?undefined:JSON.parse(J(r));};d.later=(fn,...args)=>{a.ctx.__a=args;return a.run(fn+'(...__a)');};
    d.fill=(rows,x)=>{const l=rows.map(r=>Object.assign(d.call('urgRow',{code:r[0],name:r[0]+' tee'}),typeof r[1]==='object'?{sizes:r[1]}:{units:String(r[1])},r[2]));d.call('urgDraftSet',Object.assign({rows:l,due:'',note:''},x));return l;};
    d.all=()=>d.f.keys('urgent_units/').map(k=>d.f.store.get(k));
    return d;
  }
  const H=36e5,line=(id,code,units,x)=>Object.assign({id,code,name:code+' tee',units,note:'',at:NOW-10*DAY,by:'umair',byName:'Umair',open:true},x);
  const d0=await page(),plan=(lines,pos,o)=>d0.call('urgPlan',lines,pos,o),show=l=>l.map(r=>[r.line.id,r.n.made,r.n.out,r.left,r.pos.map(p=>p.id).join('+')].join(' ')).join(', ');
  const at=(what,sizes,ago,x)=>ev(what,(x&&x.lot)||'sew',sizes,Object.assign({at:NOW-ago*H},x));

  s.section('how far a line is');
  {
    const L=line('a','GHD012',40,{at:NOW-100*H}),P=live('PO-1',{stitch:[at('in',{S:60,M:60},200),at('made',{S:20},150),at('made',{S:10},50,{bad:{S:5}}),at('out',{S:25},40,{bad:{S:5}})]});
    s.eq('only good pieces written after the line; handed over ones were stitched too',show(plan([L],[P])),'a 25 25 15 PO-1');
    s.eq('taken back entries do not count',show(plan([L],[live('PO-1',{stitch:P.stitch.concat(ev('undo','sew',null,{undo:P.stitch[3].id}))})])),'a 10 0 40 PO-1');
    s.eq('no POs on this page: not known, never 0',J(plan([L],null).map(r=>[r.left,r.n,r.pos,r.enough])),'[[null,{},[],false]]');
    s.eq('closed lines are not in it',plan([line('b','GHD012',5,{open:false})],[P]).length,0);
    const M=plan([line('a','GHD012',20)],[live('PO-1',{stitch:[at('out',{S:30},5)]})])[0];s.eq('enough; never more than asked',J([M.n.out,M.left,M.enough]),'[20,0,true]');
  }

  s.section('by size');
  {
    const L=line('a','GHD012',30,{sizes:{S:10,M:20}}),P=live('PO-1',{stitch:[at('out',{S:40,M:5},5)]}),r=plan([L],[P])[0];
    s.eq('a size never fills another one',J([r.by.out,r.left]),'[{"S":10,"M":5},15]');
    s.eq('a PO with none of the sizes cannot fill it',plan([line('a','GHD012',5,{sizes:{XL:5}})],[P])[0].pos.length,0);
  }

  s.section('two lines of one article share the pieces, the earliest due first, then the oldest');
  {
    const A=line('a','GHD012',40,{at:NOW-90*H}),B=line('b','GHD012',40,{at:NOW-80*H,due:'2026-12-20'}),P=live('PO-1',{stitch:[at('out',{S:50},10)]});
    s.eq('the earliest due is shown first and filled first',show(plan([A,B],[P])),'b 40 40 0 PO-1, a 10 10 30 PO-1');
    s.eq('without a day: the oldest first',show(plan([A,Object.assign({},B,{due:undefined})],[P])),'a 40 40 0 PO-1, b 10 10 30 PO-1');
    s.eq('pieces from between the two go to the older one only',show(plan([A,B],[live('PO-1',{stitch:[at('out',{S:50},85)]})])),'b 0 0 40 PO-1, a 40 40 0 PO-1');
    const sum=plan([A,B,line('c','GHD012',9,{at:NOW-70*H,sizes:{S:9}})],[P]).reduce((t,r)=>t+r.n.out,0);s.eq('never more together than were handed over',sum,50);
    s.eq('another article takes nothing',show(plan([A,line('z','GST073',5)],[P])),'z 0 0 5 , a 40 40 0 PO-1');
    s.eq('the code is compared without spaces or small letters',plan([line('a',' ghd012',5)],[P])[0].n.out,5);
  }

  s.section('which POs');
  {
    const L=line('a','GHD012',10),P=live('PO-1'),Q=live('PO-2'),X=live('PO-3',{poStatus:'cancelled'}),C=live('PO-4',{currentStage:'completed'}),G=live('PO-5',{currentStage:'completed',stitch:[at('out',{S:4},5)]});
    s.eq('every open one of the article; a closed one only when it gave pieces',show(plan([L],[P,Q,X,C,G])),'a 4 4 6 PO-1+PO-2+PO-5');
    s.eq('the one on the line alone',show(plan([line('a','GHD012',10,{poId:'PO-2'})],[P,Q,G])),'a 0 0 10 PO-2');
    s.eq('the mark for each PO: what is left, of open POs',J(d0.call('urgByPo',plan([L,line('b','GHD012',5,{at:NOW-DAY})],[P,G]))),'{"PO-1":11}');
    s.eq('one line for any of three POs is one number, not three; a line of one PO apart',J(d0.call('urgMarks',plan([line('a','GHD012',40),line('b','GHD012',5,{poId:'PO-1'})],[P,Q,live('PO-6')]))),J({'PO-1':[{n:40,of:3},{n:5,of:1}],'PO-2':[{n:40,of:3}],'PO-6':[{n:40,of:3}]}));
  }

  s.section('a line that arrived keeps its pieces');
  {
    const A=line('a','GHD012',40,{at:NOW-90*H}),B=line('b','GHD012',40,{at:NOW-80*H}),P=live('PO-1',{stitch:[at('out',{S:40},70)]}),came=x=>Object.assign({},A,{open:false},x);
    s.eq('both open: the older one has them',show(plan([A,B],[P])),'a 40 40 0 PO-1, b 0 0 40 PO-1');
    s.eq('it arrived: they do not count again for the other one, and it is not shown',show(plan([came({done:{at:NOW-60*H}}),B],[P])),'b 0 0 40 PO-1');
    s.eq('taken back: they are free',show(plan([came({back:{at:NOW-60*H}}),B],[P])),'b 40 40 0 PO-1');
    s.eq('pieces from after it arrived are not its own',show(plan([came({done:{at:NOW-75*H}}),B],[P])),'b 40 40 0 PO-1');
  }

  s.section('a line for any size or any PO leaves what another line names');
  {
    const A=line('a','GHD012',10,{at:NOW-90*H}),P=live('PO-1',{stitch:[at('out',{S:10,M:10},5)]});
    s.eq('a size',show(plan([A,line('b','GHD012',10,{sizes:{S:10}})],[P])),'b 10 10 0 PO-1, a 10 10 0 PO-1');
    s.eq('a PO',show(plan([A,line('b','GHD012',10,{poId:'PO-1'})],[live('PO-1',{stitch:[at('out',{S:10},5)]}),live('PO-2',{stitch:[at('out',{S:10},5)]})])),'b 10 10 0 PO-1, a 10 10 0 PO-1+PO-2');
    s.eq('nothing else is there: the first one still gets it',show(plan([A,line('b','GHD012',10,{at:NOW-80*H,sizes:{S:10}})],[live('PO-1',{stitch:[at('out',{S:10},5)]})])),'a 10 10 0 PO-1, b 0 0 10 PO-1');
  }

  s.section('a garment dye PO passes stitching twice');
  {
    const DYE={work:{dye:true}},A=line('a','GHD012',40,{at:NOW-90*H}),B=line('b','GHD012',40,{at:NOW-20*H}),sew=[at('made',{S:60},60),at('out',{S:60},50)],lab=[at('made',{S:60},10,{lot:'labels'}),at('out',{S:60},5,{lot:'labels'})];
    s.eq('the same pieces are not counted twice',show(plan([A],[live('PO-1',Object.assign({stitch:sew.concat(lab)},DYE))])),'a 40 40 0 PO-1');
    s.eq('a line written between the rounds gets what the older one leaves of the labels',show(plan([A,B],[live('PO-1',Object.assign({stitch:sew.concat(lab)},DYE))])),'a 40 40 0 PO-1, b 20 20 20 PO-1');
    s.eq('one round alone, for the lists of Stitching',J(['sew','labels'].map(lot=>plan([A],[live('PO-1',Object.assign({stitch:sew},DYE))],{lot})[0].left)),'[0,40]');
  }

  s.section('counts of another page');
  {
    const a=d0.a;a.ctx.__l=[line('a','GHD012',10,{at:NOW-90*H}),line('b','GHD012',10,{at:NOW-80*H})];a.ctx.__p=[live('PO-1',{rec:[{size:'S',n:15,at:NOW}]})];
    s.eq('shared out by the same rules, under its own name',a.run('JSON.stringify(urgPlan(__l,__p,{counts:{qc:po=>po.rec}}).map(r=>[r.n.qc,r.n.out]))'),'[[10,0],[5,0]]');
    s.eq('and the numbers it gave are not changed',a.run('__p[0].rec[0].n'),15);
  }

  s.section('picking an article, reading what is typed');
  {
    const A=[{id:'GST073',name:'Effortless Tee',colour:'Black'},{id:'GST0731',name:'Other'},{id:'GHD012',name:'Black Hoodie',sizes:['S','M']},{id:'GX1',name:'Old black',active:false}],f=q=>d0.call('urgFind',A,q).map(x=>x.code).join();
    s.eq('by code, by words of the name and colour, retired ones out',J([f('gst073'),f('tee black'),f('black'),f(''),f('zzz')]),'["GST073,GST0731","GST073","GHD012,GST073","",""]');
    const r=x=>d0.call('urgRead',x);
    s.eq('numbers',J([r({units:' 40 '}),r({units:'4x'}),r({units:'-4'}),r({sizes:{S:'10',M:'',L:'0'}}),r({sizes:{S:'1.5'}})]),'[{"units":40},null,null,{"units":10,"sizes":{"S":10}},null]');
    const m=(rows,x)=>d0.call('urgMake',Object.assign({rows,due:'',note:''},x),{u:'umair',name:'Umair'},NOW).key||'ok',R={id:'1',code:'A1',name:'A',units:'5'};
    s.eq('what is refused',J([m([]),m([R]),m([Object.assign({},R,{units:''})]),m([Object.assign({},R,{units:'a'})]),m([R],{due:'2026-12-13'}),m([R],{due:'2026-12-14'}),m(Array(31).fill(R))]),J(['urg.no_rows','ok','urg.no_units','urg.no_number','urg.no_due','ok','urg.no_many']));
  }

  s.section('adding, on a page without POs and without Stitching');
  {
    const d=await page('umair');s.eq('no list of POs and no stitching function here',d.a.run("typeof allPOs+' '+typeof stcStands"),'undefined undefined');
    d.fill([['GST073',40],['GHD012',{S:'10',M:'20'},{poId:'PO-9'}]],{due:'2026-12-20',note:' for the shop '});
    const r=await d.later('urgAdd'),l=d.all();
    s.eq('both are saved in one commit, one document each',J([r.ok,r.n,d.f.st.commitsFull.length,d.f.st.commitsFull[0].map(w=>w.op)]),'[true,2,1,["set","set"]]');
    s.eq('the shape of a line',J(l[1]),J({code:'GHD012',name:'GHD012 tee',note:'for the shop',at:l[1].at,by:'umair',byName:'Umair',open:true,units:30,sizes:{S:10,M:20},poId:'PO-9',due:'2026-12-20'}));
    s.eq('no POs, no day: those fields are left out',J(Object.keys(l[0]).sort()),J(['at','by','byName','code','due','name','note','open','units']));
    s.eq('the form is empty afterwards',d.call('urgDraft').rows.length,0);
    d.fill([['GX1',3],['GX2','3x']]);s.eq('one wrong line: none is saved, the form stays',J([(await d.later('urgAdd')).key,d.all().length,d.call('urgDraft').rows.length]),'["urg.no_number",2,2]');
    const e=await page('mustafa');e.f.put('urgent_units/other',line('other','GST073',5));e.fill([['GST073',7]]);await e.later('urgAdd');s.eq('somebody else added meanwhile: both are there',e.all().length,2);
  }

  s.section('sent twice, saved once');
  {
    const d=await page(),rows=d.fill([['GST073',40]]);
    await d.later('urgAdd');d.call('urgDraftSet',{rows,due:'',note:''});const r=await d.later('urgAdd');
    s.eq('the answer was lost and it is saved again: one line',J([r.ok,r.was.length,d.all().length]),'[true,0,1]');
    d.call('urgDraftSet',{rows:[Object.assign({},rows[0],{units:'50'}),d.call('urgRow',{code:'GHD012',name:'x'})].map((x,i)=>i?Object.assign(x,{units:'5'}):x),due:'',note:''});const q=await d.later('urgAdd');
    s.eq('changed after that: it says what is saved, never adds up, and the new one is saved',J([q.ok,q.was.map(x=>x.units),d.all().map(x=>x.units)]),'[true,[40],[40,5]]');
    d.fill([['A1',1],['A2',2]]);d.f.st.failCommit='boom';const f=await d.later('urgAdd');
    s.eq('a server error: none, the form stays, and its ids',J([f.ok,f.code,f.key,d.all().length,d.call('urgDraft').rows.length]),'[false,"failed","urg.failed",2,2]');
  }

  s.section('no internet');
  {
    const d=await page();d.fill([['GST073',40]]);d.a.run('navigator.onLine=false');
    const r=await d.later('urgAdd');s.eq('it says it is not saved and keeps what was typed',J([r.ok,r.code,d.all().length,d.call('urgDraft').rows[0].units]),'[false,"offline",0,"40"]');
    s.ok('also over a reload',/"units":"40"/.test(d.store['groovy-urg-draft:umair']));
    d.a.ctx.session=WHO.afnan;s.eq('for this login only',d.call('urgDraft').rows.length,0);d.a.ctx.session=WHO.umair;
    d.a.run('navigator.onLine=true');d.f.st.offline=true;s.eq('the browser did not know it was offline: nobody knows if it is saved',J((r=>[r.code,r.key,d.call('urgDraft').rows.length])(await d.later('urgAdd'))),'["unsure","sta.unsure",1]');
    d.f.st.offline=false;s.eq('back on',(await d.later('urgAdd')).ok,true);
    const lose=()=>d.a.run("(()=>{const t=runTransaction;runTransaction=async(...a)=>{runTransaction=t;await t(...a);throw Object.assign(new Error('The service is currently unavailable.'),{code:'unavailable'});};})()");
    d.fill([['GX7',5]]);lose();const u=await d.later('urgAdd'),n=d.all().length,keep=d.call('urgDraft').rows;keep[0].units='8';d.call('urgDraftSet',{rows:keep,due:'',note:''});const w=await d.later('urgAdd');
    s.eq('saved, but the answer was lost; pressed again with another number: compared, one line, and it says what is saved',J([u.key,w.ok,w.was.map(x=>x.units),d.all().length-n,d.all().filter(x=>x.code==='GX7').map(x=>x.units)]),'["sta.unsure",true,[5],0,[5]]');
    await d.later('urgLoad');const l=d.call('urgState').lines.find(x=>x.code==='GX7');lose();const c=await d.later('urgClose',l,'done');s.eq('the same for Arrived: not sure, and pressed again it is fine',J([c.key,(await d.later('urgClose',l,'done')).ok]),'["sta.unsure",true]');
    lose();d.fill([['GX8',2]]);await d.later('urgAdd');await d.later('urgLoad');s.eq('after that an ordinary load looks again at once',d.call('urgState').lines.map(x=>x.code).includes('GX8'),true);
  }

  s.section('who');
  {
    const out=[];for(const u of['umair','mustafa','afnan','waqas','faizan','uzaib','arfat']){const d=await page(u);d.fill([['A1',1]]);out.push(u+' '+(await d.later('urgAdd')).ok);}
    s.eq('who adds',out.join(', '),'umair true, mustafa true, afnan true, waqas false, faizan false, uzaib false, arfat false');
    const q=await page('afnan');q.a.run('qaCanLook=()=>true');q.fill([['A1',1]]);s.eq('the test login never saves',(await q.later('urgAdd')).code,'forbidden');
    const d=await page('umair'),mine=line('m','A1',1),his=line('h','A1',1,{by:'mustafa'});
    s.eq('taking back: the own line; the three any',J([d.call('urgCanBack',mine),d.call('urgCanBack',his),(await d.later('urgClose',his,'back','x')).key,(d.a.ctx.session=WHO.afnan,d.call('urgCanBack',mine))]),'[true,false,"urg.no_back",true]');
  }

  s.section('reading and ending');
  {
    const d=await page();['a','b','c'].forEach((k,i)=>{const l=line(k,'A'+i,5,{open:k!=='c',done:k==='c'?{at:NOW,by:'umair',byName:'Umair'}:undefined,at:NOW-i*DAY});delete l.id;d.f.put('urgent_units/'+k,l);});
    const S=await d.later('urgLoad');s.eq('the open lines only',J([S.lines.map(l=>l.id),S.err,d.f.st.reads]),'[["a","b"],"",["getDocs urgent_units where","getDocs urgent_units where"]]');
    s.eq('and those that arrived since the oldest of them was written, unseen',J(d.a.run('_urgCame.map(l=>l.id)')),'["c"]');
    await d.later('urgLoad');s.eq('not read again at once, only when asked',J([d.f.st.reads.length,(await d.later('urgLoad',true),d.f.st.reads.length)]),'[2,4]');
    const none=await page();await none.later('urgLoad');s.eq('no open line: one read',none.f.st.reads.length,1);
    s.eq('the closed ones on request',J((await d.later('urgLoadClosed')).lines.map(l=>l.id)),'["c"]');
    const r=await d.later('urgClose',S.lines[0],'done'),a=d.f.store.get('urgent_units/a');
    s.eq('arrived: two fields, nothing else, and it leaves the list',J([r.ok,d.f.st.commitsFull.pop().map(w=>[w.op,Object.keys(w.data)]),a.open,a.done.by,a.units,d.call('urgState').lines.map(l=>l.id)]),'[true,[["update",["open","done"]]],false,"umair",5,["b"]]');
    s.eq('it keeps its pieces from now on',d.a.run('_urgCame.map(l=>l.id).join()'),'c,a');
    s.eq('pressed twice: fine',(await d.later('urgClose',S.lines[0],'done')).ok,true);
    d.a.ctx.session=WHO.mustafa;const no=await d.later('urgClose',S.lines[0],'back','late');s.eq('somebody else closed it: refused with the name, nothing is written over',J([no.key,no.p.who,d.f.store.get('urgent_units/a').back]),J(['urg.closed','Umair',undefined]));
    s.eq('back wants a reason, and keeps it',J([(await d.later('urgClose',S.lines[1],'back',' ')).key,(await d.later('urgClose',S.lines[1],'back','not needed')).ok,d.f.store.get('urgent_units/b').back.why,d.all().length]),'["urg.no_why",true,"not needed",3]');
    const many=await page();for(let i=0;i<205;i++)many.f.put('urgent_units/'+String(1000+i),line('x','A1',1));const M=await many.later('urgLoad');s.eq('a bound, and it says so',J([M.lines.length,M.more]),'[200,true]');
    many.f.st.offline=true;const O=await many.later('urgLoad',true);s.ok('a read that fails keeps the older lines and says why',O.lines.length===200&&!!O.err);
    many.f.st.offline=false;s.eq('the next ordinary load tries again at once',(await many.later('urgLoad')).err,'');const k=many.f.st.reads.length;await many.later('urgLoad');s.eq('and a good read is good for 5 minutes',many.f.st.reads.length,k);
    const P=await page();P.f.put('shopify_articles/A1',{image_url:'https://cdn.shopify.com/a.jpg'});await P.later('urgPics',['A1','A2']);await P.later('urgPics',['A1','A2']);s.eq('pictures: one read for each article, once',J([P.call('urgPic','A1'),P.call('urgPic','A2'),P.f.st.reads.length]),'["https://cdn.shopify.com/a.jpg","",2]');
  }

  /* ── the tab ── */
  async function screen(pos,lines,o){
    const d=await kit(pos,o||{}),a=d.a;(lines||[]).forEach(l=>{const x=Object.assign({},l);delete x.id;d.f.put('urgent_units/'+l.id,x);});
    if(o&&o.u)a.ctx.session=Object.assign({},WHO[o.u]);if(o&&o.before)o.before(d);
    a.run("plibArticles=()=>({state:'ok',list:[{id:'GST073',name:'Effortless Tee',sizes:['S','M']},{id:'GHD012',name:'Black Hoodie'}]});plibArticlesLoad=async()=>{};phsRender(document.getElementById('main-content'))");await tick();
    d.txt=()=>d.dom.find('phs-body').textContent;d.said=()=>d.dom.find('phs-said').textContent;d.btn=t=>d.dom.all(d.host(),n=>n.tagName==='BUTTON'&&(t instanceof RegExp?t.test(n.textContent):n.textContent===t));
    d.press=async t=>{const b=d.btn(t)[0];if(!b)throw new Error('no button '+t+' in '+d.txt());d.dom.click(b);await tick();};d.type=(id,v)=>{const b=d.dom.find(id);b.value=v;b.oninput();};
    return d;
  }
  const PR={jobs:[{kind:'printing',vendor:'Asghar Printing'}]};

  s.section('the tab');
  {
    const L=[line('a','GHD012',40,{note:'Dolmen shop',due:'2026-12-13'}),line('b','GST073',5),line('c','GST099',7)];
    const d=await screen([live('PO-130'),live('PO-131',{code:'GST073',jobs:PR.jobs}),live('PO-120',{stitch:[ev('in','sew',{S:60,M:60}),ev('made','sew',{S:12})]})],L,{u:'mustafa'});
    s.eq('first tab, with the count of open lines',d.dom.byClass(d.host(),'phs-tog')[0].textContent,'Urgent units3');
    s.ok('To sew: the POs carry the units, said as one number for both',/^Here now \(2\)PO-1[23]040 urgent units, any of 2 POs.*PO-1[23]040 urgent units, any of 2 POs/.test(d.txt())&&!/Urgent units: 40/.test(d.txt()),d.txt());
    await d.press(/^Urgent units/);const row=id=>d.dom.all(d.host(),n=>n.tagName==='LI'&&n.textContent.includes(id)).map(n=>n.textContent)[0]||'';
    s.ok('a line: asked, stitched, handed over, left, due, who, note, its POs and where they are',/40Asked12Stitched0Handed to QC40Left/.test(row('GHD012'))&&/Late, needed by 13 Dec/.test(row('GHD012'))&&/Dolmen shopUmair, 4 Dec/.test(row('GHD012'))&&/PO-130At Stitching/.test(row('GHD012')),row('GHD012'));
    s.ok('a PO that is not at stitching: it says so, and where it is',/No PO of this article at stitching/.test(row('GST073'))&&/PO-131After the cut/.test(row('GST073')),row('GST073'));
    s.ok('no PO at all',/No open PO of this article/.test(row('GST099')));
    d.type('phs-scan','ghd012');await tick();s.ok('the search works here too',/GHD012/.test(d.txt())&&!/GST099/.test(d.txt()));d.type('phs-scan','');
    await d.press('PO-130');s.eq('one press opens the PO',d.a.run('_phs.open'),'PO-130');s.ok('the open PO says it too',/40 urgent units, any of 2 POs/.test(d.txt()));
  }
  {
    const d=await screen([live('PO-132',PR)],[line('a','GHD012',5,{sizes:{L:3,S:2}})],{u:'mustafa',passes:[pass('G1','PO-132','Printing'),{id:'F1',gpType:'fabric',poId:'PO-132',ts:NOW},pass('G2','PO-999','Embroidery')]});await d.press(/^Urgent units/);s.ok('at a vendor: its own passes only, and no fabric pass',/PO-132At Printing/.test(d.txt()),d.txt());s.ok('sizes in their order',/S 2, L 3/.test(d.txt()));
  }

  s.section('adding and ending on the screen');
  {
    const d=await screen([live('PO-130')],[],{u:'umair'});await d.press(/^Urgent units/);s.ok('nothing asked for',/No urgent units are asked for/.test(d.txt()));
    await d.press('Add urgent units');d.type('phs-u-find','tee');await d.press(/GST073/);d.type('phs-u-find','ghd012');d.dom.find('phs-u-find').onkeydown({key:'Enter',preventDefault(){}});await tick();
    const rows=d.call('urgDraft').rows;s.eq('two articles picked, by press and by Enter',rows.map(r=>r.code).join(),'GST073,GHD012');
    d.type('phs-u-n-'+rows[0].id,'12');await d.press('By size');d.type('phs-u-n-'+rows[0].id+'-M','7');d.type('phs-u-n-'+rows[1].id,'30');const p=d.dom.find('phs-u-po-'+rows[1].id);p.value='PO-130';p.onchange();d.type('phs-u-note','shop');
    await d.press('Close');s.ok('closed without saving: it says so, nothing is lost',/2 typed, not saved yet/.test(d.txt()));await d.press('Add urgent units');
    await d.press('Save 2 articles, 37 units');const l=d.f.keys('urgent_units/').map(k=>d.f.store.get(k));
    s.eq('saved',J(l.map(x=>[x.code,x.units,x.sizes,x.poId,x.note,x.by])),J([['GST073',7,{M:7},undefined,'shop','umair'],['GHD012',30,undefined,'PO-130','shop','umair']]));
    s.ok('said, and in the list at once',/Saved: 2 articles/.test(d.said())&&/Needed now \(2\)/.test(d.txt()));
    const on=async(id,t)=>{d.dom.click(d.dom.all(d.dom.all(d.host(),n=>n.tagName==='LI'&&n.textContent.includes(id))[0],n=>n.tagName==='BUTTON'&&n.textContent===t)[0]);await tick();};
    await on('GST073','Arrived');await d.press('Cancel');await on('GST073','Arrived');await d.press(/^Yes, 7 units arrived/);s.ok('arrived: one press more to be sure',/arrived\./.test(d.said())&&/Needed now \(1\)/.test(d.txt()),d.said());
    await d.press('Take back');d.type('phs-u-why','wrong');await d.press('Take back');s.eq('taken back with the reason',J(d.f.keys('urgent_units/').map(k=>(d.f.store.get(k).back||{}).why)),J([undefined,'wrong']));
    await d.press('Show closed lines');s.ok('both can be looked up',/Arrived or taken back \(2\)/.test(d.txt())&&/Taken back 14 Dec, Umair: wrong/.test(d.txt()),d.txt());
    d.a.run('navigator.onLine=false');await d.press('Add urgent units');d.type('phs-u-find','ghd012');await d.press(/GHD012Black/);d.type('phs-u-n-'+d.call('urgDraft').rows[0].id,'3');await d.press(/^Save 1/);
    d.a.run('navigator.onLine=true');d.f.st.offline=true;await d.press(/^Save 1/);s.ok('the internet broke while saving: not sure, look first, and the number stays',/It is not sure if it was saved\. Press Refresh and look first/.test(d.said())&&d.call('urgDraft').rows.length===1,d.said());d.f.st.offline=false;d.a.run('navigator.onLine=false');await d.press(/^Save 1/);
    s.ok('no internet: not saved, the number is still in its box',/It is not saved/.test(d.said())&&d.dom.find('phs-u-n-'+d.call('urgDraft').rows[0].id).value==='3');
  }

  s.section('who looks');
  for(const u of['waqas','faizan']){const d=await screen([live('PO-130')],[line('a','GHD012',5)],{u});await d.press(/^Urgent units/);s.ok(u+' sees it, without a button to change it',/5Asked/.test(d.txt())&&!d.btn(/Add urgent|Arrived|Take back/).length);}
  {const d=await screen([live('PO-130')],[line('a','GHD012',5)],{u:'afnan',before:x=>x.a.run('qaCanLook=()=>true')});await d.press(/^Urgent units/);s.ok('the test login too',/5Asked/.test(d.txt())&&!d.btn(/Add urgent|Arrived|Take back/).length);}

  s.section('the rule is not live, or no internet: the rest of Stitching works');
  {
    const d=await screen([live('PO-130')],[],{u:'waqas',before:x=>{const g=x.a.ctx.getDocs;x.a.ctx.getDocs=c=>c.__coll==='urgent_units'?Promise.reject(Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'})):g(c);}});
    s.ok('To sew is there; the count of the tab is not a 0',/PO-130/.test(d.txt())&&d.dom.byClass(d.host(),'phs-tog')[0].textContent==='Urgent units?');
    await d.press(/^Urgent units/);s.ok('the tab says it could not be read',/could not be read/.test(d.txt())&&!/No urgent units/.test(d.txt())&&d.btn('Try again').length===1,d.txt());
    await d.press(/^To sew/);await d.press('PO-130');await d.press(/^Received: 120/);s.ok('receiving is saved as before',/Saved/.test(d.said())&&d.f.store.get('pos/PO-130').stitch.length===1,d.said());
  }

  s.section('text is text, words and wiring');
  {
    const x='<img src=x onerror=alert(1)>',d=await screen([live('PO-130')],[line('a',x,5,{name:x,note:x,byName:x})],{u:'mustafa'});await d.press(/^Urgent units/);s.ok('never read as HTML',!toHtml(d.host()).includes('<img src=x')&&d.txt().includes(x));
    const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8'),src=['js/ph-mod-urgent.js','js/urgent-core.js','js/urgent-save.js','js/ph-mod-stitching.js'].map(read),all=src.join('\n'),T=JSON.parse(d.a.run('JSON.stringify(Object.keys(PH_I18N_STR).filter(k=>/^urg\\./.test(k)).map(k=>[k.slice(4),PH_I18N_STR[k].ur]))')),named=T.map(t=>t[0]);
    const lit=[...src[0].matchAll(/(?:_phuD|say|group)\((?:'[a-z]*',)?'([a-z_]+)'\s*[,)]/g),...src[0].matchAll(/_phuBtn\('[^']*','([a-z_]+)'/g),...all.matchAll(/'urg\.([a-z_]+)'/g)].map(m=>m[1]).filter(k=>!['bad','warn'].includes(k));
    s.eq('every word the files name is in js/ph-i18n.js',J(lit.filter(k=>!named.includes(k))),'[]');
    s.eq('and every word there is used',J(named.filter(k=>!/^pl_/.test(k)&&!new RegExp("'(urg\\.)?"+k+"'").test(all))),'[]');
    s.eq('a word for every place a PO can be',J(JSON.parse(d.a.run('JSON.stringify(POR_MILES.map(m=>m.id))')).filter(k=>k!=='either'&&!named.includes('pl_'+k))),'[]');
    s.ok('each has its Urdu',T.every(t=>/[\u0600-\u06FF]/.test(t[1])||t[0]==='by'));
    s.ok('no HTML is put together, no innerHTML',!/innerHTML|insertAdjacent|outerHTML/.test(all));
    const code=t=>t.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');s.ok('the two shared files name no PO list and nothing of Stitching',!/allPOs|allPasses|\bstc[A-Z]|\bphs?[A-Z]*s[A-Z]\w*\(/.test(code(src[1]))&&!/allPOs|allPasses|\bstc[A-Z]|_phs/.test(code(src[2])));
    const IX=read('index.html'),SW=read('sw.js'),pos=f=>IX.indexOf('/js/'+f+'.js?v=');s.ok('loaded in order and precached',pos('urgent-core')>0&&pos('urgent-core')<pos('urgent-save')&&pos('ph-mod-stitching')<pos('ph-mod-urgent')&&['urgent-core','urgent-save','ph-mod-urgent'].every(f=>SW.split("'/js/"+f+".js'").length===2));
  }
  return s;
};
