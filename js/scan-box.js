/* scan-box.js: one text box for a barcode scanner (it types the code like a keyboard, maybe with Enter / Tab / nothing after it) or a hand. Prefix scb.
   Used by the roll box of data entry (js/po-entry.js) and the PO boxes of Cutting (js/ph-mod-cutting.js) and Stitching (js/ph-mod-stitching.js). A later section (QC) makes its own box:
     const box=scbBox({id:'the-input-id',get,set,on,go});   inp.oninput=()=>box.input(inp); inp.onkeydown=ev=>box.key(ev,inp); inp.onblur=()=>box.cancel();
   get/set: where the text is kept. on(): may it act now. go(): take the text and use it (the page clears it). */
const SCB_FAST_MS=40;      // keys closer than this are a scanner, not a hand. Measured on the keys' own time (ev.timeStamp): a busy page handles them late and all at once
const SCB_BURST_MIN=4;     // characters in such a burst before it may go by itself
const SCB_IDLE_MS=150;     // quiet time after a burst before the code is used without a terminator
const SCB_MIN_LEN=3;       // shortest code that goes by itself
/** What a scanner may have wrapped around the code: control characters, zero-width / BOM characters, spaces, a leading AIM identifier like ]C0. */
function scbNormalise(raw){
  return String(raw==null?'':raw).replace(/[\u0000-\u001F\u007F\u200B-\u200D\u2060\uFEFF]/g,'').trim().replace(/^\][A-Za-z][0-9]/,'').trim();
}
function scbBox(o){
  const st={last:0,len:0,burst:0,timer:null,at:0};
  const box={
    cancel(){if(st.timer!==null){clearTimeout(st.timer);st.timer=null;}},
    reset(){box.cancel();st.last=0;st.len=0;st.burst=0;st.at=0;},
    key(ev,inp){
      const k=ev&&ev.key;st.at=ev&&ev.timeStamp||0;if(k!=='Enter'&&k!=='Tab')return;
      o.set(inp.value);
      // an empty box lets Tab move on as usual; with text, Tab is a scanner terminator and must not leave the box
      if(k==='Tab'&&!String(inp.value||'').trim())return;
      if(ev.preventDefault)ev.preventDefault();
      box.reset();o.go();
    },
    input(inp){
      const v=String(inp.value||''),t=st.at||performance.now(),delta=v.length-st.len;st.at=0;o.set(v);
      // a paste-like jump of several characters at once, or keys arriving faster than a hand types, build a burst
      if(delta>0)st.burst=delta>=2||(st.last&&t-st.last<SCB_FAST_MS)?st.burst+delta:1;else st.burst=0;
      st.last=t;st.len=v.length;box.cancel();
      if(v.trim().length>=SCB_MIN_LEN&&st.burst>=SCB_BURST_MIN)st.timer=setTimeout(()=>{
        st.timer=null;const a=document.activeElement;
        if(a&&a!==inp&&a.id!==o.id)return;   // the person moved on to another field: leave it
        if(o.get()!==v||!o.on())return;
        box.reset();o.go();
      },SCB_IDLE_MS);
    }
  };
  return box;
}
/* A scan while another box or a button has the focus. A burst of keys that no hand types is taken back out of that box, the Enter after it presses nothing, and the code goes
   where it belongs. o.takes(code,el): is it ours to handle? o.go(code). */
function scbCatch(o){
  const st={buf:'',last:0,el:null,was:'',timer:null};
  const take=function(ev){
    const code=scbNormalise(st.buf),el=st.el,ok=st.buf.length>=SCB_BURST_MIN&&o.takes(code,el);
    clearTimeout(st.timer);st.buf='';
    if(!ok)return;
    if(ev){ev.preventDefault();ev.stopImmediatePropagation();}
    if('value'in el&&el.value!==st.was){el.value=st.was;const f=el.tagName==='SELECT'?el.onchange:el.oninput;if(f)f();}
    o.go(code);
  };
  document.addEventListener('keydown',function(ev){
    const el=document.activeElement||document.body,k=ev.key||'',t=ev.timeStamp,fast=st.buf!==''&&t-st.last<SCB_FAST_MS&&st.el===el;
    if(/^(phk|poe|phs|trp)-scan$/.test(el.id)||ev.ctrlKey||ev.metaKey||ev.altKey){st.buf='';clearTimeout(st.timer);return;}
    if(k==='Enter'||k==='Tab'){if(fast)take(ev);else st.buf='';return;}
    if(k.length!==1)return;
    clearTimeout(st.timer);
    if(!fast){st.buf='';st.el=el;st.was='value'in el?el.value:'';}
    else if(k===' '&&el.tagName==='BUTTON')ev.preventDefault();   // the space of a code would press it
    st.buf+=k;st.last=t;
    if(st.buf.length>=SCB_BURST_MIN)st.timer=setTimeout(take,SCB_IDLE_MS);
  },true);
}
if(typeof module!=='undefined'&&module.exports)module.exports={scbNormalise,scbBox};
