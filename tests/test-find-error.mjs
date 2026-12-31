// Every "find the mistake" exercise has exactly one mistake, in the line that it names.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const api=createRequire(import.meta.url)('../public/find-error.js');

// The value of a formula written as in ref-cards.js.
function value(text,x){
 const js=text.replace(/\{([^{}|]*)\|([^{}|]*)\}/g,'(($1)/($2))').replace(/ /g,'').replace(/−/g,'-').replace(/·/g,'*')
  .replace(/([\da-z)])(?=[a-z(])/g,'$1*').replace(/\^/g,'**').replace(/[a-z]/g,'x');
 assert.match(js,/^[\dx+\-*/().]+$/,text);
 return Function('x','return '+js)(x);
}
const near=(a,b)=>Math.abs(a-b)<1e-6*Math.max(1,Math.abs(a),Math.abs(b));
const points=[1.7,2.9,-3.3];
const same=(a,b)=>points.every(x=>near(value(a,x),value(b,x)));
const sides=text=>{const parts=text.split('=');assert.equal(parts.length,2,text);return parts};
// All equations here are linear after the brackets are opened.
const solution=text=>{const [l,r]=sides(text),f=x=>value(l,x)-value(r,x),k=f(1)-f(0);assert(near(f(5)-f(4),k),text);return -f(0)/k};

assert.equal(new Set(api.exercises.map(e=>e.id)).size,api.exercises.length);
for(const e of api.exercises){
 assert(e.rows.length>=3&&e.why&&e.ask&&e.topic&&e.rows[e.bad-1]!==e.fix,e.id);
 const holds=text=>same(...sides(text)),tail=text=>{const [empty,rest]=sides(text);assert.equal(empty,'',e.id);return rest};
 if(e.separate){e.rows.forEach((row,i)=>assert.equal(holds(row),i+1!==e.bad,e.id+' '+row));assert(holds(e.fix),e.id);continue}
 const agree=e.equation?(a,b)=>near(solution(a),solution(b)):same,line=e.equation?String:tail;
 let before=e.given;
 e.rows.forEach((row,i)=>{assert.equal(agree(before,line(row)),i+1!==e.bad,e.id+' '+row);before=line(row)});
 assert(agree(e.given,line(e.fix)),e.id+' fix');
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
console.log('Find the mistake: '+api.exercises.length+' exercises OK');
