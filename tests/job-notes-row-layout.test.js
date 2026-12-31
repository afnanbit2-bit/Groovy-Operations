/* The notes row on an embellishment job ("Add note or ping", Note select, Send) must wrap and let the input shrink, or Send is cut off at 360px
   and the page scrolls sideways. Source check only; the real geometry was measured in a browser at 360 and 1280, light and dark. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness');
module.exports=async function(){
  const s=suite('job-notes-row-layout');
  const src=fs.readFileSync(path.join(__dirname,'..','js','embellishments.js'),'utf8');
  const i=src.indexOf('placeholder="Add note or ping');
  const row=src.slice(src.lastIndexOf('<div style="',i),src.indexOf('window.addCommNote',i));
  s.ok('the row wraps',/^<div style="[^"]*flex-wrap:wrap/.test(row));
  s.ok('the input can shrink (min-width:0, flex-basis set)',/<input[^>]*style="[^"]*flex:1 1 \d+px;min-width:0/.test(row));
  s.ok('the Send button is in the same row',/>Send<\/button>/.test(src.slice(i,i+900)));
  return s;
};
