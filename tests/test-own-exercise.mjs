// Exercises of the teacher: what is typed is read into a picture, checked before it goes to the board, and played like a ready one.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const need=createRequire(import.meta.url),own=need('../public/own-exercise.js'),order=need('../public/order-steps.js'),error=need('../public/find-error.js');

// The tree in the short form of ref-cards.js.
const show=list=>list.map(n=>n.t==='c'?n.v:n.t==='f'?'{'+show(n.s[0])+'|'+show(n.s[1])+'}':n.t==='pw'?show(n.s[0])+'^{'+show(n.s[1])+'}':n.t==='up'?'^^{'+show(n.s[0])+'}':n.t==='pa'?'['+show(n.s[0])+']':'√<'+show(n.s[0])+'>').join('');
for(const [text,seen] of [
 ['(x+1)/2','{x+1|2}'],['= (x^2 - 9)/(x^2+3x)','={x^{2}−9|x^{2}+3x}'],['х=3','x=3'],['2*3 = 6','2 · 3=6'],['x² − 4','x^{2}−4'],['a^-2','a^{‒2}'],['a^(m+n)','a^{m+n}'],['x^12','x^{12}'],
 ['-3x','‒3x'],['x=-3','x=‒3'],['√12+√(x+1)','√<12>+√<x+1>'],['√(x/2)','√<{x|2}>'],['x^(1/2)','x^{{1|2}}'],['(a/b)^2','[{a|b}]^^{2}'],['((a/b)^2)/c','{[{a|b}]^{2}|c}'],['(x+1)^2/(2a)','{(x+1)^{2}|2a}'],['(√3)/2','{√<3>|2}'],
 ['x <= 5','x≤5'],['x1 = 2 або х2 = 3','x1=2 або x2=3'],['а також у рядку','а також у рядку'],['Відповідь: -3','Відповідь: ‒3'],['a : b','a:b'],['x = 3 або -3','x=3 або ‒3'],['будь-яке число','будь‐яке число'],['60 км/год','60 км/год'],['^','^'],['√','√'],['x^','x^'],['(','('],['','']
])assert.equal(show(own.tree(text)),seen,text);

const solution={given:'(x^2-9)/(x^2+3x)',rows:['=((x-3)(x+3))/(x(x+3))','=(x-3)/x','= 1-3/x']};
const ex=order.find(solution);
assert.equal(ex.ask,'Спростити вираз');assert.equal(order.find(solution),ex);assert.equal(order.find(structuredClone(solution)).id,ex.id);assert.notEqual(order.find({...solution,why:'x'}).id,ex.id);
for(let i=0;i<20;i++){const mixed=order.shuffle(solution);assert.notEqual(mixed[0],1);assert.deepEqual([...mixed].sort(),[1,2,3]);assert.deepEqual(order.order(ex,mixed),mixed)}
assert.deepEqual(order.order(ex,'damaged'),[2,3,1]);
assert.deepEqual(order.press(solution,[1,2,3],false,'check'),{rows:[1,2,3],checked:true});
assert.match(order.message([1,2,3,4,5,7,6],true),/Перші 5 рядків/);

const wrong={...solution,bad:2},found=error.find(wrong);
assert.deepEqual(error.pick(found,[],1),[1]);assert.match(error.message(found,[1]),/У рядку 1 помилки немає/);assert.match(error.message(found,[3]),/раніше, ніж у рядку 3/);
assert.equal(error.message(found,[2]),'Так, помилка в рядку 2.');assert.match(error.message(error.find({...wrong,fix:'=(x-3)/x'}),[2]),/Правильно:$/);
assert.equal(error.result(found,[1,2]),false);assert.equal(error.result(found,[2]),true);

// A damaged or a foreign exercise is not drawn at all.
for(const bad of [null,{},[],{given:'x',rows:'abc'},{given:'',rows:['1','2','3']},{given:'x',rows:['1','2']},{given:'x',rows:['1',2,'3']},{given:{},rows:['1','2','3']}])assert.equal(order.find(bad),null);
for(const bad of [solution,{...wrong,bad:9},{...wrong,bad:'2'},{...wrong,bad:1.5}])assert.equal(error.find(bad),null);
assert.equal(order.find({given:'x'.repeat(999),rows:Array(40).fill(0).map((_,i)=>'r'+i)}).rows.length,own.ROWS);

assert.equal(own.trouble('order',solution),'');assert.match(own.trouble('order',{...solution,rows:['=x','= x','=1']}),/Рядки 1 і 2 однакові/);
assert.match(own.trouble('order',{...solution,rows:['=x','=1']}),/щонайменше 3/);assert.match(own.trouble('order',{...solution,given:' '}),/умову/);
assert.match(own.trouble('error',{...wrong,bad:0}),/Позначте/);assert.match(own.trouble('error',{...wrong,fix:'= (x−3)/x'}),/збігається/);assert.equal(own.trouble('error',wrong),'');
assert.deepEqual(['2x=6','x+y=5; x-y=1','x<3','2^3','Периметр'].map(own.suggest),['Розв’язати рівняння','Розв’язати систему','Розв’язати нерівність','Обчислити','Розв’язати задачу']);

// The list on every device. The later word wins, whichever device says it first.
const one={kind:'order',task:{given:'1'}},two={kind:'error',task:{given:'2'}},at=(v,n,del)=>({...v,at:n,...(del?{del:true}:{})});
assert.deepEqual(own.merge([at(one,1)],[at(two,5),at(one,3)]),[at(two,5),at(one,3)]);
assert.deepEqual(own.merge([at(one,4,true)],[at(one,3)]),own.merge([at(one,3)],[at(one,4,true)]));
assert.equal(own.merge([at(one,4,true)],[at(one,3)])[0].del,true);assert.equal(own.merge([at(one,4,true)],[at(one,5)])[0].del,undefined);assert.equal(own.merge([at(one,4)],[at(one,4,true)])[0].del,true);
assert.deepEqual(own.merge([at(one,2),at(two,2)]),own.merge([at(two,2)],[at(one,2)]),'two devices write the same file');
// Two full lists of the first version fit together; they are older than anything with a time.
const many=(from,n)=>Array.from({length:n},(_,i)=>({kind:'order',task:{...solution,given:'x+'+(from+i)}}));
const joined=own.merge(own.dated(many(0,60)),own.dated(many(100,60)),[at(one,Date.now())]);
assert.equal(joined.length,121);assert.deepEqual(joined[0].task,one.task);assert.deepEqual(own.dated(many(0,3)).map(v=>[v.task.given,v.at]),[['x+0',3],['x+1',2],['x+2',1]]);
assert.deepEqual(own.dated([null,{kind:'odd',task:solution},{kind:'order',task:{}},{kind:'order',task:solution}]).map(v=>v.task),[solution]);assert.deepEqual(own.dated({}),[]);
// A kind made by a newer version stays in the file; a damaged file is never taken for an empty one.
const newer={kind:'later',task:{a:1},at:7};assert.deepEqual(own.decode(own.encode([newer])),[newer]);assert.deepEqual(own.decode(own.encode([newer,null,{kind:'order'},{...newer,at:'7'}])),[newer]);
for(const raw of ['','{}','[]',own.encode([]).replace('"version":1','"version":2')])assert.throws(()=>own.decode(raw));
console.log('Exercises of the teacher: OK');
