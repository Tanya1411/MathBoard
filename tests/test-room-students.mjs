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

// A group whose members pay separately. Joining and leaving never touch earlier lessons.
d=s.empty();
for(const [id,price] of [['g',800],['a',500],['b',500],['c',500]])s.put(d,'students',{id,name:id.toUpperCase(),price,note:''},1);
s.put(d,'lessons',lesson('w','2026-01-05',{sid:'g',price:800,weekly:true}),1);
s.put(d,'lessons',lesson('w@2026-01-26','2026-01-27',{sid:'g',price:800}),1);
s.remove(d,'lessons','w@2026-02-02',1);
const at=moment=>s.ledger(d,moment,'2026-03-31'),debts=moment=>Object.fromEntries([...at(moment).people].map(([id,p])=>[id,p.debt]));
let made=0;s.repriceComing(d,'g',300,'2026-01-10',()=>'n'+ ++made,2);
for(const id of ['a','b'])s.setMember(d,'g',id,true,'2026-01-10 12:00',2);
assert.deepEqual(s.occurrences(d,'2026-01-01','2026-02-10').map(l=>[l.date,l.price]),[['2026-01-05',800],['2026-01-12',300],['2026-01-19',300],['2026-01-27',300],['2026-02-09',300]]);
assert.deepEqual(debts('2026-01-13 00:00'),{g:800,a:300,b:300,c:0},'the lesson before the group had members stays as it was');
const group=at('2026-01-13 00:00').lessons.find(l=>l.date==='2026-01-12');
assert.deepEqual([group.charge,group.due,group.parts.map(p=>p.sid)],[600,600,['a','b']]);
// One payment covers one member only; an advance of a member also covers lessons of the group.
s.put(d,'payments',{id:'ga',sid:'a',date:'2026-01-12',amount:300,lid:group.id},3);
s.put(d,'payments',{id:'gb',sid:'b',date:'2026-01-12',amount:350,lid:''},3);
assert.deepEqual(debts('2026-01-20 00:00'),{g:800,a:300,b:250,c:0});
assert.equal(s.monthTotals(d,at('2026-01-20 00:00'),'2026-01').charged,800+600+600);
// Somebody who was absent does not pay; the one who left keeps the old debt.
s.put(d,'lessons',{...s.occurrences(d,'2026-01-19','2026-01-19')[0],away:['b']},4);
assert.deepEqual(debts('2026-01-20 00:00'),{g:800,a:300,b:0,c:0});
s.setMember(d,'g','a',false,'2026-01-19 18:00',5);s.setMember(d,'g','c',true,'2026-01-19 18:00',5);
assert.deepEqual(debts('2026-01-28 00:00'),{g:800,a:300,b:250,c:600});
s.setMember(d,'g','c',false,'2026-01-19 18:00',6);
assert.deepEqual(s.activeMembers(d.students.get('g'),'2026-01-27'),['b'],'a slip is undone without a trace');
assert.equal(debts('2026-01-28 00:00').c,0);
// Payments of members follow a changed series.
s.put(d,'payments',{id:'gc',sid:'b',date:'2026-01-20',amount:300,lid:'n1@2026-02-09'},6);
s.splitWeekly(d,s.occurrences(d,'2026-02-09','2026-02-09')[0],{...lesson('x','2026-02-10',{sid:'g'}),price:300},'z',7);
assert.deepEqual([d.payments.get('gc').sid,d.payments.get('gc').lid],['b','z@2026-02-10']);
// The bot learns that the lesson of a member is the one of the group, so the teacher is told once.
const plan=s.reminderPlan(d,'2026-02-10',false);
assert.deepEqual(plan.sids,['g','b']);
assert.deepEqual(plan.lessons.slice(0,2).map(l=>[l[0],l[3]]),[[0,undefined],[1,0]]);
assert.equal(s.encode(s.decode(s.encode(d))),s.encode(d));
s.removeStudent(d,'g',Date.parse('2026-02-11'));
assert.deepEqual(s.alive(d,'payments').map(p=>p.id),['gb'],'payments for lessons of a deleted group go with them');

// An agreed move changes one occurrence of a weekly lesson, keeps its payment and does nothing when repeated.
{
 const d=make(),minute=t=>new Date(t).getTime()/60000,move={gid:'a',at:minute('2026-02-10T16:00'),to:minute('2026-02-12T17:30')};
 s.put(d,'lessons',lesson('w','2026-02-03',{weekly:true,topic:'Вектори'}),1);s.put(d,'payments',{id:'p',sid:'a',date:'2026-02-09',amount:500,lid:'w@2026-02-10'},1);
 assert.equal(s.moveLesson(d,move,2),true);assert.equal(s.moveLesson(d,move,3),false);
 assert.deepEqual(dates(d,'2026-02-01','2026-02-20'),['2026-02-03','2026-02-12','2026-02-17']);
 const l=s.occurrences(d,'2026-02-12','2026-02-12')[0];assert.deepEqual([l.id,l.time,l.topic,l.min],['w@2026-02-10','17:30','Вектори',60]);
 assert.equal(s.ledger(d,'2026-02-13 00:00','2026-02-28').lessons.find(x=>x.id==='w@2026-02-10').due,0);
}
// Damaged or foreign files are refused instead of being replaced by an empty list.
assert.throws(()=>s.decode('{}'));assert.throws(()=>s.decode('{"format":"MathBoard-students","version":2}'));
assert.throws(()=>s.put(d,'payments',{id:'z',sid:'a',date:'2026-02-30',amount:5,lid:''}));
assert.equal(s.endTime('23:30',60),'00:30');assert.equal(s.weekStart('2026-12-27'),'2026-12-21');
console.log('Students, weekly schedule, payments and merging are consistent.');
