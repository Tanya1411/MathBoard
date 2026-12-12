const fs=require('fs'),assert=require('assert');const s=fs.readFileSync(__dirname+'/board.html','utf8');const run=Function(s.slice(s.indexOf('function mb411Transition('),s.indexOf('function mb411ValidateSnapshot('))+';return mb411Transition')();
const states=['a','b','c'];let live='b',calls=[];const validate=x=>calls.push('validate:'+x),apply=x=>{calls.push('apply:'+x);live=x},rollback=x=>{calls.push('rollback:'+x);live=x};
assert.equal(run(states,1,-1,validate,apply,rollback),0);assert.equal(live,'a');assert.deepEqual(calls,['validate:a','apply:a']);calls=[];
assert.equal(run(states,0,-1,validate,apply,rollback),0);assert.deepEqual(calls,[]);
assert.equal(run(states,0,1,validate,apply,rollback),1);assert.equal(live,'b');
assert.throws(()=>run(states,1,1,()=>{throw Error('invalid')},apply,rollback));assert.equal(live,'b');
assert.throws(()=>run(states,1,1,validate,x=>{live=x;throw Error('render failed')},rollback));assert.equal(live,'b');
assert.equal(run(states,2,1,validate,apply,rollback),2);assert.deepEqual(states,['a','b','c']);
console.log('PASS: 12 assertions');
