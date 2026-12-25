// Rules of the mathematics test of НМТ. Shared by the board, homework pages and the room Worker.
// 22 tasks, 60 minutes, 32 points: УЦОЯО order № 12 of 29.01.2026.
// The 100–200 scale: appendix 5 to the admission rules of 2026. Both change by year: check them each spring.
(function(root){
'use strict';
const minutes=60,total=32,count=22,year=2026,letters='АБВГД';
const scale=[100,108,115,123,131,134,137,140,143,145,147,148,149,150,151,152,155,159,163,167,170,173,176,180,184,189,194,200]; // 5 … 32 points.
const kinds={choice:1,match:3,short:2};
const worth=kind=>kinds[kind]||0;
const scaled=points=>points<5?null:scale[Math.min(points,total)-5];
const pattern={choice:/^[АБВГД]$/,match:/^[АБВГД-]{3}$/,short:/^-?\d{1,9}(?:\.\d{1,6})?$/};
// One spelling of an answer: a letter, three letters with «-» for an empty row, or a decimal.
function clean(kind,typed){
 let v=String(typed??'').trim();
 if(kind==='short')v=v.replace(/[−–—]/g,'-').replace(/\s/g,'').replace(',','.');
 return pattern[kind]?.test(v)&&v!=='---'?v:'';
}
function points(kind,answer,typed){
 const given=clean(kind,typed);if(!given)return 0;
 if(kind==='match')return [...answer].filter((c,i)=>c===given[i]).length;
 if(kind==='short')return Math.abs(Number(given)-Number(clean(kind,answer)))<1e-9?2:0;
 return given===answer?1:0;
}
const api={minutes,total,count,year,letters,worth,scaled,clean,points};
if(typeof module==='object'&&module.exports)module.exports=api;else root.mbNmt=api;
})(typeof window==='object'?window:globalThis);
