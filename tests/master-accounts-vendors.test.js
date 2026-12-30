/* The vendor accounts inside Master Accounts: what the owners' books read from ma_vendor_book, and the words Vendors / Other accounts. */
'use strict';
const harness=require('./harness');
const J=v=>JSON.stringify(v),clone=v=>JSON.parse(J(v));

module.exports=async function(){
  const s=harness.suite('master-accounts-vendors');
  const eq=(n,a,b)=>s.eq(n,J(a),J(b));
  const now=Date.now(),today=new Date(now+5*3600000).toISOString().slice(0,10);
  const row=(no,x)=>Object.assign({no,date:today,month:today.slice(0,7),quarter:'',fy:'',note:'',status:'posted',by:'mustafa',ts:now,rev:1,edits:[],party:'asg'},x);
  const bill=(no,x)=>row(no,Object.assign({kind:'bill',po:'PO-1404',job:'printing',article:'TEE',articleName:'Tee',pieces:100,rate:50,amount:5000,auto:false,hand:false},x));
  const pay=(no,x)=>row(no,Object.assign({kind:'payment',amount:2000,holder:'1011',bill:null,attachments:[]},x));
  const book={
    'PO-1404-printing':bill('PO-1404-printing',{rev:2,edits:[{by:'afnan',at:now,reason:'New rate',fields:['rate','amount'],before:{rate:40,amount:4000,pieces:100,status:'posted',party:'asg',date:today}}]}),
    'PO-1405-dye':bill('PO-1405-dye',{po:'PO-1405',job:'dye',party:'feb',amount:900}),
    'PO-77-printing':bill('PO-77-printing',{status:'open',rate:0,amount:0,hand:true}),
    'PO-78-printing':bill('PO-78-printing',{status:'void',voidReason:'Wrong PO',voidedBy:'afnan',voidedAt:now}),
    'VP-1':pay('VP-1'),'VP-2':pay('VP-2',{by:'afnan',amount:300}),
    'VP-3':pay('VP-3',{amount:400,ts:now-9*86400000}),
    'OPEN-asg':row('OPEN-asg',{kind:'opening',by:'afnan',amount:-700})};
  const seed={ma_vendor_book:book,ma_parties:{
    asg:{id:'asg',kind:'vendor',code:'ASG',name:'Asghar Printing',active:true,desk:true,deskFrom:'2026-12-01',vendor:{roles:[],tax:{regime:'none'}}},
    feb:{id:'feb',kind:'vendor',code:'FEB',name:'Febknit',active:true,desk:true,deskFrom:'2026-12-01',vendor:{}},
    tcs:{id:'tcs',kind:'courier',code:'TCS',name:'TCS',active:true},cust:{id:'cust',kind:'customer',code:'CUS',name:'A shop',active:true}}};
  const mk=o=>{
    o=o||{};const db=clone(seed),batches=[],ls={};
    const app=harness.loadApp({files:['js/ma-core.js','js/vendor-pass.js','js/vendor-accounts-core.js','js/master-accounts.js'],currentPage:o.page||'ma-overview',session:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},globals:{
      localStorage:{getItem:k=>k in ls?ls[k]:null,setItem:(k,v)=>{ls[k]=String(v);},removeItem:k=>{delete ls[k];}},
      doc:(_d,c,id)=>({col:c,id}),collection:(_d,c)=>({col:c}),query:c=>c,orderBy:()=>({}),limit:()=>({}),where:()=>({}),
      getDocs:async q=>{if((o.fail||[]).includes(q.col))throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});return{docs:Object.keys(db[q.col]||{}).map(id=>({id,data:()=>clone(db[q.col][id])}))};},
      writeBatch:()=>{const ops=[];return{set(ref,d){ops.push({col:ref.col,id:ref.id,data:clone(d)});},async commit(){batches.push(ops);}};},setDoc:async()=>{},
      auth:{currentUser:{uid:'u-afnan',email:'afnan@groovy.op',metadata:{lastSignInTime:new Date().toUTCString()},getIdToken:async()=>'t'}}}});
    return{app,batches};
  };
  const text=h=>h.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');

  s.section('the vendor book posts into the owners’ books');
  {
    const {app}=mk();await app.run('maLoad()');
    const bal=code=>app.run(`(()=>{const c=_maCtx();const r=maTrialBalance(c.lines,c.idx,{book:'groovy'}).rows.find(x=>x.code==='${code}');return r?r.dr-r.cr:0;})()`);
    eq('job work cost; dyeing on its own account',[bal('5030'),bal('5050')],[5000,900]);
    eq('what we owe: bills less payments less what was paid too much before',bal('2010'),-(5900-2700-700));
    eq('the holder paid',bal('1011'),-2700);
    eq('the opening stands against opening balances',bal('3090'),-700);
    eq('debits equal credits',app.run("(()=>{const c=_maCtx();const t=maTrialBalance(c.lines,c.idx,{book:'groovy'});return [t.balanced,t.dr===t.cr];})()"),[true,true]);
    eq('one waiting for a price is not a document; a void one posts nothing',app.run("(()=>{const c=_maCtx();return [c.docs.some(d=>d.id==='PO-77-printing'),c.lines.some(l=>l.doc&&l.doc.id==='PO-78-printing')];})()"),[false,false]);
    eq('the balance with one vendor',app.run("(()=>{const c=_maCtx();return c.lines.filter(l=>l.party==='asg'&&l.account==='2010').reduce((n,l)=>n+l.cr-l.dr,0);})()"),5000-2700-700);
    eq('out this month counts the payments',app.run('_maMonthFlows(_maCtx())'),{inM:0,outM:2700});
    app.run("maRenderPage('ma-ledger')");
    s.ok('the ledger can be narrowed to them',app.el('main-content').innerHTML.includes('Vendor bills and payments'));
    const sheets=clone(app.run("maBooksSheets({cols:{ma_vendor_book:maData.vendorbook.map(d=>({id:d.id,data:d}))},failed:[],at:0})"));
    s.ok('Download the books has their postings and rows',sheets.find(x=>x.name==='ma_vendor_book').rows.length===9&&sheets.find(x=>x.name==='Trial balance').rows.some(r=>r[1]==='Debits equal credits.'),J(sheets.map(x=>x.name)));
  }

  s.section('Today shows what Mustafa paid');
  {
    const {app}=mk();await app.run('maLoad()');
    const h=app.run('_maTodayHTML()'),at=h.indexOf('Paid by Mustafa'),sec=h.slice(at,h.indexOf('Cash by holder'));
    s.ok('his payment of this week, and it opens',at>0&&sec.includes("maOpenDoc('vendor','VP-1')"));
    s.ok('not an owner’s, not an older one',!sec.includes('VP-2')&&!sec.includes('VP-3'));
    app.run("maData.vendorbook=[];_maInvalidate()");
    s.ok('nothing paid: no section',!app.run('_maTodayHTML()').includes('Paid by Mustafa'));
  }

  s.section('a vendor’s row is read here, and changed only in the vendor’s account');
  {
    const {app}=mk();await app.run('maLoad()');
    const rail=id=>{app.run(`_maRail={kind:'doc',dt:'vendor',id:'${id}'}`);return app.run('_maRailHTML()');};
    const b=rail('PO-1404-printing'),p=rail('VP-1');
    s.ok('no Edit, Void, Mark reviewed or file picker',![b,p].some(h=>/maEditDoc|maVoidDoc|maReviewDoc|ma-att-file/.test(h)));
    s.ok('the history says from what to what',/rate: ₨40 → ₨50/.test(text(b)),text(b).slice(0,900));
    s.ok('a void one says why and who',/Void — Wrong PO · Afnan/.test(text(rail('PO-78-printing'))));
    eq('a file cannot be hung on it from here',await app.run('_maRailAttach([{name:"x.jpg"}])'),false);
    const r=clone(app.run(`maValidate(maBuildDoc('journal',{kind:'money_out',date:'${today}',holder:'1011',account:'5030',party:'asg',amount:100},{by:'afnan',byName:'Afnan',ts:${now}},_maCtx().idx,_maCtx().s),{idx:_maCtx().idx,settings:_maCtx().s,parties:maData.parties,docs:[],closes:[]})`));
    s.ok('a second bill or payment through Money out is refused, so nothing counts twice',r.refuses.some(x=>x.rule==='vendor.desk'),J(r.refuses));
  }

  s.section('the book could not be read: the books say incomplete');
  {
    const {app}=mk({fail:['ma_vendor_book']});await app.run('maLoad()');
    const h=app.run('_maTodayHTML()');
    s.ok('Today opens, and names it',/incomplete — ma_vendor_book could not be read/.test(h));
    s.ok('the ledger too',/ma_vendor_book could not be read/.test(app.run('_maLedgerHTML()')));
    eq('the couriers’ pages do not',app.run('_maMissing()'),[]);
  }

  s.section('Vendors, and Other accounts beside them');
  {
    const {app,batches}=mk({page:'ma-parties'});await app.run('maLoad()');
    eq('the menu',app.run("MA_PAGES.find(p=>p.id==='ma-parties').label"),'Vendors');
    const v=app.run('_maPartiesHTML()');
    s.ok('the first tab: vendors only',v.includes('Asghar Printing')&&!v.includes('A shop')&&v.includes('Other accounts')&&v.includes('2 vendors'));
    app.run("window.maPartyKindSet('other')");
    const o=app.run('_maPartiesHTML()');
    s.ok('the second: everybody else, by kind',o.includes('A shop')&&o.includes('TCS')&&!o.includes('Asghar Printing')&&o.includes("maPartyKindSet('courier')"));
    app.run("window.maPartyKindSet('courier')");
    s.ok('… one kind',(h=>h.includes('TCS')&&!h.includes('A shop'))(app.run('_maPartyTableHTML(_maCtx())')));
    app.run("_maPartyId='tcs'");
    s.ok('a courier’s page goes back to Other accounts',app.run('_maPartyHTML()').includes('Other accounts'));
    app.run("window.showPage=()=>{};window.maOpenParty('asg')");
    eq('opening a vendor lights the vendors’ tab',app.run('_maPartyKind'),'vendor');
    ['ma-overview','ma-parties','ma-ledger'].forEach(p=>{app.run(`maRenderPage('${p}')`);s.ok('no “party” or “parties” on '+p,!/\bpart(y|ies)\b/i.test(text(app.el('main-content').innerHTML)));});
    app.run("window.maPartyForm('asg')");
    const f=app.bodyHtml('ma-modal-back');
    s.ok('the form has the vendor-account mark and its first day',/id="ma-f-desk" checked/.test(f)&&/id="ma-f-deskFrom"[^>]*value="2026-12-01"|value="2026-12-01"[^>]*id="ma-f-deskFrom"/.test(f));
    const fill=x=>Object.keys(x).forEach(k=>{const e=app.el('ma-f-'+k);if(typeof x[k]==='boolean')e.checked=x[k];else e.value=x[k];});
    const form={pkind:'vendor',name:'Asghar Printing',code:'ASG',costCentre:app.run('_maCtx().s.defaultCostCentre'),active:true,regime:'none',desk:true,deskFrom:''};
    fill(form);
    await app.run('window.maSaveForm()');
    eq('the mark without a first day is refused',batches.length,0);
    fill({deskFrom:'2026-12-15'});
    await app.run('window.maSaveForm()');
    const w=(batches[0]||[]).find(x=>x.col==='ma_parties');
    eq('saved on the vendor',w&&[w.data.desk,w.data.deskFrom],[true,'2026-12-15']);
    app.run("window.maPartyForm('asg')");
    fill(Object.assign({},form,{desk:false}));
    await app.run('window.maSaveForm()');
    const w2=(batches[1]||[]).find(x=>x.col==='ma_parties');
    eq('taken off again: both fields go',w2&&['desk','deskFrom'].filter(k=>k in w2.data),[]);
  }
  return s;
};
