/* js/roles-join-leave.js: the roles area of the sign-up approval and the Leaver screen, and js/hrm-exit.js after a close. The REAL files run
   together in one context, as in the browser; the server and the kit are fakes. All people are made up. Not proven here: how it looks. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite,ROOT}=require('./harness');
const SC=require('./hrm-corr-scenario');
const HX=require('../js/hrm-exit.js');
const J=JSON.stringify,DAY=86400000,NOW=Date.UTC(2026,11,10,8);
const tick=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));};

const PEOPLE=[['A1','Employee A','QC Manager','QC'],['B1','Employee B','Packer','Packing'],['C1','Employee C','',''],['D1','Employee D','Owner','']].map(p=>({employeeId:p[0],name:p[1],title:p[2],department:p[3],login:false,active:true}));
const as=(id,role,employeeId,o)=>Object.assign({id,role,employeeId,from:NOW-DAY,to:null,cover:null,state:'active',reason:'made up',givenByName:'Employee D'},o||{});
const board=o=>Object.assign({ok:true,now:NOW,look:false,me:{employeeIds:['D1'],codes:['own'],bootstrap:false,isOwner:true},people:PEOPLE,assignments:[as('1','qc_manager','A1')]},o||{});
const task=o=>Object.assign({id:'t1',kind:'disable-login',employeeId:'A1',name:'Employee A',username:'emp-a',steps:[false,false,false,false],doneAt:null,doneBy:null},o||{});

// answers: action -> body, {status, body}, or an Error for a dead line
function app(o){
  o=o||{};
  const calls=[],drawn=[],pages=[];
  const g={console:{log(){},warn(){},error(){}},setTimeout,clearTimeout,setInterval:()=>0,clearInterval(){},AbortController,navigator:{onLine:o.online!==false},currentPage:'roles',
    session:{u:'boss',role:o.role||'owner'},auth:{currentUser:{getIdToken:async()=>'TOK'}},qaCanLook:()=>!!o.qa,gvHasRole:()=>false,document:{getElementById:()=>null},
    kitEnabled:k=>(o.on||[]).includes(k)||!!o.qa,kitUnmount:h=>drawn.push({off:h}),kitMount:(host,screen,props,fallback,key)=>{drawn.push({host,screen,key,vm:props.vm,actions:props.actions,fallback});return Promise.resolve(true);},
    fetch:async(url,init)=>{const body=JSON.parse(init.body);calls.push({url,body});let a=(o.answers||{})[body.action];if(typeof a==='function')a=a(body);if(a instanceof Error)throw a;const st=a&&a.status||200,b=a&&a.status?a.body:a;return{ok:st<300,status:st,json:async()=>Object.assign(st<300?{ok:true}:{},b)};},
    Date:class extends Date{constructor(...a){super(...(a.length?a:[NOW]));}static now(){return NOW;}}};
  g.window=g;g.showPage=p=>pages.push(p);
  const c=vm.createContext(g);
  ['roles-core','roles-give','roles-page','roles-join-leave'].forEach(f=>vm.runInContext(fs.readFileSync(path.join(ROOT,'js',f+'.js'),'utf8'),c,{filename:f+'.js'}));
  return{g,c,calls,drawn,pages,last:()=>drawn[drawn.length-1],run:src=>vm.runInContext(src,c)};
}
const rowOf=(vmo,id)=>vmo.groups.flatMap(x=>x.rows).find(r=>r.id===id);

module.exports=async()=>{
  const s=suite('Roles at sign-up and at leaving');

  s.section('sign-up area: what is shown');
  {
    const a=app({on:['Roles:signup'],answers:{board:board()}}),changes=[];
    let asked=0;
    const area=a.g.rjlSignupArea({},{onChange:l=>changes.push(J(l)),approve:()=>asked++});
    s.eq('first it says it is loading',a.last().vm.state,'loading');
    await tick();
    s.eq('no record chosen yet: it asks for one',a.last().vm.state,'pick');
    area.target({employeeId:'B1',name:'Employee B'});
    let v=a.last().vm;
    s.eq('mounted as the kit screen, behind its own flag',a.last().screen+' '+a.last().key,'RolesSignup Roles:signup');
    s.ok('nothing is ticked, whatever the job title says',v.count===0&&v.groups.every(x=>x.rows.every(r=>!r.on)));
    s.ok('the job title only marks a suggestion',rowOf(v,'packing').suggested&&v.groups.flatMap(x=>x.rows).filter(r=>r.suggested).length===1);
    s.eq('grouped in the order of the role table',v.groups.map(x=>x.name).join(),'Management,Factory floor,Office,Partner');
    s.ok('a role that may not be given to anybody yet is not listed',!rowOf(v,'qa_test')&&!rowOf(v,'denim_partner'));
    s.ok('the two labels can be ticked and say they open nothing',['bundling_worker','facilities_staff'].every(id=>rowOf(v,id).can&&/no app pages/.test(rowOf(v,id).text)));
    s.ok('a taken one-holder seat is greyed and names the holder',!rowOf(v,'qc_manager').can&&/^Held by Employee A/.test(rowOf(v,'qc_manager').text)&&rowOf(v,'qc_manager').one);
    a.last().actions.toggle('qc_manager',true);
    s.eq('a greyed role cannot be ticked by a call either',a.last().vm.count,0);
    a.last().actions.toggle('payroll_preparer',true);
    v=a.last().vm;
    s.ok('a pair that may not be on one person is greyed at once',v.count===1&&!rowOf(v,'payroll_checker').can&&/cannot be both/.test(rowOf(v,'payroll_checker').text),rowOf(v,'payroll_checker').text);
    s.eq('the portal is told id and label',changes[changes.length-1],J([{id:'payroll_preparer',label:'Payroll Preparer'}]));
    a.last().actions.toggle('payroll_preparer',false);
    s.ok('unticking frees the other one',rowOf(a.last().vm,'payroll_checker').can&&changes[changes.length-1]==='[]');
    a.last().actions.toggle('packing',true);
    area.target({employeeId:'C1',name:'Employee C'});
    s.ok('another record: another person, so nothing stays ticked',a.last().vm.count===0&&changes[changes.length-1]==='[]');
    s.eq('no title, no suggestion',a.last().vm.groups.flatMap(x=>x.rows).filter(r=>r.suggested).length,0);
    area.ready(true,'');a.last().actions.approve();
    s.ok('the Approve button of the area opens the portal\'s own question',a.last().vm.approve===true&&asked===1);
    a.last().actions.toggle('packing',true);area.done('emp-c');
    s.ok('done: the login and the roles that went with it',a.last().vm.state==='done'&&a.last().vm.username==='emp-c'&&J(a.last().vm.roles)==='["Packing Team"]');
    s.eq('one read, no save by the area itself',J(a.calls.map(x=>x.body.action)),'["board"]');
  }
  s.section('sign-up area: who may give what, and what goes wrong');
  {
    const a=app({on:['Roles:signup'],role:'worker',answers:{board:board({me:{employeeIds:['B1'],codes:['opm'],bootstrap:false,isOwner:false}})}});
    const area=a.g.rjlSignupArea({},{onChange(){},approve(){}});area.target({employeeId:'C1',name:'Employee C'});await tick();
    const v=a.last().vm;
    s.ok('a non-owner gets the owner-only roles greyed with the reason',rowOf(v,'owner').text==='Only an owner can give this role'&&!rowOf(v,'accountant').can&&rowOf(v,'packing').can);
    s.eq('and is told as whom they approve',v.as,'Approving as Operations Manager');
    let taken=false;
    const b=app({on:['Roles:signup'],answers:{board:()=>board({assignments:taken?[as('1','qc_manager','A1')]:[]})}}),ch=[];
    const bx=b.g.rjlSignupArea({},{onChange:l=>ch.push(l.length),approve(){}});bx.target({employeeId:'C1',name:'Employee C'});await tick();
    b.last().actions.toggle('qc_manager',true);b.last().actions.toggle('packing',true);taken=true;bx.again();await tick();
    s.ok('a seat somebody took meanwhile comes off by itself, the rest stays',b.last().vm.count===1&&!rowOf(b.last().vm,'qc_manager').on&&rowOf(b.last().vm,'packing').on&&ch[ch.length-1]===1);
    for(const[what,ans,state]of[['the server is not switched on',{status:503,body:{error:'off'}},'off'],['this login may give nothing',{status:403,body:{error:'no'}},'refused'],['no answer',new Error('x'),'error']]){
      const c=app({on:['Roles:signup'],answers:{board:ans}});let l=null;
      const ar=c.g.rjlSignupArea({},{onChange:x=>{l=x;},approve(){}});ar.target({employeeId:'C1',name:'Employee C'});await tick();
      s.ok(what+': says so, and no role goes with the approval',c.last().vm.state===state&&l.length===0,c.last().vm.state);
    }
    const q=app({qa:true,answers:{board:board({look:true,me:{employeeIds:[],codes:[],bootstrap:false,isOwner:false}})}});
    const qa=q.g.rjlSignupArea({},{onChange(){},approve(){}});qa.target({employeeId:'C1',name:'Employee C'});await tick();q.last().actions.toggle('packing',true);
    s.ok('the test login sees what an Owner sees and ticks nothing',q.last().vm.look===true&&q.last().vm.count===0&&rowOf(q.last().vm,'accountant').can);
    const f=app({on:['Roles:signup'],answers:{board:board()}}),host={innerHTML:'x'};let fl=null;
    const fa=f.g.rjlSignupArea(host,{onChange:x=>{fl=x;},approve(){}});fa.target({employeeId:'C1',name:'Employee C'});await tick();f.last().actions.toggle('packing',true);
    s.ok('(before the kit fails one role is ticked)',fl.length===1);
    f.last().fallback();
    s.ok('the kit cannot be drawn: the area goes away and no role is sent that nobody can see',host.innerHTML===''&&fl.length===0);
  }

  s.section('after a close: the call and its words');
  {
    const off=app({answers:{leaver:{}}});
    s.ok('flag off: no call, nothing to say',await off.g.rjlAfterClose('A1')===null&&off.calls.length===0);
    const qa=app({qa:true,answers:{leaver:{}}});
    s.ok('the test login: no call',await qa.g.rjlAfterClose('A1')===null&&qa.calls.length===0);
    const say=async ans=>(await app({on:['Roles:leaver'],answers:{leaver:ans}}).g.rjlAfterClose('A1')).text;
    s.eq('ended roles, an empty seat and the task are named',await say({ended:['qc_manager','packing'],vacant:['qc_manager'],kept:[],task:task()}),'Roles ended today: QC Manager, Packing Team. Seat now vacant: QC Manager. The owners have a task: disable this login.');
    s.eq('asked a second time, nothing was open: still a plain answer',await say({ended:[],vacant:[],kept:[]}),'No role was open.');
    s.ok('the last Owner is kept, and it says why',/Not ended: Owner\. Another Owner is needed first/.test(await say({ended:[],vacant:[],kept:['owner']})));
    s.eq('roles not switched on',await say({status:503,body:{}}),'Roles are not switched on, so none were ended.');
    s.eq('a caller who may not see the roles gets no details, and the text needs none',await say({}),'The person\'s open roles are ended.');
    s.eq('a conflict only a person can settle: the server\'s own words, and no promise that the clock does it',await say({status:409,body:{error:'Move the roles by hand.'}}),'No role was ended: Move the roles by hand.');
    for(const[n,e]of[['a dead line',new Error('x')],['a server error',{status:500,body:{error:'Broken.'}}],['a refusal',{status:403,body:{error:'Not you.'}}]])s.ok(n+': the server ends them by itself',/could not be ended from here .*The server ends them by itself, within about 15 minutes\.$/.test(await say(e)));
    const one=app({on:['Roles:leaver'],answers:{leaver:{ended:[]}}});await one.g.rjlAfterClose('A1');
    s.eq('the call carries the person and nothing more',J(one.calls.map(c=>[c.url,c.body])),J([['/.netlify/functions/role-grant',{employeeId:'A1',action:'leaver',idToken:'TOK'}]]));
  }

  s.section('js/hrm-exit.js: the close itself');
  {
    const row={_id:'e1',employeeId:'e1',employeeName:'Employee A',employeeUsername:'e1',type:'resignation',noticeGivenDate:'2026-11-20',lastWorkingDay:'2026-12-05',reason:'Moving to another city',noticeNote:'agreed',status:'settled',voidReason:'',rev:3,audit:[],
      checklist:HX.hexitChecklistNew().map(c=>Object.assign({},c,{done:true,by:'x',byName:'x',at:1,note:'Settled'})),settlement:{state:'approved',net:0}};
    const close=async globals=>{const a=SC.mkApp({exit:true,policies:Object.assign({},SC.ON,{exitActive:true,exitNoticeDays:0,workingDaysPerMonth:30}),employees:[SC.EMP('e1','Employee A',{joinDate:'2024-03-01',basicSalary:30000})],exits:[row],globals});const r=await a.F.hexitClose('e1','');return{r,db:a.db};};
    const plain=await close({}),asked=[];
    s.ok('the fixture closes',plain.r.ok===true,plain.r.message);
    const offNow=await close({rjlOn:()=>false,rjlAfterClose:async id=>{asked.push(id);}});
    s.ok('flag off: the same result, the same writes, no call',J(offNow.r)===J(plain.r)&&!('roles'in offNow.r)&&J(offNow.db.log.writes.map(w=>w.path))===J(plain.db.log.writes.map(w=>w.path))&&asked.length===0);
    let seen='';
    const on=await close({rjlOn:()=>true,rjlAfterClose:id=>{asked.push(id);seen='asked';return new Promise(()=>{});}});
    s.ok('flag on: asked for that person, and the close does not wait for the answer',on.r.ok===true&&seen==='asked'&&asked.join()==='e1'&&typeof on.r.roles.then==='function');
    s.ok('the exit and the person are saved the same way',J(on.db.log.writes.map(w=>w.path))===J(plain.db.log.writes.map(w=>w.path)));
    const bad=SC.mkApp({exit:true,policies:Object.assign({},SC.ON,{exitActive:true}),employees:[SC.EMP('e1','Employee A')],exits:[Object.assign({},row,{status:'clearance'})],globals:{rjlOn:()=>true,rjlAfterClose:async id=>{asked.push('BAD');}}});
    const rb=await bad.F.hexitClose('e1','');
    s.ok('a refused close asks nothing',rb.ok===false&&!asked.includes('BAD'));
  }

  s.section('the Leaver screen');
  {
    const EXITS=[{employeeId:'A1',name:'Employee A',status:'settled',statusLabel:'Settled'},{employeeId:'B1',name:'Employee B',status:'notice',statusLabel:'Serving notice'}];
    let ended=false,steps=[false,false,false,false],doneAt=null;
    const answers={board:()=>board({assignments:ended?[]:[as('1','qc_manager','A1')]}),tasks:()=>({tasks:ended?[task({steps,doneAt})]:[]}),log:()=>({rows:ended?[{at:NOW,what:'exit',role:'qc_manager',employeeId:'A1',name:'Employee A',byName:'Employee D',reason:'Exit closed'}]:[]}),
      leaver:()=>{ended=true;return{ended:['qc_manager'],vacant:['qc_manager'],kept:[],task:task()};},
      task:b=>{if(b.step==='done')doneAt=NOW;else steps=steps.map((x,i)=>i===b.step?b.done:x);return{task:task({steps,doneAt})};}};
    const mk=async o=>{const a=app(Object.assign({on:['Roles:leaver'],answers},o));let exits=o&&o.exits||EXITS;const closed=[];a.g.rjlSetHost({exits:async()=>exits,close:id=>closed.push(id),paint(){}});a.closed=closed;a.exits=x=>{exits=x;};await a.g.rjlLoad(true);a.vm=()=>a.g.rjlLeaverBody();a.do=a.g.rjlLeaverActions();return a;};
    const a=await mk();
    let v=a.vm();
    s.ok('before: the role is active, no task yet, the exit can be closed',v.state==='ready'&&!v.closed&&v.canClose&&J(v.roles)==='[{"role":"QC Manager","state":"active"}]'&&v.task===null);
    a.do.closeExit();
    s.ok('Close exit opens today\'s own question and closes nothing here',a.closed.join()==='A1'&&!a.calls.some(c=>c.body.action==='leaver'));
    a.do.pickLeaver('B1');a.do.closeExit();
    s.ok('an exit that is not settled cannot be closed from here',a.vm().canClose===false&&a.vm().exitNow==='Serving notice'&&a.closed.length===1);
    await a.g.rjlAfterClose('A1');a.exits([Object.assign({},EXITS[0],{status:'closed',statusLabel:'Closed'}),EXITS[1]]);await a.g.rjlLoad(false);
    v=a.vm();
    s.ok('after: the role ended, the seat is vacant, the task waits',v.pid==='A1'&&v.closed&&J(v.roles)==='[{"role":"QC Manager","state":"ended"}]'&&v.vacant==='QC Manager'&&v.task.username==='emp-a'&&!v.task.done&&v.open.length===1);
    s.eq('four steps, the server\'s own list',v.steps.length,4);
    for(let i=0;i<4;i++)await a.do.tick('t1',i,true);
    v=a.vm();
    s.ok('four ticks are saved one by one and it is not done by itself',v.task.ticks.every(Boolean)&&!v.task.done&&a.calls.filter(c=>c.body.action==='task').length===4);
    await a.do.tick('t1','done',true);
    v=a.vm();
    s.ok('Mark done: done, with the day, and gone from the open list',v.task.done&&/2026/.test(v.task.when)&&v.open.length===0);
    s.ok('no call of this file can disable a login',a.calls.every(c=>['board','tasks','log','leaver','task'].includes(c.body.action)));
    const CLOSED=[Object.assign({},EXITS[0],{status:'closed',statusLabel:'Closed'})],again=await mk({exits:CLOSED});
    s.ok('opened fresh later: the log tells what ended',again.vm().closed===true&&again.vm().roles[0].state==='ended');
    const back=await mk({exits:CLOSED,answers:Object.assign({},answers,{tasks:()=>({tasks:[task({returned:true})]}),log:()=>({rows:[{at:NOW,what:'exit',role:'',employeeId:'A1'}]})})});
    s.ok('somebody who is active again is marked, and the log line of a finished task is not a role',back.vm().task.back===true&&back.vm().open[0].back===true&&!back.vm().roles.length);
    const refused=await mk({answers:Object.assign({},answers,{tasks:{status:403,body:{error:'Owners only'}},board:()=>board({me:{employeeIds:['B1'],codes:['hra'],bootstrap:false,isOwner:false},assignments:[]})})});
    s.ok('somebody who is not an owner reads and cannot tick',refused.vm().canTick===false&&/Only the owners/.test(refused.vm().tasksNo));
    const failed=await mk({answers:Object.assign({},answers,{task:{status:409,body:{error:'Changed meanwhile.'}}})});
    await failed.do.tick('t1',0,false);
    s.ok('a refused tick says so and changes nothing on the screen',failed.vm().error==='Changed meanwhile.'&&failed.vm().task.ticks[0]===true&&failed.vm().busy==='');
    const qa=await mk({qa:true});const n=qa.calls.length;await qa.do.tick('t1',0,false);await qa.do.endRoles('A1');
    s.ok('the test login reads it all and saves nothing',qa.vm().look===true&&qa.vm().canTick===false&&qa.calls.length===n);
    const offs=await mk({answers:Object.assign({},answers,{board:{status:503,body:{}},tasks:{status:503,body:{}},log:{status:503,body:{}}})});
    s.eq('server not switched on',offs.vm().state,'off');
    a.g.session={u:'other',role:'worker'};
    s.ok('another login on the same device starts empty',a.vm().state==='loading'&&!a.vm().people);
    const kept=await mk({exits:CLOSED,answers:Object.assign({},answers,{board:board({assignments:[as('9','qc_checker','A1')]})})});
    s.ok('a role still open after the exit: it says so and offers to end it now',kept.vm().closed===true&&kept.vm().retry===true&&kept.vm().roles.some(r=>r.state==='waiting'));
  }

  s.section('the files');
  {
    const src=fs.readFileSync(path.join(ROOT,'js/roles-join-leave.js'),'utf8'),html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8'),sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
    const at=f=>html.indexOf('/js/'+f+'.js');
    s.ok('loaded after the Roles page and the exits',at('roles-join-leave')>at('roles-page')&&at('roles-page')>at('roles-give')&&at('roles-join-leave')>at('hrm-exit'));
    s.ok('each roles file is loaded and precached once',['roles-core','roles-give','roles-page','roles-join-leave'].every(f=>html.split('/js/'+f+'.js').length===2&&sw.split("'/js/"+f+".js'").length===2));
    s.ok('no direct database call in it',!/\b(setDoc|updateDoc|addDoc|deleteDoc|getDoc|getDocs)\b/.test(src));
  }
  return s;
};
