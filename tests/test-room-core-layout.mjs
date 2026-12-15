import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read=name=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
const html=read('board.html'), sw=read('sw.js');
const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
const split=scripts.filter(m=>/\bsrc="\.\/board-core-v\d+\.js"/.test(m[1]));
let core;
if(split.length){
  assert.equal(split.length,1,'Load the board core exactly once');
  const name=split[0][1].match(/\bsrc="\.\/(board-core-v\d+\.js)"/)[1];
  const preload='<link rel="preload" as="script" href="./'+name+'">';
  assert.ok(html.includes(preload)&&html.indexOf(preload)<split[0].index,'Preload core before execution');
  assert.ok(!/\b(?:async|defer)\b/.test(split[0][1]),'Preserve synchronous execution order');
  const coreList=sw.match(/const CORE=\[([^\]]+)\]/)?.[1]||'';
  assert.ok(coreList.includes("'./"+name+"'")||coreList.includes('"./'+name+'"'),'Core must be an essential offline asset');
  assert.ok(!scripts.some(m=>m[2].includes('function mbRoomPatchPlan(')),'Do not duplicate the extracted core inline');
  core=read(name);
}else{
  const inline=scripts.filter(m=>m[2].includes('function mbRoomPatchPlan('));
  assert.equal(inline.length,1,'Exactly one inline core before migration');
  core=inline[0][2];
}
assert.ok(core.includes('function mbRoomPatchPlan('),'Core contains the collaboration helpers');
new vm.Script(core);
console.log('PASS: board core syntax, single loading, and offline layout');
