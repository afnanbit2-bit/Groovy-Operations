/* QC flow v1: the TALLY PAD (Jan 2027). Names qcvt / _qcvt, CSS .qcs-vt- (css/qc-v1.css, under the .qcs root). Classic script, loaded after js/qc-v1-ui.js.
   What it is: big +1 and -1 for each size, so a checker who counts on paper first, or with a thumb, can tap as the pieces go by. It ONLY fills the count boxes
   of the screen it sits on: it saves nothing, writes nothing, and has no rule and no collection. Saving stays with the screen's own button and its writer.
   Where it sits: "Bundles in: receive and count", the card "Lot typed by size" (js/qc-v1-checker.js _qcsckBySize). "Count a bundle" already has a -1 / +1 box
   (qcsStepper in js/qc-v1-ui.js), so it gets no second pad.
   The running count of every size lives in the screen's draft (D.tally), so it survives a redraw and is cleared by the screen's own qcsDraftClear after a save.
   It is NOT kept on disk: a closed tab loses it, like every other draft of these screens (the approved mock also says "saved on this PC"; that part is not built).
   Pure helpers (qcvtClamp, qcvtTap, qcvtTotal, qcvtLine, qcvtSwitch) are held by tests/qc-v1-tally.test.js. Dead while the QC switch is off: the screens that
   call qcvtPad only exist with the switch on. */
'use strict';
const QCVT_MAX=99999;   // the count box takes five digits (qcsInput max:5)

// a whole number from 0 up; anything else is 0
function qcvtClamp(v){
  const n=typeof v==='number'?v:Number(String(v===undefined||v===null?'':v).trim());
  if(!isFinite(n))return 0;
  return Math.max(0,Math.min(QCVT_MAX,Math.floor(n)));
}
// a count box's text as a whole number, or null when it is empty or not one
function qcvtWhole(s){const t=String(s===undefined||s===null?'':s).trim();return/^\d{1,5}$/.test(t)?Number(t):null;}
// the count after one tap (+1 or -1); never below 0
function qcvtTap(count,d){return qcvtClamp(qcvtClamp(count)+(d<0?-1:1));}
function qcvtTotal(store){return Object.keys(store||{}).reduce(function(a,k){return a+qcvtClamp(store[k]);},0);}
// "Running count 12 (S 5, M 7)", in the order of the sizes given; "Nothing tallied yet." when all are 0
function qcvtLine(store,sizes){
  const t=qcvtTotal(store);
  if(!t)return'Nothing tallied yet.';
  const parts=(sizes||[]).filter(function(z){return qcvtClamp((store||{})[z])>0;}).map(function(z){return z+' '+qcvtClamp(store[z]);});
  return'Running count '+t+' ('+parts.join(', ')+').';
}
/* The person chose another size in the list. prev = the size chosen before ('' = none), cur = the new one, typed = the count box's text.
   Says what the count box shows now and what is kept for each size. The typed number of a size with nothing chosen yet moves to the size that is chosen. */
function qcvtSwitch(store,prev,cur,typed){
  const s=Object.assign({},store);
  if(!cur)return{store:s,text:String(typed===undefined||typed===null?'':typed)};
  if(prev){const n=qcvtWhole(typed);if(n!==null)s[prev]=n;return{store:s,text:s[cur]>0?String(s[cur]):''};}
  const n=qcvtWhole(typed);
  if(n!==null)s[cur]=n;
  return{store:s,text:n!==null?String(n):String(typed===undefined||typed===null?'':typed)};
}
function _qcvtFire(n,type){
  let e;
  try{e=new Event(type,{bubbles:true});}catch(x){e=document.createEvent('Event');e.initEvent(type,true,true);}
  n.dispatchEvent(e);
}
/* The pad for one screen. o = {sizes:[..], store:{} (the screen's draft, filled in here), select:<size list>, input:<count box>}.
   Gives a card, or null when the parts it needs are not there. A tap sets the size list and the count box and lets the screen hear an 'input' event,
   so the screen's own handlers see the number exactly as if it had been typed. */
function qcvtPad(o){
  if(typeof qcsEl!=='function'||typeof qcsBtn!=='function'||typeof qcsCard!=='function'||!o||!o.select||!o.input||!Array.isArray(o.sizes)||!o.sizes.length)return null;
  const store=o.store||{},sizes=o.sizes.slice();let cur=o.select.value||'';
  const say=qcsEl('p','qcs-ro qcs-vt-say',qcvtLine(store,sizes)),cells={};
  const paint=function(){sizes.forEach(function(z){cells[z].textContent=String(qcvtClamp(store[z]));cells[z].parentNode.className='qcs-vt-row'+(z===cur?' qcs-vt-cur':'');});say.textContent=qcvtLine(store,sizes);};
  const put=function(text){o.input.value=text;_qcvtFire(o.input,'input');};
  let busy=false;   // our own events are not the person's typing
  const tap=function(z,d){
    busy=true;
    try{
      store[z]=qcvtTap(store[z],d);cur=z;
      if(o.select.value!==z){o.select.value=z;_qcvtFire(o.select,'change');}
      put(store[z]>0?String(store[z]):'');
    }finally{busy=false;}
    paint();
  };
  const rows=sizes.map(function(z){
    const c=qcsEl('b','qcs-vt-n',String(qcvtClamp(store[z])));cells[z]=c;c.setAttribute('aria-live','polite');
    const minus=qcsBtn('-1',{kind:'outline',label:'minus one size '+z,on:function(){tap(z,-1);}}),plus=qcsBtn('+1',{label:'plus one size '+z,on:function(){tap(z,1);}});
    minus.className+=' qcs-vt-b';plus.className+=' qcs-vt-b';
    return qcsEl('div','qcs-vt-row',[qcsEl('b','qcs-vt-z','Size '+z),minus,c,plus]);
  });
  // what is typed in the count box belongs to the size chosen
  o.input.addEventListener('input',function(){
    const z=o.select.value;
    if(busy||!z||sizes.indexOf(z)<0)return;
    const n=qcvtWhole(o.input.value);store[z]=n===null?0:n;cur=z;paint();
  });
  o.select.addEventListener('change',function(){
    if(busy)return;
    const z=o.select.value,r=qcvtSwitch(store,cur,z,o.input.value);
    Object.keys(r.store).forEach(function(k){store[k]=r.store[k];});
    cur=z;
    if(z&&sizes.indexOf(z)>-1&&o.input.value!==r.text){busy=true;try{put(r.text);}finally{busy=false;}}
    paint();
  });
  paint();
  return qcsCard({title:'Tally pad: running count by size',desc:'Tap as you count. A typed total works without the pad. The number goes into "Pieces" below, for the size you tap. Nothing is saved until you press save.',
    body:[qcsEl('div','qcs-vt-rows',rows),say]});
}
