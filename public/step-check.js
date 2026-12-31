/* A solution line by line: every line is compared with the task, and the first wrong one is shown.
   Exact arithmetic: polynomials and fractions with variables; equations in one variable, also with a variable below the line.
   A solution on the board keeps only the typed lines (steps113); marks and explanations are worked out again on every screen. */
(function(root){
'use strict';
const NAME='#1d4ed8',GOOD='#15803d',BAD='#b91c1c',WARN='#b45309',INK='#0f172a',GREY='#475569',LINE='#cbd5e1';
const SANS='px "Segoe UI",system-ui,sans-serif',PAD=16,HEAD=38,SIZE=24,MARK=17,GAP=8,FOOT=52,ROWS=20,CHARS=180;

/* Rational numbers [n, d] */
const gcd=(a,b)=>{while(b)[a,b]=[b,a%b];return a<0n?-a:a};
function R(n,d=1n){
 if(!d)throw Error('Ділення на нуль.');
 let g=gcd(n,d);if(d<0n)g=-g;n/=g;d/=g;
 if(String(n).length+String(d).length>400)throw Error('Завеликі числа.');
 return [n,d];
}
const ZERO=[0n,1n],ONE=[1n,1n];
const add=(a,b)=>R(a[0]*b[1]+b[0]*a[1],a[1]*b[1]),mul=(a,b)=>R(a[0]*b[0],a[1]*b[1]),neg=a=>[-a[0],a[1]],div=(a,b)=>R(a[0]*b[1],a[1]*b[0]);
const show=a=>String(a[0]).replace('-','−')+(a[1]===1n?'':'/'+a[1]);

/* Polynomials in any letters: Map from 'a2x1' to a coefficient */
const constant=r=>new Map(r[0]?[['',r]]:[]);
function joinKeys(a,b){
 if(!a||!b)return a||b;
 const powers={};
 for(const [,v,n] of (a+b).matchAll(/([A-Za-z])(\d+)/g))powers[v]=(powers[v]||0)+Number(n);
 if(Object.values(powers).some(n=>n>40))throw Error('Завеликий степінь.');
 return Object.keys(powers).sort().map(v=>v+powers[v]).join('');
}
function plus(p,q,sign=1){
 const out=new Map(p);
 for(const [k,v] of q){const s=add(out.get(k)||ZERO,sign<0?neg(v):v);if(s[0])out.set(k,s);else out.delete(k)}
 return out;
}
function times(p,q){
 if(p.size*q.size>6000)throw Error('Завеликий вираз.');
 const out=new Map();
 for(const [a,x] of p)for(const [b,y] of q){const k=joinKeys(a,b),s=add(out.get(k)||ZERO,mul(x,y));if(s[0])out.set(k,s);else out.delete(k)}
 return out;
}
const same=(p,q)=>p.size===q.size&&[...p].every(([k,v])=>{const w=q.get(k);return w&&w[0]===v[0]&&w[1]===v[1]});
const number=p=>p.size===0?ZERO:p.size===1&&p.has('')?p.get(''):null;
const letters=p=>[...new Set([...p.keys()].join('').replace(/\d/g,''))].sort();

/* Fractions of polynomials {n, d} */
const UNIT=constant(ONE);
function frac(n,d=UNIT){const c=number(d);return c&&(c[0]!==1n||c[1]!==1n)?{n:times(n,constant(div(ONE,c))),d:UNIT}:{n,d}}
function fadd(a,b,sign=1){
 return same(a.d,b.d)?frac(plus(a.n,b.n,sign),a.d):frac(plus(times(a.n,b.d),times(b.n,a.d),sign),times(a.d,b.d));
}
const fmul=(a,b)=>frac(times(a.n,b.n),times(a.d,b.d));
const equal=(a,b)=>same(times(a.n,b.d),times(b.n,a.d));

/* One typed expression → its value, its picture and everything that it divides by.
   Below a slash stands one factor: 3/4x is three quarters of x. `tight` reads 3/4x as 3/(4x), to recognise that slip.
   A colon divides by the whole product or fraction after it: 12a:4a, x/3 : x/6. */
const LOOK={'а':'a','с':'c','е':'e','о':'o','р':'p','х':'x','у':'y','і':'i','к':'k','м':'m','т':'t','в':'b','А':'A','В':'B','С':'C','Е':'E','К':'K','М':'M','Н':'H','О':'O','Р':'P','Т':'T','Х':'X','І':'I'};
const HIGH='⁰¹²³⁴⁵⁶⁷⁸⁹';
function clean(text){
 return String(text).replace(/[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+/g,s=>'^'+(s[0]==='⁻'?'(-'+[...s.slice(1)].map(c=>HIGH.indexOf(c)).join('')+')':[...s].map(c=>HIGH.indexOf(c)).join('')))
  .replace(/[а-яіА-ЯІ]/g,c=>LOOK[c]||c).replace(/[−–—‒]/g,'-').replace(/[·×⋅∙•]/g,'*').replace(/÷/g,':').replace(/\*\*/g,'^').replace(/[[{]/g,'(').replace(/[\]}]/g,')');
}
function parse(text,{tight=false,known=''}={}){
 const source=clean(text);
 if(source.length>CHARS)throw Error('Рядок задовгий: до '+CHARS+' символів.');
 if(/√|sqrt/i.test(source))throw Error('Корені ця перевірка ще не вміє.');
 const tokens=source.match(/\d+(?:[.,]\d+)?|\S/g)||[],poles=[];let i=0,depth=0;
 if(!tokens.length)throw Error('Введіть вираз.');
 const odd=tokens.find(t=>!/^(\d.*|[A-Za-z()+\-*/:^])$/.test(t));
 if(odd)throw Error('Незрозумілий символ «'+odd+'».');
 const isNumber=t=>/^\d/.test(t||''),isLetter=t=>/^[A-Za-z]$/.test(t||''),starts=t=>t==='('||isLetter(t);
 const leaf=(v,op)=>({t:op?'o':'c',v});
 const bare=tree=>tree.length===1&&tree[0].t==='g'?tree[0].s:tree;
 function over(value){if(!value.n.size)throw Error('Знаменник дорівнює нулю.');poles.push(value.n);return {n:value.d,d:value.n}}
 function atom(){
  const t=tokens[i++];
  if(t==='('){
   if(++depth>30)throw Error('Забагато дужок.');
   if(tokens[i]===')')throw Error('Порожні дужки.');
   const inside=sum();
   if(tokens[i++]!==')')throw Error('Не вистачає дужки «)».');
   depth--;return {v:inside.v,s:[{t:'g',s:inside.s}]};
  }
  if(isNumber(t)){
   if(isNumber(tokens[i]))throw Error('Між числами бракує знака.');
   const [a,b='']=t.split(/[.,]/);
   return {v:frac(constant(R(BigInt(a+b),10n**BigInt(b.length)))),s:[leaf(t.replace('.',','))]};
  }
  if(isLetter(t)){
   if(isNumber(tokens[i]))throw Error('Степінь пишіть через ^, а число ставте перед буквою: x^2, 2x.');
   const v=known&&!known.includes(t)&&known.includes(t.toLowerCase())?t.toLowerCase():t;
   return {v:frac(new Map([[v+'1',ONE]])),s:[leaf(v)]};
  }
  if(t===')')throw Error('Зайва дужка «)».');
  throw Error(t?'Перед знаком «'+t.replace('-','−')+'» чогось бракує.':'Запис не закінчено.');
 }
 function power(){
  const base=atom();
  if(tokens[i]!=='^')return base;
  i++;let minus=false;
  if(tokens[i]==='-'){minus=true;i++}
  const up=atom(),r=up.v.d===UNIT?number(up.v.n):null;
  if(tokens[i]==='^')throw Error('Степінь степеня пишіть у дужках.');
  if(!r||r[1]!==1n||r[0]>20n||r[0]<-20n)throw Error('Показник степеня має бути цілим числом від −20 до 20.');
  let n=Number(minus?-r[0]:r[0]),value=n<=0?over(base.v):null,out=frac(UNIT);
  if(n>=0)value=base.v;
  for(let k=Math.abs(n);k;k--)out=fmul(out,value);
  return {v:out,s:[{t:'p',s:[base.s,[...(minus?[leaf('−')]:[]),...bare(up.s)]]}]};
 }
 function run(){
  let a=power();
  while(starts(tokens[i])){const b=power();a={v:fmul(a.v,b.v),s:[...a.s,...b.s]}}
  if(isNumber(tokens[i]))throw Error('Перед числом '+tokens[i]+' бракує знака.');
  return a;
 }
 function chunk(){
  if(tokens[i]==='-'||tokens[i]==='+'){
   const minus=tokens[i++]==='-',a=chunk();
   return minus?{v:frac(plus(new Map(),a.v.n,-1),a.v.d),s:[leaf('−'),...a.s]}:a;
  }
  let a=run();
  while(tokens[i]==='/'){
   i++;const minus=tokens[i]==='-'&&!!i++;
   const b=tight?run():power(),v=over(b.v);
   a={v:fmul(a.v,minus?{n:plus(new Map(),v.n,-1),d:v.d}:v),s:[{t:'f',s:[bare(a.s),[...(minus?[leaf('−')]:[]),...bare(b.s)]]}]};
   if(starts(tokens[i])){const c=run();a={v:fmul(a.v,c.v),s:[...a.s,...c.s]}}
   if(isNumber(tokens[i]))throw Error('Перед числом '+tokens[i]+' бракує знака.');
  }
  return a;
 }
 function term(){
  let a=chunk();
  while(tokens[i]==='*'||tokens[i]===':'){
   const op=tokens[i++],b=chunk();
   a={v:fmul(a.v,op===':'?over(b.v):b.v),s:[...a.s,leaf(op===':'?':':'·',true),...b.s]};
  }
  return a;
 }
 function sum(){
  let a=term();
  while(tokens[i]==='+'||tokens[i]==='-'){const op=tokens[i++],b=term();a={v:fadd(a.v,b.v,op==='-'?-1:1),s:[...a.s,leaf(op==='-'?'−':'+',true),...b.s]}}
  return a;
 }
 const out=sum();
 if(i<tokens.length)throw Error(tokens[i]===')'?'Зайва дужка «)».':'Перед «'+tokens[i]+'» бракує знака.');
 return {...out,poles};
}

/* Polynomials in one letter as lists of coefficients: for roots */
const trim=p=>{while(p.length&&!p.at(-1)[0])p.pop();return p};
function list(p,v){
 const out=[];
 for(const [k,c] of p){const n=k?Number(k.slice(1)):0;if(k&&k[0]!==v||/[A-Za-z].*[A-Za-z]/.test(k))throw Error('Рівняння перевіряю лише з однією змінною.');out[n]=c}
 return Array.from(out,c=>c||ZERO);
}
function divide(a,b){
 const rest=[...a],out=[];
 for(let k=a.length-b.length;k>=0;k--){
  const q=div(rest[k+b.length-1]||ZERO,b.at(-1));out[k]=q;
  if(q[0])b.forEach((c,j)=>rest[k+j]=add(rest[k+j],neg(mul(q,c))));
 }
 return {q:trim(out),r:trim(rest)};
}
const monic=p=>p.map(c=>div(c,p.at(-1)));
function common(a,b){while(b.length){const r=divide(a,b).r;a=b;b=r.length?monic(r):r}return a.length?monic(a):a}
const slope=p=>trim(p.slice(1).map((c,i)=>mul(c,R(BigInt(i+1)))));
const simple=p=>p.length<3?p:divide(p,common(p,slope(p))).q;
const product=(a,b)=>{const out=Array.from({length:a.length+b.length-1},()=>ZERO);a.forEach((x,i)=>b.forEach((y,j)=>out[i+j]=add(out[i+j],mul(x,y))));return out};
const without=(p,q)=>{const g=common(p,q);return g.length<2?p:divide(p,g).q};
// How many different real roots a polynomial without repeated roots has (Sturm).
function roots(p){
 if(p.length<2)return 0;
 const chain=[p,slope(p)];
 while(chain.at(-1).length>1){const r=divide(chain.at(-2),chain.at(-1)).r;if(!r.length)break;const size=r.at(-1)[0]<0n?neg(r.at(-1)):r.at(-1);chain.push(r.map(c=>neg(div(c,size))))}
 const changes=side=>{let n=0,last=0;for(const q of chain){const s=(q.at(-1)[0]>0n?1:-1)*(side<0&&q.length%2===0?-1:1);if(last&&s!==last)n++;last=s}return n};
 return changes(-1)-changes(1);
}

/* A typed line: an expression, a chain of equal expressions, or an equation, several roots, conditions with ≠ */
const NONE=/^(коренів|розв.{0,2}язків)\s+(немає|нема)$|^(немає|нема)\s+(коренів|розв.{0,2}язків)$|^∅$/i,ALL=/(будь-яке|усі|всі)\s+(дійсне\s+|дійсні\s+)?(число|числа)$/i;
const op=v=>({t:'o',v}),word=v=>({t:'w',v});
function read(text,task,options={}){
 let raw=String(text??'').trim(),answer=false;
 if(raw.length>CHARS)throw Error('Рядок задовгий: до '+CHARS+' символів.');
 raw=raw.replace(/^відповідь\s*[:.]?\s*/i,()=>{answer=true;return ''}).replace(/^\{/,'').replace(/[.;,\s]+$/,'').replace(/!=|<>/g,'≠');
 if(!raw)throw Error('Введіть рядок розв’язання.');
 if(/[<>≤≥]/.test(raw))throw Error('Нерівності ця перевірка ще не вміє.');
 const pieces=raw.split(/(;|,(?!\d)|\s+(?:або|і|й|та)\s+)/i),parts=pieces.filter((_,i)=>i%2===0).map(s=>s.trim());
 const known=options.known??(task?.known||''),opts={...options,known},read1=s=>parse(s,opts);
 const kind=task?.type||(parts.some(p=>/[^=]=[^=]/.test(p))?'equation':'expr');
 const tree=answer?[word('Відповідь: ')]:[],values=[],equations=[],conditions=[];let poles=[],letter='',closed=true;
 parts.forEach((part,i)=>{
  if(i)tree.push(word(/або|і|й|та/i.test(pieces[2*i-1])?' '+pieces[2*i-1].trim()+' ':pieces[2*i-1].trim()+'  '));
  if(!part)throw Error('Між знаками «;» порожньо.');
  if(part.includes('≠')){
   const sides=part.split('≠');if(sides.length!==2)throw Error('Одна умова з ≠ за раз.');
   const [a,b]=sides.map(read1);conditions.push(fadd(a.v,b.v,-1).n);tree.push(...a.s,op('≠'),...b.s);return;
  }
  if(kind==='expr'){
   if(values.length)throw Error('В одному рядку має бути один вираз.');
   const sides=part.split('=').map(s=>s.trim());
   if(sides.length>1&&!sides[0]){sides.shift();tree.push(op('='))}
   if(sides.length>1&&!sides.at(-1))sides.pop();
   sides.forEach((s,k)=>{const e=read1(s);if(k)tree.push(op('='));tree.push(...e.s);values.push(e.v);poles.push(...e.poles)});
   return;
  }
  if(NONE.test(part)){equations.push({none:true});tree.push(word(part));return}
  if(ALL.test(part)){equations.push({all:true});tree.push(word(part));return}
  let sides=part.split('=').map(s=>s.trim());
  if(sides.length===1){
   // x = 3; −3 and "Відповідь: 3; −3"
   const e=read1(part);
   if(!number(e.v.n)||e.v.d!==UNIT||!(letter||answer))throw Error('У цьому рядку має бути рівняння зі знаком «=».');
   equations.push({root:number(e.v.n)});tree.push(...e.s);return;
  }
  if(sides.length>2)throw Error('Одне рівняння — один знак «=».');
  if(!sides[0]||!sides[1])throw Error('Запишіть обидві частини рівняння.');
  // x1 = 3, x_2 = −3
  let index='';sides[0]=sides[0].replace(/^([A-Za-zхуаХУА])_?([1-9])$/,(_,v,n)=>{index=n;return v});
  const [a,b]=sides.map(read1),lone=a.s.length===1&&a.s[0].t==='c'&&letters(a.v.n).length===1&&number(b.v.n)&&b.v.d===UNIT;
  if(lone)letter=letters(a.v.n)[0];else closed=false;
  const own=[...a.poles,...b.poles];poles.push(...own);
  equations.push({n:fadd(a.v,b.v,-1).n,poles:own});tree.push(...a.s,...(index?[{t:'i',v:index}]:[]),op('='),...b.s);
 });
 if(kind==='expr'&&!values.length)throw Error('У цьому рядку немає виразу.');
 if(closed&&!equations.length)closed=false;
 return {type:kind,tree,values,equations,conditions,poles,closed,
  known:[...new Set([...values.flatMap(v=>[...letters(v.n),...letters(v.d)]),...equations.flatMap(e=>e.n?[...letters(e.n),...e.poles.flatMap(letters)]:[]),...conditions.flatMap(letters),...poles.flatMap(letters)])].join('')};
}
// {all:false, p}: the real roots of p. {all:true, p}: every number except the roots of p.
function solutions(line,v){
 let set={all:false,p:[ONE]};
 const join=b=>{
  const a=set;
  if(!a.all&&!b.all)set={all:false,p:simple(product(a.p,b.p))};
  else if(a.all&&b.all)set={all:true,p:common(a.p,b.p)};
  else{const [every,some]=a.all?[a,b]:[b,a];set={all:true,p:without(every.p,some.p)}}
 };
 for(const e of line.equations){
  if(e.none)continue;
  if(e.all){join({all:true,p:[ONE]});continue}
  if(e.root){join({all:false,p:[neg(e.root),ONE]});continue}
  const bad=e.poles.reduce((p,q)=>simple(product(p,list(q,v))),[ONE]),n=list(e.n,v);
  join(n.length?{all:false,p:without(simple(n),bad)}:{all:true,p:bad});
 }
 if(!line.equations.length)set={all:true,p:[ONE]};
 for(const q of line.conditions){const c=simple(list(q,v));if(!c.length)throw Error('Умова з ≠ ніколи не виконується.');set=exclude(set,c)}
 return set;
}
const exclude=(set,bad)=>set.all?{all:true,p:simple(product(set.p,bad))}:{all:false,p:without(set.p,bad)};
const TIGHT='Якщо весь добуток стоїть у знаменнику, візьміть його в дужки, наприклад 5/(3x).';
const POLE='Є число, за якого знаменник дорівнює нулю. Перевірте ОДЗ.';

function prepare(text){
 const task=read(text);
 if(task.type==='expr'){if(task.values.length>1)throw Error('Запишіть один вираз або одне рівняння.');return task}
 task.letter=task.known[0]||'x';
 if(task.known.length<2){task.bad=task.poles.reduce((p,q)=>simple(product(p,list(q,task.letter))),[ONE]);task.set=solutions(task,task.letter)}
 return task;
}
const conditionsFit=(line,task)=>{
 if(!line.conditions.length)return true;
 const used=[...new Set([...task.known,...line.conditions.flatMap(letters)])];
 if(used.length>1)return null;
 const v=used[0]||'x',bad=[...task.poles,...line.poles].reduce((p,q)=>simple(product(p,list(q,v))),[ONE]);
 return line.conditions.every(q=>{const c=simple(list(q,v));return c.length>0&&roots(without(c,bad))===0});
};
function sample(task,line,at){
 const names=[...new Set([task.values[0],...line.values].flatMap(v=>[...letters(v.n),...letters(v.d)]))].sort();
 const at1=(p,point)=>[...p].reduce((s,[k,c])=>add(s,[...k.matchAll(/([A-Za-z])(\d+)/g)].reduce((m,[,v,n])=>mul(m,R(point[v]**BigInt(n))),c)),ZERO);
 for(const start of [2,3,1,4,5,7,-1,-2,11]){
  const point=Object.fromEntries(names.map((v,i)=>[v,BigInt(start+i)]));
  const [a,...rest]=[task.values[0],...line.values].map(v=>{const d=at1(v.d,point);return d[0]?div(at1(v.n,point),d):null});
  if(!a||rest.some(b=>!b))continue;
  const other=rest.find(b=>show(b)!==show(a));
  if(other)return names.length?'Перевірте при '+names.map(v=>v+' = '+show([point[v],1n])).join(', ')+': рядок '+at+' дорівнює '+show(a)+', а цей '+show(other)+'.':'Рядок '+at+' дорівнює '+show(a)+', а цей '+show(other)+'.';
 }
 return 'Цей вираз не дорівнює попередньому.';
}
// {s: ok | warn | bad, note}; `at` is the number of the last right line, for the explanation.
function judge(task,line,at){
 const fit=conditionsFit(line,task);
 if(fit===false)return {s:'bad',note:'Умова з ≠ не відповідає знаменникам.'};
 if(task.type==='expr'){
  if(!line.values.every(v=>equal(task.values[0],v)))return {s:'bad',note:sample(task,line,at)};
  return fit===null?{s:'warn',note:'Вираз правильний, а умову з ≠ перевірте самі.'}:{s:'ok',note:''};
 }
 if(!task.set){
  const [a]=task.equations,[b]=line.equations,k=b?.n&&[...a.n.keys()][0];
  if(line.equations.length===1&&b.n&&a.n.size&&b.n.has(k)&&same(times(a.n,constant(div(b.n.get(k),a.n.get(k)))),b.n))return {s:'ok',note:''};
  throw Error('Рівняння з кількома буквами перевіряю не завжди. Перевірте цей рядок самі.');
 }
 if([...line.known].some(v=>v!==task.letter))return {s:'bad',note:'У рівнянні немає такої букви: '+[...line.known].find(v=>v!==task.letter)+'.'};
 const mine=solutions(line,task.letter),a=exclude(task.set,task.bad),b=exclude(mine,task.bad);
 if(a.all!==b.all)return {s:'bad',note:b.all?'Тут підходить будь-яке число, а в рівнянні рядка '+at+' ні.':'Рівняння рядка '+at+' справджує будь-яке допустиме число, а це ні.'};
 const left=roots(a.p),right=roots(b.p),both=roots(common(a.p,b.p)),lost=left-both,extra=right-both;
 if(lost||extra){
  if(a.all)return {s:'bad',note:'Змінилося, які числа підходять.'};
  if(!right&&!mine.all&&roots(common(mine.p,task.bad)))return {s:'bad',note:'За цього значення знаменник дорівнює нулю, тож коренем воно не є.'};
  if(!right)return {s:'bad',note:'Тут коренів немає, а рівняння рядка '+at+' корінь має.'};
  if(!left)return {s:'bad',note:'Тут є корінь, а рівняння рядка '+at+' коренів не має.'};
  return {s:'bad',note:!extra?'Загубився корінь. Рівняння рядка '+at+' має їх більше.':!lost?'З’явився зайвий корінь.':'Корені вже не ті, що в рядку '+at+'. Перевірте знаки й обчислення.'};
 }
 const inside=roots(common(mine.p,task.bad));
 if(mine.all?inside<roots(task.bad):inside>0)return {s:'warn',note:POLE};
 return {s:'ok',note:'',done:line.closed};
}
const memory=new Map();
function check(rows){
 const key=JSON.stringify(rows.map(r=>r.expr));
 if(memory.has(key))return memory.get(key);
 let task=null,wrong=false,at=1;
 const out=rows.map((row,i)=>{
  const plain=[word(row.expr)];
  if(!i){try{task=prepare(row.expr);return {s:'task',note:'',tree:task.tree}}catch(e){return {s:'unknown',note:e.message,tree:plain}}}
  let line;
  try{line=read(row.expr,task)}catch(e){return {s:wrong?'after':'unknown',note:wrong?'':e.message,tree:plain}}
  if(wrong)return {s:'after',note:'',tree:line.tree};
  if(!task)return {s:'unknown',note:'Спершу виправте завдання.',tree:line.tree};
  try{
   const result=judge(task,line,at);
   if(result.s==='bad'){
    wrong=true;
    try{if(/\//.test(row.expr)&&judge(task,read(row.expr,task,{tight:true}),at).s!=='bad')result.note=TIGHT}catch{}
   }else at=i+1;
   return {...result,tree:line.tree};
  }catch(e){return {s:'unknown',note:e.message,tree:line.tree}}
 });
 if(memory.size>200)memory.clear();
 memory.set(key,out);return out;
}
function norm(value){
 const rows=Array.isArray(value?.rows)?value.rows.slice(0,ROWS).filter(r=>typeof r?.expr==='string').map(r=>({expr:r.expr.slice(0,CHARS),...(r.own===true?{own:true}:{}),...(r.reason&&!/^Вихідн(ий запис|е рівняння)$/.test(r.reason)?{reason:String(r.reason).slice(0,160)}:{})})):[];
 return {rows:rows.length?rows:[{expr:'3(x-2)=2x+5'}],hide:value?.hide===true};
}

/* Picture of a formula. The board's own painter does not lift the power of a fraction in brackets. */
const font=(v,f)=>(/^[A-Za-z]$/.test(v)?'italic ':'')+f+SANS;
function measure(c,tree,f){
 let w=0,a=f*.5,d=f*.1;const out=[];
 for(const n of tree){
  let m;
  if(n.t==='f'){
   const top=measure(c,n.s[0],f),low=measure(c,n.s[1],f);
   m={w:Math.max(top.w,low.w)+f*.36,a:f*.42+top.d+top.a,d:Math.max(f*.22,low.a+low.d-f*.18),top,low};
  }else if(n.t==='p'){
   const base=measure(c,n.s[0],f),up=measure(c,n.s[1],f*.62),lift=Math.max(f*.42,base.a-f*.34);
   m={w:base.w+up.w+f*.04,a:Math.max(base.a,lift+up.a),d:base.d,base,up,lift};
  }else if(n.t==='g'){
   const inside=measure(c,n.s,f),tall=inside.a>f*1.15||inside.d>f*.4;c.font=font('(',f);
   const side=tall?f*.3:c.measureText('(').width;m={w:inside.w+2*side,a:inside.a+(tall?f*.06:0),d:inside.d+(tall?f*.06:0),inside,tall,side};
  }else{
   const g=n.t==='i'?f*.62:f;c.font=n.t==='w'?g*.8+SANS:font(n.v,g);
   m={w:c.measureText(n.v).width+(n.t==='o'?f*.44:n.t==='c'&&/^[A-Za-z]$/.test(n.v)?f*.03:0),a:f*.75,d:f*.22};
  }
  out.push({n,m,x:w});w+=m.w;a=Math.max(a,m.a);d=Math.max(d,m.d);
 }
 return {w,a,d,out};
}
function paint(c,plan,x,y,f){
 c.textAlign='left';c.textBaseline='alphabetic';
 for(const {n,m,x:dx} of plan.out){
  const at=x+dx;
  if(n.t==='f'){
   const line=y-f*.3;c.lineWidth=Math.max(1.2,f/16);c.beginPath();c.moveTo(at+f*.06,line);c.lineTo(at+m.w-f*.06,line);c.stroke();
   paint(c,m.top,at+(m.w-m.top.w)/2,line-f*.12-m.top.d,f);paint(c,m.low,at+(m.w-m.low.w)/2,line+f*.12+m.low.a,f);
  }else if(n.t==='p'){paint(c,m.base,at,y,f);paint(c,m.up,at+m.base.w+f*.03,y-m.lift,f*.62)}
  else if(n.t==='g'){
   if(m.tall){
    const top=y-m.a,low=y+m.d,mid=(top+low)/2,s=f*.22;c.lineWidth=Math.max(1.2,f/16);
    c.beginPath();c.moveTo(at+s,top);c.quadraticCurveTo(at-f*.04,mid,at+s,low);c.moveTo(at+m.w-s,top);c.quadraticCurveTo(at+m.w+f*.04,mid,at+m.w-s,low);c.stroke();
   }else{c.font=font('(',f);c.fillText('(',at,y);c.fillText(')',at+m.w-m.side,y)}
   paint(c,m.inside,at+m.side,y,f);
  }else{const g=n.t==='i'?f*.62:f;c.font=n.t==='w'?g*.8+SANS:font(n.v,g);c.fillText(n.v,at+(n.t==='o'?f*.22:0),y+(n.t==='i'?f*.2:0))}
 }
}
function wrap(c,text,width){
 const lines=[''];
 for(const w of text.replace(/ ([=·+−]) /g,'\u00a0$1\u00a0').split(' ')){
  const next=lines.at(-1)?lines.at(-1)+' '+w:w;
  if(lines.at(-1)&&c.measureText(next).width>width)lines.push(w);else lines[lines.length-1]=next;
 }
 return lines;
}

/* The solution on the board */
const LOOKS={task:[NAME,'#f8fafc',''],ok:[GOOD,'#ecfdf3','✓'],warn:[WARN,'#fffbeb','!'],bad:[BAD,'#fee2e2','✗'],after:[GREY,'#f1f5f9',''],unknown:[WARN,'#fffbeb','?']};
const plans=new Map();
function layout(c,value){
 const s=norm(value),key=JSON.stringify(s);
 if(plans.has(key))return plans.get(key);
 const marks=check(s.rows),left=PAD+2*MARK+12;
 c.save();
 const lines=marks.map((m,i)=>({...m,look:LOOKS[m.s],f:measure(c,s.hide&&i?[word('…')]:m.tree,SIZE)}));
 const w=Math.ceil(Math.min(900,Math.max(440,left+Math.max(...lines.map(l=>l.f.w))+PAD+34)));
 let y=HEAD+8;
 lines.forEach((l,i)=>{
  // A very long line is drawn smaller instead of leaving the card.
  l.k=Math.min(1,(w-left-PAD-34)/l.f.w);c.font='14'+SANS;
  l.notes=s.hide&&i?[]:[s.rows[i].reason,l.note].filter(Boolean).flatMap((t,k,all)=>wrap(c,t,w-left-PAD-10).map(line=>({line,own:t===s.rows[i].reason&&(k===0)&&(all.length>1||!l.note)})));
  const tall=(l.f.a+l.f.d)*l.k+12;
  l.h=Math.max(2*MARK+8,tall)+l.notes.length*18+(l.notes.length?4:0);l.y=y;l.base=y+(Math.max(2*MARK+8,tall)+(l.f.a-l.f.d)*l.k)/2;l.mid=y+Math.max(2*MARK+8,tall)/2;l.under=y+Math.max(2*MARK+8,tall);
  y+=l.h+GAP;
 });
 c.restore();
 const plan={w,h:Math.ceil(y+FOOT-GAP),lines,left,foot:y+2,hide:s.hide,done:!s.hide&&lines.length>1&&!!lines.at(-1).done&&lines.every(l=>l.s!=='bad')};
 if(plans.size>120)plans.clear();
 plans.set(key,plan);return plan;
}
const size=(c,value)=>{const {w,h}=layout(c,value);return {w,h}};
function fit(plan,x,y,w,h){const k=Math.min(w/plan.w,h/plan.h);return {k,x:x+(w-plan.w*k)/2,y:y+(h-plan.h*k)/2}}
const writeBox=plan=>({x:plan.w-PAD-196,y:plan.foot,w:196,h:36});
function writeAt(c,value,box,p){
 const plan=layout(c,value),f=fit(plan,box.x,box.y,box.w,box.h),x=(p.x-f.x)/f.k,y=(p.y-f.y)/f.k,b=writeBox(plan);
 return x>=b.x-6&&x<=b.x+b.w+6&&y>=b.y-6&&y<=b.y+b.h+8;
}
function draw(c,value,x,y,w,h,button=false){
 const plan=layout(c,value),f=fit(plan,x,y,w,h),r=Math.min(12*f.k,w/4,h/4);
 c.save();c.setLineDash([]);c.textBaseline='alphabetic';
 c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle='#ffffff';c.fill();c.clip();
 c.fillStyle='#e0ecff';c.fillRect(x,y,w,f.y-y+HEAD*f.k);
 c.translate(f.x,f.y);c.scale(f.k,f.k);
 const words=(text,px,base,color,style,align='left')=>{c.fillStyle=color;c.font=style+SANS;c.textAlign=align;c.fillText(text,px,base)};
 words('Розв’язання по рядках',PAD,25,NAME,'bold 17');
 plan.lines.forEach((l,i)=>{
  const [color,back,sign]=plan.hide&&i?[GREY,'#f8fafc','']:l.look;
  c.beginPath();c.roundRect(PAD,l.y,plan.w-2*PAD,l.h,8);c.fillStyle=back;c.fill();c.strokeStyle=l.s==='bad'&&!plan.hide?BAD:'#dbe3ee';c.lineWidth=l.s==='bad'&&!plan.hide?1.8:1;c.stroke();
  c.beginPath();c.arc(PAD+4+MARK,l.mid,MARK-2,0,Math.PI*2);c.fillStyle=sign?color:'#ffffff';c.fill();c.strokeStyle=color;c.lineWidth=1.6;c.stroke();
  words(String(i+1),PAD+4+MARK,l.mid+5.5,sign?'#ffffff':color,'bold 16','center');
  if(sign)words(sign,plan.w-PAD-18,l.mid+7,color,'bold 20','center');
  c.save();c.translate(plan.left,l.base);c.scale(l.k,l.k);c.fillStyle=c.strokeStyle=INK;paint(c,l.f,0,0,SIZE);c.restore();
  l.notes.forEach((n,k)=>words(n.line,plan.left,l.under+12+k*18,n.own?GREY:color,'14'));
 });
 if(plan.done)words('✓ Рівняння розв’язано',PAD,plan.foot+24,GOOD,'600 15');
 if(button){
  const b=writeBox(plan);c.beginPath();c.roundRect(b.x,b.y,b.w,b.h,9);c.fillStyle=NAME;c.fill();
  words(plan.lines.length>1?'✎ Наступний рядок':'✎ Писати розв’язання',b.x+b.w/2,b.y+24,'#ffffff','600 15','center');
 }
 c.restore();
 c.save();c.setLineDash([]);c.strokeStyle=LINE;c.lineWidth=1.4;c.beginPath();c.roundRect(x,y,w,h,r);c.stroke();c.restore();
}

/* Window: a new task, or the lines of a solution that stands on the board */
let dialog=null,card=null,shown='',editing=-1,taskMode=false;
const KEYS=[['дріб','Дріб'],['( )','Дужки'],['→','До наступних дужок'],['^','Степінь'],['x','x'],['+','Плюс'],['−','Мінус'],['·','Помножити'],[':','Поділити'],['=','Дорівнює'],['≠','Не дорівнює'],['або','Або']];
const get=s=>dialog.querySelector(s);
function press(key){
 const field=get('input'),a=field.selectionStart??field.value.length,b=field.selectionEnd??a,chosen=field.value.slice(a,b);
 if(key==='→'){const next=field.value.indexOf('(',b),end=next<0?field.value.length:next+1;field.focus();field.setSelectionRange(end,end);return}
 const text=key==='дріб'?'('+chosen+')/()':key==='( )'?'('+chosen+')':key==='або'?' або ':key;
 field.setRangeText(text,a,b,'end');
 const at=key==='дріб'?a+(chosen?chosen.length+4:1):key==='( )'&&!chosen?a+1:a+text.length;
 field.focus();field.setSelectionRange(at,at);preview();
}
function picture(view,tree,f=22){
 const k=Math.min(3,Math.max(2,root.devicePixelRatio||1)),c=view.getContext('2d'),plan=measure(c,tree,f),room=(view.parentElement.clientWidth||300)-8,z=Math.min(1,room/(plan.w+4));
 const w=Math.ceil((plan.w+4)*z),h=Math.ceil((plan.a+plan.d+6)*z);
 view.width=w*k;view.height=h*k;view.style.width=w+'px';view.style.height=h+'px';c.scale(k*z,k*z);
 c.fillStyle=c.strokeStyle=getComputedStyle(dialog).color;paint(c,plan,2,plan.a+3,f);
}
const steps=()=>norm(card&&root.mb19.stepCard(card)?.steps113);
const taskLine=()=>taskMode||editing===0;
function understood(text){return taskLine()?prepare(text):read(text,(()=>{try{return prepare(steps().rows[0].expr)}catch{return null}})())}
// Nothing is judged while the pupil types; the picture only shows how the board reads the line.
function preview(){
 const text=get('input').value,view=get('.mbsc-look canvas'),note=get('[role=status]');view.hidden=true;note.textContent='';note.dataset.bad='';
 if(!text.trim())return;
 try{const {tree}=understood(text);view.hidden=false;picture(view,tree,24)}catch(e){note.textContent=e.message}
}
function say(text){const note=get('[role=status]');note.textContent=text;note.dataset.bad='1'}
function save(s){if(root.mb19.saveSteps(card,s))return true;say('Не вдалося зберегти: картку прибрали, закрили для змін або ви перейшли на іншу сторінку.');return false}
function submit(){
 const field=get('input'),text=field.value.trim();
 try{understood(text)}catch(e){say(e.message);field.focus();return}
 if(taskMode){
  const made=root.mb19.addSteps({rows:[{expr:text}],hide:false});
  if(!made)return;
  // The teacher gives the task, the pupil goes on writing.
  if(root.mbPupil)begin(made);else dialog.close();
  return;
 }
 const s=steps(),at=editing;
 if(at>=0){if(!s.rows[at]){edit(-1);return}s.rows[at]={...s.rows[at],expr:text,...(root.mbPupil?{own:true}:{})}}
 else if(s.rows.length>=ROWS){say('До '+ROWS+' рядків в одному розв’язанні.');return}
 else s.rows.push({expr:text,...(root.mbPupil?{own:true}:{})});
 if(!save(s))return;
 edit(-1);get('.mbsc-rows').lastElementChild?.scrollIntoView({block:'nearest'});
}
function edit(i){
 editing=i;const field=get('input'),row=i<0?null:steps().rows[i];
 field.value=row?row.expr:'';
 get('[data-save]').textContent=taskMode?'Поставити на дошку':i<0?'Додати рядок':'Зберегти рядок '+(i+1);
 get('[data-cancel]').hidden=i<0;get('label span').textContent=taskLine()?'Вираз або рівняння':i<0?'Наступний рядок':'Рядок '+(i+1);
 field.placeholder=taskLine()?'наприклад, (x^2-16)/(x^2+4x)':'';
 render();preview();field.focus();
}
function render(){
 const list=get('.mbsc-rows');list.replaceChildren();get('.mbsc-hide').hidden=taskMode||!!root.mbPupil;
 if(taskMode)return;
 const s=steps(),marks=check(s.rows),mine=!root.mbPupil||root.mb19.stepCard(card)?.studentWork===true;shown=JSON.stringify(s);
 get('.mbsc-hide input').checked=s.hide;
 s.rows.forEach((row,i)=>{
  const m=marks[i],item=document.createElement('li'),open=document.createElement(i||mine?'button':'div'),n=document.createElement('b'),body=document.createElement('span'),view=document.createElement('canvas');
  item.dataset.s=m.s;item.toggleAttribute('data-now',editing===i);n.textContent=i+1;body.append(view);view.setAttribute('role','img');view.setAttribute('aria-label',row.expr);
  for(const text of [row.reason,m.note])if(text){const small=document.createElement('small');small.textContent=text;body.append(small)}
  if(m.done&&i===s.rows.length-1&&marks.every(q=>q.s!=='bad')){const small=document.createElement('small');small.textContent='Рівняння розв’язано.';body.append(small)}
  const sign=document.createElement('i');sign.textContent=LOOKS[m.s][2];sign.setAttribute('aria-label',{ok:'правильно',bad:'помилка',warn:'перевірте',unknown:'не перевірено'}[m.s]||'');
  open.append(n,body,sign);item.append(open);
  if(open.type==='submit'){open.type='button';open.title='Змінити рядок '+(i+1);open.onclick=()=>edit(i)}
  if(i){
   const drop=document.createElement('button');drop.type='button';drop.className='mbsc-drop';drop.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';drop.setAttribute('aria-label','Прибрати рядок '+(i+1));
   drop.onclick=()=>{const now=steps();if(now.rows[i]?.expr!==row.expr)return render();now.rows.splice(i,1);if(save(now))edit(-1)};item.append(drop);
  }
  list.append(item);picture(view,m.tree);
 });
}
function build(){
 const style=document.createElement('style');style.textContent=`
#mb-steps{width:min(620px,96vw);max-height:92dvh;overflow:auto;box-sizing:border-box;padding:12px 14px 14px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);font:15px/1.4 system-ui,sans-serif}
#mb-steps::backdrop{background:#0006}
#mb-steps [hidden]{display:none!important}
#mb-steps header{display:flex;align-items:center;justify-content:space-between;gap:10px}
#mb-steps h2{margin:0;font-size:18px}
#mb-steps button{font:inherit;color:inherit;cursor:pointer}
#mb-steps header button,#mb-steps .mbsc-drop{flex:none;width:40px;height:40px;padding:0;border:0;background:none;font-size:24px;line-height:1}
#mb-steps .mbsc-drop{display:grid;place-items:center;opacity:.7}
#mb-steps ol{list-style:none;margin:6px 0 10px;padding:0;display:grid;gap:6px}
#mb-steps li{display:flex;align-items:center;border:1px solid var(--line);border-radius:10px}
#mb-steps li[data-s=ok]{border-color:#16a34a}#mb-steps li[data-s=bad]{border:2px solid #dc2626}#mb-steps li:is([data-s=warn],[data-s=unknown]){border-color:#d97706}
#mb-steps li[data-now]{outline:2px solid var(--accent);outline-offset:1px}
#mb-steps li>:first-child{flex:1;min-width:0;display:flex;align-items:center;gap:10px;height:auto;min-height:44px;padding:4px 8px;border:0;background:none;text-align:left}
#mb-steps li b{flex:none;width:20px;text-align:center}
#mb-steps li span{flex:1;min-width:0}
#mb-steps li small{display:block;font-size:13.5px;overflow-wrap:anywhere}
#mb-steps li i{flex:none;font:bold 20px system-ui}
#mb-steps li[data-s=ok] i{color:#16a34a}#mb-steps li[data-s=bad] i{color:#dc2626}#mb-steps li:is([data-s=warn],[data-s=unknown]) i{color:#d97706}
#mb-steps li[data-s=after]{opacity:.65}
#mb-steps canvas{display:block;background:none!important}
#mb-steps form label{display:block}
#mb-steps label span{display:block;font-weight:600;margin-bottom:4px}
#mb-steps input[type=text]{width:100%;height:46px;box-sizing:border-box;padding:0 10px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:inherit;font:19px system-ui,sans-serif}
#mb-steps .mbsc-look{min-height:44px;padding:6px 4px;box-sizing:border-box}
#mb-steps [role=status]{margin:0;font-size:14px;color:var(--muted,#64748b)}#mb-steps [role=status][data-bad="1"]{color:#dc2626}
#mb-steps .mbsc-keys{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin-top:8px}
#mb-steps .mbsc-keys button{height:42px;padding:0;border:1px solid var(--line);border-radius:9px;background:var(--bg);font-size:16px}
#mb-steps footer{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
#mb-steps footer button{height:44px;padding:0 16px;border:1px solid var(--line);border-radius:10px;background:none}
#mb-steps footer [data-save]{flex:1;border-color:#1d4ed8;background:#1d4ed8;color:#fff;font-weight:600}
#mb-steps .mbsc-hide{display:flex;align-items:center;gap:8px;margin-top:10px;font-size:14px}
#mb-steps :focus-visible{outline:2px solid var(--accent);outline-offset:1px}`;
 document.head.append(style);
 dialog=document.createElement('dialog');dialog.id='mb-steps';dialog.setAttribute('aria-label','Розв’язання по рядках');
 dialog.innerHTML='<header><h2>Розв’язання по рядках</h2><button type="button" aria-label="Закрити">×</button></header><ol class="mbsc-rows"></ol><form><label><span></span><input type="text" maxlength="'+CHARS+'" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"></label><div class="mbsc-look"><canvas hidden></canvas><p role="status"></p></div><div class="mbsc-keys"></div><footer><button type="submit" data-save></button><button type="button" data-cancel hidden>Не змінювати</button></footer></form><label class="mbsc-hide"><input type="checkbox"> Приховати рядки на дошці</label>';
 for(const [key,title] of KEYS){const b=document.createElement('button');b.type='button';b.textContent=key;b.title=title;b.setAttribute('aria-label',title);b.onpointerdown=e=>e.preventDefault();b.onclick=()=>press(key);get('.mbsc-keys').append(b)}
 get('header button').onclick=()=>dialog.close();
 get('form').onsubmit=e=>{e.preventDefault();submit()};
 get('input').oninput=preview;get('[data-cancel]').onclick=()=>edit(-1);
 get('.mbsc-hide input').onchange=e=>{const s=steps();s.hide=e.target.checked;save(s)};
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 dialog.addEventListener('close',()=>{card=null});
 document.body.append(dialog);
}
function begin(it){card=it;taskMode=!it;edit(-1)}
function open(it=null){
 if(document.querySelector('dialog[open]'))return;
 if(!dialog)build();
 dialog.showModal();begin(it);
}
// The other side of a shared board has changed the solution that is open here.
function changed(it){
 if(!dialog?.open||!card||root.mb19.stepCard(card)!==it)return;
 if(JSON.stringify(norm(it.steps113))!==shown){shown=JSON.stringify(norm(it.steps113));setTimeout(()=>{if(dialog.open&&card){if(editing>=steps().rows.length)edit(-1);else render()}})}
}
const api={parse,read,check,norm,size,writeAt,draw,open,changed};
if(typeof module==='object'&&module.exports)module.exports=api;else root.mbSteps=api;
})(typeof window==='object'?window:globalThis);
