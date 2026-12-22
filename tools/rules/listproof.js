// 1) every conversion: items === joined.split(',') (JS) ; 2) round trip: expand every sp('..') in A back to a list literal, compare with live after whitespace-normalising list literals
const fs=require('fs');const conv=JSON.parse(fs.readFileSync(process.argv[2]));let bad=0;
for(const c of conv){const j=c.items.join(',');const back=j.split(',');if(JSON.stringify(back)!==JSON.stringify(c.items)||c.items.some(x=>x===''||x.includes(','))||c.items.length<2){bad++;console.log('BAD',c.orig.slice(0,80));}
 const origItems=[...c.orig.matchAll(/'([^'\n]*)'/g)].map(x=>x[1]);if(JSON.stringify(origItems)!==JSON.stringify(c.items)){bad++;console.log('BAD2');}}
const norm=t=>t.replace(/\[\s*('[^'\n]*'(?:\s*,\s*'[^'\n]*')*)\s*,?\s*\]/g,(m,b)=>'['+[...b.matchAll(/'([^'\n]*)'/g)].map(x=>"'"+x[1]+"'").join(',')+']');
const live=norm(fs.readFileSync(process.argv[3],'utf8'));
let A=fs.readFileSync(process.argv[4],'utf8').replace(/^function sp\(s\) \{ return s\.split\(','\); \}\n/m,'');
let n=0;A=A.replace(/\bsp\('([^'\n]*)'\)/g,(m,b)=>{n++;return '['+b.split(',').map(x=>"'"+x+"'").join(',')+']';});
console.log('conversions',conv.length,'bad',bad,'expanded',n,'roundtrip==live(list-normalised):',norm(A)===live);
process.exit(bad||norm(A)!==live?1:0);
