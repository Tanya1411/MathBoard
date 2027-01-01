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
for(const [text,note] of [['x2',/через \^/],['(x+1',/дужки/],['x+',/не закінчено/],['1/(x-x)',/нулю/],['√(0-4)',/від’ємне/],['√-4',/дужки/],['√',/Після √/],['√x^2',/дужки/],['∛8',/квадратні/],['|x',/модуля/],['1/(√4-2)',/нулю/],['1/(√3*√3-3)',/нулю/],['2 3',/бракує/],['x>',/обидві/],['1<x>2',/напрямом/],['x∈(5;2)',/ліворуч/],['x∈[-∞;2)',/кругла/],['x>y',/однією/],['ОДЗ: x>0',/завдання/],['5/()',/Порожні/],['x)',/Зайва/],['ы+1',/символ/],['x^y',/Показник/]])assert.match(run(text)[0].note,note,text);
assert.equal(run('')[0].s,'unknown');
assert.equal(run('x^20*(x+1)^20*(y+1)^20*(a+b+c)^20','1')[0].s,'unknown');

// Square roots
is('ok ok bad','√48+√12','4√3+2√3','6√3','√60');
is('ok','√50-√8','3√2');
is('ok ok','1/(√3-1)','(√3+1)/((√3-1)(√3+1))','(√3+1)/2');
is('ok bad','(√5-2)^2','9-4√5','1');
is('ok','√(7+4√3)','2+√3');
is('bad','√(9+16)','3+4');
is('ok','sqrt(0,25)·√(4/9)','1/3');
is('ok','6/√2','3√2');
is('bad','√(x^2)','x');
assert.match(run('√(x^2)','x')[1].note,/\|a\|/);
is('ok','√(x^2)','|x|');
is('ok','√(x^2), x≥0','x');
is('ok bad','√(x^2); x<0','-x','x');
is('ok ok','(x-5)/(√x+√5)','(√x-√5)(√x+√5)/(√x+√5)','√x-√5');
is('ok bad','(a-b)/(√a-√b)','√a+√b','√a-√b');
is('ok','√(a^2b)','|a|√b');
is('warn','x','(√x)^2');
is('ok','√(50a), a≥0','5√(2a)');
is('ok','√((x-100)^2)','|x-100|');
is('bad','√((x-100)^2)','100-x');
is('ok bad','√(x-3)','√(x-3), x≥3','√(x-3), x≠5');
is('ok','√x/x','1/√x');
// Equations with roots, modulus, roots as answers
is('ok ok','x^2=5','x=±√5','x=√5 або x=-√5');
is('ok ok','x^2=5','x=√5; -√5','x1=√5; x2=-√5');
is('bad','x^2=5','x=√5');
is('ok ok','x^2-2x-4=0','x=(2±√20)/2','x=1±√5');
is('bad','x^2-2x-4=0','x=1±√3');
is('ok ok','√(x-1)=3','x-1=9','x=10');
is('warn warn ok','√(x+2)=x','x+2=x^2','x=2; x=-1','x=2');
is('bad','√(x+2)=x','x=-1');
is('ok','√(x+2)=x','x+2=x^2, x≥0');
is('ok','√(x+2)=x','x=2 або x=-1, x≥0');
is('bad','√(x+2)=x','x+2=x^2+1');
is('warn warn ok','√(2x-1)=x-2','2x-1=x^2-4x+4','x=1; x=5','x=5');
is('ok','√x=-3','коренів немає');
is('bad','√x=-3','x=9');
is('ok ok','√(x+5)-√x=1','x+5=1+2√x+x','x=4');
is('ok ok','|x-1|=3','x-1=3 або x-1=-3','x=4; -2');
is('ok','√(x^2)=x','x≥0');
is('ok ok bad','1/√(x-2)=1','ОДЗ: x>2','x=3','ОДЗ: x≥2');
is('ok ok','(x^2-9)/(x-3)=0','ОДЗ: x≠3','x=-3');
is('unknown ok','√(x+2)=x','x≥0','x=2');
assert(run('x^2=5','x=±√5')[1].done);
// Inequalities
is('ok ok ok ok','2x-3>5','2x>8','x>4','4<x','x∈(4;+∞)');
is('ok bad','-2x<6','-x<3','x<-3');
assert.match(run('-2x<6','x<-3')[1].note,/від’ємне число/);
assert.match(run('2x≥8','x>4')[1].note,/крайні/);
is('ok ok ok','x^2-5x+6>0','(x-2)(x-3)>0','x=2; x=3','x<2 або x>3');
is('ok','x^2-5x+6>0','(-∞;2)∪(3;+∞)');
is('ok','x^2-5x+6>0','x∈(-∞;2)U(3;+∞)');
is('bad','x^2-5x+6>0','x<2; x>3');
assert.match(run('x^2-5x+6>0','x<2; x>3')[1].note,/або/);
is('ok ok','x^2<5','-√5<x<√5','(-√5;√5)');
is('ok ok bad','-1<2x+3<=5','-4<2x≤2','-2<x≤1','[-2;1]');
is('ok ok','x+1>0; 2x<6','x>-1; x<3','(-1;3)');
is('warn bad','(x-1)/(x-3)>=0','(x-1)(x-3)>=0','x≤1 або x≥3');
is('ok','(x-1)/(x-3)>=0','x≤1 або x>3');
is('ok','x^2+1<0','розв’язків немає');
is('ok','x^2+1>0','x — будь-яке число');
is('ok','x^2≤0','x∈{0}');
is('ok ok','√(x-1)<3','0≤x-1<9','1≤x<10');
is('warn bad','√(x-1)<3','x-1<9','x<10');
is('ok','|x|<2','-2<x<2');
is('bad','x^2≤4','x≤2');
is('ok','(x-2)^2(x-5)≥0','x=2 або x≥5');
is('bad','1/x<1','x>1');
is('unknown','x^2>4','x=5');
assert(run('2x>8','x>4')[1].done&&!run('2x>8','2x-8>0')[1].done&&!run('x>4','x>4; x>3')[1].done);
// Systems
is('ok ok ok ok','2x+y=5; x-y=1','3x=6','x=2','y=2-1','(2;1)');
is('ok bad','2x+y=5; x-y=1','y=5-2x; x-(5-2x)=1','x-5-2x=1');
is('bad','2x+y=5; x-y=1','(1;2)');
is('ok ok','{2x+y=5; x-y=1','4x+2y=10; x-y=1','x=2; y=1');
is('ok','x+y=3; 2x+2y=7','розв’язків немає');
is('ok ok','x+y=3; 2x+2y=6','x+y=3','безліч розв’язків');
is('ok ok ok ok','x+y=5; xy=6','y=5-x; x(5-x)=6','x^2-5x+6=0','x=2 або x=3','(2;3); (3;2)');
is('ok ok','x+y=5; xy=6','x1=2, y1=3; x2=3, y2=2','x=2, y=3 або x=3, y=2');
is('warn warn bad','x+y=5; xy=6','x=2','x=2; y=3','Відповідь: (2;3)');
is('ok','x^2+y^2=4; x=y','(√2;√2); (-√2;-√2)');
is('ok ok','√x+√y=5; x-y=5','x=9; y=4','(9; 4)');
is('ok','x+y+z=6; x-y=0; z=2','x=2; y=2; z=2');
is('ok','x+y=1,5; x-y=0,5','(1; 0,5)');
assert(run('x+y=5; xy=6','(2;3); (3;2)')[1].done==='Систему розв’язано'&&!run('2x+y=5; x-y=1','x=2')[1].done);
// Every picture is made of nodes that the painter knows
for(const [line,node] of [['√(x+1)','r'],['|x|','b'],['2x+y=5; x-y=1','s'],['x>1; x<5','s']])assert.equal(api.read(line).tree[0].t,node,line);
assert.notEqual(api.read('x^2=4; x=2').tree[0].t,'s');

// Lessons saved by the former journal open as they were
const old=api.norm({rows:[{expr:'3(x-2)=2x+5',reason:'Вихідне рівняння'},{expr:'3x-6=2x+5',reason:'Розкрили дужки'},{expr:7}],hide:true,extra:1});
assert.deepEqual(old,{rows:[{expr:'3(x-2)=2x+5'},{expr:'3x-6=2x+5',reason:'Розкрили дужки'}],hide:true});
console.log('Solution line by line: OK');
