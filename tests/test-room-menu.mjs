import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../public/rooms.js',import.meta.url),'utf8');
new vm.Script(src);
const start=src.indexOf('function roomMenuRoute('),end=src.indexOf('let roomScreen=',start);
const route=vm.runInNewContext('('+src.slice(start,end).trim()+')');
const cases=[['home',{},'home'],['video',{},'video'],['video',{configured:false},'home'],['video',{workspace:true,role:'owner'},'active'],['video',{role:'pending'},'active'],['video',{invited:true},'join'],['create',{},'create'],['join',{code:true},'join'],['home',{role:'pending'},'active'],['tasks',{role:'owner'},'tasks'],['join',{role:'owner'},'home'],['home',{workspace:true},'active'],['auth',{workspace:true,role:'owner'},'auth'],['auth',{workspace:true,role:'editor'},'active'],['auth',{workspace:true,role:'viewer'},'active'],['auth',{workspace:true,role:'owner',configured:false},'active'],['auth',{workspace:true,role:'owner',code:true},'active'],['create',{configured:false},'home'],['active',{},'home'],['create',{role:'viewer'},'active'],['home',{invited:true},'join']];
for(const screen of ['auth','video']){
 for(const role of ['viewer','editor','guest']){
  cases.push([screen,{personal:true,role},screen],[screen,{personal:true,role,workspace:true},'active']);
 }
 cases.push([screen,{personal:true,configured:false},screen],[screen,{personal:true,role:'pending'},'active'],
  [screen,{personal:true,invited:true},'join'],[screen,{personal:true,code:true},'join']);
}
cases.push(['auth',{personal:true,workspace:true},'auth'],['auth',{workspace:true},'active']);
cases.push(['create',{personal:true,role:'editor'},'active'],['tasks',{personal:true,role:'viewer'},'active']);
for(const [screen,state,expected] of cases)assert.equal(route(screen,state),expected);
const h=src.slice(src.indexOf('dialog.innerHTML=\x60<header class="mb-room-head"'),src.indexOf('\x60;document.body.append(dialog);initRoomMenu();'));
assert.ok(h.length>10000);
const attrs=[...h.matchAll(/\b(data-[a-z-]+)(?=[\s=>])/g)].map(x=>x[1]);
for(const a of new Set([...src.matchAll(/q\('\[(data-[a-z-]+)\]'\)/g)].map(x=>x[1]))) assert.ok(attrs.includes(a)||a==='data-room-current',a);
console.log('PASS:',cases.length,'menu routes, syntax and selector integrity');
