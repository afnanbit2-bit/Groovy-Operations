// @ts-nocheck
/* Port of the pure parts of js/piece-rates.js (the rate card: parse, clean, duplicate check, view model; the cutting master name) and the rate lookup of js/piece-core.js (ppieceRateFor).
   Extracted from the originals verbatim so they can be diffed; tests/pieceRates.parity.test.ts compares both. The earning maths and the weekly counting (payroll) are Phase 7. */
function _ppieceWhole(n){return typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;}
export const PPIECE_UNITS=Object.freeze(['piece','dozen']);
export const PPIECE_KEY_MAX=40;               // a master name / alias is cut to 40 characters (ph-core PH_MASTER_NAME_MAX)
export const PPIECE_RATE_MAX_PAISA=10000000;  // the rules' ceiling on ratePaisa
export const PPIECE_REF_MAX_WEEKS=8,PPIECE_REF_MIN_WEEKS=4;
function _ppieceStr(x){return x==null?'':(typeof x==='symbol'?'':String(x));}
function _ppieceNorm(s){return _ppieceStr(s).replace(/\s+/g,' ').trim().slice(0,PPIECE_KEY_MAX).trim();}
export function ppieceKey(name){return _ppieceNorm(name).toLowerCase();}
export function ppieceArticleKey(x){return _ppieceStr(x).trim().toUpperCase();}
function _ppieceIsDay(s){
  if(typeof s!=='string')return false;
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s);if(!m)return false;
  const y=+m[1],mo=+m[2],d=+m[3];
  if(y<1900||y>9999||mo<1||mo>12||d<1)return false;
  const t=new Date(Date.UTC(y,mo-1,d));
  return t.getUTCFullYear()===y&&t.getUTCMonth()===mo-1&&t.getUTCDate()===d;
}
function _ppieceRateId(r){const v=r&&(r.id||r._id);return typeof v==='string'||typeof v==='number'?String(v):'';}
function _ppieceRateUsable(r){
  return !!r&&typeof r==='object'&&_ppieceIsDay(r.effectiveFrom)&&PPIECE_UNITS.indexOf(r.unit)!==-1
    &&Number.isSafeInteger(r.ratePaisa)&&r.ratePaisa>=1&&r.ratePaisa<=PPIECE_RATE_MAX_PAISA;
}
function _ppieceCmp(a,b){return a<b?-1:a>b?1:0;}
function _ppieceCreated(r){return typeof r.createdAt==='number'&&isFinite(r.createdAt)?r.createdAt:0;}
function _ppieceRateOrder(a,b){
  return _ppieceCmp(b.effectiveFrom,a.effectiveFrom)||_ppieceCmp(_ppieceCreated(b),_ppieceCreated(a))||_ppieceCmp(_ppieceRateId(b),_ppieceRateId(a));
}
export function ppieceRateFor(rates,op,articleCode,day){
  const none={rate:null,scope:null,conflict:false,skipped:[]};
  if(!Array.isArray(rates))return none;
  const art=ppieceArticleKey(articleCode);
  const mine=[],skipped=[];
  rates.forEach(r=>{
    if(!r||typeof r!=='object'||r.status!=='active'||r.operation!==op)return;
    if(!_ppieceRateUsable(r)){skipped.push(_ppieceRateId(r));return;}
    mine.push(r);
  });
  skipped.sort();
  none.skipped=skipped;
  if(!_ppieceIsDay(day))return none;
  const inForce=mine.filter(r=>r.effectiveFrom<=day);
  const pick=(list,scope)=>{
    if(!list.length)return null;
    const sorted=list.slice().sort(_ppieceRateOrder),w=sorted[0];
    const ties=sorted.filter(r=>r.effectiveFrom===w.effectiveFrom).length;
    return{rate:w,scope:scope,conflict:ties>1,skipped:skipped};
  };
  const article=art?inForce.filter(r=>ppieceArticleKey(r.articleCode)===art):[];
  const generic=inForce.filter(r=>ppieceArticleKey(r.articleCode)==='');
  return pick(article,'article')||pick(generic,'generic')||none;
}
export const PRATE_OPERATION='cutting';
export const PRATE_UNITS=['piece','dozen'];
export const PRATE_MIN_PAISA=1;
export const PRATE_MAX_PAISA=10000000;
export const PRATE_NOTE_MAX=200;
export const PRATE_REASON_MAX=300;
export const PRATE_ALIAS_MAX=40;
export const PRATE_NAME_MAX=60;
function _prateClean(s){return String(s==null?'':s).replace(/\s+/g,' ').trim();}
function _prateRealDay(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const y=+s.slice(0,4),m=+s.slice(5,7),d=+s.slice(8,10),t=new Date(Date.UTC(y,m-1,d));
  return t.getUTCFullYear()===y&&t.getUTCMonth()===m-1&&t.getUTCDate()===d;
}
function _prateInt(n){return typeof n==='number'&&isFinite(n)&&Math.floor(n)===n;}
function _prateGroup(n){return String(n).replace(/\B(?=(\d{3})+(?!\d))/g,',');}
function _prateKey(s){return ppieceKey(s);}
export function ppieceRateParseRupees(text){
  const bad=m=>({ok:false,code:'bad-rate',error:m});
  if(typeof text==='number'){if(!isFinite(text))return bad('Type the rate in rupees, for example 2.50.');text=String(text);}
  if(typeof text!=='string')return bad('Type the rate in rupees, for example 2.50.');
  const t=text.trim();
  if(!t)return bad('Type the rate in rupees, for example 2.50.');
  const m=/^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(t);
  if(!m){
    if(/^\d+\.\d{3,}$/.test(t))return bad('A rate has at most 2 decimals (paisa), for example 2.50.');
    return bad('The rate must be a plain number of rupees, for example 2.50 (no sign, comma or text).');
  }
  const paisa=parseInt(m[1],10)*100+(m[2]?parseInt((m[2]+'0').slice(0,2),10):0);
  if(paisa<PRATE_MIN_PAISA)return bad('The rate must be at least Rs 0.01.');
  if(paisa>PRATE_MAX_PAISA)return bad('The rate cannot be more than Rs '+_prateGroup(PRATE_MAX_PAISA/100)+'.');
  return{ok:true,paisa};
}
export function ppieceRatePaisaText(paisa,unit){
  if(!_prateInt(paisa)||paisa<0)return'—';
  const r=Math.floor(paisa/100),p=paisa%100;
  return'Rs '+_prateGroup(r)+'.'+(p<10?'0':'')+p+(unit==='dozen'?' per dozen':unit==='piece'?' per piece':'');
}
export function ppieceRateClean(input,ctx){
  const i=(input&&typeof input==='object')?input:{},c=(ctx&&typeof ctx==='object')?ctx:{};
  const article=String(i.articleCode==null?'':i.articleCode).trim().toUpperCase();
  if(article!==''&&!/^[A-Z0-9-]{2,20}$/.test(article))return{ok:false,code:'bad-article',error:'The article code must be 2-20 letters, digits or dashes (or blank for all articles).'};
  const unit=i.unit;
  if(PRATE_UNITS.indexOf(unit)<0)return{ok:false,code:'bad-unit',error:'Choose per piece or per dozen.'};
  let paisa;
  if(i.ratePaisa!==undefined&&i.ratePaisa!==null&&i.rate===undefined){
    if(!_prateInt(i.ratePaisa)||i.ratePaisa<PRATE_MIN_PAISA||i.ratePaisa>PRATE_MAX_PAISA)return{ok:false,code:'bad-rate',error:'The rate must be a whole number of paisa from 1 to '+_prateGroup(PRATE_MAX_PAISA)+'.'};
    paisa=i.ratePaisa;
  }else{
    const r=ppieceRateParseRupees(i.rate);
    if(!r.ok)return r;
    paisa=r.paisa;
  }
  if(!_prateRealDay(i.effectiveFrom))return{ok:false,code:'bad-day',error:'Choose a real day for "effective from".'};
  const note=_prateClean(i.note);
  if(note.length>PRATE_NOTE_MAX)return{ok:false,code:'bad-note',error:'The note must be '+PRATE_NOTE_MAX+' characters or fewer.'};
  const now=typeof c.now==='number'?c.now:Date.now();
  return{ok:true,data:{operation:PRATE_OPERATION,articleCode:article,unit,ratePaisa:paisa,effectiveFrom:i.effectiveFrom,createdAt:now,
    createdBy:typeof c.by==='string'?c.by:'',createdByName:(typeof c.byName==='string'?c.byName:'').slice(0,PRATE_NAME_MAX),note,status:'active'}};
}
export function ppieceRatesDuplicate(rates,data){
  const rows=Array.isArray(rates)?rates:[];
  for(let k=0;k<rows.length;k++){
    const r=rows[k];
    if(r&&typeof r==='object'&&r.status==='active'&&r.operation===data.operation&&String(r.articleCode||'')===data.articleCode&&r.effectiveFrom===data.effectiveFrom)return r;
  }
  return null;
}
export function ppieceRatesView(rates,today){
  const rows=(Array.isArray(rates)?rates:[]).filter(r=>r&&typeof r==='object'&&r.operation===PRATE_OPERATION);
  const have=true;
  const byArt={};
  rows.forEach(r=>{const a=typeof r.articleCode==='string'?r.articleCode:'';(byArt[a]=byArt[a]||[]).push(r);});
  const arts=Object.keys(byArt).sort((a,b)=>a===''?-1:b===''?1:a<b?-1:a>b?1:0);
  const groups=arts.map(a=>{
    const docs=byArt[a].slice().sort((x,y)=>{
      const e=String(y.effectiveFrom||'').localeCompare(String(x.effectiveFrom||''));if(e)return e;
      const c=(Number(y.createdAt)||0)-(Number(x.createdAt)||0);if(c)return c;
      return String(y.id||y._id||'')<String(x.id||x._id||'')?-1:1;
    });
    let inForceId=null;
    if(have){
      let r=null;
      try{r=ppieceRateFor(rows,PRATE_OPERATION,a,today);}catch(_e){r=null;}
      if(r&&r.rate&&r.scope===(a===''?'generic':'article'))inForceId=r.rate.id||r.rate._id||null;
    }
    const seen={};
    docs.forEach(d=>{if(d.status==='active')seen[d.effectiveFrom]=(seen[d.effectiveFrom]||0)+1;});
    const items=docs.map(d=>{
      const id=d.id||d._id||'';
      let state='earlier';
      if(d.status==='void')state='void';
      else if(inForceId&&id===inForceId)state='inforce';
      else if(typeof d.effectiveFrom==='string'&&d.effectiveFrom>today)state='scheduled';
      return{id,articleCode:a,unit:d.unit,ratePaisa:d.ratePaisa,effectiveFrom:d.effectiveFrom,createdAt:d.createdAt,createdByName:d.createdByName||d.createdBy||'',
        note:typeof d.note==='string'?d.note:'',status:d.status,voidReason:typeof d.voidReason==='string'?d.voidReason:'',voidedBy:d.voidedBy||'',
        state,tie:d.status==='active'&&seen[d.effectiveFrom]>1,bad:!_prateInt(d.ratePaisa)};
    });
    return{articleCode:a,label:a===''?'All articles':a,items};
  });
  return{groups,lookup:have,total:rows.length};
}
export function ppieceAliasClean(text){
  const a=_prateClean(text);
  if(a.length>PRATE_ALIAS_MAX)return{ok:false,code:'bad-alias',error:'The cutting master name must be '+PRATE_ALIAS_MAX+' characters or fewer.'};
  return{ok:true,alias:a,key:a?_prateKey(a):''};
}
