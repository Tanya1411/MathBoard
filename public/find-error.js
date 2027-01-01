/* "Find the mistake": a ready solution with one wrong line. The pupil taps the line on the board.
   An exercise on the board keeps only its id and the tapped lines; the text is here, so that a lesson file stays small.
   Do not rename or remove an id, and do not reorder the lines of an exercise: saved lessons refer to them. */
(function(root){
'use strict';
const NAME='#1d4ed8',GOOD='#15803d',BAD='#b91c1c',INK='#0f172a',GREY='#475569',LINE='#cbd5e1';
const SANS='px "Segoe UI",system-ui,sans-serif',PAD=16,HEAD=38,SIZE=24,MARK=17,GAP=8,AGAIN=112;

// Formulas are written as in ref-cards.js. `bad` is the number of the wrong line, `fix` is how it should look.
// Lines after the wrong one follow from it, so that there is exactly one mistake.
// `skill` is the title of a topic in topic-tasks.js: a mistake here brings tasks of that topic into the warm-up.
// `separate`: the lines are independent equalities, not one solution.
const exercises=[
{id:'sum-square-middle',topic:'Квадрат суми й різниці',skill:'Формули скороченого множення',ask:'Спростити вираз',given:'(x+5)^2+3x',
 rows:['=x^2+5^2+3x','=x^2+25+3x','=x^2+3x+25'],bad:1,fix:'=x^2+2 · x · 5+5^2+3x',
 why:'Квадрат суми має три доданки. Тут пропущено подвоєний добуток 2 · x · 5.'},
{id:'which-square',topic:'Квадрат суми й різниці',skill:'Формули скороченого множення',ask:'Чотири рівності, одна з них хибна',separate:true,
 rows:['(a+4)^2=a^2+8a+16','(b−3)^2=b^2−6b+9','(c+6)^2=c^2+36','(y−1)^2=y^2−2y+1'],bad:3,fix:'(c+6)^2=c^2+12c+36',
 why:'Квадрат суми не дорівнює сумі квадратів. Пропущено подвоєний добуток 2 · c · 6 = 12c.'},
{id:'sum-square-double',topic:'Квадрат суми й різниці',skill:'Формули скороченого множення',ask:'Спростити вираз',given:'(3a+2)^2−4',
 rows:['=(3a)^2+2 · 3a · 2+2^2−4','=9a^2+6a+4−4','=9a^2+6a'],bad:2,fix:'=9a^2+12a+4−4',
 why:'2 · 3a · 2 = 12a. Один множник 2 загублено.'},
{id:'sum-square-coefficient',topic:'Квадрат суми й різниці',skill:'Формули скороченого множення',ask:'Спростити вираз',given:'(2x+7)^2−28x',
 rows:['=(2x)^2+2 · 2x · 7+7^2−28x','=2x^2+28x+49−28x','=2x^2+49'],bad:2,fix:'=4x^2+28x+49−28x',
 why:'До квадрата підносимо і число 2, і букву x, тому (2x)² = 4x².'},
{id:'difference-square-sign',topic:'Квадрат суми й різниці',skill:'Формули скороченого множення',ask:'Спростити вираз',given:'(y−4)^2+8y',
 rows:['=y^2−2 · y · 4−4^2+8y','=y^2−8y−16+8y','=y^2−16'],bad:1,fix:'=y^2−2 · y · 4+4^2+8y',
 why:'У квадраті різниці мінус має лише подвоєний добуток. Квадрат другого числа завжди з плюсом.'},
{id:'minus-before-brackets',topic:'Квадрат суми й різниці',skill:'Формули скороченого множення',ask:'Спростити вираз',given:'5x^2−(x−3)^2',
 rows:['=5x^2−(x^2−6x+9)','=5x^2−x^2−6x+9','=4x^2−6x+9'],bad:2,fix:'=5x^2−x^2+6x−9',
 why:'Перед дужками стоїть мінус, тому знаки всіх доданків у дужках змінюємо на протилежні.'},
{id:'number-square',topic:'Квадрат суми й різниці',skill:'Формули скороченого множення',ask:'Обчислити зручним способом',given:'98^2',
 rows:['=(100−2)^2','=100^2−2 · 100 · 2+2^2','=10000−200+4','=9804'],bad:3,fix:'=10000−400+4',
 why:'2 · 100 · 2 = 400, а не 200.'},
{id:'product-order',topic:'Різниця квадратів',skill:'Формули скороченого множення',ask:'Спростити вираз',given:'(4−m)(4+m)+m^2',
 rows:['=m^2−4^2+m^2','=m^2−16+m^2','=2m^2−16'],bad:1,fix:'=4^2−m^2+m^2',
 why:'У різниці 4 − m першим стоїть число 4, тому від квадрата 4 віднімаємо квадрат m.'},
{id:'difference-not-square',topic:'Різниця квадратів',skill:'Розкладання на множники',ask:'Розкласти на множники',given:'2x^2−18',
 rows:['=2(x^2−9)','=2(x^2−3^2)','=2(x−3)^2'],bad:3,fix:'=2(x−3)(x+3)',
 why:'Різниця квадратів дорівнює добутку різниці й суми, а не квадрату різниці.'},
{id:'which-factoring',topic:'Різниця квадратів',skill:'Розкладання на множники',ask:'Чотири рівності, одна з них хибна',separate:true,
 rows:['x^2−49=(x−7)(x+7)','a^2+10a+25=(a+5)^2','y^2+16=(y+4)^2','9−b^2=(3−b)(3+b)'],bad:3,fix:'y^2+8y+16=(y+4)^2',
 why:'У квадраті суми є ще подвоєний добуток 8y. Сума квадратів y² + 16 за формулами на множники не розкладається.'},
{id:'sum-of-cubes',topic:'Куби',skill:'Розкладання на множники',ask:'Розкласти на множники',given:'x^4+8x',
 rows:['=x(x^3+8)','=x(x^3+2^3)','=x(x+2)(x^2+2x+4)'],bad:3,fix:'=x(x+2)(x^2−2x+4)',
 why:'У сумі кубів другий множник має знак мінус перед добутком: x² − 2x + 4.'},
{id:'cube-of-sum',topic:'Куби',skill:'Формули скороченого множення',ask:'Спростити вираз',given:'(a+2)^3−8',
 rows:['=a^3+3a^2 · 2+3a · 2^2+2^3−8','=a^3+6a^2+6a+8−8','=a^3+6a^2+6a'],bad:2,fix:'=a^3+6a^2+12a+8−8',
 why:'Спочатку підносимо до степеня, потім множимо: 3a · 2² = 3a · 4 = 12a.'},
{id:'equation-transfer',topic:'Рівняння',skill:'Лінійні рівняння',ask:'Розв’язати рівняння',given:'(x+2)^2−x^2=12',equation:true,
 rows:['x^2+4x+4−x^2=12','4x+4=12','4x=12+4','x=4'],bad:3,fix:'4x=12−4',
 why:'Коли переносимо доданок в іншу частину рівняння, змінюємо його знак. Тоді x = 2.'},
{id:'equation-denominator',topic:'Рівняння',skill:'Лінійні рівняння',ask:'Розв’язати рівняння, x ≠ 2',given:'{x+6|x−2}=3',equation:true,
 rows:['x+6=3x−2','6+2=3x−x','8=2x','x=4'],bad:1,fix:'x+6=3(x−2)',
 why:'Число 3 множимо на весь знаменник, тому x − 2 беремо в дужки. Тоді x = 6.'},
{id:'fraction-cancel',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Скоротити дріб',given:'{x^2−16|x^2+4x}',
 rows:['={(x−4)(x+4)|x(x+4)}','={x−4|x}','=−4'],bad:3,fix:'={x−4|x}',
 why:'Скорочувати можна лише множники. У чисельнику x є доданком, тому дріб (x − 4)/x уже нескоротний.'},
{id:'which-cancel',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Чотири рівності, одна з них хибна',separate:true,
 rows:['{3a|6b}={a|2b}','{x^2|x^5}={1|x^3}','{a+5|b+5}={a|b}','{4(x−1)|x(x−1)}={4|x}'],bad:3,fix:'{5a|5b}={a|b}',
 why:'Скорочувати можна лише спільний множник. У виразах a + 5 і b + 5 число 5 є доданком.'},
{id:'fraction-opposite',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Скоротити дріб',given:'{x^2−25|5−x}',
 rows:['={(x−5)(x+5)|5−x}','={(x−5)(x+5)|x−5}','=x+5'],bad:2,fix:'={(x−5)(x+5)|−(x−5)}',
 why:'5 − x = −(x − 5). Мінус загублено, а відповідь має бути −(x + 5).'},
{id:'fraction-subtract',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Виконати віднімання',given:'{5x|x−2}−{3x+4|x−2}',
 rows:['={5x−3x+4|x−2}','={2x+4|x−2}','={2(x+2)|x−2}'],bad:1,fix:'={5x−(3x+4)|x−2}',
 why:'Мінус стосується всього чисельника 3x + 4, тому беремо його в дужки. Тоді відповідь 2.'},
{id:'fraction-add',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Виконати додавання',given:'{2|x}+{3|x+1}',
 rows:['={2(x+1)+3|x(x+1)}','={2x+2+3|x(x+1)}','={2x+5|x(x+1)}'],bad:1,fix:'={2(x+1)+3x|x(x+1)}',
 why:'Знаменник другого дробу домножили на x, тож і чисельник 3 треба домножити на x.'},
{id:'fraction-factor',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Виконати додавання',given:'{3|2x}+{1|3x}',
 rows:['={9|6x}+{1|6x}','={10|6x}','={5|3x}'],bad:1,fix:'={9|6x}+{2|6x}',
 why:'6x : 3x = 2, тому чисельник другого дробу теж множимо на 2. Тоді відповідь 11/(6x).'},
{id:'fraction-divide',topic:'Раціональні дроби',skill:'Раціональні дроби',ask:'Виконати ділення',given:'{x^2|x+3}:{x|6}',
 rows:['={x^2|x+3} · {x|6}','={x^3|6(x+3)}','={x^3|6x+18}'],bad:1,fix:'={x^2|x+3} · {6|x}',
 why:'Щоб поділити на дріб, множимо на обернений до нього: x/6 перевертаємо.'},
{id:'power-multiply',topic:'Степені',skill:'Степінь з натуральним показником',ask:'Спростити вираз',given:'a^3 · a^4:a^2',
 rows:['=a^{12}:a^2','=a^{12−2}','=a^{10}'],bad:1,fix:'=a^7:a^2',
 why:'Під час множення степенів з однаковою основою показники додаємо, а не множимо: 3 + 4 = 7.'},
{id:'power-of-power',topic:'Степені',skill:'Степінь із цілим показником',ask:'Спростити вираз',given:'(a^2)^5 · a^{−4}',
 rows:['=a^7 · a^{−4}','=a^{7−4}','=a^3'],bad:1,fix:'=a^{10} · a^{−4}',
 why:'Під час піднесення степеня до степеня показники множимо: 2 · 5 = 10.'},
{id:'power-minus',topic:'Степені',skill:'Степінь з натуральним показником',ask:'Спростити вираз',given:'(‒2x^3)^2 · x',
 rows:['=(‒2)^2 · (x^3)^2 · x','=‒4x^6 · x','=‒4x^7'],bad:2,fix:'=4x^6 · x',
 why:'Парний степінь від’ємного числа додатний: (−2)² = 4.'},
{id:'power-negative',topic:'Степені',skill:'Степінь із цілим показником',ask:'Обчислити',given:'4 · 2^{−3}+1',
 rows:['=4 · (‒8)+1','=‒32+1','=‒31'],bad:1,fix:'=4 · {1|8}+1',
 why:'Від’ємний показник означає обернений дріб, а не від’ємне число: 2⁻³ = 1/8.'},
{id:'which-power',topic:'Степені',skill:'Степінь із цілим показником',ask:'Чотири рівності, одна з них хибна',separate:true,
 rows:['x^6:x^2=x^4','(3b)^2=9b^2','5^0=0','y^{−1}={1|y}'],bad:3,fix:'5^0=1',
 why:'Будь-яке число, крім нуля, у нульовому степені дорівнює 1.'},
{id:'power-standard',topic:'Степені',skill:'Степінь із цілим показником',ask:'Записати в стандартному вигляді',given:'(3 · 10^4) · (5 · 10^{−2})',
 rows:['=3 · 5 · 10^{4−2}','=15 · 10^2','=1,5 · 10'],bad:3,fix:'=1,5 · 10^3',
 why:'15 = 1,5 · 10, тому показник збільшуємо на 1: 10 · 10² = 10³.'},
{id:'root-minus-square',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Обчислити',given:'(‒6)^2−2 · (‒3)^2',
 rows:['=36−2 · (‒9)','=36+18','=54'],bad:1,fix:'=36−2 · 9',
 why:'Квадрат від’ємного числа додатний: (−3)² = 9. Тоді відповідь 18.'},
{id:'root-of-sum',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Обчислити',given:'√(9+16)+√4',
 rows:['=√9+√16+√4','=3+4+2','=9'],bad:1,fix:'=√25+√4',
 why:'Корінь із суми не дорівнює сумі коренів. Спочатку додаємо під коренем, тоді відповідь 7.'},
{id:'root-equation-square',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Розв’язати рівняння',given:'√(x+4)=3',equation:true,
 rows:['x+4=3','x=3−4','x=−1'],bad:1,fix:'x+4=3^2',
 why:'До квадрата підносимо обидві частини рівняння, число 3 теж. Тоді x = 5.'},
{id:'root-which-decimal',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Чотири рівності, одна з них хибна',separate:true,
 rows:['√49=7','√0,09=0,3','√1,6=0,4','√{4|9}={2|3}'],bad:3,fix:'√0,16=0,4',
 why:'0,4² = 0,16, а не 1,6. Число √1,6 ірраціональне.'},
{id:'root-of-square',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Обчислити',given:'√((‒5)^2)+√(4 · 25)',
 rows:['=‒5+√(4 · 25)','=‒5+2 · 5','=5'],bad:1,fix:'=5+√(4 · 25)',
 why:'Корінь не буває від’ємним: під ним стоїть 25, а корінь із 25 дорівнює 5. Тоді відповідь 15.'},
{id:'root-take-out',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Спростити вираз',given:'√50+√8',
 rows:['=√(25 · 2)+√(4 · 2)','=25√2+4√2','=29√2'],bad:2,fix:'=5√2+2√2',
 why:'З-під кореня виходить не 25, а корінь із 25, тобто 5. Тоді відповідь 7√2.'},
{id:'root-square-of-sum',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Спростити вираз',given:'(√3+2)^2−4√3',
 rows:['=(√3)^2+2^2−4√3','=3+4−4√3','=7−4√3'],bad:1,fix:'=(√3)^2+2 · √3 · 2+2^2−4√3',
 why:'Квадрат суми має три доданки. Пропущено подвоєний добуток, тому відповідь має бути 7.'},
{id:'root-which-bring-in',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Чотири рівності, одна з них хибна',separate:true,
 rows:['2√3=√12','5√2=√50','3√5=√15','4√3=√48'],bad:3,fix:'3√5=√45',
 why:'Під корінь множник 3 заходить у квадраті: 9 · 5 = 45.'},
{id:'root-denominator-square',topic:'Квадратні корені',skill:'Квадратні корені',ask:'Спростити вираз',given:'{6|√3}+√3',
 rows:['={6 · √3|√3 · √3}+√3','={6√3|9}+√3','={2√3|3}+√3'],bad:2,fix:'={6√3|3}+√3',
 why:'√3 · √3 = 3, а не 9. Тоді відповідь 3√3.'},
{id:'quadratic-lost-zero',topic:'Квадратні рівняння',skill:'Квадратні рівняння',ask:'Розв’язати рівняння',given:'3x^2=12x',equation:true,
 rows:['3x^2−12x=0','3x(x−4)=0','x−4=0','x=4'],bad:3,fix:'x=0; x−4=0',
 why:'Добуток дорівнює нулю, коли будь-який множник дорівнює нулю. Загубили корінь 0.'},
{id:'quadratic-discriminant-sign',topic:'Квадратні рівняння',skill:'Квадратні рівняння',ask:'D рівняння x² − 3x − 10 = 0',given:'(‒3)^2−4 · 1 · (‒10)',
 rows:['=9−4 · 1 · (‒10)','=9−40','=‒31'],bad:2,fix:'=9+40',
 why:'Мінус на мінус дає плюс. Дискримінант дорівнює 49, тому коренів два.'},
{id:'quadratic-move-sign',topic:'Квадратні рівняння',skill:'Квадратні рівняння',ask:'Розв’язати рівняння',given:'(x−2)^2=x+4',equation:true,
 rows:['x^2−4x+4=x+4','x^2−4x+4−x+4=0','x^2−5x+8=0'],bad:2,fix:'x^2−4x+4−x−4=0',
 why:'Кожен доданок, який переносимо, міняє знак, число 4 теж. Тоді корені 0 і 5.'},
{id:'vieta-middle-sign',topic:'Квадратні рівняння',skill:'Теорема Вієта',ask:'Рівняння з коренями −6 і 4',given:'(x+6)(x−4)=0',equation:true,
 rows:['x^2−4x+6x−6 · 4=0','x^2−2x−24=0','x^2=2x+24'],bad:2,fix:'x^2+2x−24=0',
 why:'Сума коренів −6 + 4 = −2, а біля x вона стоїть із протилежним знаком.'},
{id:'vieta-guess-sign',topic:'Квадратні рівняння',skill:'Теорема Вієта',ask:'Розв’язати рівняння',given:'x^2−8x+15=0',equation:true,
 rows:['(x−3)(x−5)=0','x−3=0; x−5=0','x=‒3; x=‒5'],bad:3,fix:'x=3; x=5',
 why:'Перевірка сумою: 3 + 5 = 8. Якби корені були від’ємні, сума була б −8.'},
{id:'trinomial-leading',topic:'Квадратні рівняння',skill:'Розкладання на множники',ask:'Скоротити дріб',given:'{2x^2−10x+12|x^2−9}',
 rows:['={(x−2)(x−3)|x^2−9}','={(x−2)(x−3)|(x−3)(x+3)}','={x−2|x+3}'],bad:1,fix:'={2(x−2)(x−3)|x^2−9}',
 why:'У розкладі тричлена попереду стоїть перший коефіцієнт, тут це 2.'},
{id:'biquadratic-half-roots',topic:'Квадратні рівняння',skill:'Квадратні рівняння',ask:'Розв’язати рівняння',given:'x^4−5x^2+4=0',equation:true,
 rows:['(x^2−1)(x^2−4)=0','x^2=1; x^2=4','x=1; x=2'],bad:3,fix:'x=‒1; x=1; x=‒2; x=2',
 why:'Кожне з рівнянь x² = 1 і x² = 4 має два корені, додатний і від’ємний.'},
{id:'rational-multiply-every',topic:'Квадратні рівняння',skill:'Квадратні рівняння',ask:'Розв’язати рівняння, x ≠ 0',given:'{12|x}+4=x',equation:true,
 rows:['12+4=x^2','x^2=16','x=‒4; x=4'],bad:1,fix:'12+4x=x^2',
 why:'На x множимо кожен доданок, число 4 теж. Тоді корені −2 і 6.'},
{id:'quadratic-motion-brackets',topic:'Квадратні рівняння',skill:'Квадратні рівняння',ask:'Розв’язати рівняння, x ≠ 0, x ≠ −10',given:'{60|x}−{60|x+10}=1',equation:true,
 rows:['60(x+10)−60x=x(x+10)','60x+10−60x=x(x+10)','x^2+10x−10=0'],bad:2,fix:'60x+600−60x=x(x+10)',
 why:'Число 60 множимо на обидва доданки в дужках. Тоді корені −30 і 20.'},
{id:'trinomial-which',topic:'Квадратні рівняння',skill:'Розкладання на множники',ask:'Чотири рівності, одна з них хибна',separate:true,
 rows:['(x−2)(x−3)=x^2−5x+6','(x+1)(x+4)=x^2+5x+4','(x−6)(x+1)=x^2+5x−6','2(x−1)(x+3)=2x^2+4x−6'],bad:3,fix:'(x−6)(x+1)=x^2−5x−6',
 why:'Корені 6 і −1, їхня сума 5, а біля x вона стоїть із протилежним знаком.'}
];
// An exercise of the teacher comes whole instead of an id (own-exercise.js).
const own=typeof module==='object'&&module.exports?require('./own-exercise.js'):root.mbOwnExercise;
const find=id=>typeof id==='object'?own.exercise('error',id):exercises.find(e=>e.id===id)||null;
// Lines tapped so far, in order, without anything a damaged file could bring.
function picks(ex,value){return Array.isArray(value)?[...new Set(value)].filter(n=>Number.isInteger(n)&&n>=1&&n<=ex.rows.length):[]}
const solved=(ex,value)=>picks(ex,value).includes(ex.bad);
// For the warm-up: right only when the first line tapped was the wrong one; null before the first tap.
const result=(ex,value)=>{const [first]=picks(ex,value);return first?first===ex.bad:null};
// The lines after one more tap, or null when the tap changes nothing. Tap 0 is the button of the teacher that starts again.
function pick(ex,value,n){
 const now=picks(ex,value);
 if(n===0)return now.length?[]:null;
 return now.includes(ex.bad)||now.at(-1)===n||!ex.rows[n-1]?null:[...now.filter(v=>v!==n),n];
}
const early=(ex,n)=>!ex.separate&&n>ex.bad;
function message(ex,value){
 const last=picks(ex,value).at(-1);
 if(!last)return ex.separate?'Натисніть на хибну рівність.':'Натисніть на рядок, у якому зроблено помилку.';
 if(solved(ex,value))return (ex.separate?'Так, хибна рівність ':'Так, помилка в рядку ')+ex.bad+(ex.fix?'. Правильно:':'.');
 if(ex.own&&early(ex,last))return 'Помилка з’явилася раніше, ніж у рядку '+last+'.';
 if(ex.separate)return 'Рівність '+last+' правильна. Шукайте далі.';
 return early(ex,last)?'Рядок '+last+' випливає з попереднього. Помилка з’явилася раніше.':'У рядку '+last+' помилки немає. Шукайте далі.';
}

function wrap(c,text,width){
 const lines=[''];
 // A formula inside the text is not torn at its signs.
 for(const word of text.replace(/ ([·=−+]) /g,'\u00a0$1\u00a0').split(' ')){
  const next=lines.at(-1)?lines.at(-1)+' '+word:word;
  if(lines.at(-1)&&c.measureText(next).width>width)lines.push(word);else lines[lines.length-1]=next;
 }
 return lines;
}
const plans=new Map();
// A long line of a teacher's exercise is drawn smaller, so that the exercise stays readable on a phone.
const WIDE=720;
function measureLine(c,ex,text,formula){
 const tree=ex.own?own.tree(text):root.mbRefCards.parse(text),at=f=>({f,...root.mbRefCards.pieces(c,tree,f,formula)}),m=at(SIZE);
 return ex.own&&m.w>WIDE?at(Math.max(12,SIZE*WIDE/m.w)):m;
}
const keep=(plans,id,plan)=>{if(plans.size>200)plans.clear();plans.set(id,plan);return plan};
// The pencil of the teacher stands after the title of an own exercise.
const pencilAt=(ex,plan,x,y)=>!!ex.own&&y>=0&&y<=HEAD&&x>=plan.title+4&&x<=plan.title+44;
function pencil(c,ex,plan){
 if(!ex.own)return;
 c.save();c.beginPath();c.roundRect(plan.title+10,6,28,HEAD-12,7);c.fillStyle='#ffffff';c.fill();c.strokeStyle=NAME;c.lineWidth=1;c.stroke();
 c.translate(plan.title+24,HEAD/2);c.rotate(Math.PI/4);c.lineWidth=1.5;c.lineJoin='round';c.beginPath();c.rect(-2.5,-8,5,11);c.moveTo(-2.5,3);c.lineTo(0,8);c.lineTo(2.5,3);c.moveTo(-2.5,-5);c.lineTo(2.5,-5);c.stroke();c.restore();
}
// The place for the explanation is kept from the start: the exercise does not jump when the mistake is found.
function layout(c,ex,formula){
 if(plans.has(ex.id))return plans.get(ex.id);
 const measure=text=>measureLine(c,ex,text,formula);
 const given=ex.given&&measure(ex.given),rows=ex.rows.map(measure),fix=ex.fix?measure(ex.fix):{w:0,a:0,d:-8},left=PAD+2*MARK+12;
 c.save();
 c.font='bold 17'+SANS;const title=PAD+c.measureText('Знайди помилку').width;c.font='14'+SANS;
 const w=Math.ceil(Math.max(440,ex.own?title+44+Math.max(AGAIN,c.measureText(ex.ask).width)+PAD+8:0,left+Math.max(...rows.map(m=>m.w))+PAD+34,(given?.w||0)+2*PAD,fix.w+2*PAD));
 let y=HEAD+8;
 if(given){given.base=y+given.a+4;y=given.base+given.d+10}
 const boxes=rows.map(m=>{const h=Math.max(2*MARK+8,m.a+m.d+12),box={y,h,m,base:y+(h+m.a-m.d)/2};y+=h+GAP;return box});
 c.font='15'+SANS;
 const why=ex.why?wrap(c,ex.why,w-2*PAD):[],foot=y+4,fixBase=foot+26+fix.a;
 c.restore();
 // A line with a fraction is taller.
 let deep=fixBase+fix.d+5;const whyBase=why.map(line=>{const extra=line.includes('/')?6:0;deep+=20+extra;const at=deep;deep+=extra;return at});
 const plan={w,h:Math.ceil(deep+13),given,boxes,left,foot,fix,fixBase,why,whyBase,title};
 return keep(plans,ex.id,plan);
}
function size(c,id,formula){const ex=find(id);if(!ex)return null;const {w,h}=layout(c,ex,formula);return {w,h}}
// The contents keep their shape and stand in the middle of the box.
function fit(plan,x,y,w,h){const k=Math.min(w/plan.w,h/plan.h);return {k,x:x+(w-plan.w*k)/2,y:y+(h-plan.h*k)/2}}

// Which line is under the point; `mark` tells that it is the round number of the line.
function lineAt(c,id,box,p,formula,again=false,teacher=false){
 const ex=find(id);if(!ex)return null;
 const plan=layout(c,ex,formula),f=fit(plan,box.x,box.y,box.w,box.h),x=(p.x-f.x)/f.k,y=(p.y-f.y)/f.k;
 if(teacher&&pencilAt(ex,plan,x,y))return {n:-1,mark:true,edit:true};
 if(again&&y>=0&&y<=HEAD&&x>=plan.w-PAD-AGAIN&&x<=plan.w-PAD+6)return {n:0,mark:true};
 if(x<PAD-6||x>plan.w-PAD+6)return null;
 const i=plan.boxes.findIndex(b=>y>=b.y-GAP/2&&y<=b.y+b.h+GAP/2);
 return i<0?null:{n:i+1,mark:x<=plan.left-4};
}

function draw(c,id,value,x,y,w,h,formula,again=false){
 const ex=find(id),plan=ex&&layout(c,ex,formula),f=plan?fit(plan,x,y,w,h):{k:1},r=Math.min(12*f.k,w/4,h/4);
 c.save();c.setLineDash([]);c.textBaseline='alphabetic';c.textAlign='left';
 c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle='#ffffff';c.fill();c.clip();
 if(plan){
  c.fillStyle='#e0ecff';c.fillRect(x,y,w,f.y-y+HEAD*f.k);
  c.translate(f.x,f.y);c.scale(f.k,f.k);
  const put=(m,px,base,color)=>{c.fillStyle=c.strokeStyle=color;c.lineWidth=m.f/16;root.mbRefCards.paint(c,m,px,base,m.f,formula)};
  const words=(text,px,base,color,font)=>{c.fillStyle=color;c.font=font+SANS;c.fillText(text,px,base)};
  words('Знайди помилку',PAD,25,NAME,'bold 17');
  if(again)pencil(c,ex,plan);
  const tried=picks(ex,value),done=tried.includes(ex.bad);
  if(again&&tried.length){
   c.beginPath();c.roundRect(plan.w-PAD-AGAIN,6,AGAIN,HEAD-12,7);c.fillStyle='#ffffff';c.fill();c.strokeStyle=NAME;c.lineWidth=1;c.stroke();
   c.textAlign='center';words('↺ Спочатку',plan.w-PAD-AGAIN/2,24,NAME,'600 14');
  }else{c.textAlign='right';words(ex.ask,plan.w-PAD,25,GREY,'14')}
  c.textAlign='left';
  if(plan.given)put(plan.given,PAD,plan.given.base,INK);
  plan.boxes.forEach((b,i)=>{
   const n=i+1,hit=tried.includes(n),wrong=hit&&n===ex.bad,color=wrong?BAD:!hit?NAME:early(ex,n)?GREY:GOOD;
   c.beginPath();c.roundRect(PAD,b.y,plan.w-2*PAD,b.h,8);
   c.fillStyle=wrong?'#fee2e2':!hit?'#f8fafc':early(ex,n)?'#f1f5f9':'#ecfdf3';c.fill();
   c.strokeStyle=wrong?BAD:'#dbe3ee';c.lineWidth=wrong?1.8:1;c.stroke();
   const mx=PAD+4+MARK,my=b.y+b.h/2;
   c.beginPath();c.arc(mx,my,MARK-2,0,Math.PI*2);c.fillStyle=hit?color:'#ffffff';c.fill();c.strokeStyle=color;c.lineWidth=1.6;c.stroke();
   c.textAlign='center';words(String(n),mx,my+5.5,hit?'#ffffff':color,'bold 16');
   if(hit)words(wrong?'✗':early(ex,n)?'↑':'✓',plan.w-PAD-18,my+7,color,'bold 20');
   c.textAlign='left';put(b.m,plan.left,b.base,INK);
  });
  words(message(ex,value),PAD,plan.foot+15,done?GOOD:tried.length?INK:GREY,done||tried.length?'600 15':'15');
  if(done){if(ex.fix)put(plan.fix,PAD,plan.fixBase,GOOD);plan.why.forEach((line,i)=>words(line,PAD,plan.whyBase[i],INK,'15'))}
 }else{c.fillStyle=GREY;c.font='14'+SANS;c.textAlign='center';c.fillText('Оновіть сторінку, щоб побачити вправу',x+w/2,y+h/2,w-16)}
 c.restore();
 c.save();c.setLineDash([]);c.strokeStyle=LINE;c.lineWidth=1.4;c.beginPath();c.roundRect(x,y,w,h,r);c.stroke();c.restore();
}

/* Window with exercises, for the teacher. order-steps.js opens its own one with the same look. */
function gallery({id,title,exercises,caption,add,preview,kind}){
let dialog=null;
function build(){
 if(!document.getElementById('mbfe-style')){
 const style=document.createElement('style');style.id='mbfe-style';style.textContent=`
.mbfe-window{width:min(820px,94vw);max-height:88dvh;overflow:auto;box-sizing:border-box;padding:14px 16px 16px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);font:14px/1.4 system-ui,sans-serif}
.mbfe-window::backdrop{background:#0006}
.mbfe-window header{display:flex;align-items:center;justify-content:space-between;gap:10px}
.mbfe-window h2{margin:0;font-size:18px}
.mbfe-window h3{margin:14px 0 8px;font-size:15px}
.mbfe-window header button{width:40px;height:40px;padding:0;border:0;background:none;color:inherit;font-size:24px;line-height:1;cursor:pointer}
.mbfe-window .mbfe-own{height:44px;margin-top:8px;padding:0 16px;border:1px solid var(--accent);border-radius:10px;background:none;color:inherit;font:600 15px system-ui,sans-serif;cursor:pointer}
.mbfe-window .mbfe-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(240px,100%),1fr));gap:10px}
.mbfe-window .mbfe-list button{display:grid;gap:6px;padding:8px;height:auto;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:inherit;font:13px/1.3 system-ui,sans-serif;text-align:left;cursor:pointer}
.mbfe-window .mbfe-list button:is(:hover,:focus-visible){border-color:var(--accent)}
.mbfe-window :focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.mbfe-window canvas{display:block;width:100%;height:190px;border-radius:8px;background:#f1f5f9}`;
 document.head.append(style);
 }
 dialog=document.createElement('dialog');dialog.id=id;dialog.className='mbfe-window';dialog.setAttribute('aria-label',title);
 dialog.innerHTML='<header><h2>'+title+'</h2><button type="button" aria-label="Закрити">×</button></header>';
 dialog.querySelector('header button').onclick=()=>dialog.close();
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 for(const topic of new Set(exercises.map(e=>e.topic))){
  const title=document.createElement('h3'),list=document.createElement('div');title.textContent=topic;list.className='mbfe-list';
  for(const ex of exercises.filter(e=>e.topic===topic)){
   const button=document.createElement('button'),view=document.createElement('canvas');
   button.type='button';button.dataset.exercise=ex.id;view.setAttribute('aria-hidden','true');
   button.append(view,caption(ex));
   button.onclick=()=>{dialog.close();add(ex.id)};
   list.append(button);
  }
  dialog.append(title,list);
 }
 const mine=document.createElement('button');mine.type='button';mine.className='mbfe-own';mine.textContent='+ Власна вправа';
 mine.onclick=()=>{dialog.close();root.mbOwnExercise.open(kind)};dialog.querySelector('header').after(mine);
 document.body.append(dialog);
}
function open(){
 if(root.mbPupil||document.querySelector('dialog[open]'))return;
 if(!dialog)build();
 dialog.showModal();
 for(const button of dialog.querySelectorAll('[data-exercise]')){
  const view=button.querySelector('canvas'),w=view.clientWidth,h=view.clientHeight,k=Math.min(3,Math.max(2,root.devicePixelRatio||1));
  view.width=w*k;view.height=h*k;const c=view.getContext('2d');c.scale(k,k);preview(c,button.dataset.exercise,w,h);
 }
}
return open;
}
const open=gallery({id:'mb-find-error',title:'Знайди помилку',exercises,kind:'error',caption:ex=>(ex.separate?'Хибна рівність ':'Помилка в рядку ')+ex.bad,
 add:id=>root.mb19.addFindError(id),preview:(...args)=>root.mb19.previewFindError(...args)});
const api={exercises,find,picks,pick,solved,result,message,size,lineAt,draw,open,gallery,wrap,fit,measureLine,keep,pencil,pencilAt};
if(typeof module==='object'&&module.exports)module.exports=api;else root.mbFindError=api;
})(typeof window==='object'?window:globalThis);
