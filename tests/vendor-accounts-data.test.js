/* Reading and saving the vendor accounts (js/vendor-accounts-data.js): what Mustafa's login reads, all-or-nothing saves, the automatic bills, the set-up step. */
'use strict';
const harness=require('./harness');
const J=JSON.stringify,clone=v=>JSON.parse(J(v));

module.exports=async function(){
  const s=harness.suite('vendor-accounts-data');
  const eq=(n,a,b)=>s.eq(n,J(a),J(b));
  const today=new Date(Date.now()+5*3600000).toISOString().slice(0,10);
  const mk=(u,seed)=>{
    const db=clone(Object.assign({vendor_book:{'V-asghar':{kind:'vendor',no:'V-asghar',vendor:'V-asghar',date:'2026-01-01',amount:0,note:'',status:'posted',by:'afnan',ts:1,rev:1,edits:[],name:'Asghar Printing',names:[],stores:['s1']}},
      acct_vendors:{s1:{name:'Asghar Printing',moved:{day:'2026-01-01',at:5,by:'afnan'}},s4:{name:'Febknit'}}},seed)),reads=[],ctl={calls:[]};
    const snap=(c,id)=>({id,exists:()=>!!(db[c]||{})[id],data:()=>clone(db[c][id])});
    const app=harness.loadApp({files:['js/store-accounts.js','js/ma-core.js','js/vendor-pass.js','js/vendor-accounts-core.js','js/vendor-invoices.js','js/vendor-accounts-data.js'],session:{u,name:u,role:'x'},globals:{allPasses:[],
      _maFn:async(n,b)=>{ctl.calls.push(n+' '+b.action);if(ctl.noFn)throw new Error('no server');return b.action==='url'?{url:'https://x.test/'+b.payment}:{publicId:'ma/'+String(ctl.calls.length%10).repeat(64),type:'authenticated',name:b.file.name,mime:b.file.type};},
      _maCloudUpload:async(sg,f)=>{ctl.calls.push('upload');if(ctl.noUp)throw new Error('no upload');return{public_id:sg.publicId,type:'authenticated',resource_type:'image',format:'jpg',bytes:f.size,version:1};},
      doc:(_d,c,id)=>({col:c,id}),collection:(_d,c)=>({col:c}),where:(f,op,v)=>({f,op,v}),query:(c,w)=>({col:c.col,w}),
      getDocs:async q=>{reads.push(q.col+(q.w?'?'+q.w.f:''));return{metadata:{fromCache:!!ctl.off},docs:Object.keys(db[q.col]||{}).filter(id=>!q.w||(q.w.op==='>'?db[q.col][id][q.w.f]>q.w.v:db[q.col][id][q.w.f]===q.w.v)).map(id=>snap(q.col,id))};},
      getDoc:async r=>reads.push(r.col+'/'+r.id)&&Object.assign(snap(r.col,r.id),{metadata:{fromCache:!!ctl.off}}),
      runTransaction:async(_d,fn)=>{if(ctl.before)ctl.before();const ops=[];await fn({get:async r=>snap(r.col,r.id),set:(r,d,o)=>ops.push([r,clone(d),o])});ops.forEach(([r,d,o])=>{db[r.col]=db[r.col]||{};db[r.col][r.id]=Object.assign({},o&&o.merge?db[r.col][r.id]:{},d);});if(ctl.after)ctl.after();},
    }});
    Object.assign(app.ctx,{   // in place of the real ones of js/store-accounts.js, which is loaded for its two lists of people
      acctStoreVendors:async()=>[{id:'s1',name:'Asghar Printing',balance:0,moved:db.acct_vendors.s1.moved},{id:'s4',name:'Febknit',balance:800,moved:null}],
      fsQueryWhere:async(c,f,v)=>[{c,f,v}],acctStoreBook:(rows,at)=>({rows,at})});app.run('_acctLoaded=true');
    app.setPos=l=>app.run('allPOs='+J(l));
    app.setPos([{id:'PO-1404',flow:2,code:'T',name:'Tee',createdAt:today,qty:120,jobs:[{kind:'printing',vendor:'Asghar Printing'}]}]);
    return{app,db,reads,ctl};
  };
  const price=(app,v)=>app.run(`vadSave(vacSetPrice(vadLines().find(l=>l.po==='PO-1404'),${v},vadMeta(),{reason:'New rate'}))`);
  const fails=async p=>{try{await p;return'saved';}catch(e){return e.message;}};

  s.section('Mustafa');
  {
    const {app,db,reads,ctl}=mk('mustafa');await app.run('vadLoad()');
    eq('reads the book, nothing else',reads,['vendor_book']);
    await price(app,50);
    eq('a price saves the bill, and the page has it',[db.vendor_book['PO-1404-printing'].amount,app.run('vadLines()[0].state')],[6000,'unpaid']);
    app.run("allPOs.push({id:'PO-1405',flow:2,code:'T',name:'Tee',createdAt:allPOs[0].createdAt,qty:10,jobs:[{kind:'printing',vendor:'Asghar Printing'}]});allPOs[0].cutAt='x';allPOs[0].cutQty={S:118}");
    const [a,b]=await Promise.all([app.run('vadAuto()'),app.run('vadAuto()')]);
    eq('opening the page saves the remembered price and the cut, once',[a.saved,b.saved,db.vendor_book['PO-1405-printing'].amount,db.vendor_book['PO-1404-printing'].amount,db.vendor_book['PO-1404-printing'].edits[0].reason],[2,0,500,5900,'Cutting is final']);
    eq('… and then nothing more',(await app.run('vadAuto()')).saved,0);
    app.run("allPOs[0].fbKey='PO-1404';allPOs[0].cutQty={S:90}");db.pos={'PO-1404':JSON.parse(app.run("JSON.stringify(Object.assign({},allPOs[0],{cutQty:{S:118}}))"))};
    eq('an old open tab holds an old cut: the PO is read again, the bill stays',[(await app.run('vadAuto()')).saved,db.vendor_book['PO-1404-printing'].pieces],[0,118]);
    ctl.before=()=>{Object.assign(db.vendor_book['PO-1404-printing'],{rev:9});ctl.before=null;};
    s.ok('somebody saved in between: refused, and read again',/Somebody else changed/.test(await fails(price(app,60)))&&app.run('vadData.book.find(b=>b.no==="PO-1404-printing").rev')===9);
    ctl.before=()=>{throw new Error('offline');};
    s.ok('a failed save says so',/offline/.test(await fails(price(app,60))));
  }

  s.section('invoices: two people at once');
  {
    const {app,db,ctl}=mk('mustafa'),make=()=>app.run("vadInvoice({vendor:'V-asghar',range:{from:'',to:''},ids:vinPick(vadLines(),'V-asghar',{}).lines.map(l=>l.id).slice(0,1)})");await app.run('vadLoad()');
    app.run("allPOs.push(Object.assign({},allPOs[0],{id:'PO-1405'}))");await price(app,50);await app.run('vadAuto()');
    const no=app.run("vinNo([],'Asghar Printing',vacToday())");
    ctl.before=()=>{ctl.before=null;db.vendor_book[no]={kind:'invoice',no,vendor:'V-other',status:'open',lines:{},edits:[],rev:1,amount:1,by:'ammar',ts:1};};
    const i=clone(await make());eq('the number was taken a moment ago: the next one is used',[i.no,db.vendor_book[no].by,Object.keys(i.lines).length],[no.slice(0,-1)+'2','ammar',1]);
    const bill=Object.keys(i.lines)[0],pay=()=>app.run(`vadPay({vendor:'V-asghar',bill:'${i.no}',date:vacToday(),method:'cash',sure:true},null)`);
    ctl.before=()=>{ctl.before=null;Object.assign(db.vendor_book[bill],{rev:9,rate:1,amount:db.vendor_book[bill].pieces});};
    s.ok('a bill changes while it is being paid: refused',/Press Update first/.test(await fails(pay())));eq('… nothing is saved',[db.vendor_book[i.no].status,Object.values(db.vendor_book).filter(d=>d.kind==='payment').length],['open',0]);
    s.ok('… and again until it is updated',/Press Update first/.test(clone(await pay()).error));
    await app.run(`vadInvoiceUpdate('${i.no}')`);const p=clone(await pay());eq('updated, then paid: the payment and the invoice in one save',[db.vendor_book[i.no].status,db.vendor_book[i.no].payment===p.no,p.amount],['paid',true,db.vendor_book[i.no].amount]);
  }

  s.section('the app’s own saves run again and again');
  {
    const {app,db}=mk('mustafa');await app.run('vadLoad()');await app.run('vadAuto()');await price(app,50);
    app.run("allPOs.push({id:'PO-1405',flow:2,code:'T',name:'Tee',createdAt:allPOs[0].createdAt,qty:10,jobs:[{kind:'printing',vendor:'Asghar Printing'}]})");
    eq('a run with nothing to do does not stop the next one',[(await app.run('vadAuto()')).saved,!!db.vendor_book['PO-1405-printing']],[1,true]);
    app.run("_vadFresh=async()=>{throw new Error('offline')};allPOs[0].qty=99");await fails(app.run('vadAuto()'));app.run('_vadFresh=async()=>{}');
    eq('nor does one that failed',(await app.run('vadAuto()')).saved,1);
  }

  s.section('two people at once');
  {
    const {app,db,reads,ctl}=mk('mustafa');await app.run('vadLoad()');await price(app,50);const id='PO-1404-printing';
    const other=(x,rev)=>app.ctx.JSON.parse(app.run(`JSON.stringify(vacPayment(Object.assign({vendor:'V-asghar',amount:1000,method:'cash',date:'${today}'},${J(x)},{line:vadLines()[0]}),{by:'ammar',at:Date.now()},vadData.book))`)),put=w=>{db.vendor_book[w.id]=w.data;if(w.touch)db.vendor_book[w.touch.id]=w.touch.data;};
    const mark=o=>app.run(`vadPay(${J(Object.assign({vendor:'V-asghar',bill:id,amount:1000,method:'cash',date:today},o))})`),pays=()=>Object.values(db.vendor_book).filter(d=>d.kind==='payment').length,content=()=>{const b=clone(db.vendor_book[id]);delete b.rev;return b;},was=content();
    put(other({bill:id}));reads.length=0;let r=clone(await mark());
    eq('Ammar paid it a minute ago: nothing is saved, and it says who and how much',[r.changed&&r.changed.map(d=>[d.by,d.amount]),pays()],[[['ammar',1000]],1]);
    eq('… read again: the rows of this vendor only',reads,['vendor_book?vendor']);
    r=clone(await mark());eq('pressed again: is it a second payment?',[r.ask&&r.ask.same.by,pays()],['ammar',1]);
    r=clone(await mark({sure:true}));eq('yes: saved, the bill went up twice and is otherwise as it was',[r.kind,pays(),db.vendor_book[id].rev,J(content())===J(was)],['payment',2,3,true]);
    const w=other({bill:id,amount:300});ctl.before=()=>{ctl.before=null;put(w);};let e=null;try{await mark({amount:200});}catch(x){e=x;}
    eq('both in the same second: the second is refused and told',[e&&e.stale,e&&e.changed.map(d=>[d.by,d.amount]),pays()],[true,[['ammar',300]],3]);
    const a=clone(app.run(`JSON.parse(JSON.stringify(vacAdjust({line:vadLines()[0],amount:-50,note:'x'},vadMeta())))`));ctl.before=()=>{ctl.before=null;put(other({bill:id,amount:20}));};
    s.ok('the same for an adjustment',/Somebody else/.test(await fails(app.run(`vadSave(${J(a)})`)))&&!db.vendor_book[a.id]);
    r=clone(await mark({amount:77,date:'2025-12-01'}));eq('a day before the account starts is asked',[r.ask&&r.ask.early,pays()],['2026-01-01',4]);
  }

  s.section('only what moved is read again');
  {
    const since=Date.now()-6e5,iso=new Date(since+1000).toISOString(),{app,db,reads}=mk('mustafa');app.run("allPOs[0].fbKey='PO-1404';allPOs.push({id:'PO-1300',fbKey:'PO-1300',flow:2});allPasses=[{id:'GP-1',returnedQty:0}]");
    const p=clone(app.run('JSON.parse(JSON.stringify(allPOs[0]))'));db.pos={'PO-1404':Object.assign(p,{cutAt:iso,cutQty:{S:99}}),'PO-1500':{id:'PO-1500',flow:2,ts:since+5},'PO-1300':{id:'PO-1300',flow:2,ts:1,qty:7}};db.gatepasses={'GP-1':{id:'GP-1',ts:1,returnedQty:4},'GP-2':{id:'GP-2',ts:since+9}};db.returns={R1:{ts:since+9,gpNum:'GP-1'}};
    await app.run(`vadChanged(${since})`);
    eq('the cut PO, the new one, the pass with a return, the new pass',[app.run("allPOs.find(x=>x.id==='PO-1404').cutQty.S"),app.run('allPOs.length'),app.run("allPasses.map(x=>x.id+':'+(x.returnedQty||0)).sort().join()")],[99,3,'GP-1:4,GP-2:0']);
    eq('seven questions and one document',reads.length,8);s.ok('never the whole list of POs',!reads.includes('pos')&&!reads.includes('gatepasses'),reads);
    await app.run('vadLoad()');await price(app,50);delete db.pos['PO-1404'];app.run("allPOs=allPOs.filter(x=>x.id!=='PO-1404')");
    eq('not in the list: not called deleted yet',app.run('vadLines()[0].warn'),'missing');await app.run('vadGone()');eq('the server does not have it',app.run('vadLines()[0].warn'),'deleted');
    db.pos['PO-1404']=p;await app.run('vadGone()');eq('it was only missing here: back in the list',app.run('vadLines().find(l=>l.po==="PO-1404").warn'),'');
    delete db.pos['PO-1404'];await app.run("_vadFresh(['PO-1404'])");eq('a PO that is gone leaves the list when it is read again',app.run("allPOs.some(x=>x.id==='PO-1404')"),false);
  }

  s.section('payments: the proof first, then the payment');
  {
    const {app,db,ctl}=mk('mustafa');await app.run('vadLoad()');
    app.run("F1={name:'slip.jpg',type:'image/jpeg',size:900};X={vendor:'V-asghar',amount:'500',method:'bank',sure:true};BIG={name:'a.jpg',type:'image/jpeg',size:10485761};DOC={name:'a.docx',type:'application/msword',size:5}");
    const pays=()=>Object.values(db.vendor_book).filter(d=>d.kind==='payment');
    eq('a transfer without a file is refused',(await app.run('vadPay(X)')).field,'proof');
    eq('… and a wrong amount before anything is uploaded',[(await app.run("vadPay({...X,amount:'x'},F1)")).field,ctl.calls.length],['amount',0]);
    app.run("createImageBitmap=async()=>({width:6000,height:3000});document.createElement=()=>({getContext:()=>({drawImage(){}}),toBlob(f){f({size:400,w:this.width,h:this.height});}});File=function(p,n,o){return{name:n,type:o.type,size:p[0].size,w:p[0].w,h:p[0].h};}");
    eq('a big photo is made smaller before it goes up',await app.run("_vadSmall({name:'IMG 1.HEIC.png',type:'image/png',size:14000000}).then(f=>[f.name,f.type,f.size,f.w,f.h])"),['IMG 1.HEIC.jpg','image/jpeg',400,2400,1200]);
    eq('a small one and a PDF go as they are',await app.run("Promise.all([_vadSmall({type:'image/png',size:900}),_vadSmall({type:'application/pdf',size:9e6})]).then(l=>l.map(f=>f.size))"),[900,9e6]);app.run('createImageBitmap=async()=>{throw new Error()}');
    for(const f of ['BIG','DOC'])eq('refused, nothing sent: '+f,[(await app.run(`vadPay(X,${f})`)).field,ctl.calls.length],['proof',0]);
    ctl.noUp=true;
    s.ok('the upload fails: no payment',/no upload/.test(await fails(app.run('vadPay(X,F1)')))&&!pays().length);
    ctl.noUp=false;ctl.calls.length=0;ctl.before=()=>{ctl.before=null;throw new Error('offline');};
    s.ok('the save fails: no payment',/offline/.test(await fails(app.run('vadPay(X,F1)')))&&!pays().length);
    const p=await app.run('vadPay(X,F1)');
    eq('again: the same file, one payment, with its proof',[ctl.calls,pays().length,pays()[0].proof.name,p.no===pays()[0].no],[['vendor-proof sign','upload'],1,'slip.jpg',true]);
    ctl.after=()=>{ctl.after=null;throw new Error('no answer');};
    s.ok('saved, but the answer was lost',/no answer/.test(await fails(app.run('vadPay({...X,amount:70},F1)')))&&pays().length===2);
    await app.run('vadPay({...X,amount:70},F1)');
    eq('… pressing again does not save it twice',pays().length,2);
    const c=await app.run("vadPay({...X,amount:90,method:'cash'})");
    eq('cash: at once, no file',[c.method,c.proof],['cash',null]);
    app.ctx.C=c;
    const q=await app.run("vadProof(C,F1)");
    eq('proof later',[q.rev,db.vendor_book[c.no].proof.name],[2,'slip.jpg']);
    app.ctx.Q=q;
    eq('and opened by a link',await app.run('vadProofUrl(Q)'),'https://x.test/'+c.no);
  }

  s.section('without internet Firestore answers from the device: refused');
  {
    const {app,db,ctl}=mk('afnan');await app.run('vadLoad()');await price(app,50);
    db.vendor_book['V-asghar'].amount=77;ctl.off=true;app.run("allPOs[0].fbKey='PO-1404';allPOs[0].cutAt='x';allPOs[0].cutQty={S:118}");
    eq('the book, the set-up, the old store rows, the bills by themselves',[await fails(app.run('vadLoad()')),await fails(app.run('vadSetupRead()')),await fails(app.run("vadStoreBook({stores:['s1']})")),await fails(app.run('vadAuto()'))],['offline','offline','offline','offline']);
    eq('the last good read stays, nothing is saved',[app.run("vadData.book.find(d=>d.no==='V-asghar').amount"),db.vendor_book['PO-1404-printing'].pieces],[0,120]);
  }

  s.section('the test login looks and saves nothing');
  {
    const {app,db}=mk('claude');await app.run('vadLoad()');
    s.ok('refused',/Only Afnan/.test(await fails(price(app,50))));
    eq('nor by opening the page',[(await app.run('vadAuto()')).saved,Object.keys(db.vendor_book)],[0,['V-asghar']]);
  }

  s.section('an owner sets a vendor up');
  {
    const {app,db}=mk('afnan');
    const rows=await app.run('vadSetupRead()'),f=clone(rows).find(r=>r.job==='dye');
    eq('its store record and balance are offered',[f.name,f.vendor,f.stores.map(v=>v.id),f.opening],['Febknit',null,['s4'],800]);
    const bad=await app.run(`vadSetup({row:${J(f)},day:'',opening:800,stores:['s4']})`);
    eq('a mistake comes back with its field, nothing saved',[bad.field,Object.keys(db.vendor_book).length],['day',1]);
    const r=await app.run(`vadSetup({row:${J(f)},day:'${today}',opening:800,stores:['s4']})`),id=r.no;
    eq('saved together',[db.vendor_book[id].amount,db.acct_vendors.s4.name,db.acct_vendors.s4.moved.day],[800,'Febknit',today]);
    eq('it is on the page; Store Accounts reads again',[app.run('vacVendors(vadData.book).length'),app.run('_acctLoaded')],[2,false]);
    const b=clone(await app.run("vadStoreBook(vadData.book.find(p=>p.no==='V-asghar'))"));
    eq('the old store rows: by its store record, and since when it is moved',[b.rows[0].v,b.at],['s1',5]);
  }
  return s;
};
