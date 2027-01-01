/* "Put the solution in order": the lines of a ready solution are mixed up, the pupil drags them to their places.
   An exercise on the board keeps only its id, the order of the lines and whether it was checked; the text is here.
   Do not rename or remove an id, and do not reorder the lines of an exercise: saved lessons refer to them. */
(function(root){
'use strict';
const {gallery,wrap,fit,measureLine,keep,pencil,pencilAt}=typeof module==='object'&&module.exports?require('./find-error.js'):root.mbFindError;
const own=typeof module==='object'&&module.exports?require('./own-exercise.js'):root.mbOwnExercise;
const NAME='#1d4ed8',GOOD='#15803d',BAD='#b91c1c',INK='#0f172a',GREY='#475569',LINE='#cbd5e1';
const SANS='px "Segoe UI",system-ui,sans-serif',PAD=16,HEAD=38,SIZE=24,MARK=17,GAP=8,AGAIN=112,CHECK=122,FOOT=36;

// Formulas are written as in ref-cards.js. The lines stand here in their right order, and no other order is right. `skill` is the title of a topic in topic-tasks.js, as in find-error.js.
const exercises=[
{id:'square-and-difference',topic:'Формули скороченого множення',skill:'Формули скороченого множення',ask:'Спростити вираз',given:'(x+4)^2−(x−1)(x+1)',
 rows:['=x^2+2 · x · 4+4^2−(x^2−1^2)','=x^2+8x+16−(x^2−1)','=x^2+8x+16−x^2+1','=8x+17'],
 why:'Спочатку формули, потім обчислення, далі розкриваємо дужки з мінусом і зводимо подібні доданки.'},
{id:'square-of-difference',topic:'Формули скороченого множення',skill:'Формули скороченого множення',ask:'Спростити вираз',given:'(2a−3)^2+12a',
 rows:['=(2a)^2−2 · 2a · 3+3^2+12a','=4a^2−12a+9+12a','=4a^2+9'],
 why:'Спочатку записуємо формулу, потім обчислюємо кожен доданок і зводимо подібні.'},
{id:'factor-difference',topic:'Формули скороченого множення',skill:'Розкладання на множники',ask:'Розкласти на множники',given:'3x^2−12',
 rows:['=3(x^2−4)','=3(x^2−2^2)','=3(x−2)(x+2)'],
 why:'Спочатку виносимо спільний множник, а вже потім шукаємо формулу.'},
{id:'factor-square',topic:'Формули скороченого множення',skill:'Розкладання на множники',ask:'Розкласти на множники',given:'x^3+6x^2+9x',
 rows:['=x(x^2+6x+9)','=x(x^2+2 · x · 3+3^2)','=x(x+3)^2'],
 why:'Після винесення x у дужках видно квадрат суми.'},
{id:'cancel-common',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Скоротити дріб',given:'{x^2−9|x^2+3x}',
 rows:['={x^2−3^2|x(x+3)}','={(x−3)(x+3)|x(x+3)}','={x−3|x}'],
 why:'Скорочуємо лише тоді, коли чисельник і знаменник розкладено на множники.'},
{id:'cancel-square',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Скоротити дріб',given:'{a^2−10a+25|a^2−25}',
 rows:['={a^2−2 · a · 5+5^2|a^2−5^2}','={(a−5)^2|(a−5)(a+5)}','={a−5|a+5}'],
 why:'У чисельнику квадрат різниці, у знаменнику різниця квадратів. Спільний множник a − 5.'},
{id:'subtract-same',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Виконати віднімання',given:'{7x+1|x+1}−{2x−4|x+1}',
 rows:['={7x+1−(2x−4)|x+1}','={7x+1−2x+4|x+1}','={5x+5|x+1}','={5(x+1)|x+1}','=5'],
 why:'Чисельник після мінуса беремо в дужки. Наприкінці виносимо спільний множник і скорочуємо.'},
{id:'subtract-numbers',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Виконати віднімання',given:'{x+3|2}−{x−1|5}',
 rows:['={5(x+3)|10}−{2(x−1)|10}','={5(x+3)−2(x−1)|10}','={5x+15−2x+2|10}','={3x+17|10}'],
 why:'Спільний знаменник 10. Чисельники множимо на додаткові множники 5 і 2, далі розкриваємо дужки.'},
{id:'add-fractions',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Виконати додавання',given:'{3|x}+{2|x−4}',
 rows:['={3(x−4)|x(x−4)}+{2x|x(x−4)}','={3(x−4)+2x|x(x−4)}','={3x−12+2x|x(x−4)}','={5x−12|x(x−4)}'],
 why:'Спільний знаменник, один дріб, дужки, подібні доданки.'},
{id:'subtract-fractions',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Виконати віднімання',given:'{2|x−3}−{12|x^2−9}',
 rows:['={2|x−3}−{12|(x−3)(x+3)}','={2(x+3)−12|(x−3)(x+3)}','={2x−6|(x−3)(x+3)}','={2(x−3)|(x−3)(x+3)}','={2|x+3}'],
 why:'Спочатку розкладаємо знаменник, щоб знайти спільний. Наприкінці перевіряємо, чи дріб скорочується.'},
{id:'multiply-fractions',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Виконати множення',given:'{x^2−4|6x} · {3x^2|x+2}',
 rows:['={(x^2−4) · 3x^2|6x(x+2)}','={(x−2)(x+2) · 3x^2|6x(x+2)}','={(x−2) · 3x^2|6x}','={x(x−2)|2}'],
 why:'Записуємо один дріб, розкладаємо на множники і скорочуємо крок за кроком.'},
{id:'divide-fractions',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Виконати ділення',given:'{a+1|a^2}:{a^2−1|a}',
 rows:['={a+1|a^2} · {a|a^2−1}','={a(a+1)|a^2(a^2−1)}','={a(a+1)|a^2(a−1)(a+1)}','={1|a(a−1)}'],
 why:'Ділення замінюємо множенням на обернений дріб, далі розкладаємо на множники і скорочуємо.'},
{id:'equation-one-fraction',topic:'Рівняння',skill:'Лінійні рівняння',ask:'Розв’язати рівняння, x ≠ 1',given:'{2x+3|x−1}=3',equation:true,
 rows:['2x+3=3(x−1)','2x+3=3x−3','3+3=3x−2x','x=6'],
 why:'Число 6 підходить, бо при x = 6 знаменник не дорівнює нулю.'},
{id:'equation-two-fractions',topic:'Рівняння',skill:'Лінійні рівняння',ask:'Розв’язати рівняння, x ≠ −2, x ≠ 0',given:'{5|x+2}={3|x}',equation:true,
 rows:['5x=3(x+2)','5x=3x+6','5x−3x=6','2x=6','x=3'],
 why:'Перший крок: добуток крайніх членів пропорції дорівнює добутку середніх.'},
{id:'powers-letters',topic:'Степені',skill:'Степінь із цілим показником',ask:'Спростити вираз',given:'(a^3)^4 · a^{−5}:a^4',
 rows:['=a^{12} · a^{−5}:a^4','=a^{12−5}:a^4','=a^{7−4}','=a^3'],
 why:'Степінь степеня: показники множимо. Множення: додаємо. Ділення: віднімаємо.'},
{id:'powers-one-base',topic:'Степені',skill:'Степінь з натуральним показником',ask:'Обчислити',given:'{2^7 · 8^2|4^5}',
 rows:['={2^7 · (2^3)^2|(2^2)^5}','={2^7 · 2^6|2^{10}}','=2^{13−10}','=2^3','=8'],
 why:'Спочатку зводимо всі степені до однієї основи 2.'},
{id:'powers-monomial',topic:'Степені',skill:'Степінь з натуральним показником',ask:'Спростити вираз',given:'(3x^2y)^2 · 2xy^3',
 rows:['=3^2 · (x^2)^2 · y^2 · 2xy^3','=9x^4y^2 · 2xy^3','=18x^5y^5'],
 why:'До степеня підносимо кожен множник у дужках, а потім додаємо показники однакових букв.'},
{id:'powers-negative',topic:'Степені',skill:'Степінь із цілим показником',ask:'Обчислити',given:'6 · 3^{−2}+3^0',
 rows:['=6 · {1|3^2}+1','=6 · {1|9}+1','={2|3}+1','={5|3}'],
 why:'Від’ємний показник дає обернений дріб, а нульовий дає 1.'},
{id:'powers-standard',topic:'Степені',skill:'Степінь із цілим показником',ask:'Записати в стандартному вигляді',given:'(4 · 10^5) · (6 · 10^{−2})',
 rows:['=4 · 6 · 10^{5−2}','=24 · 10^3','=2,4 · 10 · 10^3','=2,4 · 10^4'],
 why:'Числа множимо окремо, показники додаємо. 24 не менше від 10, тому записуємо його як 2,4 · 10.'},
{id:'root-minus-squares',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Обчислити',given:'(‒4)^2−3 · (‒2)^2+1',
 rows:['=16−3 · 4+1','=16−12+1','=4+1','=5'],
 why:'Спочатку квадрати, потім множення, а вже тоді віднімання й додавання.'},
{id:'root-powers',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Обчислити',given:'(2√3)^2−√49',
 rows:['=2^2 · (√3)^2−√49','=4 · 3−7','=12−7','=5'],
 why:'До квадрата підносимо і число 2, і корінь. Далі множимо й віднімаємо.'},
{id:'root-equation',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Розв’язати рівняння',given:'√(2x−1)=5',equation:true,
 rows:['2x−1=5^2','2x−1=25','2x=26','x=13'],
 why:'Спочатку підносимо до квадрата обидві частини. Перевірка: під коренем 2 · 13 − 1 = 25.'},
{id:'root-decimal-fraction',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Обчислити',given:'√0,25+√{9|4}',
 rows:['=0,5+{3|2}','=0,5+1,5','=2'],
 why:'Добуваємо кожен корінь окремо, записуємо дріб десятковим і додаємо.'},
{id:'root-product-quotient',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Обчислити',given:'√3 · √12−{√50|√2}',
 rows:['=√(3 · 12)−√{50|2}','=√36−√25','=6−5','=1'],
 why:'Окремо корені не добуваються, тому збираємо числа під один корінь.'},
{id:'root-like-terms',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Спростити вираз',given:'√75+√12−√3',
 rows:['=√(25 · 3)+√(4 · 3)−√3','=5√3+2√3−√3','=7√3−√3','=6√3'],
 why:'Виносимо множники з-під кореня, а потім зводимо подібні доданки зліва направо.'},
{id:'root-denominator',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Спростити вираз',given:'{10|√5}−√5',
 rows:['={10 · √5|√5 · √5}−√5','={10√5|5}−√5','=2√5−√5','=√5'],
 why:'Чисельник і знаменник множимо на √5, скорочуємо і зводимо подібні доданки.'},
{id:'root-bring-in',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Внести множник під корінь',given:'6√{1|3}',
 rows:['=√(6^2) · √{1|3}','=√(36 · {1|3})','=√12'],
 why:'Множник записуємо як корінь із його квадрата, а потім множимо під одним коренем.'},
{id:'root-conjugates',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Обчислити',given:'(√6−1)(√6+1)−√16',
 rows:['=(√6)^2−1^2−√16','=6−1−4','=1'],
 why:'Спочатку формула різниці квадратів, потім обчислення.'},
{id:'quadratic-take-out',topic:'Квадратні рівняння',skill:'Квадратні рівняння',ask:'Розв’язати рівняння',given:'2x^2=10x',equation:true,
 rows:['2x^2−10x=0','2x(x−5)=0','2x=0; x−5=0','x=0; x=5'],
 why:'Переносимо все ліворуч, виносимо множник, прирівнюємо кожен множник до нуля. На x не ділимо.'},
{id:'quadratic-larger-root',topic:'Квадратні рівняння',skill:'Квадратні рівняння',ask:'Більший корінь рівняння 2x² − 5x + 2 = 0',given:'{5+√(5^2−4 · 2 · 2)|2 · 2}',
 rows:['={5+√(25−16)|4}','={5+√9|4}','={5+3|4}','=2'],
 why:'Спочатку дискримінант під коренем, потім корінь, а ділимо наприкінці.'},
{id:'quadratic-standard-form',topic:'Квадратні рівняння',skill:'Квадратні рівняння',ask:'Розв’язати рівняння',given:'(x+1)^2=3x+7',equation:true,
 rows:['x^2+2x+1=3x+7','x^2+2x+1−3x−7=0','x^2−x−6=0','x=‒2; x=3'],
 why:'Розкриваємо дужки, переносимо все ліворуч, зводимо подібні доданки і лише тоді шукаємо корені.'},
{id:'vieta-build-equation',topic:'Квадратні рівняння',skill:'Теорема Вієта',ask:'Рівняння з цілими коефіцієнтами',given:'[x−{1|2}](x−3)=0',equation:true,
 rows:['x^2−3x−{1|2}x+{3|2}=0','x^2−{7|2}x+{3|2}=0','2x^2−7x+3=0'],
 why:'Розкриваємо дужки, зводимо подібні доданки, а наприкінці множимо все на 2.'},
{id:'vieta-split-middle',topic:'Квадратні рівняння',skill:'Теорема Вієта',ask:'Розв’язати рівняння',given:'x^2+3x−18=0',equation:true,
 rows:['x^2+6x−3x−18=0','x(x+6)−3(x+6)=0','(x−3)(x+6)=0','x=3; x=‒6'],
 why:'Числа 6 і −3 дають суму 3 і добуток −18. Тому 3x записуємо як 6x − 3x і групуємо.'},
{id:'trinomial-cancel',topic:'Квадратні рівняння',skill:'Розкладання на множники',ask:'Скоротити дріб',given:'{x^2+x−6|x^2−4}',
 rows:['={(x−2)(x+3)|x^2−4}','={(x−2)(x+3)|(x−2)(x+2)}','={x+3|x+2}'],
 why:'Корені чисельника 2 і −3, знаменник це різниця квадратів. Спільний множник x − 2.'},
{id:'biquadratic-steps',topic:'Квадратні рівняння',skill:'Квадратні рівняння',ask:'Розв’язати рівняння',given:'x^4−3x^2−4=0',equation:true,
 rows:['(x^2−4)(x^2+1)=0','x^2=4; x^2=‒1','x^2=4','x=‒2; x=2'],
 why:'Якщо x² = t, то t = 4 або t = −1. Квадрат не буває від’ємним, тому лишається x² = 4.'},
{id:'rational-extra-root',topic:'Квадратні рівняння',skill:'Квадратні рівняння',ask:'Розв’язати рівняння, x ≠ 1',given:'{x^2+2x|x−1}={3|x−1}',equation:true,
 rows:['x^2+2x=3','x^2+2x−3=0','x=‒3; x=1','x=‒3'],
 why:'Прирівнюємо чисельники, розв’язуємо рівняння, а число 1 відкидаємо: знаменник стане нулем.'},
{id:'quadratic-rectangle',topic:'Квадратні рівняння',skill:'Квадратні рівняння',ask:'Сторона прямокутника, x > 0',given:'x(x+3)=40',equation:true,
 rows:['x^2+3x=40','x^2+3x−40=0','x=‒8; x=5','x=5'],
 why:'Площа 40, одна сторона на 3 більша за другу. Від’ємне число стороною бути не може.'},
{id:'rational-to-quadratic',topic:'Квадратні рівняння',skill:'Квадратні рівняння',ask:'Розв’язати рівняння, x ≠ 0',given:'{8|x}=x+2',equation:true,
 rows:['8=x(x+2)','8=x^2+2x','x^2+2x−8=0','x=‒4; x=2'],
 why:'Множимо обидві частини на x, розкриваємо дужки, переносимо все в один бік. Нуля серед коренів немає.'}
];
// An exercise of the teacher comes whole instead of an id (own-exercise.js).
const find=id=>typeof id==='object'?own.exercise('order',id):exercises.find(e=>e.id===id)||null;
const answer=id=>find(id)?.rows.map((_,i)=>i+1)||[];
// The order kept on the board; a damaged one is replaced by an order that is surely wrong.
function order(ex,value){
 const right=ex.rows.map((_,i)=>i+1),ok=Array.isArray(value)&&value.length===right.length&&right.every(n=>value.includes(n));
 return ok?[...value]:[...right.slice(1),1];
}
// How many lines from the top already stand in their places.
const ready=rows=>{const i=rows.findIndex((n,k)=>n!==k+1);return i<0?rows.length:i};
const solved=rows=>ready(rows)===rows.length;
// For the warm-up: a wrong order that was checked stays a mistake after it is corrected; null until something is checked.
const result=(ex,value,checked,missed)=>missed?false:checked?solved(order(ex,value)):null;
function shuffle(id,random=Math.random){
 const rows=answer(id);if(rows.length<2)return rows;
 // The first line is never at once in its place, so there is always something to think about.
 do for(let i=rows.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[rows[i],rows[j]]=[rows[j],rows[i]]}while(rows[0]===1);
 return rows;
}
function move(rows,row,to){const rest=rows.filter(n=>n!==row);rest.splice(to,0,row);return rest}
function message(rows,checked){
 if(!checked)return 'Розставте рядки по порядку, тягніть за ≡';
 const n=ready(rows);
 if(n===rows.length)return 'Так, порядок правильний!';
 return n?(n===1?'Перший рядок на місці. ':'Перші '+n+(n>4?' рядків':' рядки')+' на місці. ')+'Далі інший порядок.':'Першим має бути інший рядок.';
}
// What a button of the exercise does: null when nothing.
function press(id,value,checked,button){
 const ex=find(id);if(!ex)return null;
 const rows=order(ex,value);
 if(button==='again')return {rows:shuffle(id),checked:false};
 return button==='check'&&!checked?{rows,checked:true}:null;
}

const plans=new Map();
function layout(c,ex,formula){
 if(plans.has(ex.id))return plans.get(ex.id);
 const measure=text=>measureLine(c,ex,text,formula);
 const given=measure(ex.given),rows=ex.rows.map(text=>{const m=measure(text);return {m,h:Math.max(2*MARK+8,m.a+m.d+12)}}),left=PAD+2*MARK+12;
 c.save();
 c.font='bold 17'+SANS;const title=c.measureText('Склади розв’язок').width;c.font='14'+SANS;
 const w=Math.ceil(Math.max(480,title+(ex.own?44+Math.max(AGAIN,c.measureText(ex.ask).width):c.measureText(ex.ask).width)+2*PAD+24,left+Math.max(...rows.map(r=>r.m.w))+PAD+34,given.w+2*PAD));
 given.base=HEAD+12+given.a;
 const top=given.base+given.d+10,foot=top+rows.reduce((s,r)=>s+r.h+GAP,0)+2;
 c.font='15'+SANS;const why=ex.why?wrap(c,ex.why,w-2*PAD):[];
 c.restore();
 // A line with a fraction is taller.
 let deep=foot+FOOT-4;const whyBase=why.map(line=>{const extra=line.includes('/')?6:0;deep+=20+extra;const at=deep;deep+=extra;return at});
 const plan={w,h:Math.ceil(deep+14),given,rows,left,top,foot,why,whyBase,title:PAD+title};
 return keep(plans,ex.id,plan);
}
function size(c,id,formula){const ex=find(id);if(!ex)return null;const {w,h}=layout(c,ex,formula);return {w,h}}
// The top of every line, by its number, when the lines stand in this order.
function tops(plan,rows){let y=plan.top;const out={};for(const n of rows){out[n]=y;y+=plan.rows[n-1].h+GAP}return out}
// Where the held line would stand if it were let go now.
function held(plan,rows,box,drag){
 const f=fit(plan,box.x,box.y,box.w,box.h),h=plan.rows[drag.row-1].h;
 const y=Math.max(plan.top-10,Math.min(plan.foot-h+2,(drag.y-f.y)/f.k-drag.grab));
 let best=rows,near=Infinity;
 for(let i=0;i<rows.length;i++){const next=move(rows,drag.row,i),d=Math.abs(tops(plan,next)[drag.row]-y);if(d<near){near=d;best=next}}
 return {y,rows:best};
}
// The part of the exercise under the point; `mark` tells that it answers to the pen and the hand too.
function partAt(c,id,value,checked,box,p,formula,again=false){
 const ex=find(id);if(!ex)return null;
 const plan=layout(c,ex,formula),rows=order(ex,value),f=fit(plan,box.x,box.y,box.w,box.h),x=(p.x-f.x)/f.k,y=(p.y-f.y)/f.k,done=checked&&solved(rows);
 if(again&&pencilAt(ex,plan,x,y))return {button:'edit',mark:true};
 if(again&&checked&&y>=0&&y<=HEAD&&x>=plan.w-PAD-AGAIN&&x<=plan.w-PAD+6)return {button:'again',mark:true};
 if(done)return null;
 if(!checked&&y>=plan.foot-3&&y<=plan.foot+FOOT+3&&x>=PAD-4&&x<=PAD+CHECK+4)return {button:'check',mark:true};
 if(x<PAD-6||x>plan.w-PAD+6)return null;
 const at=tops(plan,rows),row=rows.find(n=>y>=at[n]-GAP/2&&y<=at[n]+plan.rows[n-1].h+GAP/2);
 return row?{row,grab:y-at[row],mark:x<=plan.left-2}:null;
}
function drop(c,id,value,checked,box,formula,drag){
 const ex=find(id);if(!ex)return null;
 const rows=order(ex,value),next=held(layout(c,ex,formula),rows,box,drag).rows;
 return next.join()===rows.join()||checked&&solved(rows)?null:{rows:next,checked:false};
}

function draw(c,id,value,checked,{x,y,w,h},formula,again=false,drag=null){
 const ex=find(id),plan=ex&&layout(c,ex,formula),f=plan?fit(plan,x,y,w,h):{k:1},r=Math.min(12*f.k,w/4,h/4);
 c.save();c.setLineDash([]);c.textBaseline='alphabetic';c.textAlign='left';
 c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle='#ffffff';c.fill();c.clip();
 if(plan){
  c.fillStyle='#e0ecff';c.fillRect(x,y,w,f.y-y+HEAD*f.k);
  c.translate(f.x,f.y);c.scale(f.k,f.k);
  const put=(m,px,base,color)=>{c.fillStyle=c.strokeStyle=color;c.lineWidth=m.f/16;root.mbRefCards.paint(c,m,px,base,m.f,formula)};
  const words=(text,px,base,color,font)=>{c.fillStyle=color;c.font=font+SANS;c.fillText(text,px,base)};
  let rows=order(ex,value);if(drag&&!rows.includes(drag.row))drag=null;
  const lift=drag&&held(plan,rows,{x,y,w,h},drag);if(lift){rows=lift.rows;checked=false}
  const n=ready(rows),done=checked&&solved(rows),at=tops(plan,rows);
  words('Склади розв’язок',PAD,25,NAME,'bold 17');
  if(again)pencil(c,ex,plan);
  if(again&&checked){
   c.beginPath();c.roundRect(plan.w-PAD-AGAIN,6,AGAIN,HEAD-12,7);c.fillStyle='#ffffff';c.fill();c.strokeStyle=NAME;c.lineWidth=1;c.stroke();
   c.textAlign='center';words('↺ Спочатку',plan.w-PAD-AGAIN/2,24,NAME,'600 14');
  }else{c.textAlign='right';words(ex.ask,plan.w-PAD,25,GREY,'14')}
  c.textAlign='left';put(plan.given,PAD,plan.given.base,INK);
  const line=(row,top,up)=>{
   const {m,h:tall}=plan.rows[row-1],i=rows.indexOf(row),good=checked&&i<n,bad=checked&&i===n,my=top+tall/2,mx=PAD+4+MARK,color=good?GOOD:bad?BAD:NAME;
   c.beginPath();c.roundRect(PAD,top,plan.w-2*PAD,tall,8);
   c.save();if(up){c.shadowColor='#0f172a55';c.shadowBlur=14*f.k;c.shadowOffsetY=4*f.k}
   c.fillStyle=good?'#ecfdf3':bad?'#fee2e2':up?'#eff6ff':'#f8fafc';c.fill();c.restore();
   c.strokeStyle=up?NAME:bad?BAD:'#dbe3ee';c.lineWidth=up||bad?1.8:1;c.stroke();
   if(done){
    c.beginPath();c.arc(mx,my,MARK-2,0,Math.PI*2);c.fillStyle=GOOD;c.fill();
    c.textAlign='center';words(String(row),mx,my+5.5,'#ffffff','bold 16');
   }else{
    c.strokeStyle=color;c.lineWidth=2.4;c.lineCap='round';c.beginPath();
    for(const d of [-6,0,6]){c.moveTo(mx-9,my+d);c.lineTo(mx+9,my+d)}c.stroke();
   }
   if(good||bad){c.textAlign='center';words(good?'✓':'✗',plan.w-PAD-18,my+7,color,'bold 20')}
   c.textAlign='left';put(m,plan.left,top+(tall+m.a-m.d)/2,INK);
  };
  if(lift){
   const {h:tall}=plan.rows[drag.row-1];c.beginPath();c.roundRect(PAD,at[drag.row],plan.w-2*PAD,tall,8);
   c.setLineDash([6,5]);c.strokeStyle=NAME;c.lineWidth=1.4;c.stroke();c.setLineDash([]);
  }
  for(const row of rows)if(row!==drag?.row)line(row,at[row]);
  let from=PAD;
  if(!checked){
   c.beginPath();c.roundRect(PAD,plan.foot,CHECK,FOOT,9);c.fillStyle=NAME;c.fill();
   c.textAlign='center';words('Перевірити',PAD+CHECK/2,plan.foot+23.5,'#ffffff','600 16');c.textAlign='left';from+=CHECK+12;
  }
  words(message(rows,checked),from,plan.foot+23,done?GOOD:checked?INK:GREY,checked?'600 15':'14');
  if(done)plan.why.forEach((text,i)=>words(text,PAD,plan.whyBase[i],INK,'15'));
  if(lift)line(drag.row,lift.y,true);
 }else{c.fillStyle=GREY;c.font='14'+SANS;c.textAlign='center';c.fillText('Оновіть сторінку, щоб побачити вправу',x+w/2,y+h/2,w-16)}
 c.restore();
 c.save();c.setLineDash([]);c.strokeStyle=LINE;c.lineWidth=1.4;c.beginPath();c.roundRect(x,y,w,h,r);c.stroke();c.restore();
}

const open=gallery({id:'mb-order-steps',title:'Склади розв’язок',exercises,kind:'order',caption:ex=>'Рядків: '+ex.rows.length,
 add:id=>root.mb19.addOrderSteps(id),preview:(...args)=>root.mb19.previewOrderSteps(...args)});
const api={exercises,find,answer,order,solved,result,shuffle,move,message,press,size,partAt,drop,draw,open};
if(typeof module==='object'&&module.exports)module.exports=api;else root.mbOrderSteps=api;
})(typeof window==='object'?window:globalThis);
