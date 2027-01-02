/* QC room hygiene check (js/qc-v1-hygiene.js): the pure rules, the role gates, the missed-day count (Sunday off, switch off), the stored shape, the screens on a fake
   Firestore, the printing QC list leaving these documents out, and nothing at all with the QC switch off. Made-up data; no login is named (roles are read from QCF_PEOPLE). */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness.js'),{suite}=harness,J=JSON.stringify,ROOT=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const M=require('./qc-v1-manager.test.js'),{tick}=M.T;
const at=(y,mo,d,h,mi)=>Date.UTC(y,mo-1,d,h-5,mi||0);   // Karachi wall clock -> ms (UTC+5)

function load(user,o){
  o=Object.assign({on:true,store:{},now:at(2027,1,5,9,0)},o);
  const a=M.load(user,{on:o.on}),log=[],reads=[];
  const ctx=a.ctx,store=o.store;
  ctx.db={};ctx.doc=(d,c,id)=>({k:c+'/'+id});
  ctx.getDoc=async r=>{reads.push(r.k);return{exists:()=>r.k in store,data:()=>JSON.parse(J(store[r.k]))};};
  ctx.setDoc=async(r,v)=>{log.push(['set',r.k]);store[r.k]=JSON.parse(J(v));};
  ctx.runTransaction=async(d,f)=>f({get:async r=>ctx.getDoc(r),set(r,v){log.push(['set',r.k]);store[r.k]=JSON.parse(J(v));}});
  ctx.__hnow=o.now;
  a.R(read('js/qc-v1-hygiene.js'));
  if(!o.noPolicy&&!('qc_hygiene/policy' in store))store['qc_hygiene/policy']=Object.assign({kind:'hygiene-policy'},JSON.parse(a.R('JSON.stringify(qchygPolicyDefault())')),{startDay:'2027-01-04',updatedBy:'x',updatedAt:1});
  a.R('_qchygNow=function(){return __hnow;};qcv1Now=function(u){return qcv1On(u)?__hnow:null;};');
  a.store=store;a.log=log;a.reads=reads;a.setNow=t=>{ctx.__hnow=t;};
  return a;
}
const jr=(a,code)=>JSON.parse(a.R('JSON.stringify('+code+')'));
const nowDay=(y,mo,d,h,mi)=>at(y,mo,d,h,mi);

