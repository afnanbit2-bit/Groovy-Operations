/* ─────────────────────────────────────────────────────────────────────────
   Production backup, PO history (js/prod-backup.js, Dec 2026).

   Proves: every PO's pos/{id}/history is read once (bounded concurrency) and
   fingerprinted into backup.posHistory; a history read that failed, timed out
   or came from the offline copy is `unread`, never 0 rows, and makes the
   backup INCOMPLETE; the compare rule for an append-only log (grow = fine,
   shrink or changed row = problem, unread = cannot compare); a backup file
   made before this (no posHistory) still verifies as before; nothing is ever
   written.

   NOT proved: how the real SDK answers (the fake mimics getDocs and
   snapshot.metadata); the first real run is the test.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite,ROOT}=require('./harness');

const SRC=fs.readFileSync(path.join(ROOT,'js/prod-backup.js'),'utf8');
const OWNER={uid:'u1',name:'Afnan',u:'afnan',role:'owner'};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const watchdog=(p,ms)=>Promise.race([p,delay(ms||5000).then(()=>'HUNG')]);
const noWrites=t=>t.state.writes.length===0&&t.state.batches.length===0&&t.state.txCount===0&&t.state.plainWriteCount===0;

function store(){
  return{
    pos:[{id:'PO-1',data:{qty:10}},{id:'PO-2',data:{qty:20}},{id:'PO-3',data:{qty:30}}],
    'pos/PO-1/history':[
      {id:'1700000000000-aaaa',data:{type:'issued',by:'mustafa',at:1700000000000,data:{n:1}}},
      {id:'1700000100000-bbbb',data:{type:'planned',by:'uzaib',at:1700000100000,data:{}}}],
    'pos/PO-2/history':[{id:'1700000200000-cccc',data:{type:'issued',by:'mustafa',at:1700000200000,data:{}}}],
    'pos/PO-3/history':[]
  };
}
// opts: failHist{path:Error} cacheHist[path] hangHist[path] badSize{path:n} delayMs
function boot(data,opts,sess){
  opts=opts||{};
  const calls={getDocs:0,histPaths:[],inFlight:0,maxInFlight:0,other:[]};
  const saved=[];
  const g={
    db:{app:{options:{projectId:'groovy-gatepass'}}},
    collection:(d,name)=>({__col:name}),
    getDocs:ref=>{
      calls.getDocs++;
      const col=ref&&ref.__col;
      const isHist=/\/history$/.test(col);
      if(isHist)calls.histPaths.push(col);else calls.other.push(col);
      calls.inFlight++;if(calls.inFlight>calls.maxInFlight)calls.maxInFlight=calls.inFlight;
      return (async()=>{
        try{
          if(opts.delayMs)await delay(opts.delayMs);
          if(opts.failHist&&opts.failHist[col])throw opts.failHist[col];
          if(opts.hangHist&&opts.hangHist.indexOf(col)>-1)return new Promise(()=>{});
          const rows=data[col]||[];
          return{
            docs:rows.map(r=>({id:r.id,data:()=>r.data,metadata:{hasPendingWrites:false}})),
            size:opts.badSize&&opts.badSize[col]!=null?opts.badSize[col]:rows.length,
            metadata:{fromCache:!!(opts.cacheHist&&opts.cacheHist.indexOf(col)>-1)}
          };
        }finally{calls.inFlight--;}
      })();
    },
    Blob:class{constructor(parts,o){this.text=parts.join('');this.type=o&&o.type;}},
    URL:{createObjectURL:b=>{saved.push(b);return 'blob:fake';},revokeObjectURL(){}}
  };
  const app=loadApp({files:['js/prod-backup.js'],session:sess||OWNER,globals:g});
  return Object.assign({app},{calls,saved});
}
const backupOf=async(t,opts)=>{
  t.app.ctx.__o=opts||{};
  const r=await watchdog(t.app.run('pbRunBackup(__o)'));
  return{r,file:t.saved.length?JSON.parse(t.saved[t.saved.length-1].text):null};
};

module.exports=async function(){
  const s=suite('prod-backup-history');
  const N=loadApp({files:['js/prod-backup.js']}).run('PB_COLLECTIONS.length');

  s.section('the backup holds a count and a fingerprint of every PO\'s history');
  {
    const t=boot(store());
    const {r,file}=await backupOf(t);
    s.ok('it finished',r!=='HUNG'&&r.ok===true);
    s.eq('one history read per PO, on the pos/{id}/history path',t.calls.histPaths.slice().sort().join(','),'pos/PO-1/history,pos/PO-2/history,pos/PO-3/history');
    s.eq('the collections themselves are still read once each',t.calls.other.length,N);
    const ph=file&&file.posHistory;
    s.ok('the file has posHistory',!!ph);
    s.eq('PO-1 has 2 rows',ph['PO-1'].count,2);
    s.eq('PO-2 has 1 row',ph['PO-2'].count,1);
    s.eq('a PO read fine with NO rows is count 0 (not unread)',ph['PO-3'].count+'/'+!!ph['PO-3'].unread,'0/false');
    t.app.ctx.__e=ph['PO-1'].rowHashes;
    s.eq('hash = the same pbHash method over the row fingerprints',ph['PO-1'].hash,t.app.run('pbHash(pbCanon(__e))'));
    s.eq('one fingerprint per row id',Object.keys(ph['PO-1'].rowHashes).join(','),'1700000000000-aaaa,1700000100000-bbbb');
    s.eq('summary.history counts POs and rows',file.summary.history.pos+'/'+file.summary.history.rows+'/'+file.summary.history.unread,'3/3/0');
    s.ok('the message mentions PO history',/PO history: 3 rows in 3 of 3 POs/.test(r.message));
    s.eq('the file passes its own check',t.app.run('pbCheckFile('+JSON.stringify(file)+').ok'),true);
    const t2=boot(store());const a=await backupOf(t2);
    s.eq('same data, same fingerprints (deterministic)',JSON.stringify(a.file.posHistory),JSON.stringify(ph));
    const st=store();st['pos/PO-1/history'][0].data.by='someone';
    const b=await backupOf(boot(st));
    s.ok('a changed row changes the PO\'s hash',b.file.posHistory['PO-1'].hash!==ph['PO-1'].hash);
    s.eq('…and only that PO\'s',b.file.posHistory['PO-2'].hash,ph['PO-2'].hash);
    s.ok('the rows themselves are not copied into the file',!/"issued"/.test(JSON.stringify(file.posHistory)));
  }

  s.section('an unreadable history is "unread", never 0 rows');
  {
    const cases=[
      ['a refused read',{failHist:{'pos/PO-1/history':Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'})}},/permission/i],
      ['an answer from the offline copy',{cacheHist:['pos/PO-1/history']},/offline copy/],
      ['a size that disagrees with the rows',{badSize:{'pos/PO-1/history':9}},/reported 9 rows/],
      ['a read that never answers',{hangHist:['pos/PO-1/history']},/no answer/]
    ];
    for(const [name,o,re] of cases){
      const t=boot(store(),o);
      const {r,file}=await backupOf(t,{timeoutMs:60});
      const e=file&&file.posHistory&&file.posHistory['PO-1'];
      s.ok(name+': finished',r!=='HUNG');
      s.ok(name+': PO-1 is unread with the reason',e&&e.unread===true&&re.test(e.reason),JSON.stringify(e));
      s.ok(name+': it has no count at all (not 0)',e&&e.count===undefined&&e.hash===undefined);
      s.eq(name+': the other POs are fine',file.posHistory['PO-2'].count,1);
      s.eq(name+': the backup is INCOMPLETE and says so',r.complete===false&&/_INCOMPLETE\.json$/.test(r.filename)&&/could NOT be read for 1 POs/.test(r.message),true);
      s.eq(name+': summary.history.unread is 1',file.summary.history.unread,1);
    }
    const t=boot(store(),{failHist:{'pos/PO-1/history':new Error('x')}});
    const {file}=await backupOf(t);
    s.ok('a file with an unread PO still passes its own check',t.app.run('pbCheckFile('+JSON.stringify(file)+').ok'));
    s.eq('…and names it as unread at backup time',JSON.stringify(t.app.run('pbCheckFile('+JSON.stringify(file)+').historyUnreadAtBackup')),'["PO-1"]');
    // a pos collection that could not be read: no history is invented
    const t3=boot(store());
    t3.app.ctx.getDocs=ref=>{if(ref.__col==='pos')return Promise.reject(new Error('pos down'));return Promise.resolve({docs:[],size:0,metadata:{fromCache:false}});};
    const x=await backupOf(t3);
    s.ok('pos unreadable: no history reads and no posHistory section',!x.file.posHistory&&!x.file.summary.history);
    s.eq('…and the backup is incomplete because pos is named',x.r.complete,false);
  }

  s.section('bounded concurrency');
  {
    const st={pos:[]};
    for(let i=1;i<=30;i++){const id='PO-'+String(i).padStart(3,'0');st.pos.push({id,data:{}});st['pos/'+id+'/history']=[{id:'1700000000000-a'+String(i).padStart(3,'0'),data:{at:i}}];}
    const t=boot(st,{delayMs:15});
    const res=await watchdog(t.app.run('pbReadPoHistory('+JSON.stringify(st.pos.map(p=>p.id))+')'),8000);
    s.ok('finished',res!=='HUNG'&&res.length===30);
    s.ok('never more than the default 6 reads in flight (and more than 1: it is a pool, not a queue)',t.calls.maxInFlight<=6&&t.calls.maxInFlight>1,'max '+t.calls.maxInFlight);
    s.eq('the default limit is 6',t.app.run('PB_HISTORY_CONCURRENCY'),6);
    s.eq('one read per PO',t.calls.getDocs,30);
    const t2=boot(st,{delayMs:10});
    await watchdog(t2.app.run('pbReadPoHistory('+JSON.stringify(st.pos.map(p=>p.id))+',{concurrency:2})'),8000);
    s.ok('opts.concurrency is honoured',t2.calls.maxInFlight<=2,'max '+t2.calls.maxInFlight);
    s.eq('a duplicate id is read once',(await boot(st).app.run('pbReadPoHistory(["PO-001","PO-001"])')).length,1);
    s.eq('no ids: no reads, an empty answer',(await boot(st).app.run('pbReadPoHistory([])')).length,0);
  }

  s.section('compare: an append-only log may only grow');
  {
    const base=boot(store());
    const {file}=await backupOf(base);
    const cmpWith=async(mut,opts)=>{
      const st=store();mut&&mut(st);
      const t=boot(st,opts);
      t.app.ctx.__f=file;
      t.app.ctx.__ids=['PO-1','PO-2','PO-3'];
      const live=await t.app.run('pbReadPoHistory(__ids)');
      t.app.ctx.__l=live;
      return t.app.run('pbCompareHistory(__f,__l)');
    };
    const st=h=>h.rows.reduce((o,r)=>{o[r.po]=r.status;return o;},{});
    let h=await cmpWith();
    s.eq('unchanged: all identical, clean',JSON.stringify(st(h))+h.clean,JSON.stringify({'PO-1':'identical','PO-2':'identical','PO-3':'identical'})+'true');
    h=await cmpWith(x=>x['pos/PO-1/history'].push({id:'1700000300000-dddd',data:{type:'new',at:1}}));
    s.ok('a row appended: "grew", fine',st(h)['PO-1']==='grew'&&h.clean&&h.grew===1);
    h=await cmpWith(x=>{x['pos/PO-3/history'].push({id:'1700000400000-eeee',data:{at:2}});});
    s.ok('rows appearing on a PO that had none: "grew", fine',st(h)['PO-3']==='grew'&&h.clean);
    h=await cmpWith(x=>x['pos/PO-1/history'].pop());
    s.ok('a row GONE: "shrunk", a problem, not clean',st(h)['PO-1']==='shrunk'&&h.problems.join()==='PO-1'&&!h.clean);
    h=await cmpWith(x=>{x['pos/PO-1/history'].pop();x['pos/PO-1/history'].push({id:'1700000999999-zzzz',data:{at:9}});});
    s.ok('one row replaced by another (same count): "shrunk" — the old row is gone',st(h)['PO-1']==='shrunk');
    h=await cmpWith(x=>{x['pos/PO-1/history'][1].data={type:'planned',by:'someone else',at:1700000100000,data:{}};});
    s.ok('a row\'s content differs (same id, same count): "changed", a problem',st(h)['PO-1']==='changed'&&!h.clean);
    h=await cmpWith(x=>{x['pos/PO-2/history']=[];});
    s.ok('a PO\'s whole log emptied: "shrunk"',st(h)['PO-2']==='shrunk');
    h=await cmpWith(null,{failHist:{'pos/PO-2/history':new Error('down')}});
    s.ok('a live read that failed: "unread" = cannot compare, NOT ok',st(h)['PO-2']==='unread'&&h.cannot.join()==='PO-2'&&!h.clean);
    h=await cmpWith(null,{cacheHist:['pos/PO-1/history']});
    s.ok('a live read from the offline copy: also "unread"',st(h)['PO-1']==='unread'&&!h.clean);
    // a PO in the live list but not in the file
    const t=boot(store());t.app.ctx.__f=file;
    t.app.ctx.__l=[{po:'PO-9',ok:true,rows:[{id:'1-a',data:{}}]}].concat(await t.app.run('pbReadPoHistory(["PO-1","PO-2","PO-3"])'));
    h=t.app.run('pbCompareHistory(__f,__l)');
    s.ok('a PO newer than the file: "newPo", fine',st(h)['PO-9']==='newPo'&&h.clean);
    // a file entry unread at backup time
    const fu=JSON.parse(JSON.stringify(file));fu.posHistory['PO-2']={unread:true,reason:'timeout'};
    t.app.ctx.__f=fu;t.app.ctx.__l=await t.app.run('pbReadPoHistory(["PO-1","PO-2","PO-3"])');
    h=t.app.run('pbCompareHistory(__f,__l)');
    s.ok('unread in the FILE: "unreadAtBackup" = cannot compare, not ok',st(h)['PO-2']==='unreadAtBackup'&&!h.clean);
    // a file PO not read live at all
    t.app.ctx.__l=await t.app.run('pbReadPoHistory(["PO-1","PO-2"])');
    h=t.app.run('pbCompareHistory(__f,__l)');
    s.ok('a PO in the file that was not read live is "cannot compare"',h.cannot.indexOf('PO-3')>-1&&!h.clean);
    // a file without per-row fingerprints (count + hash only)
    const fo=JSON.parse(JSON.stringify(file));Object.keys(fo.posHistory).forEach(k=>delete fo.posHistory[k].rowHashes);
    const mk=async mut=>{const x=store();mut&&mut(x);const tt=boot(x);tt.app.ctx.__f=fo;tt.app.ctx.__l=await tt.app.run('pbReadPoHistory(["PO-1","PO-2","PO-3"])');return tt.app.run('pbCompareHistory(__f,__l)');};
    s.eq('count+hash only: fewer rows = shrunk',st(await mk(x=>x['pos/PO-1/history'].pop()))['PO-1'],'shrunk');
    s.eq('count+hash only: more rows = grew',st(await mk(x=>x['pos/PO-2/history'].push({id:'1700009999999-ffff',data:{}})))['PO-2'],'grew');
    s.eq('count+hash only: same count, other hash = changed',st(await mk(x=>{x['pos/PO-2/history'][0].data.by='x';}))['PO-2'],'changed');
  }

  s.section('pbCheckFile catches a damaged posHistory');
  {
    const {file}=await backupOf(boot(store()));
    const t=boot(store());
    const chk=f=>{t.app.ctx.__f=f;return t.app.run('pbCheckFile(__f)');};
    s.eq('intact file: ok',chk(file).ok,true);
    const a=JSON.parse(JSON.stringify(file));a.posHistory['PO-1'].count=7;
    s.ok('a count edited by hand is named',/PO-1.*2 row fingerprints but says 7/.test(chk(a).problems.join(' ')));
    const b=JSON.parse(JSON.stringify(file));b.posHistory['PO-1'].hash='deadbeef';
    s.ok('a hash edited by hand is named',/PO-1: the fingerprint does not match/.test(chk(b).problems.join(' ')));
    const c=JSON.parse(JSON.stringify(file));c.posHistory=[];
    s.ok('a posHistory that is not an object is named',/not an object/.test(chk(c).problems.join(' ')));
  }

  s.section('verify against live, with and without history in the file');
  {
    const t=boot(store());
    const {file}=await backupOf(t);
    const tv=boot(store());tv.app.ctx.__f=file;
    const v=await watchdog(tv.app.run('pbVerifyLive(__f)'));
    s.ok('the PO history is read live too (3 POs)',tv.calls.histPaths.length===3);
    s.ok('a backup and unchanged live data are identical, history included',v!=='HUNG'&&v.identical===true&&v.history.clean===true);
    tv.app.ctx.__v=v;
    s.ok('the text says no row was lost',/PO history: no row lost or changed/.test(tv.app.run('pbVerifyText(__v)')));
  }
  {
    const {file}=await backupOf(boot(store()));
    const x=store();x['pos/PO-1/history'].pop();
    const tv=boot(x);tv.app.ctx.__f=file;
    const v=await tv.app.run('pbVerifyLive(__f)');
    tv.app.ctx.__v=v;
    s.eq('a lost history row: NOT identical',v.identical,false);
    s.ok('…and named in the text as a PO HISTORY PROBLEM',/PO HISTORY PROBLEM[^.]*PO-1/.test(tv.app.run('pbVerifyText(__v)')));
    const x2=store();x2['pos/PO-1/history'].push({id:'1700000300000-dddd',data:{at:1}});
    const t2=boot(x2);t2.app.ctx.__f=file;
    const v2=await t2.app.run('pbVerifyLive(__f)');
    s.ok('a row ADDED since the backup: history is clean (grew), not a problem',v2.history.clean===true&&v2.history.grew===1);
    const t3=boot(store(),{failHist:{'pos/PO-2/history':new Error('down')}});t3.app.ctx.__f=file;
    const v3=await t3.app.run('pbVerifyLive(__f)');t3.app.ctx.__v=v3;
    s.eq('an unread live history makes identical false',v3.identical,false);
    s.eq('…and allRead false',v3.allRead,false);
    s.ok('…and says it could NOT be compared',/could NOT be compared for 1 POs/.test(t3.app.run('pbVerifyText(__v)')));
    // pbCompare without liveHistory on a file that has it: cannot compare
    const t4=boot(store());t4.app.ctx.__f=file;
    const cmp=t4.app.run('pbCompare(__f,[])');
    s.ok('pbCompare given no live history for a file that holds some: cannot compare',cmp.history&&cmp.history.clean===false&&cmp.identical===false);
  }

  s.section('an older backup file (no posHistory) verifies exactly as before');
  {
    const {file}=await backupOf(boot(store()));
    const old=JSON.parse(JSON.stringify(file));delete old.posHistory;delete old.summary.history;
    const tv=boot(store());tv.app.ctx.__f=old;
    const v=await watchdog(tv.app.run('pbVerifyLive(__f)'));
    s.eq('no history reads at all',tv.calls.histPaths.length,0);
    s.eq('history is null in the result',v.history,null);
    s.ok('the file is intact',v.intact===true);
    // (the old file also lacks the later collections' rows only if the fixture lacks them; compare rows by collection)
    s.eq('every collection row is identical, as before',v.rows.filter(r=>r.status!=='identical').length,0);
    s.eq('…and the whole result is identical',v.identical,true);
    tv.app.ctx.__v=v;
    s.ok('the text says history was not compared',/holds no PO history/.test(tv.app.run('pbVerifyText(__v)')));
    // a build with no meta.history (the old call shape) produces no posHistory
    const tb=boot(store());
    const built=tb.app.run('pbBuildBackup([],{})');
    s.ok('pbBuildBackup without a history argument adds no posHistory (the old shape)',built.backup.posHistory===undefined&&built.summary.history===undefined);
  }

  s.section('read-only: nothing is written');
  {
    const t=boot(store());
    const {file}=await backupOf(t);
    s.eq('a backup wrote nothing to Firestore',noWrites(t.app),true);
    const tv=boot(store());tv.app.ctx.__f=file;await tv.app.run('pbVerifyLive(__f)');
    s.eq('a verify wrote nothing',noWrites(tv.app),true);
    const code=SRC.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
    s.eq('the source names no write function',['setDoc','updateDoc','addDoc','deleteDoc','runTransaction','writeBatch'].filter(n=>new RegExp('\\b'+n+'\\b').test(code)).join(','),'');
    s.ok('the history read is a getDocs of a path, with no limit/query/where',/getDocs\(collection\(db,'pos\/'\+po\+'\/history'\)\)/.test(code)&&!/\b(?:limit|query|where|orderBy|startAfter)\s*\(/.test(code));
  }
  return s;
};
