/* "Find the mistake": a ready solution with one wrong line. The pupil taps the line on the board.
   An exercise on the board keeps only its id and the tapped lines; the text is here, so that a lesson file stays small.
   Do not rename or remove an id, and do not reorder the lines of an exercise: saved lessons refer to them. */
(function(root){
'use strict';
const NAME='#1d4ed8',GOOD='#15803d',BAD='#b91c1c',INK='#0f172a',GREY='#475569',LINE='#cbd5e1';
const SANS='px "Segoe UI",system-ui,sans-serif',PAD=16,HEAD=38,SIZE=24,MARK=17,GAP=8,AGAIN=112;

// Formulas are written as in ref-cards.js. `bad` is the number of the wrong line, `fix` is how it should look.
// Lines after the wrong one follow from it, so that there is exactly one mistake.
// `separate`: the lines are independent equalities, not one solution.
const exercises=[
{id:'sum-square-middle',topic:'Квадрат суми й різниці',ask:'Спростити вираз',given:'(x+5)^2+3x',
 rows:['=x^2+5^2+3x','=x^2+25+3x','=x^2+3x+25'],bad:1,fix:'=x^2+2 · x · 5+5^2+3x',
 why:'Квадрат суми має три доданки. Тут пропущено подвоєний добуток 2 · x · 5.'},
{id:'which-square',topic:'Квадрат суми й різниці',ask:'Чотири рівності, одна з них хибна',separate:true,
 rows:['(a+4)^2=a^2+8a+16','(b−3)^2=b^2−6b+9','(c+6)^2=c^2+36','(y−1)^2=y^2−2y+1'],bad:3,fix:'(c+6)^2=c^2+12c+36',
 why:'Квадрат суми не дорівнює сумі квадратів. Пропущено подвоєний добуток 2 · c · 6 = 12c.'},
{id:'sum-square-double',topic:'Квадрат суми й різниці',ask:'Спростити вираз',given:'(3a+2)^2−4',
 rows:['=(3a)^2+2 · 3a · 2+2^2−4','=9a^2+6a+4−4','=9a^2+6a'],bad:2,fix:'=9a^2+12a+4−4',
 why:'2 · 3a · 2 = 12a. Один множник 2 загублено.'},
{id:'sum-square-coefficient',topic:'Квадрат суми й різниці',ask:'Спростити вираз',given:'(2x+7)^2−28x',
 rows:['=(2x)^2+2 · 2x · 7+7^2−28x','=2x^2+28x+49−28x','=2x^2+49'],bad:2,fix:'=4x^2+28x+49−28x',
 why:'До квадрата підносимо і число 2, і букву x, тому (2x)² = 4x².'},
{id:'difference-square-sign',topic:'Квадрат суми й різниці',ask:'Спростити вираз',given:'(y−4)^2+8y',
 rows:['=y^2−2 · y · 4−4^2+8y','=y^2−8y−16+8y','=y^2−16'],bad:1,fix:'=y^2−2 · y · 4+4^2+8y',
 why:'У квадраті різниці мінус має лише подвоєний добуток. Квадрат другого числа завжди з плюсом.'},
{id:'minus-before-brackets',topic:'Квадрат суми й різниці',ask:'Спростити вираз',given:'5x^2−(x−3)^2',
 rows:['=5x^2−(x^2−6x+9)','=5x^2−x^2−6x+9','=4x^2−6x+9'],bad:2,fix:'=5x^2−x^2+6x−9',
 why:'Перед дужками стоїть мінус, тому знаки всіх доданків у дужках змінюємо на протилежні.'},
{id:'number-square',topic:'Квадрат суми й різниці',ask:'Обчислити зручним способом',given:'98^2',
 rows:['=(100−2)^2','=100^2−2 · 100 · 2+2^2','=10000−200+4','=9804'],bad:3,fix:'=10000−400+4',
 why:'2 · 100 · 2 = 400, а не 200.'},
{id:'product-order',topic:'Різниця квадратів',ask:'Спростити вираз',given:'(4−m)(4+m)+m^2',
 rows:['=m^2−4^2+m^2','=m^2−16+m^2','=2m^2−16'],bad:1,fix:'=4^2−m^2+m^2',
 why:'У різниці 4 − m першим стоїть число 4, тому від квадрата 4 віднімаємо квадрат m.'},
{id:'difference-not-square',topic:'Різниця квадратів',ask:'Розкласти на множники',given:'2x^2−18',
 rows:['=2(x^2−9)','=2(x^2−3^2)','=2(x−3)^2'],bad:3,fix:'=2(x−3)(x+3)',
 why:'Різниця квадратів дорівнює добутку різниці й суми, а не квадрату різниці.'},
{id:'which-factoring',topic:'Різниця квадратів',ask:'Чотири рівності, одна з них хибна',separate:true,
 rows:['x^2−49=(x−7)(x+7)','a^2+10a+25=(a+5)^2','y^2+16=(y+4)^2','9−b^2=(3−b)(3+b)'],bad:3,fix:'y^2+8y+16=(y+4)^2',
 why:'У квадраті суми є ще подвоєний добуток 8y. Сума квадратів y² + 16 за формулами на множники не розкладається.'},
{id:'sum-of-cubes',topic:'Куби',ask:'Розкласти на множники',given:'x^4+8x',
 rows:['=x(x^3+8)','=x(x^3+2^3)','=x(x+2)(x^2+2x+4)'],bad:3,fix:'=x(x+2)(x^2−2x+4)',
 why:'У сумі кубів другий множник має знак мінус перед добутком: x² − 2x + 4.'},
{id:'cube-of-sum',topic:'Куби',ask:'Спростити вираз',given:'(a+2)^3−8',
 rows:['=a^3+3a^2 · 2+3a · 2^2+2^3−8','=a^3+6a^2+6a+8−8','=a^3+6a^2+6a'],bad:2,fix:'=a^3+6a^2+12a+8−8',
 why:'Спочатку підносимо до степеня, потім множимо: 3a · 2² = 3a · 4 = 12a.'},
{id:'equation-transfer',topic:'Рівняння і дроби',ask:'Розв’язати рівняння',given:'(x+2)^2−x^2=12',equation:true,
 rows:['x^2+4x+4−x^2=12','4x+4=12','4x=12+4','x=4'],bad:3,fix:'4x=12−4',
 why:'Коли переносимо доданок в іншу частину рівняння, змінюємо його знак. Тоді x = 2.'},
{id:'fraction-cancel',topic:'Рівняння і дроби',ask:'Скоротити дріб',given:'{x^2−16|x^2+4x}',
 rows:['={(x−4)(x+4)|x(x+4)}','={x−4|x}','=−4'],bad:3,fix:'={x−4|x}',
 why:'Скорочувати можна лише множники. У чисельнику x є доданком, тому дріб (x − 4)/x уже нескоротний.'}
];
const find=id=>exercises.find(e=>e.id===id)||null;
// Lines tapped so far, in order, without anything a damaged file could bring.
function picks(ex,value){return Array.isArray(value)?[...new Set(value)].filter(n=>Number.isInteger(n)&&n>=1&&n<=ex.rows.length):[]}
const solved=(ex,value)=>picks(ex,value).includes(ex.bad);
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
 if(solved(ex,value))return (ex.separate?'Так, хибна рівність ':'Так, помилка в рядку ')+ex.bad+'. Правильно:';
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
// The place for the explanation is kept from the start: the exercise does not jump when the mistake is found.
function layout(c,ex,formula){
 if(plans.has(ex.id))return plans.get(ex.id);
 const measure=text=>{const tree=root.mbRefCards.parse(text);return {tree,...formula.measure(c,tree,SIZE)}};
 const given=ex.given&&measure(ex.given),rows=ex.rows.map(measure),fix=measure(ex.fix),left=PAD+2*MARK+12;
 c.save();
 const w=Math.ceil(Math.max(440,left+Math.max(...rows.map(m=>m.w))+PAD+34,(given?.w||0)+2*PAD,fix.w+2*PAD));
 let y=HEAD+8;
 if(given){given.base=y+given.a+4;y=given.base+given.d+10}
 const boxes=rows.map(m=>{const h=Math.max(2*MARK+8,m.a+m.d+12),box={y,h,m,base:y+(h+m.a-m.d)/2};y+=h+GAP;return box});
 c.font='15'+SANS;
 const why=wrap(c,ex.why,w-2*PAD),foot=y+4,fixBase=foot+26+fix.a;
 c.restore();
 const plan={w,h:Math.ceil(fixBase+fix.d+10+why.length*20+8),given,boxes,left,foot,fix,fixBase,why};
 plans.set(ex.id,plan);return plan;
}
function size(c,id,formula){const ex=find(id);if(!ex)return null;const {w,h}=layout(c,ex,formula);return {w,h}}
// The contents keep their shape and stand in the middle of the box.
function fit(plan,x,y,w,h){const k=Math.min(w/plan.w,h/plan.h);return {k,x:x+(w-plan.w*k)/2,y:y+(h-plan.h*k)/2}}

// Which line is under the point; `mark` tells that it is the round number of the line.
function lineAt(c,id,box,p,formula,again=false){
 const ex=find(id);if(!ex)return null;
 const plan=layout(c,ex,formula),f=fit(plan,box.x,box.y,box.w,box.h),x=(p.x-f.x)/f.k,y=(p.y-f.y)/f.k;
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
  const put=(m,px,base,color)=>{c.fillStyle=c.strokeStyle=color;c.lineWidth=SIZE/16;formula.paint(c,m.tree,px,base,SIZE)};
  const words=(text,px,base,color,font)=>{c.fillStyle=color;c.font=font+SANS;c.fillText(text,px,base)};
  words('Знайди помилку',PAD,25,NAME,'bold 17');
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
  if(done){put(plan.fix,PAD,plan.fixBase,GOOD);plan.why.forEach((line,i)=>words(line,PAD,plan.fixBase+plan.fix.d+25+i*20,INK,'15'))}
 }else{c.fillStyle=GREY;c.font='14'+SANS;c.textAlign='center';c.fillText('Оновіть сторінку, щоб побачити вправу',x+w/2,y+h/2,w-16)}
 c.restore();
 c.save();c.setLineDash([]);c.strokeStyle=LINE;c.lineWidth=1.4;c.beginPath();c.roundRect(x,y,w,h,r);c.stroke();c.restore();
}

/* Window with the exercises, for the teacher */
let dialog=null;
function build(){
 const style=document.createElement('style');style.textContent=`
#mb-find-error{width:min(820px,94vw);max-height:88dvh;overflow:auto;box-sizing:border-box;padding:14px 16px 16px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);font:14px/1.4 system-ui,sans-serif}
#mb-find-error::backdrop{background:#0006}
#mb-find-error header{display:flex;align-items:center;justify-content:space-between;gap:10px}
#mb-find-error h2{margin:0;font-size:18px}
#mb-find-error h3{margin:14px 0 8px;font-size:15px}
#mb-find-error header button{width:40px;height:40px;padding:0;border:0;background:none;color:inherit;font-size:24px;line-height:1;cursor:pointer}
#mb-find-error .mbfe-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(240px,100%),1fr));gap:10px}
#mb-find-error .mbfe-list button{display:grid;gap:6px;padding:8px;height:auto;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:inherit;font:13px/1.3 system-ui,sans-serif;text-align:left;cursor:pointer}
#mb-find-error .mbfe-list button:is(:hover,:focus-visible){border-color:var(--accent)}
#mb-find-error :focus-visible{outline:2px solid var(--accent);outline-offset:1px}
#mb-find-error canvas{display:block;width:100%;height:190px;border-radius:8px;background:#f1f5f9}`;
 document.head.append(style);
 dialog=document.createElement('dialog');dialog.id='mb-find-error';dialog.setAttribute('aria-label','Знайди помилку');
 dialog.innerHTML='<header><h2>Знайди помилку</h2><button type="button" aria-label="Закрити">×</button></header>';
 dialog.querySelector('header button').onclick=()=>dialog.close();
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 for(const topic of new Set(exercises.map(e=>e.topic))){
  const title=document.createElement('h3'),list=document.createElement('div');title.textContent=topic;list.className='mbfe-list';
  for(const ex of exercises.filter(e=>e.topic===topic)){
   const button=document.createElement('button'),view=document.createElement('canvas');
   button.type='button';button.dataset.exercise=ex.id;view.setAttribute('aria-hidden','true');
   button.append(view,(ex.separate?'Хибна рівність ':'Помилка в рядку ')+ex.bad);
   button.onclick=()=>{dialog.close();root.mb19.addFindError(ex.id)};
   list.append(button);
  }
  dialog.append(title,list);
 }
 document.body.append(dialog);
}
function open(){
 if(root.mbPupil||document.querySelector('dialog[open]'))return;
 if(!dialog)build();
 dialog.showModal();
 for(const button of dialog.querySelectorAll('[data-exercise]')){
  const view=button.querySelector('canvas'),w=view.clientWidth,h=view.clientHeight,k=Math.min(3,Math.max(2,root.devicePixelRatio||1));
  view.width=w*k;view.height=h*k;const c=view.getContext('2d');c.scale(k,k);root.mb19.previewFindError(c,button.dataset.exercise,w,h);
 }
}
const api={exercises,find,picks,pick,solved,message,size,lineAt,draw,open};
if(typeof module==='object'&&module.exports)module.exports=api;else root.mbFindError=api;
})(typeof window==='object'?window:globalThis);
