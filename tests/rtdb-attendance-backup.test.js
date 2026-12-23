/* Attendance (RTDB) daily backup — netlify/functions/rtdb-attendance-backup.js.
   Fakes: in-memory Firestore (ma-fake-admin) and a scripted RTDB + GCS fetch. */
'use strict';
const fs=require('fs');
const path=require('path');
const zlib=require('zlib');
const crypto=require('crypto');
const harness=require('./harness');
const {suite,ROOT}=harness;
const {loadFn,FAKE_SA,makeAdmin}=require('./ma-fake-admin');

const T0=Date.UTC(2026,11,23,3,45,5);
const ENV={FIREBASE_SERVICE_ACCOUNT:FAKE_SA,MA_BACKUP_BUCKET:'groovy-books-backups'};
const res=(status,body)=>({ok:status>=200&&status<300,status,json:async()=>body});

function mk(data,o){
  o=o||{};
  const st={};const fn=loadFn('netlify/functions/rtdb-attendance-backup.js',st);
  const calls=[],objects={};
  const fetch=async(url,init)=>{
    calls.push({url,method:init.method,auth:(init.headers||{}).Authorization});
    let m;
    if(/firebaseio\.com\/attendance\.json\?shallow=true$/.test(url)){
      if(o.listFail)return res(401,{error:'Permission denied'});
      const out={};Object.keys(data).forEach(k=>out[k]=true);return res(200,Object.keys(out).length?out:null);
    }
    if((m=/firebaseio\.com\/attendance\/([^/]+)\.json$/.exec(url))){
      if(o.readFail&&o.readFail(m[1]))return res(500,{error:'boom'});
      return res(200,data[m[1]]===undefined?null:data[m[1]]);
    }
    if((m=/upload\/storage\/v1\/b\/([^/]+)\/o\?uploadType=media&name=(.+)$/.exec(url))){
      if(o.uploadFail)return res(403,{error:{message:'forbidden'}});
      const name=decodeURIComponent(m[2]);objects[name]=init.body;return res(200,{name,size:String(init.body.length)});
    }
    return res(500,{error:{message:'no answer for '+url}});
  };
  const run=(now,env)=>fn._test.runAttendanceBackup({db:makeAdmin(st).firestore(),env:env||ENV,nowMs:now,fetch,getToken:async()=>'tok'});
  return{st,fn,run,calls,objects};
}
const rowOf=st=>st.docs['ma_runs/rtdb-attendance'];

