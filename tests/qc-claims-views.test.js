/* QC supplier claims, the screens (js/qc-claims-views.js), the sheet ('vendor-claim' in js/print-engine.js) and the gate. Pure rows: the QC side never gets a money key, the owner side does, an unlinked claim says why.
   The vendor page section and the undo hook run over fakes of the data layer; the sheet is drawn over the real jsPDF (Helvetica: node has no Aptos). The screens themselves are driven in a browser
   (tests/e2e-qc-claims.js, not part of this run). Made-up data: Vendor A, rate 10. */
'use strict';
const fs=require('fs'),path=require('path'),harness=require('./harness');
const J=JSON.stringify,A0=x=>Buffer.from(x,'base64').toString('binary'),B0=x=>Buffer.from(x,'binary').toString('base64'),read=f=>fs.readFileSync(path.join(harness.ROOT,f),'utf8');
const MONEY=['rate','amount','adjAmount','adjReason','pricedBy','pricedAt','deducted','ask'];
const quiet={log(){},info(){},warn(){},error(){}};

module.exports=async function(){
  const s=harness.suite('qc-claims-views'),eq0=s.eq.bind(s);
  s.eq=(n,a,b)=>eq0(n,a===undefined?a:J(a),b===undefined?b:J(b));   // compared as text: arrays made in the sandbox are never the same object
  const base=o=>Object.assign({id:'CL-12',poId:'PO-1404',vendorId:'V-a',vendorName:'Vendor A',job:'printing',pieces:10,status:'waiting',proofRef:'ph/1',openedBy:'qcm',openedAt:1767000000000,decidedBy:'',decidedAt:0,rejectReason:'',adjustNo:'',billId:'',reversals:0,rev:2,
    items:[{size:'M',pieces:4,fault:'smudge',srcEntryId:'PO-1404-W-1'},{size:'L',pieces:6,fault:'smudge',srcEntryId:'PO-1404-W-2'}]},o||{});
  const priced=o=>base(Object.assign({rate:10,amount:100,pricedBy:'owner',pricedAt:5,adjAmount:80,adjReason:'Half the pieces are usable',deducted:0},o||{}));
  const app=harness.loadApp({files:['js/qc-claims-core.js','js/qc-claims-views.js'],session:{u:'afnan',name:'X'},globals:{console:quiet}});
  const R=c=>app.run(c);
  const call=(f,...a)=>JSON.parse(J(R(f+'('+a.map(x=>x===undefined?'undefined':J(x)).join(',')+')')));

  s.section('vendor prefill from the PO (owner side, a suggestion)');
  {
    const V=[{no:'V-a',name:'Vendor A',names:['Vend A']},{no:'V-b',name:'Vendor B',names:[]},{no:'V-c',name:'Vendor B',names:[]}];
    s.eq('one name on the PO, one vendor: suggested',call('qclaimvVendorFor',['vendor a'],V),{no:'V-a',name:'Vendor A'});
    s.eq('matched by a name the vendor is known by',call('qclaimvVendorFor',['  VEND  a '],V),{no:'V-a',name:'Vendor A'});
    s.eq('the same name twice on the PO is still one',call('qclaimvVendorFor',['Vendor A','vendor a'],V),{no:'V-a',name:'Vendor A'});
    s.eq('two different names on the PO: no suggestion',call('qclaimvVendorFor',['Vendor A','Vendor B'],V),null);
    s.eq('two vendors of the same name in Accounts: no suggestion',call('qclaimvVendorFor',['Vendor B'],V),null);
    s.eq('a name Accounts does not know: no suggestion',call('qclaimvVendorFor',['Vendor Z'],V),null);
    s.eq('no vendor on the PO job or a placeholder: none',[call('qclaimvVendorFor',[],V),call('qclaimvVendorFor',['',null,'Unknown'],V),call('qclaimvVendorFor',['Not known'],V)],[null,null,null]);
    s.eq('no vendors read: none',call('qclaimvVendorFor',['Vendor A'],[]),null);
    const po=j=>({id:'PO-1',flow:2,jobs:j});
    s.eq('the names of one job are read from the PO as written',call('qclaimvPoNames',po([{kind:'printing',vendor:' Vendor A '},{kind:'embroidery',vendor:'Vendor B'}]),'printing'),['Vendor A']);
    s.eq('an old PO (no flow 2), no jobs list, or no vendor on the job: nothing, the default vendor is no suggestion',[call('qclaimvPoNames',{id:'PO-1',jobs:[{kind:'printing',vendor:'Vendor A'}]},'printing'),call('qclaimvPoNames',po(undefined),'printing'),call('qclaimvPoNames',po([{kind:'printing'}]),'printing'),call('qclaimvPoNames',null,'printing')],[[],[],[],[]]);
    s.ok('the QC row carries no suggestion and the source has the suggestion only on the owner path',!('vsuggest' in call('qclaimvQcRow',base({status:'unlinked',vendorId:null})))&&/if\(!_qclaimvOwner\(\)\|\|L\.state!=='ok'\)return E;/.test(read('js/qc-claims-views.js')));
  }

  s.section('QC side: pieces and faults, no money');
  {
    const row=call('qclaimvQcRow',priced({status:'waiting'})),txt=J(row);
    s.ok('a priced claim read by an owner shows no money key on the QC row',MONEY.every(k=>!(k in row))&&!/"(rate|amount|adjAmount|adjReason|ask|deducted)"/.test(txt),txt);
    s.ok('no rupee sign and no amount in the row text',!/Rs|rupee|\b100\b|\b80\b/.test(row.title+' '+row.text+' '+row.word+' '+row.reason));
    s.eq('the title names claim, vendor, PO and work',row.title,'CL-12 · Vendor A · PO-1404 · Printing');
    s.eq('pieces and faults together',row.text,'10 pieces: 10 smudge');
    const pub=call('qclaimvPublic',priced());
    s.ok('the whitelist drops every money key and keeps the rest',MONEY.every(k=>!(k in pub))&&pub.id==='CL-12'&&pub.items.length===2&&pub.rev===2);
    s.eq('a fault with two kinds',call('qclaimvFaultText',[{fault:'holes',pieces:2},{fault:'stain',pieces:1},{fault:'holes',pieces:3}]),'5 holes, 1 stain');
    s.eq('a draft can be sent, a waiting claim cannot',[call('qclaimvQcRow',base({status:'draft'})).canSend,row.canSend],[true,false]);
    s.eq('every status has a plain word',['draft','waiting','rejected','approved','deducted','next_bill','dispute','unlinked','closed'].map(st=>call('qclaimvQcRow',base({status:st})).word),
      ['Draft','Waiting for the owner','Rejected by the owner','Approved, with Accounts','Deducted on the bill','Owed on next bill','Vendor disputes','Pending, not linked','Closed']);
  }
  s.section('pending, not linked: the reason is shown');
  {
    const a=call('qclaimvQcRow',base({status:'unlinked',vendorId:null,vendorName:'Vendor A'})),b=call('qclaimvQcRow',base({status:'unlinked'})),c=call('qclaimvQcRow',base());
    s.ok('no vendor: an owner picks it',/No vendor is linked yet/.test(a.reason)&&a.word==='Pending, not linked');
    s.ok('a vendor and no bill: says so',/no open bill/.test(b.reason));
    s.eq('a linked waiting claim has no reason line',c.reason,'');
    s.eq('a claim with no vendor name reads "No vendor yet"',call('qclaimvQcRow',base({vendorName:'',vendorId:null,status:'draft'})).vendor,'No vendor yet');
  }
  s.section('groups for the QC manager');
  {
    const list=[base({id:'CL-1',status:'draft'}),base({id:'CL-2',status:'waiting'}),base({id:'CL-3',status:'unlinked',vendorId:null}),base({id:'CL-4',status:'rejected',rejectReason:'Inside the agreed shade'}),base({id:'CL-5',status:'deducted'}),base({id:'CL-6',status:'approved'}),base({id:'CL-7',status:'next_bill'}),base({id:'CL-8',status:'closed'})];
    const g=call('qclaimvGroups',list);
    s.eq('draft, waiting, not linked, rejected, approved and deducted, next bill, closed',g.map(x=>x.id+':'+x.rows.map(r=>r.id).join('+')),['draft:CL-1','waiting:CL-2','unlinked:CL-3','rejected:CL-4','done:CL-5+CL-6','next:CL-7','other:CL-8']);
    s.eq('an empty list has no group',call('qclaimvGroups',[]),[]);
    s.ok('the rejection reason reaches the QC row',g.find(x=>x.id==='rejected').rows[0].rejectReason==='Inside the agreed shade');
    s.ok('priced claims in the list leak nothing to the groups',!/"rate"|"adjAmount"|"amount"/.test(J(call('qclaimvGroups',[priced()]))));
  }
  s.section('owner side: money, and only for an owner');
  {
    const o=call('qclaimvOwnerRow',priced(),{isOwner:true,suggest:null}),n=call('qclaimvOwnerRow',priced(),{isOwner:false});
    s.eq('priced: rate, amount, own figure, its reason and what is asked',[o.money.rate,o.money.amount,o.money.adjAmount,o.money.adjReason,o.money.ask],[10,100,80,'Half the pieces are usable',80]);
    s.ok('an owner may price, adjust, approve or reject a waiting, priced claim, and has nothing to link',o.may.approve&&o.may.reject&&o.may.adjust&&o.may.price&&!o.may.link);
    s.ok('not an owner: money null, nothing may be done, no money in the text of the row',n.money===null&&Object.values(n.may).every(v=>v===false)&&!/"rate"|"amount"/.test(J(n)));
    const un=call('qclaimvOwnerRow',base({status:'waiting'}),{isOwner:true,suggest:12});
    s.ok('unpriced: price is offered, approve is not, the rate of the bill is a hint',un.may.price&&!un.may.approve&&un.money.priced===false&&un.money.suggest===12);
    s.ok('no vendor id: link is offered',call('qclaimvOwnerRow',base({status:'unlinked',vendorId:null}),{isOwner:true}).may.link===true);
    s.ok('a vendor id but unlinked: check the bill again',call('qclaimvOwnerRow',base({status:'unlinked'}),{isOwner:true}).may.recheck===true);
    s.eq('deducted says how much came off the bill',call('qclaimvOwnerRow',priced({status:'deducted',deducted:80}),{isOwner:true}).result,'Taken off the bill: Rs 80.');
    s.ok('next bill says it is owed and to approve again',/^Owed on the next bill: Rs 80\. Approve it again/.test(call('qclaimvOwnerRow',priced({status:'next_bill'}),{isOwner:true}).result));
    s.eq('a deducted claim offers nothing to change',Object.values(call('qclaimvOwnerRow',priced({status:'deducted'}),{isOwner:true}).may).filter(Boolean).length,0);
    const G=call('qclaimvOwnerGroups',[base({id:'CL-1',status:'draft'}),priced({id:'CL-2'}),base({id:'CL-3',status:'unlinked'}),priced({id:'CL-4',status:'next_bill'}),priced({id:'CL-5',status:'deducted'})],{isOwner:true,suggest:{}});
    s.eq('drafts stay with the QC manager: the owner list starts at waiting',G.map(x=>x.id+':'+x.rows.map(r=>r.id).join('+')),['decide:CL-2+CL-3','next:CL-4','decided:CL-5']);
    s.ok('the same list for a login that is not an owner carries no money',!/"rate"|"amount"/.test(J(call('qclaimvOwnerGroups',[priced()],{isOwner:false}))));
  }
  s.section('failed pieces and the claim they become');
  {
    const e=(id,o)=>Object.assign({id:'PO-1404-W-'+id,poId:'PO-1404',type:'rework',status:'live',outcome:'failed',size:'M',total:3,fault:'stitching',at:1,byName:'Checker A'},o||{});
    const log=[e('1'),e('2',{outcome:'fixed'}),e('3',{status:'void'}),e('4'),e('5',{fault:'other',note:'other: dye run \u00b7 second look'}),{id:'PO-1404-U-4',type:'rework_undo',undoes:'PO-1404-W-4',status:'live'},e('6')];
    const F=call('qclaimvFailed',log,[base({items:[{size:'M',pieces:3,fault:'x',srcEntryId:'PO-1404-W-6'}]})]);
    s.eq('only live failed rows, not undone, not in a claim already',F.rows.map(r=>r.id),['PO-1404-W-1','PO-1404-W-5']);
    s.eq('one row is in a claim already',F.claimed,1);
    s.eq('an "other" fault is its own text',F.rows[1].fault,'dye run');
    const ok=call('qclaimvBuildRows',F.rows,{'PO-1404-W-1':true,'PO-1404-W-5':true},{poId:'PO-1404',job:'printing',vendorName:' Vendor A ',proof:'ph/9'});
    s.ok('rows for qclaimdCreate: vendor name trimmed, no vendor id, no rate or amount',ok.ok&&ok.rows.length===2&&ok.rows.every(r=>r.vendorId===null&&r.vendorName==='Vendor A'&&r.outcome==='failed'&&!('rate' in r)&&!('amount' in r)&&r.poId==='PO-1404'));
    s.eq('nothing picked',call('qclaimvBuildRows',F.rows,{},{poId:'PO-1404',job:'printing',vendorName:'V',proof:'p'}).error,'Pick at least one failed piece.');
    s.eq('no work chosen',call('qclaimvBuildRows',F.rows,{'PO-1404-W-1':true},{poId:'PO-1404',job:'',vendorName:'V',proof:'p'}).error,'Choose the work that failed.');
    s.eq('no vendor name',call('qclaimvBuildRows',F.rows,{'PO-1404-W-1':true},{poId:'PO-1404',job:'printing',vendorName:' ',proof:'p'}).error,'Write the name of the vendor.');
    s.ok('no proof is refused',/Add the proof/.test(call('qclaimvBuildRows',F.rows,{'PO-1404-W-1':true},{poId:'PO-1404',job:'printing',vendorName:'V',proof:' '}).error));
    const built=R('qclaimBuild('+J(ok.rows)+',{id:"CL-3",by:"qcm",at:1,proofRef:"ph/9"})');
    s.ok('the core takes what the screen builds, as an unpriced draft',built.ok===true&&built.claim.status==='draft'&&built.claim.pieces===6&&!('rate' in built.claim));
  }
  s.section('rework undone: the claims that hold the rows');
  {
    const list=[base({id:'CL-1'}),base({id:'CL-2',status:'rejected'}),base({id:'CL-3',status:'deducted',items:[{size:'M',pieces:2,fault:'f',srcEntryId:'PO-1404-W-9'}]}),base({id:'CL-4',status:'closed'})];
    const h=call('qclaimvReconcile',['PO-1404-W-1','PO-1404-W-9'],list);
    s.eq('an open claim and a deducted one; rejected and closed hold nothing to reverse',h.map(x=>x.claimId),['CL-1','CL-3']);
    s.eq('which rows, how many pieces, whether the claim is empty',[h[0].ids,h[0].pieces,h[0].all,h[1].all],[['PO-1404-W-1'],4,false,true]);
    s.eq('nothing undone, nothing found',call('qclaimvReconcile',[],list),[]);
    s.eq('a row of no claim is nothing',call('qclaimvReconcile',['PO-9-W-1'],list),[]);
  }

  s.section('the hook for the QC undo path');
  {
    const mk=(u,opts)=>harness.loadApp({files:['js/qc-claims-core.js','js/qc-claims-views.js'],session:{u,name:u},globals:{console:quiet,qclaimdLoad:async()=>{if(opts.down)throw new Error('down');return opts.rows;},
      qclaimdReverse:async(id,ids)=>{opts.calls.push([id,ids]);if(opts.refuse&&opts.refuse.includes(id))throw new Error('Only an owner cuts back a claim that was sent.');return{ok:true,claim:{id}};}}});
    const calls=[],a=mk('qcm',{rows:[base({id:'CL-1',status:'draft'}),base({id:'CL-2',items:[{size:'M',pieces:4,fault:'f',srcEntryId:'PO-1404-W-1'}]})],calls,refuse:['CL-2']});
    const r=JSON.parse(J(await a.run('qclaimvUndone(["PO-1404-W-1"])')));
    s.eq('the draft is cut back, the sent claim is left for the owner side',[r.reversed,r.left,r.error],[['CL-1'],['CL-2'],'']);
    s.eq('each got its own rows',calls,[['CL-1',['PO-1404-W-1']],['CL-2',['PO-1404-W-1']]]);
    const d=JSON.parse(J(await mk('qcm',{rows:[],calls:[],down:true}).run('qclaimvUndone(["PO-1404-W-1"])')));
    s.ok('a read that fails never throws, it says so',d.reversed.length===0&&/down/.test(d.error));
    s.eq('no ids, nothing happens',JSON.parse(J(await mk('qcm',{rows:[],calls:[]}).run('qclaimvUndone([])'))),{reversed:[],left:[],error:''});
    const none=[];
    s.eq('an id that is not text is ignored',JSON.parse(J(await mk('qcm',{rows:[base()],calls:none}).run('qclaimvUndone([7,null])'))),{reversed:[],left:[],error:''});
    s.eq('and it reversed nothing',none,[]);
  }

  s.section('the vendor page section');
  {
    const mk=(u,o)=>{
      const a=harness.loadApp({files:['js/qc-claims-core.js','js/qc-claims-views.js'],session:{u,name:u},globals:{console:quiet,qcv1On:()=>o.on!==false,qclaimdIsOwner:x=>x==='afnan',
        qclaimdLoad:async()=>{if(o.down)throw Object.assign(new Error('offline'),{code:'unavailable'});return o.rows;}}});
      a.ctx.window.printDocument=async x=>{o.printed=x;};
      a.ctx.__h={esc:x=>'['+String(x)+']',btn:(act,id,t)=>`<button data-a="${act}" data-id="${id}">${t}</button>`};
      return a;
    };
    const rows=[priced({id:'CL-1',status:'deducted',deducted:80}),base({id:'CL-2',status:'draft'}),base({id:'CL-3',vendorId:'V-b'}),priced({id:'CL-4',status:'waiting',adjAmount:null})];
    const html=async(u,o)=>{const x=Object.assign({rows},o||{}),a=mk(u,x),first=a.run('qclaimvVendorHTML("V-a",__h)');await new Promise(r=>setTimeout(r,5));return{a,x,first,now:a.run('qclaimvVendorHTML("V-a",__h)')};};
    const own=await html('afnan');
    s.ok('first it says it is reading',/Reading the claims/.test(own.first));
    s.ok('owner: the claims of this vendor, no draft, none of another vendor',/CL-1/.test(own.now)&&/CL-4/.test(own.now)&&!/CL-2/.test(own.now)&&!/CL-3/.test(own.now));
    s.ok('owner: the amounts (80 taken off, 100 to take off) and a print button each',/Rs 80/.test(own.now)&&/Rs 100/.test(own.now)&&/data-a="claimprint" data-id="CL-1"/.test(own.now)&&/data-a="claimprint" data-id="CL-4"/.test(own.now));
    s.ok('every piece of text goes through the helper given to escape it',/\[Vendor A\]|\[printing\]|\[Printing\]/.test(own.now)&&/\[10 smudge\]/.test(own.now)&&/\[CL-1\]/.test(own.now));
    const acc=await html('mustafa');
    s.ok('Accounts: the claims and a print button',/CL-1/.test(acc.now)&&/claimprint/.test(acc.now));
    s.ok('Accounts: no amount, no amount column',!/Rs\s?\d/.test(acc.now)&&!/To take off/.test(acc.now)&&/Amounts are for the owners/.test(acc.now));
    const off=await html('afnan',{on:false});
    s.eq('switch off: nothing at all',[off.first,off.now],['','']);
    const bad=await html('afnan',{down:true});
    s.ok('offline: a sentence, never a zero',/No connection/.test(bad.now)&&/role="alert"/.test(bad.now)&&!/No claims/.test(bad.now));
    const none=await html('afnan',{rows:[]});
    s.ok('no claims: says so',/No claims for this vendor/.test(none.now));
    await own.a.run('qclaimvPrint("CL-1")');
    s.ok('print asks the engine for the claim sheet, with the money for an owner',own.x.printed&&own.x.printed.type==='vendor-claim'&&own.x.printed.filename==='CL-1.pdf'&&own.x.printed.data.showMoney===true&&own.x.printed.data.rate===10);
    await acc.a.run('qclaimvPrint("CL-1")');
    s.ok('and without any money for Accounts',acc.x.printed&&acc.x.printed.type==='vendor-claim'&&acc.x.printed.data.showMoney===false&&acc.x.printed.data.rate===null&&acc.x.printed.data.amount===null&&acc.x.printed.data.ask===null);
  }

  s.section('the sheet');
  {
    const app2=harness.loadApp({files:['js/qc-claims-core.js','js/print-engine.js'],session:{u:'afnan',name:'X'},globals:{console:quiet,atob:A0,btoa:B0,Blob,fetch:async()=>({ok:false,status:404}),URL:{createObjectURL(){return'blob:x';},revokeObjectURL(){}}}});
    Object.assign(app2.ctx.window,{atob:A0,btoa:B0,Blob,open:()=>null});
    app2.run(read('assets/vendor/jspdf-2.5.1.umd.min.js'));
    app2.run(`(function(){const Real=(window.jspdf||jspdf).jsPDF;window.__docs=[];window.jspdf={jsPDF:function(o){const d=new Real(o),pg=()=>d.internal.getCurrentPageInfo().pageNumber;d.__t=[];d.__f=[];const t=d.text.bind(d),r=d.rect.bind(d);
      d.text=(x,a,b,op)=>{[].concat(x).forEach(v=>{const w=d.getTextWidth(String(v)),al=op&&op.align,x0=al==='right'?a-w:al==='center'?a-w/2:a;d.__t.push({t:String(v),x0,x1:x0+w,y:b,p:pg(),z:d.getFontSize()});});return t(x,a,b,op);};
      d.rect=(a,b,w,h,st)=>{d.__f.push(st);return r(a,b,w,h,st);};window.__docs.push(d);return d;}};})()`);
    const sheet=async(claim,ctx,name)=>{app2.ctx.C=[claim,ctx];await app2.run(`window.printDocument({type:'vendor-claim',data:qclaimPdfData(C[0],C[1]),filename:'x.pdf'})`);
      const d=app2.run('window.__docs[window.__docs.length-1]');if(process.env.QCLAIM_OUT)fs.writeFileSync(path.join(process.env.QCLAIM_OUT,name+'.pdf'),Buffer.from(d.output('arraybuffer')));
      return{d,T:d.__t,pages:d.getNumberOfPages(),has:t=>d.__t.filter(v=>v.t.includes(t)).map(v=>v.p)};};
    const faults=d=>{const bad=[];d.__t.forEach((a,i)=>{if(a.x0<35||a.x1>560||a.y<20||a.y>812)bad.push('outside: '+a.t);d.__t.slice(i+1).forEach(b=>{if(a.p===b.p&&Math.abs(a.y-b.y)<Math.min(a.z,b.z)*.75&&a.x0<b.x1-.5&&b.x0<a.x1-.5)bad.push(a.t+' on '+b.t);});});return bad;};
    const many=n=>base({items:Array.from({length:n},(_,i)=>({size:['S','M','L','XL'][i%4],pieces:1+i%3,fault:'smudge on the front panel number '+i,srcEntryId:'e'+i})),pieces:0});
    const money=await sheet(priced(),{showMoney:true,proofs:['ph/1','ph/2']},'claim-owner');
    s.eq('nothing outside the page or on something else',J(faults(money.d)),'[]');
    s.ok('one page, the number, the vendor, the PO and the work',money.pages===1&&money.has('CL-12').length>=1&&money.T.some(t=>t.t==='Vendor A')&&money.T.some(t=>t.t==='PO-1404')&&money.T.some(t=>t.t==='printing'));
    s.ok('owner: the rate, the amount, the own figure with its reason',money.has('Rs 10').length>0&&money.has('Rs 100').length>0&&money.has('Asked instead').length===1&&money.has('Reason: Half the pieces are usable').length===1&&money.has('To take off').length===1);
    s.ok('owner: the billing adjustment request sentence',money.has('Please take 80 rupees off the printing bill').length>=1);
    s.ok('both proofs are listed',money.has('ph/1').length===1&&money.has('ph/2').length===1);
    s.ok('no fill: it is for a black and white printer',!money.d.__f.some(x=>/F/.test(x||'')));
    const plain=await sheet(priced(),{showMoney:false,proofs:['ph/1']},'claim-plain');
    s.ok('not for an owner: no rupee figure, no rate, no amount, no request with money',!plain.T.some(t=>/Rs\s?\d|rupees|\bRate\b|To take off|Asked instead/.test(t.t))&&plain.has('Please review the printing bill').length>=1);
    s.ok('the pieces and faults are there without money',plain.has('Pieces that failed QC').length===1&&plain.has('smudge').length>=1);
    const unpriced=await sheet(base({proofRef:''}),{showMoney:true},'claim-unpriced');
    s.ok('an unpriced claim draws no money even for an owner',!unpriced.T.some(t=>/Rs\s?\d/.test(t.t))&&unpriced.has('Please review the printing bill').length>=1);
    s.ok('no proof: the sheet says so',unpriced.has('No proof attached').length===1);
    const nolink=await sheet(base({vendorId:null,status:'unlinked',vendorName:''}),{showMoney:false},'claim-unlinked');
    s.ok('no vendor: the box says it waits',nolink.has('Vendor not linked yet').length>=1);
    const long=await sheet(many(40),{showMoney:false},'claim-many');
    s.ok('40 rows: more than one page, the head on every page, the signatures on the last page, nothing overlaps',long.pages>=2&&[...new Set(long.has('Fault'))].length===long.pages&&long.has('For Groovy')[0]===long.pages&&!faults(long.d).length,J([long.pages,faults(long.d).slice(0,3)]));
    s.ok('the page numbers',long.has('Page '+long.pages+' of '+long.pages).length===1);
  }

  s.section('a long fault is shown whole, or cut at a word');
  {
    const F=(note)=>call('qclaimvFailed',[{id:'E-1',type:'rework',outcome:'failed',total:2,size:'M',fault:'other',note:note,poId:'PO-1404'}],[]).rows[0].fault;
    const fitting='a long written fault that goes on to test the wrapping of it';
    s.eq('a fault of 60 characters or less is kept whole',F('other: '+fitting),fitting);
    const cut=F('other: a very long written fault that goes on and on to test the wrapping of the text');
    s.ok('a longer one stops at a word with three dots, within the 60 of the claim',cut.length<=60&&/\.\.\.$/.test(cut)&&/ [a-z]+\.\.\.$/.test(cut)&&cut.replace('...','').length>40);
  }

  s.section('the switch, the roles and the look-only login');
  {
    const ui=read('js/qc-v1-ui.js'),v=read('js/qc-claims-views.js'),va=read('js/vendor-accounts.js');
    s.ok('the three screens are in the list the new QC screens share (so the switch and the test login reach them)',/id:'mg-claims'/.test(ui)&&/id:'mg-claim-new'/.test(ui)&&/id:'ow-claims'/.test(ui));
    s.ok('the owner screen is for the owner role only; the QC screens for the manager side',/id:'ow-claims'[^}]*roles:\['owner'\]/.test(ui)&&/id:'mg-claims'[^}]*roles:\['manager','opsmgr'\]/.test(ui)&&/id:'mg-claim-new'[^}]*roles:\['manager'\]/.test(ui));
    s.ok('no person is named in the claim screens',!/'(haris|qcteam|faizan|shahmeer|mustafa|ammar|afnan|claude)'/.test(v));
    s.ok('no em dash in the text',!/\u2014/.test(v));
    s.ok('the screens register only through the QC screen list',/if\(typeof qcsRegister==='function'\)\{\s*qcsRegister\(\{id:'mg-claims'/.test(v));
    s.ok('the vendor page takes one guarded line and one action',(va.match(/qclaimvVendorHTML/g)||[]).length===2&&/claimprint:id=>\{if\(typeof qclaimvPrint==='function'\)/.test(va));
    s.ok('the vendor section asks the switch first',/function qclaimvVendorHTML\(vendor,h\)\{\s*if\(!qclaimvOn\(\)\)return''/.test(v));
    s.ok('the needs-you line is guarded',/if\(typeof qclaimvNeeds==='function'\)qclaimvNeeds\(host,group\);/.test(read('js/qc-v1-manager.js')));
    s.ok('the QC screen builds its cards from the whitelisted rows, never from the claim itself',/function _qclaimvQcCard\(r\)/.test(v)&&/qclaimvGroups\(L\.rows\)/.test(v)&&!/function _qclaimvQcHome[^]*?\.money/.test(v.split('/* a new claim */')[0]));
    s.ok('the script is in the page and in the precache',/qc-claims-views\.js/.test(read('sw.js'))&&/qc-claims-views\.js/.test(read('index.html')));
    const css=read('css/qc-claims.css');
    s.ok('the claims style sheet is in the page and in the precache, and only styles claims classes',/qc-claims\.css/.test(read('sw.js'))&&/qc-claims\.css/.test(read('index.html'))&&css.replace(/\/\*[^]*?\*\//g,'').split('{').slice(0,-1).every(x=>/qclaimv-|vna-claims|^\s*@media|^\s*$/.test(x.split('}').pop())));
    s.ok('one size of button: no big button on the claim screens',!/big:true/.test(v));
    s.ok('Reject is the destructive style, the save of a field is secondary, and there is one "Save the rate"',/qcsBtn\('Reject',\{kind:'destructive'/.test(v)&&/qcsBtn\('Save the rate',\{kind:'secondary'\}\)/.test(v)&&/qcsBtn\('Save the billing adjustment',\{kind:'secondary'\}\)/.test(v)&&!/Change the rate/.test(v));
    s.ok('every retry after a failed read says Try again; nothing says overdue; no "were taken back"',/qcsBtn\('Try again'/.test(v)&&/>Try again</.test(v.replace(/'\+btn\('again','','Try again'/,'>Try again<'))&&!/overdue/i.test(v)&&!/were taken back/.test(v));
    s.ok('the Rework undone tile is only made with a real count',/if\(hits\.length\)tiles\.push\(\{label:'Rework undone',n:hits\.length/.test(v)&&!/n:own\?\(E\.undoneState/.test(v));
  }
  return s;
};
