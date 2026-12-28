/* tests/po-entry-scan.test.js — the roll scan box of js/po-entry.js (Kashif's data-entry screen): scanner terminators (Enter, Tab,
   none), normalisation, loose matching, focus, and the "plain typing never auto-adds" rule. Real handlers, fake timers and clock. */
'use strict';
const {suite}=require('./harness');
const K=require('./po-entry-ui-kit');

module.exports=async function(){
  const s=suite('po-entry-scan');
  // a fresh screen with a fake clock + fake timers, and a few extra rolls to test loose matching
  async function screen(o){
    const d=await K.boot(o||{});
    const T={now:1000,timers:[],id:0};
    d.T=T;
    d.a.ctx.setTimeout=function(fn,ms){const id=++T.id;T.timers.push({id,fn,at:T.now+ms});return id;};
    d.a.ctx.clearTimeout=function(id){T.timers=T.timers.filter(t=>t.id!==id);};
    d.a.ctx.performance={now:()=>T.now};
    d.advance=function(ms){T.now+=ms;const due=T.timers.filter(t=>t.at<=T.now).sort((x,y)=>x.at-y.at);T.timers=T.timers.filter(t=>t.at>T.now);due.forEach(t=>t.fn());};
    d.box=()=>d.dom.find('poe-scan');
    d.rolls=()=>d.dom.all(d.host(),n=>n.tagName==='TR').filter(n=>/Held when saved/.test(n.textContent)).length;
    d.msg=()=>d.dom.find('poe-rail').textContent;
    // type char by char at a given gap; the box is re-found each time (a render replaces it)
    d.keys=function(str,gap){for(const ch of str){d.advance(gap);const b=d.box();b.onkeydown({key:ch,timeStamp:T.now});b.value=(b.value||'')+ch;b.oninput();}};
    // the page was busy: the keys were pressed `gap` apart, but are handled `late` apart
    d.queued=function(str,gap,late){let at=T.now+=1000;for(const ch of str){at+=gap;T.now+=late;const b=d.box();b.onkeydown({key:ch,timeStamp:at});b.value=(b.value||'')+ch;b.oninput();}};
    d.press=function(key){const b=d.box();let prevented=false;b.onkeydown({key:key,preventDefault(){prevented=true;}});return prevented;};
    d.setAll=function(v){d.advance(500);const b=d.box();b.value=v;b.oninput();};
    d.a.ctx.allFabricInventory.find(b=>b._id===K.K2).rolls.push({rollCode:'R2001',weight:9,unit:'kg',status:'in_stock'},{rollCode:'R2002',weight:9,unit:'kg',status:'in_stock'});
    d.open();
    return d;
  }
  const nameOf=d=>d.dom.all(d.host(),n=>n.tagName==='TR').map(n=>n.textContent).join('|');

  s.section('terminators: Enter, Tab, none');
  {
    const d=await screen();
    d.keys('A1',5);const pe=d.press('Enter');
    s.ok('Enter adds the roll and prevents the default',d.rolls()===1&&pe===true);
    d.keys('A2',5);const pt=d.press('Tab');
    s.ok('Tab adds the roll and is prevented so focus does not leave the box',d.rolls()===2&&pt===true);
    const pt2=d.press('Tab');
    s.ok('Tab on an EMPTY box is left alone (normal keyboard navigation)',pt2===false&&d.rolls()===2);
    // no terminator, fast burst
    d.keys('R20',10);
    s.ok('3 chars so far (below the 4-char burst): nothing yet',d.rolls()===2);
    d.keys('01',10);d.advance(149);s.ok('not before 150 ms of quiet',d.rolls()===2);
    d.advance(2);
    s.ok('a scanner with no terminator: the fast burst auto-adds after 150 ms of quiet',d.rolls()===3);
  }

  s.section('slow typing never auto-adds');
  {
    const d=await screen();
    d.keys('A1',200);d.advance(5000);
    s.ok('a slow typist who pauses keeps the text, nothing added',d.rolls()===0&&d.box().value==='A1');
    d.keys('x',120);d.advance(5000);
    s.ok('still nothing after more slow keys and a long pause',d.rolls()===0);
    d.press('Enter');
    s.ok('Enter then finishes it (not found: A1x)',d.rolls()===0&&/No roll A1x in stock/.test(d.msg()));
    const d3=await screen();
    d3.keys('R2001',200);d3.advance(5000);
    s.ok('a slow typist typing a REAL roll code and pausing: kept, not auto-added',d3.rolls()===0&&d3.box().value==='R2001');
    d3.press('Enter');
    s.ok('Enter then adds it',d3.rolls()===1);
    const d4=await screen();
    d4.keys('R20',60);d4.keys('01',60);d4.advance(5000);
    s.ok('keys 60 ms apart (a fast hand, not a scanner) never auto-add',d4.rolls()===0);
    const d5=await screen();
    d5.setAll('  A1');d5.advance(1000);
    s.ok('a burst whose trimmed code is shorter than 3 characters never auto-adds',d5.rolls()===0);
    const d2=await screen();
    // 3 fast chars only (burst of 3 < 4): a short fast burst must not fire
    d2.keys('A1',10);d2.keys('2',10);d2.advance(1000);
    s.ok('a burst shorter than 4 characters does not auto-add',d2.rolls()===0);
  }

  s.section('a paste-like jump counts as a burst');
  {
    const d=await screen();
    d.setAll('A1');d.advance(160);
    s.ok('2 chars at once is below the minimum length: nothing',d.rolls()===0);
    d.setAll(' R2002 ');d.advance(160);
    s.ok('whole code arriving in one input event (4 chars) auto-adds after the idle time',d.rolls()===1&&/R2002/.test(nameOf(d)));
  }

  s.section('normalisation');
  {
    const d=await screen();
    const norm=d.a.run.bind(d.a);
    const N=v=>{d.a.ctx.__v=v;return d.a.run('scbNormalise(__v)');};
    s.eq('control chars and CR/LF stripped',N('A1\r\n'),'A1');
    s.eq('NUL, TAB, DEL, zero-width and BOM stripped',N('\u0000\tA​1\u007F﻿'),'A1');
    s.eq('surrounding spaces trimmed',N('   A1   '),'A1');
    s.eq('AIM identifier ]C0 stripped',N(']C0A1'),'A1');
    s.eq('AIM identifier ]Q1 stripped',N(']Q1A1\r'),'A1');
    s.eq('a ] in the middle is kept',N('A]C01'),'A]C01');
    s.eq('a code that merely starts with a letter after ] but no digit is kept',N(']CA1'),']CA1');
    s.eq('inner spaces are kept by normalise (loose match handles them)',N('A 1'),'A 1');
    d.setAll(']C0 ​a1\r');d.press('Enter');
    s.ok('through the screen: prefix, zero-width, spaces, CR and case all handled (adds A1)',d.rolls()===1&&/A1/.test(nameOf(d))&&/Roll A1 added/.test(d.msg()));
    d.setAll('\u0007\u0007');d.press('Enter');
    s.ok('only control characters is an empty scan: no message about it, no roll',d.rolls()===1);
  }

  s.section('loose match: unique accepted, ambiguous refused');
  {
    const d=await screen();
    // add rolls whose codes differ only in punctuation
    const bk=d.a.ctx.allFabricInventory.find(b=>b._id===K.K1);
    bk.rolls.push({rollCode:'C-77',weight:10,unit:'kg',status:'in_stock'},{rollCode:'D 5',weight:10,unit:'kg',status:'in_stock'},{rollCode:'D-5',weight:11,unit:'kg',status:'in_stock'});
    d.setAll('c77');d.press('Enter');
    s.ok('"c77" matches C-77 (the only roll with those letters and digits)',d.rolls()===1&&/Roll C-77 added/.test(d.msg()));
    d.setAll('d5');d.press('Enter');
    s.ok('"d5" fits both "D 5" and "D-5": refused as ambiguous, nothing added',d.rolls()===1&&/matches 2 rolls/.test(d.msg()));
    d.setAll('d-5');d.press('Enter');
    s.ok('an exact (case-insensitive) match still wins over the loose one: "d-5" adds D-5',d.rolls()===2&&/Roll D-5 added/.test(d.msg()));
  }

  s.section('messages: not found shows the normalised code; duplicate; unavailable; several in a row');
  {
    const d=await screen();
    d.setAll(']C0  zz9 \r');d.press('Enter');
    s.ok('not found names the NORMALISED code that was tried',/No roll zz9 in stock/.test(d.msg()));
    {const b=d.box();b.value='R2002';d.press('Enter');}
    s.ok('Enter uses what is in the box even if no input event was seen',/R2002/.test(nameOf(d)));
    d.setAll('A1');d.press('Enter');d.setAll('A2');d.press('Enter');d.setAll('a3');d.press('Enter');
    s.ok('four scans in a row add four rolls',d.rolls()===4);
    d.setAll('A1');d.press('Enter');
    s.ok('a duplicate says so and adds nothing',d.rolls()===4&&/already on the list/.test(d.msg()));
    d.a.ctx.allFabricInventory.find(b=>b._id===K.K2).rolls.push({rollCode:'X9',weight:5,unit:'kg',status:'issued'});
    d.setAll('X9');d.press('Enter');
    s.ok('an unavailable roll is refused as today',d.rolls()===4&&/not available/.test(d.msg()));
    s.ok('the box is empty after every scan',d.box().value==='');
  }

  s.section('a busy page: the time a key was pressed counts, not the time it is handled');
  {
    const d=await screen();
    d.queued('R2001',5,60);d.advance(200);
    s.ok('a scan handled slowly still goes on the list',d.rolls()===1&&d.box().value==='',d.box().value);
    const e=await screen();
    e.queued('R2001',200,1);e.advance(5000);
    s.ok('slow typing handled all at once does not',e.rolls()===0&&e.box().value==='R2001');
  }

  s.section('focus');
  {
    const d=await screen();
    s.ok('the scan box is focused when the screen opens (editable)',d.dom.find('poe-scan')===d.a.ctx.document.activeElement);
    d.setAll('A1');d.press('Enter');
    s.ok('and after a successful scan',d.box()===d.a.ctx.document.activeElement);
    d.setAll('nope');d.press('Enter');
    s.ok('and after a failed scan',d.box()===d.a.ctx.document.activeElement);
    // typing in another field: a re-render triggered elsewhere does not steal focus (only open + scan actions focus)
    const cut=d.dom.find('poe-cut-S');cut.focus();cut.value='7';cut.oninput();
    s.ok('typing in a size field keeps focus there',d.a.ctx.document.activeElement===cut);
    d.setAll('a1');d.advance(0);
    s.ok('a half-typed code in the scan box does not pull focus out of the size field either',d.a.ctx.document.activeElement===cut);
    d.box().value='';d.box().oninput();cut.focus();d.keys('R2001',5);d.advance(300);
    s.ok('a burst in the scan box while focus is in another field is NOT auto-added',d.rolls()===1&&d.box().value==='R2001');
  }

  s.section('read-only screens have no scan box and no focus grab');
  {
    for(const who of ['mustafa']){
      const d=await screen({who});
      s.ok(who+': no scan box on a read-only screen',!d.dom.find('poe-scan'));
    }
    const ph=await screen({ua:K.PHONE,width:390});
    s.ok('Kashif on a phone: read-only, no scan box, nothing focused',!ph.dom.find('poe-scan')&&!ph.a.ctx.document.activeElement);
  }
  return s;
};
