/* HRM sidebar group must not clip its last item (17 Dec 2026).
   PR #108 added Leave and Exits, making 8 owner items; the open max-height was items*40+8 (328px, rows are ~42px)
   and toggleHRMNav opened to a fixed 300px, so "Policy Engine" was cut off. */
'use strict';
const harness=require('./harness');
const {suite}=harness;
const LS={getItem:()=>null,setItem(){},removeItem(){}};
const FILES=['js/shared.js','js/auth.js','js/embellishments.js','js/hrm.js','js/hrm-leave.js','js/hrm-exit.js','js/store.js','js/store-accounts.js','js/purchases-core.js','js/purchases.js','js/warehouse-returns.js'];
const ROW=42;

function boot(page){
  const b=harness.loadApp({files:FILES,globals:{localStorage:LS}});
  b.run('currentPage='+JSON.stringify(page));
  b.run('session={uid:"u-afnan",u:"afnan",name:"Afnan",role:"owner",title:"Co-Founder"}');
  b.run('buildNav()');
  return b;
}
const maxH=html=>{const m=/id="hrm-subnav"[^>]*max-height:([^"';]+)/.exec(html||'');return m?m[1]:null;};

module.exports=async function(){
  const s=suite('hrm-subnav-height');
  s.section('initial render, HRM page open');
  const b=boot('hrm-employees');
  const html=b.el('sidebar').innerHTML||'';
  const n=(html.match(/id="nav-(attendance|hrm-employees|hrm-payroll|hrm-leave|hrm-exits|hrm-advances|hrm-loans|hrm-policy)"/g)||[]).length;
  s.eq('owner sees 8 HRM items',n,8);
  const px=parseInt(maxH(html),10);
  s.ok('open max-height ('+maxH(html)+') >= 8 rows of '+ROW+'px',px>=8*ROW);

  s.section('toggle open');
  const c=boot('dashboard');
  s.eq('closed initially','0',maxH(c.el('sidebar').innerHTML));
  const sub=c.el('hrm-subnav');
  sub.style.maxHeight='0';
  sub.scrollHeight=8*ROW+8;
  c.run('window.toggleHRMNav()');
  s.ok('opens to the content height, not 300px',sub.style.maxHeight!=='300px'&&parseInt(sub.style.maxHeight,10)>=8*ROW);
  c.run('window.toggleHRMNav()');
  s.eq('closes to 0',sub.style.maxHeight,'0');
  sub.scrollHeight=0;
  c.run('window.toggleHRMNav()');
  s.ok('no measurable height falls back to a generous value',parseInt(sub.style.maxHeight,10)>=8*ROW);
  return s.done?s.done():s;
};
