// Every "find the mistake" exercise has exactly one mistake, in the line that it names.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {same,sides,root,holds as solves,solutions,agreeing} from './formula-value.mjs';
const api=createRequire(import.meta.url)('../public/find-error.js');

const near=(a,b)=>Math.abs(a-b)<1e-6*Math.max(1,Math.abs(a),Math.abs(b));
assert.equal(new Set(api.exercises.map(e=>e.id)).size,api.exercises.length);
for(const e of api.exercises){
 assert(e.rows.length>=3&&e.why&&e.ask&&e.topic&&e.rows[e.bad-1]!==e.fix,e.id);
 const holds=text=>same(...sides(text)),tail=text=>{const [empty,rest]=sides(text);assert.equal(empty,'',e.id);return rest};
 if(e.separate){e.rows.forEach((row,i)=>assert.equal(holds(row),i+1!==e.bad,e.id+' '+row));assert(holds(e.fix),e.id);continue}
 if(e.topic==='Квадратні рівняння'&&e.equation){
  let before=e.given;assert(solutions(before,e.ask),e.id);
  e.rows.forEach((row,i)=>{assert.equal(agreeing(before,row,e.ask),i+1!==e.bad,e.id+' '+row);before=row});
  assert(agreeing(e.given,e.fix,e.ask),e.id+' fix');continue;
 }
 const agree=e.equation?(a,b)=>near(root(a),root(b)):same,line=e.equation?String:tail;
 // An equation with x in a denominator or under a root is compared by the root of its right first line.
 const start=e.equation&&/[|√]/.test(e.given)?e.fix:e.given;if(start!==e.given)assert(solves(e.given,root(start)),e.id);
 let before=start;
 e.rows.forEach((row,i)=>{assert.equal(agree(before,line(row)),i+1!==e.bad,e.id+' '+row);before=line(row)});
 assert(agree(start,line(e.fix)),e.id+' fix');
}

// Taps: a wrong choice may be followed by another one; after the mistake is found nothing changes.
const chain=api.find('sum-square-double'),apart=api.find('which-square');
assert.deepEqual(api.pick(chain,undefined,1),[1]);
assert.equal(api.pick(chain,[1],1),null);
assert.deepEqual(api.pick(chain,[1,3],1),[3,1]);
assert.deepEqual(api.pick(chain,[1],2),[1,2]);
assert.equal(api.pick(chain,[1,2],3),null);
assert.equal(api.pick(chain,[],9),null);
assert.deepEqual(api.pick(chain,[1,2],0),[]);
assert.equal(api.pick(chain,[],0),null);
assert.deepEqual(api.picks(chain,['1',1,1,7,null,2.5]),[1]);
assert.match(api.message(chain,[1]),/помилки немає/);
assert.match(api.message(chain,[3]),/раніше/);
assert.match(api.message(apart,[4]),/Рівність 4 правильна/);
assert.match(api.message(chain,[1,2]),/помилка в рядку 2/);
assert.equal(api.find('constructor'),null);
// For the warm-up only the first tap counts, also after a line was tapped again.
assert.deepEqual([undefined,[],[2],[1],[1,2],api.pick(chain,[1,3],1)].map(v=>api.result(chain,v)),[null,null,true,false,false,false]);
const titles=createRequire(import.meta.url)('../public/topic-tasks.js').topics.map(t=>t.title);
for(const e of api.exercises)assert.equal(titles.filter(t=>t===e.skill).length,1,e.id+': '+e.skill);
console.log('Find the mistake: '+api.exercises.length+' exercises OK');
