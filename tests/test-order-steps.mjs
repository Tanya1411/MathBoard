// "Put the solution in order": every line follows from the one before it, and the order is checked as a whole.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {same,sides,root,holds,solutions,agreeing} from './formula-value.mjs';
const api=createRequire(import.meta.url)('../public/order-steps.js');

assert.equal(new Set(api.exercises.map(e=>e.id)).size,api.exercises.length);
for(const e of api.exercises){
 assert(e.rows.length>=3&&e.why&&e.ask&&e.topic&&new Set(e.rows).size===e.rows.length,e.id);
 if(e.topic==='Квадратні рівняння'&&e.equation){assert(solutions(e.given,e.ask),e.id);for(const row of e.rows)assert(agreeing(e.given,row,e.ask),e.id+' '+row)}
 else if(e.equation){const x=root(e.rows.at(-1));assert(holds(e.given,x),e.id);for(const row of e.rows)assert(Math.abs(root(row)-x)<1e-6,e.id+' '+row)}
 else for(const row of e.rows){const [empty,rest]=sides(row);assert.equal(empty,'');assert(same(e.given,rest),e.id+' '+row)}
 for(let i=0;i<30;i++){
  const mixed=api.shuffle(e.id);
  assert.notEqual(mixed[0],1);assert.deepEqual([...mixed].sort(),api.answer(e.id));assert.deepEqual(api.order(e,mixed),mixed);
 }
}
const id='add-fractions',ex=api.find(id);
for(const bad of [undefined,null,'1234',[1,2,3],[1,1,2,3],[1,2,3,9],[4,3,2,1,1]])assert(!api.solved(api.order(ex,bad)),String(bad));
assert.deepEqual(api.move([3,1,4,2],1,0),[1,3,4,2]);
assert.deepEqual(api.move([3,1,4,2],3,3),[1,4,2,3]);
assert.deepEqual(api.press(id,[1,2,4,3],false,'check'),{rows:[1,2,4,3],checked:true});
assert.equal(api.press(id,[1,2,4,3],true,'check'),null);
assert.equal(api.press(id,[1,2,3,4],true,'again').checked,false);
assert.equal(api.press('constructor',[1],false,'check'),null);
// For the warm-up a wrong order that was checked stays a mistake.
assert.equal(api.result(ex,[2,1,3,4],false),null);assert.equal(api.result(ex,[2,1,3,4],true),false);
assert.equal(api.result(ex,[1,2,3,4],true),true);assert.equal(api.result(ex,[1,2,3,4],true,true),false);assert.equal(api.result(ex,[1,2,3,4],false,true),false);
const titles=createRequire(import.meta.url)('../public/topic-tasks.js').topics.map(t=>t.title);
for(const e of api.exercises)assert.equal(titles.filter(t=>t===e.skill).length,1,e.id+': '+e.skill);
assert.match(api.message([1,2,4,3],true),/Перші 2 рядки/);
assert.match(api.message([2,1,3,4],true),/Першим має/);
assert.match(api.message([1,2,3,4],true),/правильний/);
assert.doesNotMatch(api.message([1,2,3,4],false),/правильний!/);
console.log('Put the solution in order: '+api.exercises.length+' exercises OK');
