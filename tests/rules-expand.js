'use strict';
/* firestore.rules uses short helper calls (rqd(), rsd(), rtk(), rqg/rsg, kOnly/kAll, dk, strB, nearMs) to stay under the
   compiled-size cap. Tests that assert on the literal expressions read the rules through this expander, which turns every
   helper call back into the long form it stands for, so those assertions are unchanged. */
module.exports=function expandRules(src){
  const X='([A-Za-z_]\\w*(?:\\(\\))?(?:\\.[A-Za-z_]\\w*)*|(?:[A-Za-z_]\\w*\\.get|rqg|rsg)\\(\'\\w+\', (?:\'\'|null|0)\\))';
  return src
    .replace(new RegExp('strB\\('+X+', (\\d+), (\\d+)\\)','g'),(m,x,a,b)=>x+' is string'+(a==='0'?'':' && '+x+'.size() >= '+a)+' && '+x+'.size() <= '+b)
    .replace(new RegExp('nearMs\\('+X+', (\\d+)\\)','g'),(m,x,n)=>'math.abs('+x+' - request.time.toMillis()) <= '+n)
    .replace(new RegExp('kOnly\\('+X+', ','g'),(m,x)=>x+'.keys().hasOnly(')
    .replace(new RegExp('kAll\\('+X+', ','g'),(m,x)=>x+'.keys().hasAll(')
    .replace(new RegExp('dk\\('+X+', '+X+'\\)','g'),(m,a,b)=>a+'.diff('+b+').affectedKeys()')
    .replace(/\brqg\(/g,'rqd().get(').replace(/\brsg\(/g,'rsd().get(')
    .replace(/\brqd\(\)/g,'request.resource.data').replace(/\brsd\(\)/g,'resource.data').replace(/\brtk\(\)/g,'request.auth.token');
};
