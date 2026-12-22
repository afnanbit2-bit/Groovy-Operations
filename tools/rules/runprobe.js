const path=process.env.EMU_DEPS;const {initializeTestEnvironment,assertSucceeds,assertFails}=require(path+'/@firebase/rules-unit-testing');const fs=require('fs');
const prefix=process.argv[2];const CH=30;const expectFailIdx=process.argv[3]?+process.argv[3]:-1;
(async()=>{let pass=0,fail=0;const files=fs.readdirSync(require('path').dirname(prefix)).filter(f=>f.startsWith(require('path').basename(prefix)+'.')&&f.endsWith('.rules')).sort((a,b)=>parseInt(a.split('.').slice(-2)[0])-parseInt(b.split('.').slice(-2)[0]));
for(const f of files){const ci=+f.split('.').slice(-2)[0];const env=await initializeTestEnvironment({projectId:'demo-lp'+ci,firestore:{rules:fs.readFileSync(require('path').dirname(prefix)+'/'+f,'utf8'),host:'127.0.0.1',port:+process.env.PORT}});
 const db=env.authenticatedContext('u1').firestore();const n=fs.readFileSync(require('path').dirname(prefix)+'/'+f,'utf8').split('\n').filter(l=>l.startsWith('match /t')).map(l=>l.match(/^match \/(t\d+_\w+)\//)[1]);
 for(const i of n){const want=(i!=='t'+expectFailIdx+'_a');try{await (want?assertSucceeds(db.doc(i+'/x').get()):assertFails(db.doc(i+'/x').get()));pass++;}catch(e){fail++;console.log('FAIL block '+i,String(e.message).slice(0,100));}}
 await env.cleanup();}
console.log('list identity probe: '+pass+' as-expected, '+fail+' unexpected');process.exit(fail?1:0);})();
