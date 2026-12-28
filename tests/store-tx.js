/* Test helper (not a suite): a transaction over the lists a Store page holds, for suites that look at one page alone.
   It reads the page's own lists and records every write as a full record, the way js/store.js used to PATCH it.
   Two people at once: tests/store-stock.test.js, on tests/gp-fs.js. */
'use strict';
const LISTS={store_items:'allItems',po_issue_requests:'allPoIssueRequests',po_edit_requests:'allPoEditRequests',pos:'allActivePOs'};
module.exports=function(ctx,record){
  const find=r=>LISTS[r.n]&&ctx()[LISTS[r.n]].find(x=>x._id===r.id||x.code===r.id||x.id===r.id);
  return async(d,fn)=>{
    const w=[];
    await fn({get:async r=>{const x=find(r);return{exists:()=>!!x,data:()=>JSON.parse(JSON.stringify(x))};},set:(r,v)=>w.push([r,v]),update:(r,v)=>w.push([r,Object.assign({},find(r),v)]),delete(){}});
    w.forEach(([r,v])=>record(r,v));
  };
};
