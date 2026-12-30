/* Reading and saving the vendor accounts (js/vendor-accounts-data.js): what Mustafa's login reads, all-or-nothing saves, the automatic bills, the set-up step. */
'use strict';
const harness=require('./harness');
const J=JSON.stringify,clone=v=>JSON.parse(J(v));

module.exports=async function(){
  const s=harness.suite('vendor-accounts-data');
  const eq=(n,a,b)=>s.eq(n,J(a),J(b));
  const today=new Date(Date.now()+5*3600000).toISOString().slice(0,10);
  const mk=(u,seed)=>{
    const db=clone(Object.assign({ma_parties:{asg:{id:'asg',kind:'vendor',name:'Asghar Printing',code:'ASG',desk:true,deskFrom:'2026-01-01',deskStores:['s1']},mill:{id:'mill',kind:'vendor',name:'A mill',code:'MIL'}},ma_vendor_book:{},ma_journal:{},ma_settings:{},
      acct_vendors:{s1:{name:'Asghar Printing',moved:{day:'2026-01-01',at:5,by:'afnan'}},s4:{name:'Febknit'}}},seed)),reads=[],ctl={};
    const snap=(c,id)=>({id,exists:()=>!!(db[c]||{})[id],data:()=>clone(db[c][id])});
    const app=harness.loadApp({files:['js/ma-core.js','js/vendor-pass.js','js/vendor-accounts-core.js','js/vendor-accounts-data.js'],session:{u,name:u,role:'x'},globals:{maLoaded:true,_acctLoaded:true,
      doc:(_d,c,id)=>({col:c,id}),collection:(_d,c)=>({col:c}),where:(f,o,v)=>({f,v}),query:(c,w)=>({col:c.col,w}),
      getDocs:async q=>{reads.push(q.col+(q.w?'?'+q.w.f:''));return{docs:Object.keys(db[q.col]).filter(id=>!q.w||db[q.col][id][q.w.f]===q.w.v).map(id=>snap(q.col,id))};},
      getDoc:async r=>snap(r.col,r.id),
      runTransaction:async(_d,fn)=>{if(ctl.before)ctl.before();const ops=[];await fn({get:async r=>snap(r.col,r.id),set:(r,d,o)=>ops.push([r,clone(d),o])});ops.forEach(([r,d,o])=>{db[r.col]=db[r.col]||{};db[r.col][r.id]=Object.assign({},o&&o.merge?db[r.col][r.id]:{},d);});},
      acctStoreVendors:async()=>[{id:'s1',name:'Asghar Printing',balance:0,moved:db.acct_vendors.s1.moved},{id:'s4',name:'Febknit',balance:800,moved:null}],
      fsQueryWhere:async(c,f,v)=>[{c,f,v}],acctStoreBook:(rows,at)=>({rows,at})}});
    app.setPos=l=>app.run('allPOs='+J(l));
    app.setPos([{id:'PO-1404',flow:2,code:'T',name:'Tee',createdAt:today,qty:120,jobs:[{kind:'printing',vendor:'Asghar Printing'}]}]);
    return{app,db,reads,ctl};
  };
  const price=(app,v)=>app.run(`vadSave(vacSetPrice(vadLines().find(l=>l.po==='PO-1404'),${v},vadMeta(),{reason:'New rate'}))`);
  const fails=async p=>{try{await p;return'saved';}catch(e){return e.message;}};

  s.section('Mustafa');
  {
    const {app,db,reads,ctl}=mk('mustafa');await app.run('vadLoad()');
    eq('reads the marked vendors and the book, nothing else',reads,['ma_parties?desk','ma_vendor_book']);
    await price(app,50);
    eq('a price saves the bill, and the page has it',[db.ma_vendor_book['PO-1404-printing'].amount,app.run('vadLines()[0].state')],[6000,'unpaid']);
    app.run("allPOs.push({id:'PO-1405',flow:2,code:'T',name:'Tee',createdAt:allPOs[0].createdAt,qty:10,jobs:[{kind:'printing',vendor:'Asghar Printing'}]});allPOs[0].cutAt='x';allPOs[0].cutQty={S:118}");
    const [a,b]=await Promise.all([app.run('vadAuto()'),app.run('vadAuto()')]);
    eq('opening the page saves the remembered price and the cut, once',[a.saved,a===b,a.ask.length,db.ma_vendor_book['PO-1405-printing'].amount,db.ma_vendor_book['PO-1404-printing'].amount,db.ma_vendor_book['PO-1404-printing'].edits[0].reason],[2,true,0,500,5900,'Cutting is final']);
    eq('… and then nothing more',(await app.run('vadAuto()')).saved,0);
    ctl.before=()=>{Object.assign(db.ma_vendor_book['PO-1404-printing'],{rev:9});ctl.before=null;};
    s.ok('somebody saved in between: refused, and read again',/Somebody else changed/.test(await fails(price(app,60)))&&app.run('vadData.book.find(b=>b.no==="PO-1404-printing").rev')===9);
    ctl.before=()=>{throw new Error('offline');};
    s.ok('a failed save says so',/offline/.test(await fails(price(app,60))));
  }

  s.section('the test login looks and saves nothing');
  {
    const {app,db}=mk('claude');await app.run('vadLoad()');
    s.ok('refused',/Only Afnan/.test(await fails(price(app,50))));
    eq('nor by opening the page',[(await app.run('vadAuto()')).saved,Object.keys(db.ma_vendor_book)],[0,[]]);
  }

  s.section('an owner sets a vendor up');
  {
    const {app,db}=mk('afnan');
    const rows=await app.run('vadSetupRead()'),f=clone(rows).find(r=>r.job==='dye');
    eq('its store record and balance are offered',[f.name,f.done,f.stores.map(v=>v.id),f.opening],['Febknit',false,['s4'],800]);
    const bad=await app.run(`vadSetup({row:${J(f)},day:'',opening:800,stores:['s4']})`);
    eq('a mistake comes back with its field, nothing saved',[bad.field,Object.keys(db.ma_parties).length],['day',2]);
    const r=await app.run(`vadSetup({row:${J(f)},day:'${today}',opening:800,stores:['s4']})`),id=r.party.id;
    eq('saved together',[db.ma_parties[id].desk,db.ma_vendor_book['OPEN-'+id].amount,db.acct_vendors.s4.name,db.acct_vendors.s4.moved.day,Object.keys(db.ma_audit).length],[true,800,'Febknit',today,1]);
    eq('it is on the page; both books read again',[app.run('vadData.parties.length'),app.run('maLoaded'),app.run('_acctLoaded')],[2,false,false]);
    const b=clone(await app.run("vadStoreBook(vadData.parties.find(p=>p.id==='asg'))"));
    eq('the old store rows: by its store record, and since when it is moved',[b.rows[0].v,b.at],['s1',5]);
  }
  return s;
};
