import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const module={exports:{}};
vm.runInThisContext('(function(module){'+readFileSync(new URL('../public/students.js',import.meta.url),'utf8')+'})')(module);
const s=module.exports;
const lesson=(id,date,extra={})=>({id,sid:'a',date,time:'16:00',min:60,price:500,topic:'',weekly:false,until:'',...extra});
const make=()=>{const d=s.empty();s.put(d,'students',{id:'a',name:'Андрій',price:500,note:''},1);return d;};
const dates=(d,from='2026-01-01',to='2026-02-28')=>s.occurrences(d,from,to).map(l=>l.date);
const person=(d,moment)=>s.ledger(d,moment,'2026-03-31').people.get('a');

// Weekly lessons: one cancelled, one moved, then a price change for the later ones only.
let d=make();
s.put(d,'lessons',lesson('r','2026-01-05',{weekly:true}),1);
assert.deepEqual(dates(d,'2026-01-01','2026-01-31'),['2026-01-05','2026-01-12','2026-01-19','2026-01-26']);
s.remove(d,'lessons','r@2026-01-12',2);
s.put(d,'lessons',lesson('r@2026-01-19','2026-01-20'),2);
assert.deepEqual(dates(d,'2026-01-01','2026-01-31'),['2026-01-05','2026-01-20','2026-01-26']);
s.remove(d,'lessons','r@2026-02-09',2);
s.put(d,'payments',{id:'p',sid:'a',date:'2026-01-01',amount:500,lid:'r@2026-02-02'},2);
const target=s.occurrences(d,'2026-01-26','2026-01-26')[0];
s.splitWeekly(d,target,{...lesson('x','2026-01-27'),price:600},'n',3);
assert.deepEqual(s.occurrences(d,'2026-01-01','2026-02-20').map(l=>[l.date,l.price]),[['2026-01-05',500],['2026-01-20',500],['2026-01-27',600],['2026-02-03',600],['2026-02-17',600]]);
assert.equal(d.payments.get('p').lid,'n@2026-02-03','payment follows the moved series');
s.splitWeekly(d,s.occurrences(d,'2026-02-03','2026-02-03')[0],null,'',4);
assert.deepEqual(dates(d),['2026-01-05','2026-01-20','2026-01-27']);

// Debt counts held lessons only; general payments cover the oldest lessons first.
d=make();
for(const [id,date] of [['l1','2026-01-05'],['l2','2026-01-06'],['l3','2026-01-07']])s.put(d,'lessons',lesson(id,date),1);
assert.equal(person(d,'2026-01-06 15:59').debt,500);
assert.equal(person(d,'2026-01-06 16:00').debt,1000);
s.put(d,'payments',{id:'p1',sid:'a',date:'2026-01-06',amount:500,lid:'l2'},1);
s.put(d,'payments',{id:'p2',sid:'a',date:'2026-01-06',amount:200,lid:''},1);
let book=s.ledger(d,'2026-01-06 18:00','2026-03-31');
assert.deepEqual(book.lessons.map(l=>l.due),[300,0,500]);
assert.equal(book.people.get('a').debt,300);
s.put(d,'payments',{id:'p3',sid:'a',date:'2026-02-06',amount:900,lid:''},1);
book=s.ledger(d,'2026-01-06 18:00','2026-03-31');
assert.deepEqual(book.lessons.map(l=>l.due),[0,0,0]);
assert.equal(book.people.get('a').advance,600);
assert.deepEqual(s.monthTotals(d,book,'2026-01'),{count:2,charged:1000,received:700,debt:0});
// Deleting a paid lesson keeps the money as an advance.
s.remove(d,'lessons','l2',5);
assert.equal(person(d,'2026-01-06 18:00').advance,1100);

// Devices agree in any order, a deletion wins over older edits and leaves no personal data.
const phone=s.decode(s.encode(d)),laptop=s.decode(s.encode(d));
s.put(phone,'students',{id:'b',name:'Софія',price:400,note:'8 клас'},10);
s.put(laptop,'students',{...laptop.students.get('a'),name:'Андрій К.'},11);
s.removeStudent(phone,'a',20);
assert.equal(s.encode(s.merge(phone,laptop)),s.encode(s.merge(laptop,phone)));
const joined=s.merge(phone,laptop);
assert.deepEqual(s.alive(joined,'students').map(x=>x.name),['Софія']);
assert.ok(!s.encode(joined).includes('Андрій'));
assert.equal(s.alive(joined,'payments').length,0);

// Damaged or foreign files are refused instead of being replaced by an empty list.
assert.throws(()=>s.decode('{}'));assert.throws(()=>s.decode('{"format":"MathBoard-students","version":2}'));
assert.throws(()=>s.put(d,'payments',{id:'z',sid:'a',date:'2026-02-30',amount:5,lid:''}));
assert.equal(s.endTime('23:30',60),'00:30');assert.equal(s.weekStart('2026-12-27'),'2026-12-21');
console.log('Students, weekly schedule, payments and merging are consistent.');
