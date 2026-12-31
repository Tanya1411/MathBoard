// A solution line by line: which line is the first wrong one.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const api=createRequire(import.meta.url)('../public/step-check.js');
const run=(...rows)=>api.check(rows.map(expr=>({expr})));
const marks=(...rows)=>run(...rows).slice(1).map(m=>m.s).join(' ');
const is=(wanted,...rows)=>assert.equal(marks(...rows),wanted,rows.join('  |  ')+'  '+JSON.stringify(run(...rows).map(m=>m.note)));

// Fractions with a variable
is('ok ok bad','(x^2-16)/(x^2+4x)','=((x-4)(x+4))/(x(x+4))','=(x-4)/x','=-4');
is('ok ok','5/x+3/(2x)','=10/(2x)+3/(2x)','=13/(2x)');
is('bad after after','5/x+3/(2x)','=8/(3x)','=8/(3x)','13/(2x)');
is('ok ok ok','a/(a-b)-b/(a+b)','(a(a+b)-b(a-b))/((a-b)(a+b))','(a^2+ab-ab+b^2)/(a^2-b^2)','(a^2+b^2)/(a^2-b^2)');
is('bad','a/(a-b)-b/(a+b)','(a^2+ab-ab-b^2)/(a^2-b^2)');
is('ok ok','x^2/3 : x/6','x^2/3 * 6/x','2x');
is('ok','12a^3:4a','3a^2');
is('ok ok','(2a/b)^3','8a^3/b^3','8a³ : b³');
is('ok ok bad','x^-2*x^5','x^(-2+5)','x³','x^-3');
is('ok','(1/x+1/y):(x+y)','1/(xy)');
is('ok','х^2-4','(x-2)(X+2)');            // Cyrillic х and a capital from the phone
is('ok','0,5x+1/2','(x+1)/2');
is('ok','x^2+2x = ','x(x+2) = x^2+2x');
is('ok','(x^2-9)/(x-3)','x+3, x≠3');
is('bad','(x^2-9)/(x-3)','x+3, x≠-3');
assert.match(run('10/(6x)','5/3x')[1].note,/дужки/);
assert.match(run('(x+5)^2','x^2+25')[1].note,/x = 2: рядок 1 дорівнює 49, а цей 29/);

// Equations, also with a variable below the line
is('ok ok ok','3(x-2)=2x+5','3x-6=2x+5','x=5+6','x=11');
is('ok bad after','3(x-2)=2x+5','3x-6=2x+5','x=5-6','x=-1');
is('ok ok','(x^2-9)/(x-3)=0','x^2-9=0, x-3≠0','x=-3');
is('warn warn ok','(x^2-9)/(x-3)=0','x^2-9=0','x=3 або x=-3','x=-3');
is('ok ok ok ok','x^2=3x','x(x-3)=0','x=0 або x-3=0','x1=0; x2=3','Відповідь: 0; 3');
is('bad','x^2=3x','x=3');
assert.match(run('(x^2-9)/(x-3)=0','x=3')[1].note,/знаменник дорівнює нулю/);
is('ok','x^2-9=0','x=3; -3');
is('ok','x^2=2','2x^2-4=0');
is('ok','x^2+1=0','коренів немає');
is('bad','x^2+1=0','x=1');
is('ok','x^3+x=0','x=0');
is('ok bad','2/(x-1)=3/(x+1)','2(x+1)=3(x-1)','x=1');
is('ok ok','2/(x-1)=3/(x+1)','2x+2=3x-3','x=5');
is('ok bad','2(x+1)=2x+2','x — будь-яке число','коренів немає');
is('warn ok','x/x=1','x — будь-яке число','x≠0');
is('ok','x=1,5','2x=3');
is('bad','x-5=0','y=5');
assert(run('2x=6','x=3')[1].done&&!run('2x=6','x-3=0')[1].done);
assert(!run('(x^2-9)/(x-3)=0','x=3 або x=-3')[1].done);
is('ok unknown','2x+y=4','4x+2y=8','y=4-3x');

// What the board cannot read is said in words and does not stop the check
is('unknown ok','2x=6','2x==','x=3');
for(const [text,note] of [['x2',/через \^/],['(x+1',/дужки/],['x+',/не закінчено/],['1/(x-x)',/нулю/],['√4',/Корені/],['2 3',/бракує/],['x>2',/Нерівності/],['5/()',/Порожні/],['x)',/Зайва/],['ы+1',/символ/],['x^y',/Показник/]])assert.throws(()=>api.read(text),note,text);
assert.equal(run('')[0].s,'unknown');
assert.equal(run('x^20*(x+1)^20*(y+1)^20*(a+b+c)^20','1')[0].s,'unknown');

// Lessons saved by the former journal open as they were
const old=api.norm({rows:[{expr:'3(x-2)=2x+5',reason:'Вихідне рівняння'},{expr:'3x-6=2x+5',reason:'Розкрили дужки'},{expr:7}],hide:true,extra:1});
assert.deepEqual(old,{rows:[{expr:'3(x-2)=2x+5'},{expr:'3x-6=2x+5',reason:'Розкрили дужки'}],hide:true});
console.log('Solution line by line: OK');
