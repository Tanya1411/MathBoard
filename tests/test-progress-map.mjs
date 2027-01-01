import assert from 'node:assert/strict';
import map from '../public/progress-map.js';
const base={name:'Андрій',day:'1 січня 2027 р.',held:0,lessons:[],topics:{},works:[],cards:[],missing:[],notes:[]};
const groups=topics=>Object.fromEntries(map.build({...base,topics}).sections[0].groups.map(g=>[g.title,g.rows.map(r=>r.text+' '+r.side)]));
// One right answer proves nothing, a mistake is never hidden, and the border is the one of the warm-up.
assert.deepEqual(groups({'А':[1,1],'Б':[2,2],'В':[3,3],'Г':[4,5],'Д':[7,9],'Е':[0,1],'Інші задачі':[9,9],'Є':[0,0]}),
 {'Ще є помилки':['Е 0 з 1','Д 7 з 9'],'Мало даних, щоб судити':['Б 2 з 2','А 1 з 1'],'Засвоєно':['В 3 з 3','Г 4 з 5']});
// Nothing is known: no praise, and the map says so.
const none=map.build(base);
assert.deepEqual(none.stats,[['Пройдено уроків',0],['Тем засвоєно',0],['Тем із помилками',0],['Оцінено робіт',0]]);
assert.equal(none.sections[0].groups.length,0);assert.match(none.sections[0].empty,/судити рано/);
const full=map.build({...base,held:7,topics:{'Інші задачі':[1,2]},works:[{wait:2},{wait:0}],missing:['домашні роботи'],lessons:[{title:'Урок 1',state:'past',at:'1 січня',empty:true,right:0,total:0},{title:'Урок 2',state:'work',right:3,total:4},{title:'Урок 3',state:'open',right:0,total:0},{title:'Урок 4',state:'shut',board:'8-А'}],cards:[{title:'Дроби',known:2,confused:1,learning:0,unseen:3}]});
assert.deepEqual(full.sections[1].groups[0].rows.map(r=>r.note),['Пройдено, прибрано 1 січня · записів учня немає','Учень працює · правильно 3 з 4','Відкрито, роботи учня ще немає','Попереду · група «8-А»']);
assert.equal(full.sections[0].note,'Задачі без теми: правильно 1 з 2. Чекають на перевірку вчителя: 2.');
assert.equal(full.sections[2].groups[0].rows[0].note,'знає 2 з 6 · плутає 1');
assert.deepEqual(full.missing,['домашні роботи']);assert.deepEqual(full.stats.at(-1),['Проведено занять',7]);
// What the teacher may have counted already never makes a topic learned, and never hides a mistake.
const doubt=map.build({...base,topics:{'А':[2,2],'Б':[4,4],'В':[3,5]},maybe:{'А':[2,2],'Б':[0,2],'В':[9,9],'Г':[1,1]}});
assert.deepEqual(Object.fromEntries(doubt.sections[0].groups.flatMap(g=>g.rows.map(r=>[r.text,r.kind+' '+r.side]))),{'А':'few 2 з 2','Б':'weak 4 з 6','В':'weak 3 з 5','Г':'few 1 з 1'});
assert.match(doubt.notes.join(' '),/обережніший підрахунок: А, Б, В\./);
console.log('progress map: ok');
