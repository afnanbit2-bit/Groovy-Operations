/* ------------------------------------------------------------------
   Netlify functions smoke test (written for the Node 18 -> 20 move, kept as a regression net).
   For every file in netlify/functions and netlify/lib:
     N1  node --check parses it with the Node running this suite
     N2  it LOADS (require, nothing invoked) — needs firebase-admin; CI installs nothing, so files that need it are
         skipped there (said out loud), and run wherever `npm ci` was done
     N3  it bundles with esbuild, target node20, the way netlify.toml's node_bundler does — only if esbuild resolves
   The Node version is whatever runs this: `npx -y -p node@20 node tests/run.js netlify-node20`.
   It does NOT deploy anything: a real deploy preview is the only proof of the Netlify runtime itself.
   ------------------------------------------------------------------ */
'use strict';
const fs=require('fs');
const path=require('path');
const cp=require('child_process');
const {suite,ROOT}=require('./harness');

function have(m){try{require.resolve(m,{paths:[ROOT]});return true;}catch(e){return false;}}

module.exports=async function(){
  const s=suite('netlify-node20');
  const files=[];
  for(const d of ['netlify/functions','netlify/lib','netlify/edge-functions'])
    for(const f of fs.readdirSync(path.join(ROOT,d)).sort())if(/\.m?js$/.test(f))files.push(d+'/'+f);
  const admin=have('firebase-admin'),esb=have('esbuild');
  s.section('N1 every file parses on Node '+process.version);
  for(const f of files){
    let file=path.join(ROOT,f);
    // The edge function is an ES module in a .js file (Deno reads it that way); Node only checks it as .mjs.
    if(f.includes('edge-functions')){file=path.join(require('os').tmpdir(),'edge-check-'+process.pid+'.mjs');fs.copyFileSync(path.join(ROOT,f),file);}
    const r=cp.spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
    s.ok(f+' parses',r.status===0,r.status===0?undefined:r.stderr.split('\n')[0]);
  }
  s.section('N2 every CommonJS file loads'+(admin?'':' (firebase-admin is not installed here: files that need it are skipped)'));
  for(const f of files.filter(x=>x.endsWith('.js')&&!x.includes('edge-functions'))){
    try{require(path.join(ROOT,f));s.ok(f+' loads',true);}
    catch(e){
      const m=String(e.message).split('\n')[0];
      if(!admin&&/Cannot find module 'firebase-admin'/.test(m)){console.log('    skip '+f+' (needs firebase-admin)');continue;}
      s.ok(f+' loads',false,m);
    }
  }
  s.section('N3 every function bundles with esbuild (target node20)'+(esb?'':' — esbuild is not installed here, skipped'));
  if(esb){
    const esbuild=require(require.resolve('esbuild',{paths:[ROOT]}));
    for(const f of files.filter(x=>x.endsWith('.js')&&!x.includes('edge-functions'))){
      try{await esbuild.build({entryPoints:[path.join(ROOT,f)],bundle:true,platform:'node',target:'node20',format:'cjs',write:false,logLevel:'silent'});s.ok(f+' bundles',true);}
      catch(e){s.ok(f+' bundles',false,String(e.message).split('\n')[0]);}
    }
  }
  return s;
};