module.exports=async function(){
  const s=suite('qc-v1-hygiene'),eq0=s.eq.bind(s);s.eq=(n,x,y)=>eq0(n,x===undefined?x:J(x),y===undefined?y:J(y));
  const SUB="Submit today's check "+'جمع کریں';
  const src=read('js/qc-v1-hygiene.js');
  const a=load('shahmeer');
  const who=r=>jr(a,"Object.keys(QCF_PEOPLE).filter(function(k){return QCF_PEOPLE[k].roles.indexOf('"+r+"')>-1;})");
  const mgr=who('qc_manager')[0],ops=who('ops_manager')[0],own=who('owner')[0],chk=who('qc_checker')[0],stn=who('qc_station')[0],pk=who('packing_station')[0],vw=who('viewer')[0];
  const can=(fn,u)=>a.R(fn+'('+J(u)+')');

  s.section('the policy');
  {
    const d=jr(a,'qchygPolicyDefault()');
    s.ok('seven standard items, 10:00, on',d.items.length===7&&d.dueTime==='10:00'&&d.on===true&&d.startDay===''&&d.items[0].label==='Floor swept and mopped'&&d.items.every(i=>i.ur),J(d));
    s.ok('the standard policy is valid',jr(a,'qchygPolicyValidate(qchygPolicyDefault())').ok===true);
    const v=p=>jr(a,'qchygPolicyValidate('+J(p)+')');
    const it=n=>Array.from({length:n},(_,i)=>({label:'Item number '+(i+1)}));
    s.ok('1 item is fine, 20 is fine',v({items:it(1),dueTime:'10:00',on:true}).ok&&v({items:it(20),dueTime:'10:00',on:true}).ok);
    s.ok('0 and 21 items are refused',!v({items:[],dueTime:'10:00'}).ok&&!v({items:it(21),dueTime:'10:00'}).ok);
    s.ok('a label of 2 or 81 characters is refused, 3 and 80 pass',!v({items:[{label:'ab'}]}).ok&&!v({items:[{label:'x'.repeat(81)}]}).ok&&v({items:[{label:'abc'}]}).ok&&v({items:[{label:'x'.repeat(80)}]}).ok);
    s.ok('an empty or blank label is refused',!v({items:[{label:'   '}]}).ok&&!v({items:[{label:''}]}).ok);
    s.ok('the same item twice is refused',!v({items:[{label:'Bins emptied'},{label:'bins  emptied'}]}).ok);
    s.ok('due time must be HH:MM',['9:00','24:00','10:60','ten','',null].every(t=>!v({items:it(1),dueTime:t}).ok)&&v({items:it(1),dueTime:'07:30'}).ok);
    s.ok('on must be true or false',!v({items:it(1),dueTime:'10:00',on:'yes'}).ok&&v({items:it(1),dueTime:'10:00',on:false}).value.on===false);
    s.ok('an item without an id gets one, unique',(x=>new Set(x.map(i=>i.id)).size===3)(v({items:it(3)}).value.items));
  }

  s.section('who may do what');
  {
    s.ok('the QC manager submits',can('qchygCanSubmit',mgr)===true);
    s.ok('checker, station, packing, owner, ops manager and the look-only login do not submit',[chk,stn,pk,own,ops,vw].every(u=>can('qchygCanSubmit',u)===false));
    s.ok('owner and ops manager edit the policy; the QC manager does not',can('qchygCanEditPolicy',own)&&can('qchygCanEditPolicy',ops)&&!can('qchygCanEditPolicy',mgr));
    s.ok('checker, station, packing and the look-only login do not edit',[chk,stn,pk,vw].every(u=>!can('qchygCanEditPolicy',u)));
    s.ok('the three manager roles view; the floor does not',[mgr,ops,own].every(u=>can('qchygCanView',u))&&[chk,stn,pk].every(u=>!can('qchygCanView',u)));
    s.ok('nothing in the new file compares a login name',jr(a,'Object.keys(QCF_PEOPLE)').every(k=>!new RegExp('[\'"]'+k+'[\'"]').test(src))&&!/\u2014/.test(src));
  }

  s.section('due, done, late and missed');
  {
    const P={items:[],dueTime:'10:00',on:true,startDay:'2027-01-04'},st=(day,rec,now,pol)=>jr(a,'qchygDayState('+J(day)+','+J(rec||null)+','+J(pol||P)+','+now+')').st;
    s.eq('today before the due time',st('2027-01-05',null,at(2027,1,5,9,59)),'due');
    s.eq('today after the due time, nothing sent',st('2027-01-05',null,at(2027,1,5,10,1)),'missed');
    s.eq('exactly at the due time it is still due',st('2027-01-05',null,at(2027,1,5,10,0)),'due');
    s.eq('a past working day with no record',st('2027-01-05',null,at(2027,1,6,8,0)),'missed');
    s.eq('done',st('2027-01-05',{kind:'hygiene',late:false,at:at(2027,1,5,9,40)},at(2027,1,5,12,0)),'done');
    s.eq('done late',st('2027-01-05',{kind:'hygiene',late:true,at:at(2027,1,5,10,5)},at(2027,1,5,12,0)),'late');
    s.eq('Sunday is a rest day, never missed',st('2027-01-10',null,at(2027,1,11,9,0)),'rest');
    s.eq('a day before the start is never missed',st('2027-01-02',null,at(2027,1,5,9,0)),'before');
    s.eq('a day that has not come',st('2027-01-06',null,at(2027,1,5,9,0)),'future');
    s.eq('switched off: nothing due, nothing missed',st('2027-01-05',null,at(2027,1,6,9,0),{items:[],dueTime:'10:00',on:false}),'off');
    s.eq('switched off does not hide a report that exists',st('2027-01-05',{kind:'hygiene',late:false,at:1},at(2027,1,6,9,0),{items:[],dueTime:'10:00',on:false}),'done');
    s.eq('the Karachi day, not the UTC day, decides (00:30 Karachi is still the day before in UTC)',jr(a,'qchygDayState("2027-01-06",null,'+J(P)+','+Date.UTC(2027,0,5,19,30)+')').st,'due');
    const recs={'2027-01-04':{kind:'hygiene',late:false,at:at(2027,1,4,9,40),items:[{id:'a',label:'Floor',ok:true}]},'2027-01-05':{kind:'hygiene',late:true,at:at(2027,1,5,10,5),items:[{id:'a',label:'Dust covers',ok:false,note:'x'},{id:'b',label:'Bins',ok:true}]}};
    const now=at(2027,1,8,11,0),rows=jr(a,'qchygWeekRows("2027-01-08",'+J(recs)+','+J(P)+','+now+')');
    s.eq('the week rows: two done, then missed days, with today missed after 10:00',rows.map(r=>r.st),['done','late','missed','missed','missed']);
    s.eq('the time and the items not ok are shown',[rows[0].time,rows[1].time,rows[1].notOk],['09:40','10:05',['Dust covers']]);
    s.eq('missed days',jr(a,'qchygMissedDays("2027-01-08",'+J(recs)+','+J(P)+','+now+')'),['2027-01-06','2027-01-07','2027-01-08']);
    const mon=at(2027,1,11,8,0);
    s.ok('Sunday is not a row',!jr(a,'qchygWeekRows("2027-01-11",{},'+J(P)+','+mon+')').some(r=>r.day==='2027-01-10'));
    s.eq('switch off: no missed day at all',jr(a,'qchygMissedDays("2027-01-08",{},'+J({items:[],dueTime:'10:00',on:false})+','+now+')'),[]);
    s.eq('switch off: rows only for days that have a report',jr(a,'qchygWeekRows("2027-01-08",'+J(recs)+','+J({items:[],dueTime:'10:00',on:false})+','+now+')').map(r=>r.day),['2027-01-04','2027-01-05']);
    s.eq('before the start nothing is missed',jr(a,'qchygMissedDays("2027-01-02",{},'+J(P)+','+at(2027,1,2,15,0)+')'),[]);
  }

  s.section('the start day');
  {
    const base={items:[],dueTime:'10:00',on:true},st=(day,now,pol,rec)=>jr(a,'qchygDayState('+J(day)+','+J(rec||null)+','+J(pol)+','+now+')').st;
    s.eq('no startDay: nothing is due today',st('2027-01-05',at(2027,1,5,9,0),base),'notstarted');
    s.eq('no startDay: nothing is missed, even yesterday or after the due time',[st('2027-01-04',at(2027,1,5,9,0),base),st('2027-01-05',at(2027,1,5,15,0),base)],['notstarted','notstarted']);
    const L=Object.assign({startDay:'2027-01-06'},base);
    s.eq('before the start day: nothing is missed',[st('2027-01-04',at(2027,1,7,9,0),L),st('2027-01-05',at(2027,1,7,9,0),L)],['before','before']);
    s.eq('on the start day: due, then missed after the due time',[st('2027-01-06',at(2027,1,6,9,0),L),st('2027-01-06',at(2027,1,6,10,1),L)],['due','missed']);
    s.eq('the day after: a past day with no report is missed',st('2027-01-06',at(2027,1,7,8,0),L),'missed');
    s.eq('launch Wed 6 Jan: the window shows nothing missed on launch morning and only 6 Jan after 10:00',[jr(a,'qchygMissedDays("2027-01-06",{},'+J(L)+','+at(2027,1,6,9,0)+')'),jr(a,'qchygMissedDays("2027-01-06",{},'+J(L)+','+at(2027,1,6,10,30)+')')],[[],['2027-01-06']]);
    s.eq('switch off beats the start day',st('2027-01-07',at(2027,1,8,9,0),Object.assign({},L,{on:false})),'off');
    s.eq('a Sunday and a holiday after the start day are rest days',[st('2027-01-10',at(2027,1,11,9,0),L),jr(a,'qchygDayState("2027-01-08",null,'+J(L)+','+at(2027,1,9,9,0)+',["2027-01-08"])').st],['rest','rest']);
    s.eq('no week rows before the start',jr(a,'qchygWeekRows("2027-01-05",{},'+J(L)+','+at(2027,1,5,12,0)+')'),[]);
    s.ok('a report is refused with no start day and before it',[base,L].every(pl=>/not started yet/.test(jr(a,'qchygBuildReport(Object.assign({},'+J(pl)+',{items:qchygPolicyDefault().items}),{},'+J(mgr)+','+at(2027,1,5,9,0)+',"x")').error)));
    const v=p=>jr(a,'qchygPolicyValidate('+J(Object.assign({items:[{label:'Floor swept'}],dueTime:'10:00'},p))+')');
    s.ok('startDay: empty or a real date; an impossible or odd one is refused',v({}).value.startDay===''&&v({startDay:'2027-01-06'}).value.startDay==='2027-01-06'&&!v({startDay:'2027-02-30'}).ok&&!v({startDay:'6 Jan'}).ok&&!v({startDay:5}).ok);
    s.ok('the stored policy carries startDay only when there is one',jr(a,'qchygPolicyDoc({items:[{label:"Floor swept"}],dueTime:"10:00",on:true,startDay:"2027-01-06"},'+J(own)+',1)').doc.startDay==='2027-01-06'&&!('startDay' in jr(a,'qchygPolicyDoc({items:[{label:"Floor swept"}],dueTime:"10:00",on:true},'+J(own)+',1)').doc));
  }

  s.section('public holidays');
  {
    const hd=jr(a,'qchygHolidayDays({holidays:[{date:"2027-01-06",name:"x"},{date:"2027-01-06"},{date:"bad"},null,{name:"no date"},{date:"2027-01-08"}]})');
    s.eq('valid dates only, once each, sorted',hd,['2027-01-06','2027-01-08']);
    s.eq('nothing readable gives no days',jr(a,'qchygHolidayDays(null)').concat(jr(a,'qchygHolidayDays({holidays:"x"})')),[]);
    const P={items:[],dueTime:'10:00',on:true,startDay:'2027-01-04'},H=['2027-01-06'],st=(day,now,h)=>jr(a,'qchygDayState('+J(day)+',null,'+J(P)+','+now+','+J(h)+')').st;
    s.eq('a listed holiday is a rest day, not missed',st('2027-01-06',at(2027,1,7,9,0),H),'rest');
    s.eq('the same day without the list is missed',st('2027-01-06',at(2027,1,7,9,0),[]),'missed');
    const now=at(2027,1,8,11,0);
    s.eq('missed days skip the holiday',jr(a,'qchygMissedDays("2027-01-08",{},'+J(P)+','+now+','+J(H)+')'),['2027-01-04','2027-01-05','2027-01-07','2027-01-08']);
    s.ok('the week rows leave the holiday out',!jr(a,'qchygWeekRows("2027-01-08",{},'+J(P)+','+now+','+J(H)+')').some(r=>r.day==='2027-01-06'));
    const all={};jr(a,'qchygPolicyDefault()').items.forEach(i=>{all[i.id]={ok:true};});
    s.ok('no report on a holiday',/rest day/.test(jr(a,'qchygBuildReport(Object.assign(qchygPolicyDefault(),{startDay:"2027-01-04"}),'+J(all)+','+J(mgr)+','+at(2027,1,6,9,0)+',"x",'+J(H)+')').error));
  }

  s.section('the answers and the report');
  {
    const items=[{id:'a',label:'Floor swept'},{id:'b',label:'Bins emptied'}],chk2=x=>jr(a,'qchygAnswersCheck('+J(items)+','+J(x)+')');
    s.ok('an unanswered item is refused',/not answered/.test(chk2({a:{ok:true}}).error));
    s.ok('not ok without a note is refused, also a blank note',/write a note/.test(chk2({a:{ok:true},b:{ok:false,note:''}}).error)&&/write a note/.test(chk2({a:{ok:true},b:{ok:false,note:'   '}}).error));
    s.ok('a note over 300 characters is refused',!chk2({a:{ok:true},b:{ok:false,note:'x'.repeat(301)}}).ok);
    s.ok('a photo must come from Cloudinary',!chk2({a:{ok:true},b:{ok:false,note:'dusty',photo:'http://res.cloudinary.com/x.jpg'}}).ok&&!chk2({a:{ok:true},b:{ok:false,note:'dusty',photo:'https://evil.example/res.cloudinary.com/x.jpg'}}).ok);
    const good=chk2({a:{ok:true,note:'ignored',photo:'https://res.cloudinary.com/x/y.jpg'},b:{ok:false,note:' dusty ',photo:'https://res.cloudinary.com/x/z.jpg'}});
    s.eq('a good set: ok items carry no note or photo; not ok keeps both',good.items,[{id:'a',label:'Floor swept',ok:true,note:'',photo:''},{id:'b',label:'Bins emptied',ok:false,note:'dusty',photo:'https://res.cloudinary.com/x/z.jpg'}]);
    const pol=Object.assign(jr(a,'qchygPolicyDefault()'),{startDay:'2027-01-04'}),all={};pol.items.forEach(i=>{all[i.id]={ok:true};});
    const b=(u,now,p,ans)=>jr(a,'qchygBuildReport('+J(p||pol)+','+J(ans||all)+','+J(u)+','+now+',"Made Up")');
    const r=b(mgr,at(2027,1,5,9,40));
    s.eq('the stored shape, on time (id = the day)',[r.id,Object.keys(r.doc).sort(),r.doc.kind,r.doc.day,r.doc.byRole,r.doc.late,r.doc.at===r.doc.createdAt],['2027-01-05',['at','by','byRole','createdAt','day','items','kind','late'],'hygiene','2027-01-05','qc_manager',false,true]);
    s.ok('an item has id, label, ok, note, photo',Object.keys(r.doc.items[0]).sort().join()==='id,label,note,ok,photo');
    s.eq('after the due time it is marked late',b(mgr,at(2027,1,5,10,5)).doc.late,true);
    s.ok('the owner, ops manager, checker, station and packing cannot submit',[own,ops,chk,stn,pk].every(u=>b(u,at(2027,1,5,9,0)).code==='forbidden'));
    s.ok('switched off: refused',b(mgr,at(2027,1,5,9,0),Object.assign({},pol,{on:false})).code==='refused');
    s.ok('a Sunday is refused',/rest day/.test(b(mgr,at(2027,1,10,9,0)).error));
    s.ok('an incomplete answer is refused',b(mgr,at(2027,1,5,9,0),null,{}).code==='refused');
    const pd=(u,p)=>jr(a,'qchygPolicyDoc('+J(p)+','+J(u)+','+at(2027,1,5,9,0)+')');
    const ok=pd(own,pol);
    s.eq('the policy shape (id policy)',[ok.id,Object.keys(ok.doc).sort(),ok.doc.kind],['policy',['dueTime','items','kind','on','startDay','updatedAt','updatedBy'],'hygiene-policy']);
    s.ok('ops manager saves, QC manager and floor do not',pd(ops,pol).ok&&[mgr,chk,stn,pk,vw].every(u=>pd(u,pol).code==='forbidden'));
    s.ok('an invalid policy is refused',pd(own,{items:[],dueTime:'10:00',on:true}).code==='refused');
  }

  s.section('the screens, on a fake Firestore');
  {
    const store={};
    const m=load(mgr,{store});
    await m.go('mg-hyg');await M.T.until(()=>/Floor swept and mopped/.test(m.text()),'the list');
    let t=m.text();
    s.ok('the title, the due time, the Due badge and the seven items',/Hygiene check/.test(t)&&/Today, 10:00/.test(t)&&/Due/.test(t)&&/Ventilation and windows/.test(t)&&/Submit today's check/.test(t),t.slice(0,300));
    s.ok('reads were one document at a time: the policy, 7 days and the holiday list',m.reads.length===9&&m.reads[0]==='qc_hygiene/policy'&&m.reads[8]==='hrm_public/holidays'&&m.reads.slice(1,8).every(r=>/^qc_hygiene\/\d{4}-\d{2}-\d{2}$/.test(r)),m.reads.join());
    m.press(SUB);await tick(10);
    s.ok('nothing answered: the error says so and nothing is written',/Answer every item/.test(m.text())&&!m.log.length);
    const ok=m.btns('Ok');s.ok('an Ok and a Not ok button for every item',ok.length===7&&m.btns('Not ok').length===7);
    for(let i=1;i<7;i++)m.press('Ok',i);
    m.press('Not ok',0);
    m.press(SUB);await tick(10);
    s.ok('not ok without a note: refused, nothing written',/write a note/.test(m.text())&&!m.log.length,m.text().slice(0,400));
    const ta=m.dom.all(m.dom.body,n=>n.tagName==='TEXTAREA')[0];ta.value='Mop marks and dust near the door';m.dom.dispatch(ta,'input');
    m.press(SUB);await M.T.until(()=>m.log.length>0,'the save');await tick(20);
    const rec=store['qc_hygiene/2027-01-05'];
    s.ok('saved in qc_hygiene under the day, not late, with the note',!!rec&&rec.kind==='hygiene'&&rec.late===false&&rec.byRole==='qc_manager'&&rec.items.length===7&&rec.items[0].ok===false&&rec.items[0].note==='Mop marks and dust near the door'&&m.log[0][1]==='qc_hygiene/2027-01-05',J(rec));
    s.ok('the screen now shows Done 09:00 and no form',/Done 09:00/.test(m.text())&&!m.btns(SUB).length,m.text().slice(0,300));
    const re=load(mgr,{store});await re.go('mg-hyg');await M.T.until(()=>/Done 09:00/.test(re.text()),'the reload');
    s.ok('after a reload the result is still there, with the note and the week row',/Mop marks and dust near the door/.test(re.text())&&/Floor swept and mopped/.test(re.text())&&/Done 09:00/.test(re.text()));
    const again=await re.R('qchygSubmit({})');
    s.ok('a second report for the day is refused, never written over',again.ok===false&&JSON.stringify(store['qc_hygiene/2027-01-05'])===JSON.stringify(rec),J(again));
  }
  {
    const late=load(mgr,{now:at(2027,1,5,10,30)});
    await late.go('mg-hyg');await M.T.until(()=>/Floor swept/.test(late.text()),'the list');
    s.ok('after the due time: Missed, and it says it can still go in as late',/Missed/.test(late.text())&&/marked late/.test(late.text()));
    for(let i=0;i<7;i++)late.press('Ok',i);
    late.press(SUB);await M.T.until(()=>late.log.length>0,'the save');
    s.eq('late report',late.store['qc_hygiene/2027-01-05'].late,true);
  }
  {
    const v=load(ops);await v.go('mg-hyg');await M.T.until(()=>/Floor swept/.test(v.text()),'the list');
    s.ok('the Operations Manager views, cannot submit, and sees the way to the checklist',/Only the QC manager submits/.test(v.text())&&!v.btns(SUB).length&&v.btns('Change the checklist').length===1);
    const o=load(own);await o.go('mg-hyg');await M.T.until(()=>/Floor swept/.test(o.text()),'the list');
    s.ok('an owner the same',!o.btns(SUB).length&&o.btns('Change the checklist').length===1);
    const c=load(chk);await c.go('mg-hyg');
    s.ok('a checker is not let in',/not part of your work/.test(c.text())&&!c.reads.length,c.text().slice(0,200));
  }
  {
    const h=load(mgr,{now:at(2027,1,7,11,0)});await h.go('mg-home');await M.T.until(()=>/Hygiene checks missed/.test(h.text())&&!/Hygiene checks missed…/.test(h.text()),'the tile');
    s.ok('Needs you: Mon, Tue, Wed and today after 10:00 are missed',/Hygiene checks missed4/.test(h.text())&&/Missed: Mon 4 Jan, Tue 5 Jan, Wed 6 Jan, Thu 7 Jan/.test(h.text()),h.text().slice(0,700));
    const hh=load(mgr,{now:at(2027,1,7,11,0),store:{'hrm_public/holidays':{holidays:[{date:'2027-01-06',name:'Made up day'}]}}});await hh.go('mg-home');await M.T.until(()=>/Hygiene checks missed/.test(hh.text())&&!/Hygiene checks missed…/.test(hh.text()),'the tile');
    s.ok('a public holiday is not a missed day',/Hygiene checks missed3/.test(hh.text())&&/Missed: Mon 4 Jan, Tue 5 Jan, Thu 7 Jan\./.test(hh.text()),hh.text().slice(0,700));
    const w=load(mgr,{now:at(2027,1,7,11,0)});await w.go('mg-hyg');await M.T.until(()=>/Floor swept/.test(w.text()),'the list');
    s.ok('the week table shows them as Missed',(w.text().match(/Missed/g)||[]).length>=5&&/not checked/.test(w.text()));
    const sun=load(mgr,{now:at(2027,1,10,12,0)});await sun.go('mg-hyg');await M.T.until(()=>/rest day/.test(sun.text()),'Sunday');
    s.ok('Sunday: a rest day, nothing due, no form',!sun.btns(SUB).length&&!/Hygiene checks missed5/.test(sun.text()));
    const off=load(mgr,{now:at(2027,1,7,11,0),store:{'qc_hygiene/policy':{kind:'hygiene-policy',items:[{id:'a',label:'Floor swept',ur:''}],dueTime:'10:00',on:false,updatedBy:'x',updatedAt:1}}});
    await off.go('mg-home');await M.T.until(()=>/Hygiene check/.test(off.text())&&!/…/.test(off.text().slice(off.text().indexOf('Room'))),'the tile');
    s.ok('policy off: the tile says Switched off, nothing is missed',/Hygiene checkSwitched off/.test(off.text())&&!/Missed:/.test(off.text()),off.text().slice(0,600));
    await off.go('mg-hyg');await M.T.until(()=>/switched off/.test(off.text()),'the alert');
    s.ok('policy off: the alert, no form',/The hygiene check is switched off/.test(off.text())&&!off.btns(SUB).length);
    const bad=load(mgr,{store:{'qc_hygiene/policy':{kind:'hygiene-policy',items:[],dueTime:'10:00',on:true}}});await bad.go('mg-hyg');await M.T.until(()=>/Not read/.test(bad.text()),'the error');
    s.ok('a saved policy that is not valid is Not read, never guessed',/Not read/.test(bad.text())&&!bad.btns(SUB).length);
  }

  s.section('not started yet, on the screens');
  {
    const n=load(mgr,{noPolicy:true,now:at(2027,1,7,11,0)});await n.go('mg-hyg');await M.T.until(()=>/has not started yet/.test(n.text()),'the calm message');
    s.ok('no policy start day: a calm message, no form, no Missed',!n.btns(SUB).length&&!/Missed/.test(n.text())&&/Nothing is due and nothing is missed/.test(n.text()),n.text().slice(0,400));
    const h=load(mgr,{noPolicy:true,now:at(2027,1,7,11,0)});await h.go('mg-home');await M.T.until(()=>/has not started yet/.test(h.text()),'the line');
    s.ok('Needs you: no hygiene row, no tile',!/Hygiene checks missed/.test(h.text())&&!/Missed:/.test(h.text()),h.text().slice(0,600));
    const f=load(mgr,{now:at(2027,1,5,9,0),store:{'qc_hygiene/policy':{kind:'hygiene-policy',items:[{id:'a',label:'Floor swept',ur:''}],dueTime:'10:00',on:true,startDay:'2027-01-06',updatedBy:'x',updatedAt:1}}});
    await f.go('mg-hyg');await M.T.until(()=>/starts on Wed 6 Jan/.test(f.text()),'the future start');
    s.ok('before the start day: says when it starts, no form',!f.btns(SUB).length&&/Not started/.test(f.text()));
    const g=load(mgr,{now:at(2027,1,7,11,0),store:{'qc_hygiene/policy':{kind:'hygiene-policy',items:[{id:'a',label:'Floor swept',ur:''}],dueTime:'10:00',on:true,startDay:'2027-01-06',updatedBy:'x',updatedAt:1}}});
    await g.go('mg-home');await M.T.until(()=>/Hygiene checks missed/.test(g.text())&&!/missed…/.test(g.text()),'the tile');
    s.ok('Needs you counts only from the start day (6 and 7 Jan), never earlier',/Hygiene checks missed2/.test(g.text())&&/Missed: Wed 6 Jan, Thu 7 Jan\./.test(g.text()),g.text().slice(0,600));
  }

  s.section('the policy screen');
  {
    const store={},o=load(own,{store});await o.go('mg-policy-hyg');await M.T.until(()=>o.btns('Add an item').length===1,'the form');
    s.ok('seven items, due time and on/off',o.dom.all(o.dom.body,n=>n.tagName==='INPUT'&&/^Hygiene item/.test(n.getAttribute('aria-label')||'')).length===7&&o.dom.all(o.dom.body,n=>n.tagName==='SELECT').length===2);
    o.press('Add an item');o.press('Save');await tick(10);
    s.ok('an empty new item is refused, nothing written',/needs 3 to 80 characters/.test(o.text())&&!o.log.length,o.text().slice(0,400));
    const ins=o.dom.all(o.dom.body,n=>n.tagName==='INPUT'&&/^Hygiene item 8/.test(n.getAttribute('aria-label')||''))[0];ins.value='Fire exit clear';o.dom.dispatch(ins,'input');
    o.dom.all(o.dom.body,n=>n.tagName==='SELECT'&&n.getAttribute('aria-label')==='Hygiene due time')[0].value='09:00';
    o.dom.dispatch(o.dom.all(o.dom.body,n=>n.tagName==='SELECT'&&n.getAttribute('aria-label')==='Hygiene due time')[0],'change');
    o.press('Save');await M.T.until(()=>o.log.length>0,'the save');
    const p=store['qc_hygiene/policy'];
    s.ok('saved as hyg-policy: 8 items, 09:00, on',!!p&&p.kind==='hygiene-policy'&&p.items.length===8&&p.dueTime==='09:00'&&p.on===true&&p.items[7].label==='Fire exit clear'&&o.log.length===1,J(p));
    const ns={},np=load(own,{store:ns,noPolicy:true,now:at(2027,1,5,9,0)});await np.go('mg-policy-hyg');await M.T.until(()=>np.btns('Add an item').length===1,'the form');
    const sf=np.dom.all(np.dom.body,n=>n.tagName==='INPUT'&&n.getAttribute('aria-label')==='Start checking from')[0];
    s.ok('a Start checking from field, empty before the first save',!!sf&&sf.type==='date'&&sf.value==='');
    np.press('Save');await M.T.until(()=>np.log.length>0,'the save');
    s.ok('the first save with the check on and no start day starts today (Karachi)',ns['qc_hygiene/policy']&&ns['qc_hygiene/policy'].startDay==='2027-01-05',J(ns));
    const ed=load(own,{store:ns,now:at(2027,1,5,9,0)});await ed.go('mg-policy-hyg');await M.T.until(()=>ed.btns('Add an item').length===1,'the form');
    const sf2=ed.dom.all(ed.dom.body,n=>n.tagName==='INPUT'&&n.getAttribute('aria-label')==='Start checking from')[0];sf2.value='2027-01-06';ed.dom.dispatch(sf2,'input');ed.press('Save');await M.T.until(()=>ed.log.length>0,'the save');
    s.ok('it can be edited after',ns['qc_hygiene/policy'].startDay==='2027-01-06');
    const q=load(mgr,{store});await q.go('mg-policy-hyg');
    s.ok('the QC manager cannot open the policy screen',/not part of your work/.test(q.text())&&!q.btns('Save').length);
    const n=load(ops,{store});await n.go('mg-policy-hyg');await M.T.until(()=>n.btns('Add an item').length===1,'the form');
    s.ok('the Operations Manager edits it, and it reads back what the owner saved',n.dom.all(n.dom.body,x=>x.tagName==='INPUT'&&/^Hygiene item/.test(x.getAttribute('aria-label')||'')).length===8);
  }

  s.section('the QC switch off');
  {
    const store={},off=load(mgr,{on:false,store,noPolicy:true});
    off.dom.main.textContent='';off.ctx.qcdRenderPage(off.dom.main);await tick(20);
    s.ok('nothing is drawn, nothing is read',!off.dom.byClass(off.dom.body,'qcs').length&&!off.reads.length);
    const r=await off.R('qchygSubmit({})'),p=await off.R('qchygSavePolicy(qchygPolicyDefault())');
    s.ok('a submit and a policy save are refused and write nothing',r.ok===false&&p.ok===false&&!off.log.length&&!Object.keys(store).length);
    s.eq('a read answers the switch and touches no document',[off.R('qchygRead(true).state'),off.reads.length],['error',0]);
    const on=M.load(mgr,{on:true});
    s.ok('the manager file calls the new home block only when it is there',/typeof qchygHome==='function'/.test(read('js/qc-v1-manager.js'))&&on.R("typeof qchygHome")==='undefined');
    s.ok('a file of its own: script tag, precache entry and the two screens',/qc-v1-hygiene\.js/.test(read('index.html'))&&/'\/js\/qc-v1-hygiene\.js'/.test(read('sw.js'))&&/qc-v1-hygiene\.css/.test(read('index.html'))&&/'\/css\/qc-v1-hygiene\.css'/.test(read('sw.js'))&&/id:'mg-hyg'/.test(read('js/qc-v1-ui.js'))&&/id:'mg-policy-hyg'/.test(read('js/qc-v1-ui.js')));
  }
  return s;
};
