// expand every sp('a,b') back to ['a','b'] and drop the sp helper (round trip for the checker)
const fs=require('fs');let s=fs.readFileSync(process.argv[2],'utf8').replace(/^function sp\(s\) \{ return s\.split\(','\); \}\n/m,'');
s=s.replace(/\bsp\('([^'\n]*)'\)/g,(m,b)=>'['+b.split(',').map(x=>"'"+x+"'").join(', ')+']');fs.writeFileSync(process.argv[3],s);
