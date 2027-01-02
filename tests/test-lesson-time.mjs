import assert from 'node:assert/strict';
import time from '../public/lesson-time.js';
const blocks=[{name:'Розминка',stage:'a',minutes:5},{name:'Правило',stage:'b',minutes:10},{name:'Ще приклади',stage:'c',minutes:8}];
// A stage kept in reserve is not a part of the plan of this lesson.
const c=time.compare(blocks,{t:{a:430,b:540}});
assert.deepEqual([c.fact,c.plan,c.diff],[16,15,1]);
assert.deepEqual(c.rows.map(r=>[r.fact,r.diff]),[[7,2],[9,-1],[null,null]]);
// Without the minutes of every held stage the whole lesson is not judged; the time of a deleted stage is not lost.
const d=time.compare([{name:'Розминка',stage:'a'}],{t:{a:20,gone:300}});
assert.deepEqual([d.fact,d.plan,d.diff],[5,null,null]);assert.equal(d.rows[1].fact,5);
assert.equal(time.report('Урок 1','2 січня',c),'Урок 1, 2 січня\nТривалість: 16 хв, за планом 15 хв (на 1 хв довше)\n\nРозминка: план 5 хв, факт 7 хв\nПравило: план 10 хв, факт 9 хв\nЩе приклади: план 8 хв, не відкривали');
// What a damaged file holds is not taken for a record.
assert.deepEqual([null,{},{at:2,end:1,t:{}},{at:1,end:2,t:{a:-1}},{at:1,end:2,t:{a:3}}].map(time.good),[false,false,false,false,true]);
console.log('lesson time: ok');
