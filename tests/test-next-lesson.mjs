import assert from 'node:assert/strict';
import plan from '../public/next-lesson.js';
const none={lesson:'Урок 1',next:'',home:[],weak:[],left:[]};
assert.deepEqual(plan.build(none),[]);
// What cannot be known is no debt and no praise.
assert.deepEqual(plan.build({...none,weak:null}),[]);
const home=n=>({name:'Домашнє завдання',lesson:'Урок '+n,closed:false});
const steps=plan.build({lesson:'Урок 5',next:'Урок 6',home:[{...home(5),closed:true},home(4),home(3),home(2),home(1)],
 weak:[{text:'Дроби',side:'1 з 4'},{text:'Корені',side:'2 з 4'},{text:'Степені',side:'3 з 4'},{text:'Відсотки',side:'3 з 4'}],
 left:[{name:'Разом',closed:false,units:[{n:'3',name:''},{n:'',name:'Знайди помилку'}]},{name:'Самостійно',closed:true,units:[{n:'',name:'усе'}]}]});
// The order is the order of a lesson: homework, warm-up, what was not finished, the new one.
assert.deepEqual(steps.map(s=>s.kind),['shut','home','weak','left','next']);
assert.deepEqual(steps[1].lines,['Урок 4: Домашнє завдання','Урок 3: Домашнє завдання','Урок 2: Домашнє завдання','Учень ще не натиснув «Здати». Таких робіт ще 1.']);
assert.deepEqual(steps[2].lines.at(-1),'Ще тем із помилками: 1.');
assert.deepEqual(steps[3].lines,['Разом: № 3, Знайди помилку','Самостійно: увесь етап (етап не відкривали)']);
assert.match(plan.build({...none,group:true,home:[home(1)]})[0].lines.at(-1),/^Ніхто з групи/);
assert.equal(plan.report('Урок 5',steps.slice(4),['Примітка']),'План після уроку «Урок 5»\n\n1. Перейти до нового\n   Урок 6\n\nПримітка');
console.log('next lesson: ok');
