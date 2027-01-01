/* The proof of a vendor payment: netlify/functions/vendor-proof.js, the real handler with firebase-admin replaced (tests/ma-fake-admin.js). It cannot prove that the live Cloudinary account takes the upload. */
'use strict';
const crypto=require('crypto'),{suite}=require('./harness'),{loadFn,TOKENS,FAKE_SA,withEnv}=require('./ma-fake-admin');

module.exports=async function(){
  const s=suite('vendor-proof'),J=JSON.stringify,NOW=Date.UTC(2026,11,30,8);
  const ENV={FIREBASE_SERVICE_ACCOUNT:FAKE_SA,CLOUDINARY_API_KEY:'987',CLOUDINARY_API_SECRET:'not-real',CLOUDINARY_CLOUD_NAME:undefined,MA_ALLOW_PUBLIC_ATTACH:'1'};
  const f=c=>({publicId:'ma/'+c.repeat(64),format:'jpg',type:'authenticated'}),P='VP-261230-7K2F9A',FILE={name:'slip.pdf',type:'application/pdf',size:204800};
  const docs={['vendor_book/'+P]:{kind:'payment',status:'posted',proof:f('d'),edits:[{before:{proof:f('c')}},{before:{proof:null}}]},'vendor_book/VP-261230-111111':{kind:'payment',status:'posted',proof:null,edits:[]},'vendor_book/VP-261230-222222':{kind:'bill',proof:f('d')},'fabric_book/VP-261230-FFFFFF':{kind:'payment',status:'posted',proof:f('b'),edits:[]}};
  const fn=loadFn('netlify/functions/vendor-proof.js',{tokens:TOKENS,docs});
  const call=async(token,body,method)=>{const r=await fn._handle({httpMethod:method||'POST',headers:token?{authorization:'Bearer '+token}:{},body:J(body)},NOW);return{status:r.statusCode,body:JSON.parse(r.body),raw:r.body};};
  const code=async(...a)=>{const r=await call(...a);return r.status+' '+(r.body.code||'ok');};

  await withEnv(ENV,async()=>{
    s.section('who');
    for(const t of ['t_afnan','t_ammar','t_mustafa']){s.eq(t+' gets an upload',await code(t,{action:'sign',file:FILE}),'200 ok');s.eq(t+' opens a proof',await code(t,{action:'url',payment:P,file:f('d')}),'200 ok');}
    for(const t of ['t_raees','t_noemail'])for(const b of [{action:'sign',file:FILE},{action:'url',payment:P,file:f('d')}])s.eq(t+' is refused: '+b.action,await code(t,b),'403 forbidden');
    s.eq('nobody signed in',await code(null,{action:'sign',file:FILE}),'401 auth');
    s.eq('a false token',await code('t_forged',{action:'sign',file:FILE}),'401 auth');
    s.eq('GET',await code('t_afnan',{},'GET'),'405 method');

    s.section('the same three everywhere');
    {
      const {loadApp,ROOT}=require('./harness'),rd=p=>require('fs').readFileSync(require('path').join(ROOT,p),'utf8'),app=loadApp({files:['js/auth.js','js/store-accounts.js']}),list=n=>JSON.parse(app.run(`JSON.stringify([...${n}].sort())`));
      const all=JSON.parse(app.run('JSON.stringify(USER_DEFS.map(d=>[d.u,d.email]))')),tok={},open=[];all.forEach(([u,email])=>{tok['x_'+u]={uid:'x-'+u,email};});
      const each=loadFn('netlify/functions/vendor-proof.js',{tokens:tok,docs});
      for(const [u] of all)if((await each._handle({httpMethod:'POST',headers:{authorization:'Bearer x_'+u},body:J({action:'sign',file:FILE})},NOW)).statusCode===200)open.push(u);
      s.eq('of every login the server lets in the three of the app',J(open.sort()),J(list('ACCT_OUTSIDE_USERS')));
      const rules=rd('firestore.rules'),who=f=>[...new RegExp('function '+f+'\\(\\)\\s*\\{([^}]*)\\}').exec(rules)[1].matchAll(/'([a-z]+)@groovy\.op'/g)].map(m=>m[1]).sort();
      s.ok('the draft rule asks the owners and Mustafa',rd('rules-candidates/vendor-book.edits.json').includes('function vbWho() { return isMasterAccounts() || isMustafa(); }'));
      s.eq('... who are the same people',J(who('isMasterAccounts').concat(who('isMustafa')).sort()),J(list('ACCT_OUTSIDE_USERS')));
      s.eq('... and the owners are the owners',J(who('isMasterAccounts')),J(list('_ACCT_SUPER_USERS')));
    }

    s.section('the upload');
    const r=(await call('t_mustafa',{action:'sign',file:FILE})).body,p=r.fields,str=['allowed_formats','overwrite','public_id','timestamp','type'].map(k=>k+'='+p[k]).join('&');
    s.ok('private, under a name made here, never over another file',/^ma\/[0-9a-f]{64}$/.test(r.publicId)&&p.public_id===r.publicId&&p.type==='authenticated'&&p.overwrite===0&&p.allowed_formats==='jpg,png,webp,heic,heif,pdf');
    s.eq('signed over exactly those fields',p.signature,crypto.createHash('sha1').update(str+'not-real').digest('hex'));
    s.ok('the secret stays here',!J(r).includes('not-real'));
    for(const [n,x,want] of [['10 MB',{size:10485760},'200 ok'],['more than 10 MB',{size:10485761},'413 size'],['a Word file',{name:'a.docx',type:'application/msword'},'415 type'],['an empty one',{size:0},'400 size']])s.eq(n,await code('t_mustafa',{action:'sign',file:Object.assign({},FILE,x)}),want);

    s.section('opening one');
    s.ok('a link that dies in 5 minutes',(await call('t_mustafa',{action:'url',payment:P,file:f('d')})).body.expiresAt===NOW+300000);
    s.eq('the one before it, from the history',await code('t_mustafa',{action:'url',payment:P,file:f('c')}),'200 ok');
    for(const [n,b] of [['a file on no payment, also for an owner',{payment:P,file:f('e')}],['on a payment without proof',{payment:'VP-261230-111111',file:f('d')}],['a payment that is not there',{payment:'VP-261230-ZZZZZZ',file:f('d')}],['not a payment',{payment:'VP-261230-222222',file:f('d')}]])s.eq('refused: '+n,await code('t_afnan',Object.assign({action:'url'},b)),'403 forbidden');
    for(const [n,b] of [['a path as payment',{payment:'../ma_journal/JV-1',file:f('d')}],['no file',{payment:P}],['an address',{payment:P,file:{publicId:'https://x.test/a',format:'jpg',type:'authenticated'}}]])s.eq('refused: '+n,await code('t_afnan',Object.assign({action:'url'},b)),'400 file');
    const fab={action:'url',book:'fabric_book',payment:'VP-261230-FFFFFF',file:f('b')};
    for(const [t,want] of [['t_afnan','200 ok'],['t_ammar','200 ok'],['t_mustafa','403 forbidden'],['t_raees','403 forbidden']])s.eq('a payment to a fabric supplier: '+t,await code(t,fab),want);
    s.eq('Mustafa cannot reach it as a vendor payment',await code('t_mustafa',Object.assign({},fab,{book:undefined})),'403 forbidden');
    s.eq('another collection is never opened',await code('t_afnan',Object.assign({},fab,{book:'ma_journal'})),'400 book');
    s.eq('an unknown action',await code('t_afnan',{action:'delete'}),'400 action');
  });
  await withEnv(Object.assign({},ENV,{CLOUDINARY_API_KEY:undefined}),async()=>{
    s.section('no storage keys');
    const r=await call('t_mustafa',{action:'sign',file:FILE});
    s.eq('refused, never a public file',[r.status,r.body.code,/CLOUDINARY|MA_ALLOW/.test(r.raw)].join(),'503,not_configured,false');
  });
  return s;
};