module.exports=async function(){
  const s=suite('rtdb-attendance-backup');
  const DATA={'2026-12-21':{u1:{a:{x:1},b:{x:2}},u2:{c:{x:3}}},'2026-12-22':{u1:{d:{x:4}}},live:{u1:{status:'in'}},_meta:{ts:1}};

  s.section('timing and configuration');
  {
    const t=mk(DATA);const r=await t.run(Date.UTC(2026,11,23,3,44,0));
    s.ok('before 03:45 UTC: nothing runs, nothing is read',r.state==='before 03:45 UTC'&&!t.calls.length&&!rowOf(t.st));
    const n=mk(DATA);await n.run(T0,{FIREBASE_SERVICE_ACCOUNT:FAKE_SA});
    s.ok('no bucket: row is not_configured, never failed or done',rowOf(n.st)&&rowOf(n.st).state==='not_configured'&&rowOf(n.st).ok===false&&/MA_BACKUP_BUCKET/.test(rowOf(n.st).error)&&!n.calls.length);
    await n.run(T0+60000,{FIREBASE_SERVICE_ACCOUNT:FAKE_SA});
    s.ok('not_configured is recorded once a day',n.st.txs.length===2&&n.st.txs[1].length===0);
    await n.run(T0+120000);
    s.ok('bucket set later the same day turns it into a real run',rowOf(n.st).state==='done');
  }

  s.section('a full run');
  {
    const t=mk(DATA);const r=await t.run(T0);
    const row=rowOf(t.st);
    s.ok('done in one wake',r.state==='done'&&row.state==='done'&&row.ok===true&&row.fileCount===4,JSON.stringify(row&&row.state)+' '+(row&&row.error));
    const names=Object.keys(t.objects).sort();
    s.ok('one gz per child plus manifest, under rtdb-attendance/<UTC day>/',J(names)===J(['2026-12-21.json.gz','2026-12-22.json.gz','_meta.json.gz','live.json.gz','manifest.json'].map(x=>'rtdb-attendance/2026-12-23/'+x).sort()),names.join(','));
    const back=JSON.parse(zlib.gunzipSync(t.objects['rtdb-attendance/2026-12-23/2026-12-21.json.gz']).toString());
    s.ok('a gzipped file round-trips to the source data',J(back)===J(DATA['2026-12-21']));
    const man=JSON.parse(t.objects['rtdb-attendance/2026-12-23/manifest.json'].toString());
    const f=man.files.find(x=>x.date==='2026-12-21');
    s.ok('manifest has counts and the sha256 of the uncompressed JSON',f.records===3&&f.sha256===crypto.createHash('sha256').update(JSON.stringify(DATA['2026-12-21'])).digest('hex')&&man.fileCount===4&&man.totals.records===row.records);
    s.ok('READ ONLY on RTDB: every firebaseio call is a GET',t.calls.filter(c=>/firebaseio/.test(c.url)).every(c=>c.method==='GET')&&t.calls.some(c=>/firebaseio/.test(c.url)));
    s.ok('every call carried the bearer token',t.calls.every(c=>c.auth==='Bearer tok'));
    s.ok('one ma_audit row records the end',Object.keys(t.st.docs).filter(k=>k.indexOf('ma_audit/')===0).length===1);
    const again=await t.run(T0+3600000);
    s.ok('a second wake the same day does nothing',/nothing to do/.test(again.state)&&!rowOf(t.st).error);
  }

  s.section('resume across wakes and failure handling');
  {
    const t=mk(DATA);const W=t.fn._test;
    // simulate a wake that ran out of time: pre-seed a running row with a lapsed lease
    const first=await t.run(T0);
    t.st.docs['ma_runs/rtdb-attendance']=Object.assign({},rowOf(t.st),{state:'running',ok:null,next:2,files:rowOf(t.st).files.slice(0,2),fileCount:null,leaseUntil:0});
    const before=t.calls.length;
    const r=await t.run(T0+3600000);
    const reads=t.calls.slice(before).filter(c=>/attendance\/[^.]+\.json$/.test(c.url)).length;
    s.ok('resume carries on from `next` and finishes',r.state==='done'&&reads===2&&rowOf(t.st).fileCount===4);
    const l=mk(DATA);await l.run(T0);
    l.st.docs['ma_runs/rtdb-attendance']=Object.assign({},rowOf(l.st),{state:'running',ok:null,leaseUntil:T0+10*60000});
    const b2=l.calls.length;await l.run(T0+60000);
    s.ok('a live lease stops a second wake working the same run',l.calls.length===b2);
    const u=mk(DATA,{uploadFail:true});
    const r1=await u.run(T0);const r2=await u.run(T0+3600000);const r3=await u.run(T0+7200000);
    s.ok('upload errors retry, then fail visibly after '+W.MAX_ATTEMPTS+' wakes',r1.state==='retry 1'&&r2.state==='retry 2'&&rowOf(u.st).state==='failed'&&rowOf(u.st).ok===false&&/403|forbidden/.test(rowOf(u.st).error),rowOf(u.st).state+' '+rowOf(u.st).error);
    const f=mk(DATA,{listFail:true});await f.run(T0);
    s.ok('an unreadable list is retried, not marked done',rowOf(f.st).state==='running'&&rowOf(f.st).attempts===1);
    const f2=await f.run(T0+3600000);
    s.ok('a retry after a failed listing lists again and never finishes with zero files',/retry 2/.test(f2.state)&&rowOf(f.st).state==='running'&&!(rowOf(f.st).fileCount===0));
    const e=mk({});await e.run(T0);
    s.ok('an empty attendance path is a failure, not a successful empty backup',rowOf(e.st).state==='failed'&&/empty/.test(rowOf(e.st).error));
    const k=mk({'../x':{a:1},'2026-12-22':{u:{a:1}}});await k.run(T0);
    s.ok('unsafe keys are skipped',Object.keys(k.objects).every(n=>n.indexOf('..')<0)&&rowOf(k.st).fileCount===1);
  }

  s.section('wiring');
  {
    const toml=fs.readFileSync(path.join(ROOT,'netlify.toml'),'utf8');
    s.ok('scheduled hourly at :45 in netlify.toml',/\[functions\."rtdb-attendance-backup"\]\s*\n\s*schedule = "45 \* \* \* \*"/.test(toml));
    const src=fs.readFileSync(path.join(ROOT,'netlify/functions/rtdb-attendance-backup.js'),'utf8');
    s.ok('never writes RTDB: no PUT/PATCH/DELETE/set/remove, no admin.database',!/method:\s*'(PUT|PATCH|DELETE)'|admin\.database|\.ref\(|firebase-admin/.test(src));
    s.ok('does not touch the K40 sync',!/iclock|attendance-sync/.test(src.replace(/\/\/.*$/gm,'')));
  }
  return s;
};
const J=v=>JSON.stringify(v);
