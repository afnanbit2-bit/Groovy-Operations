const fs=require('fs');const conv=JSON.parse(fs.readFileSync(process.argv[2]));const mut=process.argv[4]==='mutate';const CH=12;
const head="rules_version = '2';\nservice cloud.firestore {\nmatch /databases/{database}/documents {\nfunction sp(s) { return s.split(','); }\n";const q=a=>a.map(x=>"'"+x+"'").join(',');
let r=head,nb=0,fi=0;const files=[];const expect={};
function blk(name,cond){r+="match /"+name+"/{d} { allow read: if "+cond+"; }\n";nb++;if(nb%CH===0)flush();}
function flush(){if(nb%CH===0||true){r+="}\n}\n";fs.writeFileSync(process.argv[3]+'.'+fi+'.rules',r);files.push(fi);fi++;r=head;}}
conv.forEach((c,i)=>{const L='['+q(c.items)+']';const S="sp('"+c.items.join(',')+"')";
 const lhs=(mut&&i===5)?"sp('"+c.items.slice().reverse().join(',')+"')":S;
 blk('t'+i+'_a',lhs+" == "+L);
 blk('t'+i+'_b',S+".size() == "+c.items.length+" && "+S+".toSet() == "+L+".toSet() && "+S+".hasOnly("+L+") && "+S+".hasAll("+L+")");
 blk('t'+i+'_c',S+".concat(['zz']) == "+L+".concat(['zz']) && !('"+c.items.join(',')+"' in "+S+")");
 for(let k=0;k<c.items.length;k+=6){const sl=c.items.map((x,kk)=>[x,kk]).slice(k,k+6);blk('t'+i+'_e'+k,sl.map(([x,kk])=>"('"+x+"' in "+S+") && "+S+"["+kk+"] == '"+x+"'").join(' && '));}
});
if(nb%CH!==0){r+="}\n}\n";fs.writeFileSync(process.argv[3]+'.'+fi+'.rules',r);}
console.log('probe blocks',nb);
