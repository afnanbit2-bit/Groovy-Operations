/* The Roles page: js/roles-page.js (its model, its calls, who sees it) and ui-kit/src/screens/roles/ (view only). The rules it asks are js/roles-core.js and js/roles-give.js
   (tests/roles-core, roles-give); the drawing and the whole flows are walked in a real browser by dev/emulator/roles-screens.js. People here are made up. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite,ROOT}=require('./harness');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8'),J=JSON.stringify;
const src=read('js/roles-page.js'),core=require('../js/roles-core.js'),give=require('../js/roles-give.js');
const DAY=86400000,NOW=Date.UTC(2026,5,10,7,0);   // 10 June 2026, noon in Pakistan
const FLAGS=['Roles:people','Roles:cover','Roles:leaver','Roles:log'];
const TSX=fs.readdirSync(path.join(ROOT,'ui-kit/src/screens/roles')).concat(fs.readdirSync(path.join(ROOT,'ui-kit/src/screens/roles/parts')).map(f=>'parts/'+f)).filter(f=>/\.tsx?$/.test(f));

const P=(employeeId,name,login)=>({employeeId,name,title:'Helper',department:'Store',login,active:true});
const A=(id,role,employeeId,o)=>Object.assign({id,role,employeeId,from:NOW-30*DAY,to:null,cover:null,state:'active',reason:'x'},o);
const board=o=>Object.assign({ok:true,now:NOW,look:false,me:{employeeIds:['e1'],codes:['own'],bootstrap:false,isOwner:true},
  people:[P('e1','Test A',true),P('e2','Test B',true),P('e3','Test C',true),P('e4','Test D',false)],
  assignments:[A('a1','owner','e1'),A('a2','cutting_lead','e2'),A('a3','packing','e3')]},o);

/* The page in a vm: the fetch answers what the test says, the kit records what it is asked to draw. */
function world(o){
  o=o||{};
  const calls=[],mounts=[],toasts=[],timers=[],els={};
  const el=id=>els[id]||(els[id]={id,innerHTML:'',style:{},textContent:'',setAttribute(){},parentNode:{insertBefore(x){els[x.id]=x;}}});
  el('rpg-host');
  const g={console,Promise,JSON,Date:class extends Date{static now(){return g.__now;}constructor(...a){super(...(a.length?a:[g.__now]));}},Math,Number,String,Object,Array,Error,Set,Map,isNaN,AbortController,navigator:{onLine:o.online!==false},
    setTimeout:(f,ms)=>{timers.push([f,ms]);return timers.length;},clearTimeout(){},__now:NOW,
    window:{},document:{getElementById:id=>els[id]||null,createElement:()=>({style:{},setAttribute(){},parentNode:null}),querySelector:q=>q==='.app-body'?el('app-body'):null},
    session:o.session===undefined?{u:'testa',role:'owner'}:o.session,currentPage:'roles',auth:{currentUser:{getIdToken:()=>Promise.resolve('tok')}},
    kitEnabled:k=>(o.flags||[]).includes(k),kitMount:(h,name,props,fall,key)=>{mounts.push({name,props,fall,key});},kitUnmount(){},qaCanLook:()=>!!o.look,gvHasRole:(...c)=>c.some(x=>(o.codes||[]).includes(x)),
    gvSkeleton:()=>'<i></i>',showToast:(m,t)=>toasts.push([m,t]),
    fetch:async(u,i)=>{const b=JSON.parse(i.body);calls.push([u,b]);const r=(o.answer||(()=>({status:200,body:b.action==='log'?{ok:true,rows:[],more:false}:board()})))(b);if(r==='down')throw new Error('down');return{ok:r.status<400,status:r.status,json:async()=>r.body};}};
  const ctx=vm.createContext(g);
  vm.runInContext(read('js/roles-core.js').replace(/if\(typeof module[\s\S]*$/,'')+'\n'+read('js/roles-give.js').replace(/if\(typeof module[\s\S]*$/,'')+'\n'+src.replace(/if\(typeof module[\s\S]*$/,''),ctx);
  const run=s=>vm.runInContext(s,ctx),settle=async()=>{for(let i=0;i<20;i++)await Promise.resolve();await new Promise(r=>setImmediate(r));};
  return{g,run,calls,mounts,toasts,timers,els,settle,last:()=>mounts[mounts.length-1],
    open:async()=>{run('rpgRenderPage({set innerHTML(v){globalThis.__html=v;}})');await settle();},html:()=>g.__html};
}

module.exports=async function(){
  const s=suite('kit-roles');

  s.section('1 flags off: nothing');
  { const w=world();
    s.eq('no tab, so no menu entry',[w.run('rpgTabs().length'),w.run('rpgCanSee()')].join(),'0,false');
    await w.open();s.ok('the page only says it is closed',/not open for this login/.test(w.html())&&!w.mounts.length);
    ['dashboard','prod-ops','roles','store-inventory'].forEach(p=>w.run('rpgBanner('+J(p)+')'));await w.settle();
    s.eq('no call and no timer, on any page',w.calls.length+w.timers.length,0);
    const km=require('../js/kit-mount.js');
    FLAGS.concat('Roles:signup').forEach(f=>s.eq('shipped off: '+f,J(km.KIT_PILOT_SCREENS[f]),'[]'));
    const sh=read('js/shared.js');
    s.eq('the menu, the More sheet, the router and the banner go through the page file',[/if\(typeof rpgCanSee==='function'&&rpgCanSee\(\)\)mainItems\.push/,/if\(typeof rpgCanSee==='function'&&rpgCanSee\(\)\)items\.push/,/id==='roles'\)\{if\(typeof rpgRenderPage/,/typeof rpgBanner==='function'\)rpgBanner\(id\)/].map(r=>r.test(sh)).join(),'true,true,true,true');
  }

  s.section('2 who sees which tab');
  { const ids=o=>world(o).run('rpgTabs().map(t=>t.id).join()');
    s.eq('one flag, one tab',ids({flags:['Roles:log']}),'log');
    s.eq('the Leaver tab waits for its own file',ids({flags:FLAGS}),'people,cover,log');
    const w=world({flags:FLAGS});w.run("rpgRegisterTab('leaver',{vm:()=>({x:1}),actions:{y(){}}})");
    s.eq('and then stands where the mock has it',w.run('rpgTabs().map(t=>t.id).join()'),'people,cover,leaver,log');
    s.eq('a login that may give nothing sees nothing, flag or not',ids({flags:FLAGS,session:{u:'testb',role:'manager'},codes:['pck','qcc','bnd','fac']}),'');
    s.eq('the codes asked are those that give a role in the table',(/gvHasRole\(([^)]*)\)/.exec(src)||[])[1].replace(/'/g,'').split(',').sort().join(),[...new Set(core.ROL_TABLE.flatMap(r=>r.grantedBy))].sort().join());
    s.eq('a role that gives roles sees it',ids({flags:FLAGS,session:{u:'testb',role:'manager'},codes:['opm']}),'people,cover,log');
    s.eq('nobody signed in: nothing',ids({flags:FLAGS,session:null}),'');
    s.eq('each tab has its own flag and screen',J(w.run('RPG_TABS.map(t=>[t.flag,t.screen])')),J([['Roles:people','RolesPeople'],['Roles:cover','RolesCover'],['Roles:leaver','Leaver'],['Roles:log','RolesLog']]));
    const reg=read('ui-kit/src/screens/roles/register.ts');['RolesPeople','RolesCover','RolesLog'].forEach(n=>s.ok(n+' is registered in the kit',new RegExp('\\b'+n+'\\b').test(reg)));
  }

  s.section('3 the page: loading, ready, off, error, old, offline');
  { const w=world({flags:FLAGS});w.run('rpgRenderPage({innerHTML:""})');s.eq('loading first',w.last().props.vm.state,'loading');await w.settle();
    const v=w.last().props.vm;s.eq('then the list',[w.last().name,w.last().key,v.state,v.tab,v.who].join('|'),'RolesPeople|Roles:people|ready|people|Owner');
    s.eq('a read names itself in the address, and carries the token',J(w.calls[0]),J(['/.netlify/functions/role-grant?look=board',{action:'board',idToken:'tok'}]));
    let ans={status:500,body:{ok:false,error:'Broken'}};const e=world({flags:FLAGS,answer:()=>ans});await e.open();s.eq('an error',[e.last().props.vm.state,e.last().props.vm.error].join('|'),'error|Broken');
    ans={status:200,body:board()};e.last().props.actions.retry();await e.settle();s.eq('Try again reads it',e.last().props.vm.state,'ready');
    ans='down';e.last().props.actions.retry();await e.settle();s.ok('a list that is there stays, with a note',e.last().props.vm.state==='ready'&&/did not answer/.test(e.last().props.vm.error));
    ans={status:503,body:{ok:false,error:'Roles are not switched on yet.'}};e.last().props.actions.retry();await e.settle();s.eq('not switched on: no list is shown',[e.last().props.vm.state,e.last().props.vm.body].join('|'),'off|');
    const f=world({flags:FLAGS,online:false});await f.open();s.eq('offline: no call',[f.last().props.vm.state,f.calls.length].join('|'),'offline|0');
    w.last().fall();await w.settle();s.ok('the kit does not load: words and a button, not an empty page',/could not be opened/.test(w.els['rpg-host'].innerHTML));
  }

  s.section('4 Give or remove');
  { const w=world({flags:FLAGS});w.g.b=board({assignments:board().assignments.concat(A('a4','cutting_lead','e3',{to:NOW+2*DAY,cover:{forEmployeeId:'e2'}}),A('a5','qc_checker','e3',{from:NOW+3*DAY,state:'scheduled'}),A('a6','bundling_worker','e4'),A('a7','packing','e4',{state:'pending'}))});
    const vmOf=id=>w.run('rpgPeopleVm(b,'+J(id)+','+NOW+')');
    s.eq('dates are Pakistan days; an end shows its last day',[w.run('rpgDay('+Date.UTC(2026,5,9,19,30)+')'),w.run('rpgLastDay(rogDayEnd('+NOW+'))')].join('|'),'10 Jun 2026|10 Jun 2026');
    s.eq('rows of one person: role, badge, note',J(vmOf('e3').rows.map(r=>[r.role,r.cover,r.coverFor,r.note])),J([['Packing Team',false,'',''],['Cutting Lead',true,'Test B',''],['QC Checker',false,'','Starts 13 Jun 2026']]));
    s.eq('a role that waits, and a label that does not',J(vmOf('e4').rows.map(r=>[r.role,r.label,r.note])),J([['Bundling Worker',true,''],['Packing Team',false,'Waits for the first sign-in']]));
    s.eq('one-holder seats: held, vacant, covered',J(vmOf('e1').seats.filter(x=>x.held).map(x=>[x.label,x.holders,x.covers])),J([['Cutting Lead','Test B',['Test C covering until 12 Jun 2026']]]));
    s.eq('five seats, straight from the role table',vmOf('e1').seats.map(x=>x.role).join(),core.ROL_TABLE.filter(r=>r.one).map(r=>r.id).join());
    const ask=(p,r,f,t)=>w.run('rpgAddVm(b,'+[p,r,f||'2026-06-10',t||''].map(J).join()+','+NOW+')');
    s.eq('held by somebody: their name, and Cover is offered',J([ask('e4','cutting_lead').kind,ask('e4','cutting_lead').useCover,/^Held by Test B\. One holder/.test(ask('e4','cutting_lead').text)]),J(['no',true,true]));
    s.eq('held already',ask('e3','packing').kind,'has');
    s.ok('no login: it waits; a label needs none',/waits as pending/.test(ask('e4','qc_checker').text)&&/opens no page/.test(ask('e4','facilities_staff').text));
    s.eq('dates: yesterday, end before start, a broken date',[ask('e4','qc_checker','2026-06-09').kind,ask('e4','qc_checker','2026-06-12','2026-06-11').kind,ask('e4','qc_checker','2026-02-31').kind].join(),'dates,dates,dates');
    s.eq('today is "now", an end is the last moment of its day',J(w.run("rpgDates('2026-06-10','2026-06-12',"+NOW+")")),J({ok:true,reason:'',to:give.rogDayEnd(NOW+2*DAY)}));
    w.g.b=board({me:{employeeIds:['e2'],codes:['opm'],bootstrap:false,isOwner:false}});
    s.ok('the Operations Manager: not an owner role, not to oneself',/Only an owner/.test(ask('e3','accountant').text)&&/yourself/.test(ask('e2','packing').text));
    s.eq('and no Remove on an Owner',w.run('rpgPeopleVm(b,"e1",'+NOW+').rows[0].canRemove'),false);
    w.g.b=board({me:{employeeIds:['e1'],codes:[],bootstrap:true,isOwner:true},assignments:[]});
    s.ok('a built-in owner records their own Owner role first',/your own Owner role first/.test(ask('e2','owner').text)&&ask('e1','owner').ok===true);
  }

  s.section('5 Cover');
  { const w=world({flags:FLAGS});w.g.b=board();const ask=(who,days,ext,seat)=>w.run('rpgCoverAsk(b,'+[seat||'cutting_lead',who,days,ext||''].map(J).join()+','+NOW+')');
    s.eq('five days: the end is that day, inclusive',J([ask('e3','5').ok,ask('e3','5').ends]),J([true,'15 Jun 2026']));
    s.eq('15 days: an owner writes why; then it is allowed',[ask('e3','15').ok,ask('e3','15').over,ask('e3','15','Long leave').ok].join(),'false,true,true');
    w.g.b.me={employeeIds:['e2'],codes:['opm'],isOwner:false};s.eq('15 days, not an owner: never',ask('e3','15','Long leave').ok,false);
    w.g.b=board();s.ok('a vacant seat, nobody chosen, no days: closed',!ask('e3','5','','qc_manager').ok&&!ask('','5').ok&&!ask('e3','').ok&&!ask('e3','0').ok);
    s.ok('the holder is not offered',!w.run('rpgCoverVm(b,"cutting_lead",'+NOW+')').people.some(p=>p.value==='e2'));
  }

  s.section('6 saving');
  { let ans=b=>({status:200,body:b.action==='board'?board():{ok:true,id:'n',vacant:b.id==='a2'}});const w=world({flags:FLAGS,answer:b=>ans(b)});await w.open();
    const act=(f,...a)=>w.last().props.actions[f](...a),sent=()=>w.calls.filter(c=>!/look=/.test(c[0]));
    const two=[act('give','e4','qc_checker','2026-06-10','2026-06-12','  New   hand '),act('give','e4','qc_checker','2026-06-10','','New hand')];
    s.eq('a double click: one save, the second is told to wait',J((await Promise.all(two)).map(r=>[r.ok,r.error])),J([[true,''],[false,'Still saving. Wait a moment.']]));
    s.eq('what is sent',J(sent()),J([['/.netlify/functions/role-grant',{role:'qc_checker',employeeId:'e4',reason:'New hand',to:give.rogDayEnd(NOW+2*DAY),action:'grant',idToken:'tok'}]]));
    s.eq('the list is read again after a save',w.calls.filter(c=>c[1].action==='board').length,2);
    s.eq('no reason: nothing is sent',J([(await act('give','e4','packing','2026-06-10','',' x ')).ok,(await act('remove','a2','','')).ok,sent().length]),J([false,false,1]));
    await act('cover','cutting_lead','e3','3','');s.eq('a cover',J(sent()[1][1]),J({role:'cutting_lead',employeeId:'e3',to:give.rogDayEnd(NOW+3*DAY),cover:{forEmployeeId:'e2'},reason:'Cover, 3 days',action:'grant',idToken:'tok'}));
    await act('remove','a2','Moved','e3');s.eq('a remove with a hand-over',J(sent()[2][1]),J({id:'a2',reason:'Moved',handTo:'e3',action:'remove',idToken:'tok'}));
    s.ok('the last holder leaves: the message says the seat is vacant',/vacant/.test(w.toasts[w.toasts.length-1][0]));
    await act('remove','a3','Moved','');s.ok('and says nothing of it otherwise',!/vacant/.test(w.toasts[w.toasts.length-1][0]));
    ans=b=>b.action==='board'?{status:200,body:board()}:{status:409,body:{ok:false,error:'Already holds this role'}};let n=w.calls.length;
    s.eq('409: the words of the server, and the list is read again',J([await act('give','e4','packing','2026-06-10','','Again'),w.calls.slice(n).map(c=>c[1].action)]),J([{ok:false,error:'Already holds this role'},['grant','board']]));
    ans=b=>b.action==='board'?{status:200,body:board()}:'down';s.ok('no answer: it may or may not be saved',/may or may not be saved/.test((await act('give','e4','packing','2026-06-10','','Again')).error));
    ans=b=>b.action==='board'?{status:200,body:board()}:{status:502,body:{ok:false,recorded:true,error:'Written down. It is finished within 15 minutes.'}};
    s.ok('written down, the rest follows: that is a save, with a warning',(await act('give','e4','packing','2026-06-10','','Again')).ok&&/^Saved\. Written down/.test(w.toasts[w.toasts.length-1][0])&&w.toasts[w.toasts.length-1][1]==='warn');
    w.g.navigator.onLine=false;n=w.calls.length;s.ok('offline: nothing is sent',/offline/.test((await act('give','e4','packing','2026-06-10','','Again')).error)&&w.calls.length===n);
  }

  s.section('7 the test login looks, and saves nothing');
  { const w=world({flags:FLAGS,look:true,session:{u:'testq',role:'owner'},answer:b=>({status:200,body:board({look:true,me:{employeeIds:[],codes:[],bootstrap:false,isOwner:false}})})});await w.open();
    const v=w.last().props.vm,a=w.last().props.actions;s.eq('look-only, every tab, nobody named as the giver',J([v.look,v.tabs.length,v.who]),J([true,3,'']));
    s.ok('it is shown the buttons an owner has',v.body.rows.length>0&&v.body.rows.every(r=>r.canRemove));
    const n=w.calls.length,r=[await a.give('e4','packing','2026-06-10','','Try'),await a.remove('a2','Try',''),await a.cover('cutting_lead','e3','3','')];
    s.eq('every save is refused before it is sent',J([r.map(x=>x.ok),w.calls.slice(n).filter(c=>!/look=/.test(c[0])).length]),J([[false,false,false],0]));
    ['RolesPeople','RolesCover','parts/RemoveRole'].forEach(f=>s.ok(f+': the saving buttons are off when looking',/disabled=\{(vm\.)?look( \|\||\})/.test(read('ui-kit/src/screens/roles/'+f+'.tsx'))));
  }

  s.section('8 open work');
  { const w=world({flags:FLAGS});
    s.ok('a role with no list says "not known"',(await w.run("rpgWork('packing')")).state==='unknown');
    s.eq('a label has none',(await w.run("rpgWork('bundling_worker')")).state,'none');
    w.run('fsList=async()=>[{id:1},{id:2}];_pirOpen=r=>r.id===1');s.eq('counted from the list of the seat',J(await w.run("rpgWork('store_manager')")),J({state:'work',text:'1 trims request open'}));
    w.run('fsList=async()=>{throw new Error("x")}');s.eq('a failed read is not "none"',(await w.run("rpgWork('store_manager')")).state,'unknown');
    s.eq('the counting only reads',/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction)\b/.test(src),false);
    s.ok('every list belongs to a one-holder seat of the table',w.run('Object.keys(RPG_WORK).concat(Object.keys(RPG_SEAT_PAGES))').every(id=>(core.rolById(id)||{}).one===true));
  }

  s.section('9 the log');
  { const rows=n=>Array.from({length:n},(_,i)=>({at:NOW-i*DAY,what:'given',role:'packing',name:'Test C',byName:'Test A',reason:'r'+i}));
    const w=world({flags:['Roles:log'],answer:b=>({status:200,body:b.action==='board'?board():b.before?{ok:true,rows:[{at:NOW-90*DAY,what:'cover-ended',role:'cutting_lead',name:'Test C',byName:'Automatic',reason:'End date.',forName:'Test B',handToName:'Test D'},{at:NOW-91*DAY,what:'exit',role:'',name:'Test B',byName:'Test A',reason:'Done'}],more:false}:{ok:true,rows:rows(50),more:true}})});
    await w.open();const b=w.last().props.vm.body;s.eq('a first part, and more',J([b.rows.length,b.more,b.rows[0].when,b.rows[0].what]),J([50,true,'10 Jun 2026','Given']));
    w.last().props.actions.logMore();await w.settle();const l=w.last().props.vm.body;
    s.eq('the next part starts before the last row',w.calls[w.calls.length-1][1].before,NOW-49*DAY);
    s.eq('added below, with who was covered and who got the work',J([l.rows.length,l.more,l.rows[50].what,l.rows[50].why]),J([52,false,'Cover ended','End date. For Test B. Open work to Test D']));
    s.eq('a finished owner task has no role',J([l.rows[51].what,l.rows[51].role,l.rows[51].person]),J(['Exit task done','-','Test B']));
  }

  s.section('10 the banner of the covering person');
  { const mine=o=>({ok:true,now:NOW,assignments:[A('c1','store_manager','e3',Object.assign({to:give.rogDayEnd(NOW+2*DAY),cover:{forEmployeeId:'e2',forName:'Test B'}},o)),A('c2','packing','e3')]});
    const t=(m,page,now)=>{const w=world();w.g.r=m.assignments;return w.run('rpgBannerText(r,'+J(page)+','+(now||NOW)+')');};
    s.eq('on a page of the seat',t(mine(),'store-inventory'),'Covering for Test B until 12 Jun 2026 (Store Manager)');
    s.eq('not elsewhere, not after its end, not before its start, not once it is being ended',J([t(mine(),'profile'),t(mine(),'store-log',NOW+3*DAY),t(mine({from:NOW+DAY}),'store-log'),t(mine({state:'ending'}),'store-log')]),J(['','','','']));
    const o={flags:['Roles:cover'],session:{u:'testc',role:'staff'},answer:()=>({status:200,body:mine()})},w=world(o);
    w.g.__now=NOW+30*DAY;w.g.currentPage='store-log';w.run("rpgBanner('store-log')");await w.settle();w.run("rpgBanner('store-log')");
    s.eq('asked once, not at every page; a wrong clock on the phone changes nothing',J([w.calls.map(c=>c[1].action),w.els['rpg-cover-banner']&&w.els['rpg-cover-banner'].textContent]),J([['mine'],'Covering for Test B until 12 Jun 2026 (Store Manager)']));
    const q=world(Object.assign({},o,{look:true}));q.run("rpgBanner('store-log')");await q.settle();s.eq('the test login covers nobody: not asked',q.calls.length,0);
    const main=read('js/shared.js')+read('js/auth.js');w.run('Object.values(RPG_SEAT_PAGES).flat()').filter(p=>!p.endsWith('*')).forEach(p=>s.ok('a page of the app: '+p,main.includes("'"+p+"'")));
  }

  s.section('11 the files');
  { const labels=core.ROL_TABLE.map(r=>r.label).filter(l=>l!=='Owner');
    TSX.forEach(f=>{const t=read('ui-kit/src/screens/roles/'+f);s.eq('no role name typed in '+f,labels.filter(l=>t.includes(l)).join(),'');s.ok('no call and no global in '+f,!/\bfetch\(|window\.|role-grant/.test(t));});
    s.eq('no role name typed in js/roles-page.js',labels.filter(l=>src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'').includes(l)).join(),'');
    s.ok('every top-level name starts with rpg / RPG',(src.match(/^(?:async )?(?:function|const|let) +([A-Za-z_$][\w$]*)/gm)||[]).every(l=>/ _?(?:rpg|RPG)/.test(l)));
    const html=read('index.html'),at=f=>html.indexOf('/js/'+f+'?v=');s.ok('load order: the table, the rules, the kit, the page',at('roles-core.js')>0&&at('roles-core.js')<at('roles-give.js')&&at('roles-give.js')<at('roles-page.js')&&at('kit-mount.js')<at('roles-page.js'));
    s.eq('precached once each',['roles-core.js','roles-give.js','roles-page.js'].map(f=>read('sw.js').split("'/js/"+f+"'").length-1).join(),'1,1,1');
  }
  return s;
};
if(require.main===module)module.exports().then(s=>process.exit(s.report()?0:1));
