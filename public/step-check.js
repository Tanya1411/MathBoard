/* A solution line by line: every line is compared with the task, and the first wrong one is shown.
   Exact arithmetic: polynomials and fractions with variables; equations in one variable, also with a variable below the line.
   Square roots, |x|, inequalities and systems are compared with numbers of 120 digits, see "Roots, inequalities and systems".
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
const PART=/([A-Za-z\uE000-\uF8FF])(\d+)/g;
const constant=r=>new Map(r[0]?[['',r]]:[]);
function joinKeys(a,b){
 if(!a||!b)return a||b;
 const powers={};
 for(const [,v,n] of (a+b).matchAll(PART))powers[v]=(powers[v]||0)+Number(n);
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
const symbols=p=>[...new Set([...p.keys()].join('').replace(/\d/g,''))].sort();
const isMade=v=>v>='\uE000';
// The letters of a polynomial, those below a root too.
const letters=p=>[...new Set(symbols(p).flatMap(v=>isMade(v)?made.get(v).letters:[v]))].sort();

/* Fractions of polynomials {n, d} */
const UNIT=constant(ONE);
function frac(n,d=UNIT){const c=number(d);return c&&(c[0]!==1n||c[1]!==1n)?{n:times(n,constant(div(ONE,c))),d:UNIT}:{n,d}}
function fadd(a,b,sign=1){
 return same(a.d,b.d)?frac(plus(a.n,b.n,sign),a.d):frac(plus(times(a.n,b.d),times(b.n,a.d),sign),times(a.d,b.d));
}
const fmul=(a,b)=>frac(times(a.n,b.n),times(a.d,b.d));
const equal=(a,b)=>same(times(a.n,b.d),times(b.n,a.d));

/* A root or a modulus is one more symbol of the polynomial: symbol → {abs, v: what is inside, letters} */
const made=new Map(),madeKeys=new Map();
const hasMade=p=>symbols(p).some(isMade);
const text=p=>[...p].map(([k,c])=>k+'='+c).sort().join('+');
function symbol(v,abs){
 const key=(abs?'|':'√')+text(v.n)+'/'+text(v.d);
 if(!madeKeys.has(key)){
  if(made.size>6000)throw Error('Забагато різних коренів. Оновіть сторінку.');
  const sign=String.fromCharCode(0xE000+made.size);
  made.set(sign,{abs,v,letters:[...new Set([...letters(v.n),...letters(v.d)])].sort()});madeKeys.set(key,sign);
 }
 return frac(new Map([[madeKeys.get(key)+'1',ONE]]));
}
const fixedLetters=v=>!letters(v.n).length&&!letters(v.d).length;
function isqrt(n){if(n<2n)return n;let x=1n<<BigInt(Math.ceil(n.toString(2).length/2));for(;;){const y=(x+n/x)>>1n;if(y>=x)return x;x=y}}
function rootOf(v){
 const r=v.d===UNIT?number(v.n):null;
 if(fixedLetters(v)&&value(v,new Map())<0n)throw Error('Під коренем від’ємне число.');
 if(r){const a=isqrt(r[0]),b=isqrt(r[1]);if(a*a===r[0]&&b*b===r[1])return frac(constant(R(a,b)))}
 return symbol(v,false);
}
function modulus(v){const r=v.d===UNIT?number(v.n):null;return r?frac(constant(r[0]<0n?neg(r):r)):symbol(v,true)}

/* One typed expression → its value, its picture and everything that it divides by.
   Below a slash stands one factor: 3/4x is three quarters of x. `tight` reads 3/4x as 3/(4x), to recognise that slip.
   A colon divides by the whole product or fraction after it: 12a:4a, x/3 : x/6. */
const LOOK={'а':'a','с':'c','е':'e','о':'o','р':'p','х':'x','у':'y','і':'i','к':'k','м':'m','т':'t','в':'b','А':'A','В':'B','С':'C','Е':'E','К':'K','М':'M','Н':'H','О':'O','Р':'P','Т':'T','Х':'X','І':'I'};
const HIGH='⁰¹²³⁴⁵⁶⁷⁸⁹';
function clean(text){
 return String(text).replace(/[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+/g,s=>'^'+(s[0]==='⁻'?'(-'+[...s.slice(1)].map(c=>HIGH.indexOf(c)).join('')+')':[...s].map(c=>HIGH.indexOf(c)).join('')))
  .replace(/[а-яіА-ЯІ]/g,c=>LOOK[c]||c).replace(/[−–—‒]/g,'-').replace(/[·×⋅∙•]/g,'*').replace(/sqrt/gi,'√').replace(/[∣ǀ]/g,'|').replace(/÷/g,':').replace(/\*\*/g,'^').replace(/[[{]/g,'(').replace(/[\]}]/g,')');
}
function parse(text,{tight=false,known='',side=1}={}){
 const source=clean(text);
 if(source.length>CHARS)throw Error('Рядок задовгий: до '+CHARS+' символів.');
 if(/[∛∜]/.test(source))throw Error('Поки перевіряю лише квадратні корені.');
 const tokens=source.match(/\d+(?:[.,]\d+)?|\S/g)||[],poles=[],under=[],open=[];let i=0;
 if(!tokens.length)throw Error('Введіть вираз.');
 const odd=tokens.find(t=>!/^(\d.*|[A-Za-z()+\-*/:^√|±])$/.test(t));
 if(odd)throw Error('Незрозумілий символ «'+odd+'».');
 const isNumber=t=>/^\d/.test(t||''),isLetter=t=>/^[A-Za-z]$/.test(t||''),starts=t=>t==='('||t==='√'||t==='|'&&open.at(-1)!=='|'||isLetter(t);
 const leaf=(v,op)=>({t:op?'o':'c',v});
 const bare=tree=>tree.length===1&&tree[0].t==='g'?tree[0].s:tree;
 function over(value){if(!value.n.size||hasMade(value.n)&&!letters(value.n).length&&zero(at(value.n,new Map())))throw Error('Знаменник дорівнює нулю.');poles.push(value.n);return {n:value.d,d:value.n}}
 function atom(){
  const t=tokens[i++];
  if(t==='('){
   if(open.push('(')>30)throw Error('Забагато дужок.');
   if(tokens[i]===')')throw Error('Порожні дужки.');
   const inside=sum();
   if(tokens[i++]!==')')throw Error('Не вистачає дужки «)».');
   open.pop();return {v:inside.v,s:[{t:'g',s:inside.s}]};
  }
  if(t==='|'&&open.at(-1)!=='|'){
   if(open.push('|')>30)throw Error('Забагато дужок.');
   const inside=sum();
   if(tokens[i++]!=='|')throw Error('Не вистачає другої риски модуля «|».');
   open.pop();return {v:modulus(inside.v),s:[{t:'b',s:inside.s}]};
  }
  if(t==='√'){
   if(tokens[i]==='-')throw Error('Після √ візьміть вираз у дужки: √(…).');
   if(!tokens[i])throw Error('Після √ напишіть число або вираз у дужках.');
   const inside=atom();
   if(tokens[i]==='^')throw Error('Поставте дужки: √(x^2) або (√x)^2.');
   const v=rootOf(inside.v);under.push(inside.v);return {v,s:[{t:'r',s:bare(inside.s)}]};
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
  if(['+','-','±'].includes(tokens[i])){
   const sign=tokens[i++],a=chunk(),v=sign==='-'||sign==='±'&&side<0?frac(plus(new Map(),a.v.n,-1),a.v.d):a.v;
   return {v,s:sign==='+'?a.s:[leaf(sign==='-'?'−':'±'),...a.s]};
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
  while(['+','-','±'].includes(tokens[i])){const op=tokens[i++],b=term();a={v:fadd(a.v,b.v,op==='-'?-1:op==='±'?side:1),s:[...a.s,leaf(op==='-'?'−':op,true),...b.s]}}
  return a;
 }
 const out=sum();
 if(i<tokens.length)throw Error(tokens[i]===')'?'Зайва дужка «)».':'Перед «'+tokens[i]+'» бракує знака.');
 return {...out,poles,under};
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

/* A typed line: an expression, a chain of equal expressions, equations, inequalities, intervals, pairs (x; y).
   «або» parts the line into clauses. Inside a clause equations are a list of roots (in a system all of them hold), and inequalities all hold.
   items: {c: clause, t: eq | rel | root of a pair | all | none, diff, op, poles, under, …} */
const NONE=/^(коренів|розв.{0,2}язків)\s+(немає|нема)$|^(немає|нема)\s+(коренів|розв.{0,2}язків)$|^([A-Za-zхуХУ]\s*∈\s*)?∅$/i,ALL=/(будь-яке|усі|всі)\s+(дійсне\s+|дійсні\s+)?(число|числа)$|^[A-Za-zхуХУ]\s*∈\s*[RℝР]$/i,MANY=/^(безліч|нескінченно багато)\s+розв.{0,2}язків$/i;
const op=v=>({t:'o',v}),word=v=>({t:'w',v}),sign=v=>({t:'c',v});
const SEP=/^(?:;|,(?!\d)|\s+(?:або|і|й|та)(?=\s)\s+)/i,FLIPPED={'<':'>','>':'<','≤':'≥','≥':'≤'};
// Separators inside brackets belong to an interval or to a pair.
function split(raw,by=SEP){
 const out=[''];let depth=0;
 for(let i=0;i<raw.length;){
  if(depth<=0){const m=raw.slice(i).match(by);if(m){out.push(m[0],'');i+=m[0].length;continue}}
  const c=raw[i++];if(/[([]/.test(c))depth++;else if(/[)\]]/.test(c))depth--;out[out.length-1]+=c;
 }
 return out;
}
function read(text,task,options={}){
 let raw=String(text??'').trim(),answer=false,domain=false;
 if(raw.length>CHARS)throw Error('Рядок задовгий: до '+CHARS+' символів.');
 raw=raw.replace(/^відповідь\s*[:.]?\s*/i,()=>{answer=true;return ''}).replace(/^(?:одз|о\.\s*д\.\s*з\.?)\s*[:.]?\s*/i,()=>{domain=true;return ''});
 if(domain&&!task)throw Error('ОДЗ запишіть у наступному рядку, а тут потрібне завдання.');
 const braced=/^\{/.test(raw)&&!/^\{[^{}]*\}$/.test(raw);
 raw=raw.replace(/[.;,\s]+$/,'').replace(/!=|<>/g,'≠').replace(/<=|=<|[⩽≦]/g,'≤').replace(/>=|[⩾≧]/g,'≥').replace(/(^|або\s*)\{/gi,'$1');
 if(!raw)throw Error('Введіть рядок розв’язання.');
 const pieces=split(raw),parts=pieces.filter((_,i)=>i%2===0).map(s=>s.trim());
 const known=options.known??(task?.known||''),opts={...options,known},read1=(s,side=1)=>parse(s,{...opts,side});
 const SIGN=/[=<>≤≥≠∈]/,several=parts.filter(p=>/=/.test(p)).length>1;
 let kind=domain?'ineq':task?.type||(parts.some(p=>/[^=]=[^=]/.test(p))?'equation':parts.some(p=>/[<>≤≥∈]/.test(p))&&SIGN.test(parts[0])?'ineq':'expr');
 const values=[],equations=[],conditions=[],poles=[],under=[],items=[],trees=[];
 let letter='',closed=!domain,clause=0,rels=0,made1=false,pairs=false;
 const note=e=>{poles.push(...e.poles);under.push(...e.under)};
 const isConst=e=>fixedLetters(e.v),lone=e=>e.s.length===1&&e.s[0].t==='c'&&e.v.d===UNIT&&letters(e.v.n).length===1&&!hasMade(e.v.n);
 parts.forEach((part,i)=>{
  const link=i?pieces[2*i-1].trim().toLowerCase():'';
  if(link==='або')clause++;
  const tree=[];trees.push({c:clause,link,tree});
  if(!part)throw Error('Між знаками «;» порожньо.');
  const add1=item=>items.push({c:clause,poles:[],under:[],...item});
  const own=(...es)=>({poles:es.flatMap(e=>e.poles),under:es.flatMap(e=>e.under)});
  if(NONE.test(part)&&kind!=='expr'){equations.push({none:true});add1({t:'none'});tree.push(word(part));return}
  if(ALL.test(part)&&kind!=='expr'){equations.push({all:true});add1({t:'all'});tree.push(word(part));return}
  if(MANY.test(part)&&kind==='system'){add1({t:'many'});tree.push(word(part));return}
  // (2; 3) is a pair in a system and an interval in an inequality
  const among=part.match(/^([A-Za-zхуаХУА])\s*∈\s*(.+)$/),range=(among?.[2]??part).replace(/([)\]}])\s*[UuУуVv∪]\s*(?=[([{])/g,'$1∪');
  const members=split(range,/^∪/).filter((_,k)=>k%2===0).map(s=>s.trim()),inside=s=>split(s.slice(1,-1),/^(?:;|,(?!\d))/).filter((_,k)=>k%2===0).map(x=>x.trim());
  if(among||/^[([].*[)\]]$/.test(range)&&members.every(s=>/^[([{].*[)\]}]$/.test(s)&&(s[0]==='{'||inside(s).length===2))){
   if(kind==='system'&&!among){
    if(members.length>1)throw Error('Розв’язки системи пишіть через «;»: (1; 2); (3; 4).');
    const at=inside(part).map(s=>read1(s));
    if(at.length!==2||task.names.length!==2||!at.every(isConst))throw Error('Розв’язок системи пишіть як пару чисел: (x; y).');
    at.forEach(note);pairs=true;add1({t:'pair',at:at.map(e=>e.v)});tree.push(sign('('),...at[0].s,word('; '),...at[1].s,sign(')'));return;
   }
   if(kind==='expr'||kind==='system')throw Error('Проміжок пишуть у розв’язанні нерівності.');
   const x=among?letters(read1(among[1]).v.n)[0]:known[0]||'x',set=[];if(among)tree.push(sign(x),op('∈'));
   members.forEach((s,k)=>{
    if(k)tree.push(op('∪'));
    if(!/^[([{].*[)\]}]$/.test(s))throw Error('Проміжок пишіть у дужках: (2; 5], (−∞; 3).');
    const ends=inside(s);tree.push(sign(s[0]));
    if(s[0]==='{'){for(const [n,e] of ends.entries()){const a=read1(e);if(!isConst(a))throw Error('У проміжку мають бути числа.');note(a);set.push({from:a.v,to:a.v,left:true,right:true});tree.push(...(n?[word('; ')]:[]),...a.s)}}
    else{
     if(ends.length!==2||!ends[0]||!ends[1])throw Error('Проміжок має два кінці через «;»: (2; 5].');
     const [from,to]=ends.map((e,n)=>{
      const far=e.replace(/\s/g,'').match(/^([-−–+]?)(?:∞|oo|оо)$/i);
      if(far){if((far[1]&&far[1]!=='+')!==(n===0))throw Error('Ліворуч пишіть −∞, праворуч +∞.');if((n?s.at(-1):s[0])===(n?']':'['))throw Error('Біля нескінченності дужка завжди кругла.');return {s:[sign(n?'+∞':'−∞')]}}
      const a=read1(e);if(!isConst(a))throw Error('У проміжку мають бути числа.');note(a);return a;
     });
     if(from.v&&to.v&&value(from.v,new Map())>value(to.v,new Map()))throw Error('У проміжку менше число стоїть ліворуч.');
     set.push({from:from.v,to:to.v,left:s[0]==='[',right:s.at(-1)===']'});tree.push(...from.s,word('; '),...to.s);
    }
    tree.push(sign(s.at(-1)));
   });
   rels++;add1({t:'set',x,set});return;
  }
  if(part.includes('≠')){
   const sides=part.split('≠');if(sides.length!==2)throw Error('Одна умова з ≠ за раз.');
   const [a,b]=sides.map(s=>read1(s)),diff=fadd(a.v,b.v,-1);note(a);note(b);conditions.push(diff.n);if(kind==='ineq')closed=closed&&lone(a)&&isConst(b);
   add1({t:'rel',op:'≠',diff,...own(a,b)});tree.push(...a.s,op('≠'),...b.s);return;
  }
  if(/[<>≤≥]/.test(part)){
   const marks=part.match(/[<>≤≥]/g),sides=part.split(/[<>≤≥]/).map(s=>s.trim());
   if(part.includes('±'))throw Error('Знак ± пишіть лише в рівнянні.');
   if(part.includes('='))throw Error('В одній частині рядка або рівність, або нерівність.');
   if(marks.length>2||marks.length===2&&/[<≤]/.test(marks[0])!==/[<≤]/.test(marks[1]))throw Error('Подвійну нерівність пишіть з однаковим напрямом знаків: 1 < x < 5.');
   if(sides.some(s=>!s))throw Error('Запишіть обидві частини нерівності.');
   const es=sides.map(s=>read1(s)),alone=es.filter(lone).length===1&&es.filter(isConst).length===es.length-1;
   if(!alone||marks.length===2&&!lone(es[1]))closed=false;
   es.forEach(note);rels++;tree.push(...es[0].s);
   marks.forEach((m,k)=>{add1({t:'rel',op:options.flip?FLIPPED[m]:m,diff:fadd(es[k].v,es[k+1].v,-1),...own(es[k],es[k+1])});tree.push(op(m),...es[k+1].s)});return;
  }
  if(kind==='expr'){
   if(values.length)throw Error('В одному рядку має бути один вираз.');
   const sides=part.split('=').map(s=>s.trim());
   if(sides.length>1&&!sides[0]){sides.shift();tree.push(op('='))}
   if(sides.length>1&&!sides.at(-1))sides.pop();
   sides.forEach((s,k)=>{if(s.includes('±'))throw Error('Знак ± пишіть лише в рівнянні.');const e=read1(s);if(k)tree.push(op('='));tree.push(...e.s);values.push(e.v);note(e)});
   return;
  }
  let sides=part.split('=').map(s=>s.trim());
  const turns=part.includes('±')?[1,-1]:[1];
  if(sides.length===1){
   // x = 3; −3 and "Відповідь: 3; −3"
   turns.forEach((side,k)=>{
    const e=read1(part,side);
    if(!isConst(e)||!(letter||answer)||kind==='system')throw Error(kind==='ineq'?'У цьому рядку має бути нерівність або проміжок.':'У цьому рядку має бути рівняння зі знаком «=».');
    const r=e.v.d===UNIT&&number(e.v.n),x=frac(new Map([[(letter||known[0]||'x')+'1',ONE]])),diff=fadd(x,e.v,-1);
    equations.push(r?{root:r}:{n:diff.n,poles:e.poles});note(e);add1({t:'eq',diff,lone:true,...own(e)});if(!k)tree.push(...e.s);
   });
   return;
  }
  if(sides.length>2)throw Error('Одне рівняння — один знак «=».');
  if(!sides[0]||!sides[1])throw Error('Запишіть обидві частини рівняння.');
  // x1 = 3, x_2 = −3
  let index='';sides[0]=sides[0].replace(/^([A-Za-zхуаХУА])_?([1-9])$/,(_,v,n)=>{index=n;return v});
  turns.forEach((side,k)=>{
   const [a,b]=sides.map(s=>read1(s,side)),single=lone(a)&&isConst(b);
   if(single)letter=letters(a.v.n)[0];else closed=false;
   note(a);note(b);const mine=own(a,b),diff=fadd(a.v,b.v,-1);
   equations.push({n:diff.n,poles:mine.poles});add1({t:'eq',diff,index,lone:single,...mine});
   if(!k)tree.push(...a.s,...(index?[{t:'i',v:index}]:[]),op('='),...b.s);
  });
 });
 if(kind==='expr'&&!values.length)throw Error('У цьому рядку немає виразу.');
 if(kind!=='expr'&&closed&&!equations.length&&!rels&&!pairs&&!items.some(e=>e.t==='many')&&kind!=='ineq')closed=false;
 const all=[...values.flatMap(v=>[v.n,v.d]),...poles,...under.flatMap(v=>[v.n,v.d]),...conditions,...items.flatMap(e=>e.diff?[e.diff.n,e.diff.d]:e.t==='set'?[new Map([[e.x+'1',ONE]])]:[])];
 const names=[...new Set(all.flatMap(letters))];
 made1=all.some(hasMade)||under.length>0;
 if(!task&&kind==='equation'&&names.length>1&&several)kind='system';
 // In a system, and between inequalities, a comma joins what holds together: it is drawn with a brace.
 const tree=[...(answer?[word('Відповідь: ')]:domain?[word('ОДЗ: ')]:[])];
 for(let c=0;c<=clause;c++){
  const group=trees.filter(t=>t.c===c),mine=items.filter(e=>e.c===c),letters1=new Set(mine.flatMap(e=>e.diff?letters(e.diff.n):[]));
  if(c)tree.push(word(' або '));
  const together=braced||kind==='system'&&letters1.size>1||mine.every(e=>e.t==='rel')&&mine.some(e=>e.op!=='≠');
  if(group.length>1&&together&&group.slice(1).every(g=>/^[;,]$/.test(g.link))&&!mine.some(e=>e.index))tree.push({t:'s',rows:group.map(g=>g.tree)});
  else group.forEach((g,k)=>{if(k)tree.push(word(/^[;,]$/.test(g.link)?g.link+'  ':' '+g.link+' '));tree.push(...g.tree)});
 }
 if(options.any)items.forEach((e,k)=>{e.c=k});
 return {type:kind,tree,values,equations,conditions,poles,under,items,rels,closed,braced,answer,domain,pairs,advanced:made1||rels>0||braced&&kind!=='system'||domain,known:names.join('')};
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

/* Roots, inequalities and systems.
   Numbers are whole multiples of 2^-400. What is nearer to zero than 2^-100 is zero: two different answers of a school task are never that close.
   A condition on x changes only where an expression in it is zero or stops to exist. Between two such places one number speaks for all. */
const BITS=400n,WHOLE=1n<<BITS,TINY=1n<<(BITS-100n),abs=a=>a<0n?-a:a,near=(a,b)=>abs(a-b)<TINY,zero=a=>abs(a)<TINY,times1=(a,b)=>(a*b)>>BITS,real=r=>(r[0]<<BITS)/r[1];
const DONE={equation:'Рівняння розв’язано',ineq:'Нерівність розв’язано',system:'Систему розв’язано'};
const ONLY='Тут немає рівняння. Якщо це допустимі значення, почніть рядок словом «ОДЗ:».';
const FLIP='Перевірте знак нерівності: після множення або ділення на від’ємне число він змінюється на протилежний.';
const ANY='Кома або «;» між нерівностями означає, що виконуються всі. Якщо досить однієї, пишіть «або».';
const STRANGE='Після піднесення до квадрата з’явився сторонній корінь. Підставте кожен корінь у рядок 1.',BOUND='Вираз під коренем не може бути від’ємним. Додайте умову або перевірте ОДЗ.';

// The value of a polynomial where the letters have values: null where a root or a fraction inside does not exist.
function at(p,point){
 let sum=0n;
 for(const [k,c] of p){
  let m=real(c);
  for(const [,v,n] of k.matchAll(PART)){
   const x=isMade(v)?madeAt(v,point):point.get(v);
   if(x===null||x===undefined)return null;
   for(let i=Number(n);i;i--)m=times1(m,x);
  }
  sum+=m;
 }
 return sum;
}
function madeAt(v,point){
 if(point.has(v))return point.get(v);
 const {abs:bars,v:inside}=made.get(v);let x=value(inside,point);
 if(x!==null)x=bars?abs(x):zero(x)?0n:x<0n?null:isqrt(x<<BITS);
 point.set(v,x);return x;
}
function value(v,point){const d=at(v.d,point),n=at(v.n,point);return d===null||n===null||zero(d)?null:(n<<BITS)/d}
const exists=(line,point)=>line.poles.every(p=>{const v=at(p,point);return v!==null&&!zero(v)})&&line.under.every(u=>{const v=value(u,point);return v!==null&&(zero(v)||v>0n)});

// Real roots of a polynomial given by its coefficients: between two neighbouring extremes there is at most one.
function numericRoots(list1){
 const top=list1.reduce((m,c)=>abs(c)>m?abs(c):m,0n);if(top<TINY)return null;
 let p=list1.map(c=>(c<<BITS)/top);while(zero(p.at(-1)))p.pop();
 if(p.length<2)return [];
 if(p.length===2)return [-(p[0]<<BITS)/p[1]];
 const f=x=>p.reduceRight((s,c)=>times1(s,x)+c,0n),lead=abs(p.at(-1)),far=WHOLE+p.reduce((m,c)=>{const q=(abs(c)<<BITS)/lead;return q>m?q:m},0n);
 const flat=x=>{let m=1n<<(BITS-150n);if(abs(x)>WHOLE)for(let i=1;i<p.length;i++)m=times1(m,abs(x));return abs(f(x))<=m};
 const stops=[-far,...numericRoots(p.slice(1).map((c,i)=>c*BigInt(i+1))),far],out=[];
 for(let i=0;i<stops.length;i++){
  if(i&&i<stops.length-1&&flat(stops[i]))out.push(stops[i]);
  if(i===stops.length-1)break;
  let [a,b]=[stops[i],stops[i+1]];if(i&&flat(a)||i+2<stops.length&&flat(b))continue;
  const up=f(a)<0n;if(up===f(b)<0n)continue;
  while(b-a>1n){const m=(a+b)>>1n;if(f(m)<0n===up)a=m;else b=m}
  out.push(b);
 }
 return tidy(out);
}
const tidy=xs=>xs.sort((a,b)=>a<b?-1:a>b?1:0).filter((x,i)=>!i||!near(x,xs[i-1]));
// p = a + b·s without the symbol s: a² − b²·s² is zero wherever p is.
function without1(p,s){
 const {abs:bars,v}=made.get(s),n=bars?times(v.n,v.n):v.n,d=bars?times(v.d,v.d):v.d,parts=[];
 for(const [k,c] of p){let up=0;const key=k.replace(PART,(m,l,e)=>l===s?(up=Number(e),''):m);(parts[up]||=new Map()).set(key,c)}
 const half=Math.floor((parts.length-1)/2),power=(q,e)=>{let o=UNIT;for(;e;e--)o=times(o,q);return o};
 let a=new Map(),b=new Map();
 parts.forEach((q,up)=>{const e=up>>1,whole=times(q,times(power(n,e),power(d,half-e)));if(up%2)b=plus(b,whole);else a=plus(a,whole)});
 return {a,b,free:b.size?plus(times(times(a,a),d),times(times(b,b),n),-1):a};
}
const last=p=>symbols(p).filter(v=>isMade(v)&&made.get(v).letters.length).at(-1);
function numeric(p,x){
 const out=[];
 for(const [k,c] of p){let up=0;const key=k.replace(PART,(m,v,e)=>v===x?(up=Number(e),''):m);out[up]=(out[up]||0n)+at(new Map([[key,c]]),new Map())}
 return Array.from(out,c=>c||0n);
}
// Where the polynomial can become zero. `only` leaves out the places that do not come from squaring.
function zeros(p,x){
 if(!p.size)return [];
 const s=last(p);
 if(!s)return numericRoots(numeric(p,x))||[];
 const {a,b,free}=without1(p,s);
 if(free.size){const own=last(free)?zeros(free,x):numericRoots(numeric(free,x));if(own)return own}
 return tidy([...zeros(a,x),...zeros(b,x)]);
}
function places(line,x){
 const seen=new Set(),out=[],polys=[...line.poles,...line.under.flatMap(u=>[u.n,u.d]),...line.items.flatMap(e=>e.diff?[e.diff.n,e.diff.d]:[]),...line.values.flatMap(v=>[v.n,v.d])];
 for(let i=0;i<polys.length;i++){
  const key=text(polys[i]);if(seen.has(key))continue;seen.add(key);
  out.push(...zeros(polys[i],x));
  for(const s of symbols(polys[i]).filter(isMade)){const {v}=made.get(s);polys.push(v.n,v.d)}
 }
 for(const e of line.items)if(e.t==='set')for(const r of e.set)for(const end of [r.from,r.to])if(end)out.push(value(end,new Map()));
 return tidy(out);
}
function simplest(a,b){
 // A short number strictly between a and b, for the explanation. The ends are known up to a tiny error.
 a+=TINY;b-=TINY;
 for(let d=1n;d<=64n;d*=2n){
  let best=null;const from=(a*d>>BITS)+1n,to=b*d>>BITS;
  for(const n of [0n,1n,-1n,2n,-2n,from,to])if(n*WHOLE>a*d&&n*WHOLE<b*d&&(best===null||abs(n)<abs(best)))best=n;
  if(best!==null)return (best<<BITS)/d;
 }
 return (a+b)>>1n;
}
// All different situations on the number line: every place and one number from every gap.
function spots(all){
 const xs=tidy([...all]),out=[];
 if(!xs.length)return [{x:0n}];
 out.push({x:simplest(xs[0]-4n*WHOLE,xs[0])});
 xs.forEach((x,i)=>{out.push({x,place:true});out.push({x:simplest(x,xs[i+1]??x+4n*WHOLE)})});
 return out;
}
const SIGNS={'<':v=>v<0n&&!zero(v),'>':v=>v>0n&&!zero(v),'≤':v=>v<0n||zero(v),'≥':v=>v>0n||zero(v),'≠':v=>!zero(v),'=':zero};
function holds(e,point){
 if(e.t==='all')return true;
 if(e.t==='none')return false;
 if(e.t==='set'){const x=point.get(e.x);return e.set.some(r=>[[r.from,r.left,1n],[r.to,r.right,-1n]].every(([end,closed,way])=>{if(!end)return true;const d=(x-value(end,new Map()))*way;return zero(d)?closed:d>0n}))}
 if(!exists(e,point))return false;
 const v=value(e.diff,point);return v!==null&&SIGNS[e.op||'='](v);
}
const isRule=e=>e.t==='rel'||e.t==='set';
function fits(line,point){
 const clauses=[...new Set(line.items.map(e=>e.c))].map(c=>line.items.filter(e=>e.c===c)),lists=clauses.map(c=>c.filter(e=>!isRule(e)));
 const some=l=>line.braced?l.every(e=>holds(e,point)):l.some(e=>holds(e,point)),rules=c=>c.filter(isRule).every(e=>holds(e,point));
 // x = 2 або x = −1, x ≥ 0: the condition belongs to every root.
 if(lists.every(l=>l.length))return lists.some(some)&&clauses.every(rules);
 return clauses.some((c,i)=>rules(c)&&(!lists[i].length||some(lists[i])));
}
const here=(x,v)=>new Map([[x,v]]);

function prepare(text){
 if(made.size>5000){made.clear();madeKeys.clear()}
 const task=read(text);
 if(task.type==='expr'){if(task.values.length>1)throw Error('Запишіть один вираз або одне рівняння.');return task}
 if(task.type==='system'){
  task.names=[...task.known].sort();
  if(task.rels||task.conditions.length)throw Error('Систему перевіряю лише з рівнянь, без нерівностей.');
  try{task.found=solveLine(task,task.names)}catch(e){task.cannot=e.message}
  return task;
 }
 task.letter=task.known[0]||'x';
 if(task.type==='ineq'&&task.known.length>1)throw Error('Нерівності перевіряю лише з однією змінною.');
 if(task.known.length<2&&!task.advanced){task.bad=task.poles.reduce((p,q)=>simple(product(p,list(q,task.letter))),[ONE]);task.set=solutions(task,task.letter)}
 return task;
}
const strange=(line,task)=>[...line.known].find(v=>!task.known.includes(v)&&task.known);
function oneLetter(task,line){
 if(task.known.length>1)throw Error('Із кількома буквами перевіряю не завжди. Перевірте цей рядок самі.');
 return task.known[0]||line.known[0]||'x';
}
function judgeSet(task,line,at){
 const x=oneLetter(task,line),other=strange(line,task),rule=task.type==='ineq',isList=line.items.every(e=>!isRule(e));
 if(other)return {s:'bad',note:'У завданні немає такої букви: '+other+'.'};
 const own=places(task,x),all=spots([...own,...places(line,x)]);
 if(rule&&isList&&!line.items.some(e=>e.t==='all'||e.t==='none'))return helper(task,line,x,all);
 // A double root and a root that squaring brings come from the same polynomial.
 const roots1=!rule&&task.items.some(e=>e.diff&&hasMade(e.diff.n))?tidy(task.items.flatMap(e=>e.diff?zeros(e.diff.n,x):[])):[];
 let lost=null,extra=null,squared=false,outside=false,any=false,anyHere=false;
 for(const spot of all){
  const a=fits(task,here(x,spot.x)),b=fits(line,here(x,spot.x));any||=a;anyHere||=b;
  if(a&&!b){if(!lost||lost.place&&!spot.place)lost=spot}
  if(b&&!a){
   const out=!exists(task,here(x,spot.x));
   if(!rule&&spot.place&&roots1.some(r=>near(r,spot.x))&&!out)squared=true;
   else if(out)outside=true;
   else if(rule&&under(task)&&!line.closed)squared=true;
   else if(!extra||extra.place&&!spot.place)extra=spot;
  }
 }
 if(rule){
  const wrong=[lost,extra].filter(Boolean).sort((a,b)=>!!a.place-!!b.place)[0];
  if(wrong){
   if(!anyHere)return {s:'bad',note:'Нерівність рядка '+at+' має розв’язки, а ця ні.'};
   if(wrong.place)return {s:'bad',note:'Перевірте крайні числа: чи входять вони у відповідь (строгий чи нестрогий знак).'};
   return {s:'bad',note:'Перевірте при '+x+' = '+tell(wrong.x)+': рядок '+at+(wrong===lost?' це число справджує, а цей ні.':' це число не справджує, а цей справджує.')};
  }
  if(outside)return line.closed?{s:'bad',note:under(task)?BOUND:'У відповідь потрапило число, за якого знаменник дорівнює нулю.'}:{s:'warn',note:under(task)?BOUND:POLE};
  if(squared)return {s:'warn',note:'Підносити до квадрата можна, лише коли обидві частини невід’ємні. Додайте умову.'};
  return {s:'ok',note:'',done:finished(line)&&DONE[under1(task)>1?'system':'ineq']};
 }
 if(lost||extra){
  if(lost&&!lost.place||extra&&!extra.place)return {s:'bad',note:'Змінилося, які числа підходять.'};
  if(!anyHere)return {s:'bad',note:'Тут коренів немає, а рівняння рядка '+at+' корінь має.'};
  if(!any)return {s:'bad',note:'Тут є корінь, а рівняння рядка '+at+' коренів не має.'};
  return {s:'bad',note:lost&&extra?'Корені вже не ті, що в рядку '+at+'. Перевірте знаки й обчислення.':lost?'Загубився корінь. Рівняння рядка '+at+' має їх більше.':'З’явився зайвий корінь.'};
 }
 if((squared||outside)&&!any&&line.closed)return {s:'bad',note:'Це число рівняння рядка 1 не справджує. Підставте його й перевірте.'};
 if(squared)return {s:'warn',note:STRANGE};
 if(outside)return {s:'warn',note:task.poles.length?POLE:under(task)?STRANGE:BOUND};
 return {s:'ok',note:'',done:line.closed&&DONE.equation};
}
const under=task=>task.under.length>0,under1=task=>task.items.some(e=>e.c)?1:task.rels;
// x > 5, one condition in every clause
const finished=line=>line.closed&&(line.items.some(e=>e.t==='set')||[...new Set(line.items.map(e=>e.c))].every(c=>{const own=line.items.filter(e=>e.c===c&&e.op!=='≠');return own.length<2||line.rels===1}));
// The zeros that a pupil looks for before the intervals are marked.
function helper(task,line,x,all){
 const mine=all.filter(s=>fits(line,here(x,s.x))),on=f=>all.filter(s=>f(here(x,s.x))),same1=a=>a.length===mine.length&&a.every(s=>mine.includes(s));
 const top=on(p=>task.items.some(e=>e.diff&&exists(e,p)&&zero(value(e.diff,p)??WHOLE))),top1=on(p=>task.items.some(e=>e.diff&&zero(at(e.diff.n,p)??WHOLE))),low=on(p=>task.poles.some(q=>zero(at(q,p)??WHOLE))),both=all.filter(s=>top.includes(s)||low.includes(s));
 if([top,top1,low,both].some(same1))return {s:'ok',note:''};
 throw Error('Це допоміжне рівняння перевірте самі.');
}
function judgeDomain(task,line){
 const x=oneLetter(task,line),other=strange(line,task);
 if(other)return {s:'bad',note:'У завданні немає такої букви: '+other+'.'};
 const rules=task.type==='expr'?task.items:[];
 for(const spot of spots([...places(task,x),...places(line,x)])){
  const p=here(x,spot.x);if(!rules.every(e=>holds(e,p)))continue;
  const a=exists(task,p),b=fits(line,p);if(a===b)continue;
  return {s:'bad',note:a?'Завдання має зміст і для інших чисел, яких в ОДЗ немає.':under(task)?'До ОДЗ потрапило число, за якого вираз під коренем від’ємний або знаменник дорівнює нулю.':'До ОДЗ потрапило число, за якого знаменник дорівнює нулю.'};
 }
 return {s:'ok',note:''};
}
// Conditions written beside an expression: true, false (wrong) or null (to be looked at by the teacher).
function boundsFit(line,task){
 const names=[...new Set([...task.known,...line.known])];
 if(names.length>1)return line.items.filter(isRule).every(e=>task.items.some(t=>t.op===e.op&&t.diff&&e.diff&&equal(t.diff,e.diff)))?true:null;
 const x=names[0]||'x';let good=true;
 for(const s of spots([...places(task,x),...places(line,x)])){
  const p=here(x,s.x);if(!exists(task,p)||!task.items.every(e=>holds(e,p))||!exists({poles:line.poles,under:line.under},p))continue;
  for(const e of line.items)if(!holds(e,p)){if(e.op==='≠')return false;good=null}
 }
 return good;
}
// A number for the explanation: exact when it is short.
function tell(v,digits=2){
 for(let d=1n;d<=60n;d++){const n=(v*d*2n+WHOLE)/(2n*WHOLE);for(const k of [n-1n,n,n+1n])if(near(v*d,k*WHOLE)){const r=R(k,d);return show(r)}}
 const ten=10n**BigInt(digits),n=(abs(v)*ten*2n+WHOLE)/(2n*WHOLE),t=String(n).padStart(digits+1,'0');
 return 'приблизно '+(v<0n?'−':'')+t.slice(0,-digits)+','+t.slice(-digits);
}
function compareValues(task,line,at1){
 const names=[...new Set([...task.known,...line.known])].sort(),points=[];
 if(names.length<2){
  const x=names[0]||'x';if(names.length)for(const n of [2n,3n,1n,4n,9n,5n,-1n,-2n,16n,-3n,7n,100n,-100n])points.push([n*WHOLE]);
  for(const s of spots([...places(task,x),...places(line,x)]))if(!s.place)points.push([s.x]);
 }else{
  const few=[2,3,1,4,9,5,-1,-2,7,.5,16,-3,6,-.5,8,25];
  for(let k=0;k<160;k++)points.push(names.map((_,i)=>BigInt(2*few[k<16?(k+i)%16:(k*(2*i+3)+(k>>4)*(i+1)*5+i)%16])*WHOLE/2n));
  for(const n of [2n,3n,-2n,-3n])points.push(names.map(()=>n*WHOLE));
 }
 const list1=p=>names.map(v=>v+' = '+tell(p.get(v))).join(', ');
 let seen=0,wrong=null,rightAbove=0,gap=null;
 for(const values of points){
  const p=new Map(names.map((v,i)=>[v,values[i]]));
  if(!task.items.every(e=>holds(e,p))||!exists(task,p))continue;
  const a=value(task.values[0],p);if(a===null)continue;seen++;
  const plain=new Map(names.map((v,i)=>[v,values[i]]));
  for(const v of line.values){
   const b=value(v,plain);
   if(b===null||!exists(line,plain)){if(!line.poles.some(q=>{const d=at(q,plain);return d!==null&&zero(d)}))gap||=p;continue}
   const size1=abs(a)>WHOLE?abs(a):WHOLE;
   if(abs(a-b)<times1(size1,TINY)){if(values.every(c=>c>0n))rightAbove++;continue}
   const above=values.every(c=>c>0n);if(!wrong||above&&!wrong.above)wrong={p,a,b,above};
  }
 }
 if(!seen)throw Error('Не знаходжу чисел, за яких завдання має зміст. Перевірте його.');
 if(wrong){
  let k=2;while(k<12&&tell(wrong.a,k)===tell(wrong.b,k))k++;
  const words='ядок '+at1+' дорівнює '+tell(wrong.a,k)+', а цей '+tell(wrong.b,k)+'.';
  if(!names.length)return {s:'bad',note:'Р'+words};
  return {s:'bad',note:(!wrong.above&&rightAbove?'Це правильно не завжди: √(a²) = |a|. ':'')+'Перевірте при '+list1(wrong.p)+': р'+words};
 }
 if(gap)return {s:'warn',note:'При '+list1(gap)+' рядок 1 має зміст, а цей ні. Потрібна умова, наприклад '+names[0]+' ≥ 0.'};
 return null;
}

/* Systems of equations. A linear one is brought to its simplest form, in another one the letters are eliminated (resultant). */
const degree=p=>Math.max(0,...[...p.keys()].map(k=>[...k.matchAll(PART)].reduce((s,m)=>s+Number(m[2]),0)));
function linear(eqs,names){
 const rows=eqs.map(e=>[...names.map(v=>e.diff.n.get(v+'1')||ZERO),neg(e.diff.n.get('')||ZERO)]);let r=0;
 for(let c=0;c<=names.length&&r<rows.length;c++){
  const k=rows.findIndex((row,i)=>i>=r&&row[c][0]);if(k<0)continue;
  [rows[r],rows[k]]=[rows[k],rows[r]];const lead=rows[r][c];rows[r]=rows[r].map(v=>div(v,lead));
  rows.forEach((row,i)=>{if(i!==r&&row[c][0]){const q=row[c];rows[i]=row.map((v,j)=>add(v,neg(mul(q,rows[r][j]))))}});
  if(c===names.length)return {points:[]};
  r++;
 }
 const kept=rows.slice(0,r);
 return r===names.length?{points:[kept.map(row=>real(row.at(-1)))]}:{key:kept.map(row=>row.map(show).join()).join(';'),kept};
}
function polynomial(p){for(let s;s=last(p);){p=without1(p,s).free;if(!p.size)throw Error(HARD)}return p}
const HARD='Цю систему дошка розв’язати не може. Перевірте рядки самі.';
function resultant(p,q,y){
 const by=f=>{const out=[];for(const [k,c] of f){let up=0;const key=k.replace(PART,(m,v,e)=>v===y?(up=Number(e),''):m);(out[up]||=new Map()).set(key,c)}return Array.from(out,c=>c||new Map())};
 const a=by(p),b=by(q),m=a.length-1,n=b.length-1,size1=m+n;
 if(!size1||size1>8)throw Error(HARD);
 const rows=[...Array.from({length:n},(_,i)=>[a,m,i]),...Array.from({length:m},(_,i)=>[b,n,i])].map(([f,d,i])=>Array.from({length:size1},(_,j)=>f[d-(j-i)]&&j>=i?f[d-(j-i)]:new Map()));
 const seen=new Map();
 const minor=(r,used)=>{
  if(r===size1)return UNIT;
  if(seen.has(used))return seen.get(used);
  let sum=new Map(),way=1;
  for(let j=0;j<size1;j++){if(used>>j&1)continue;if(rows[r][j].size)sum=plus(sum,times(rows[r][j],minor(r+1,used|1<<j)),way);way=-way}
  seen.set(used,sum);return sum;
 };
 return minor(0,0);
}
function solve(eqs,names){
 if(eqs.every(e=>e.diff&&!e.poles.length&&!e.under.length&&number(e.diff.d)&&!hasMade(e.diff.n)&&degree(e.diff.n)<2))return linear(eqs,names);
 const ps=eqs.map(e=>polynomial(e.diff.n)).filter(p=>p.size);
 if(ps.some(p=>!letters(p).length))return {points:[]};
 if(names.length!==2||ps.length<2)throw Error(HARD);
 const [x,y]=names,roots1=(keep,drop)=>{
  const alone=ps.find(p=>!letters(p).includes(drop));
  const found=numericRoots(numeric(alone||resultant(ps[0],ps[1],drop),keep));if(!found)throw Error(HARD);return found;
 };
 const points=[];
 for(const a of roots1(x,y))for(const b of roots1(y,x)){
  const p=()=>new Map([[x,a],[y,b]]);if(eqs.every(e=>holds(e,p())))points.push([a,b]);
 }
 return {points};
}
// The clauses of a line, and also x1 = 2, y1 = 3; x2 = 3, y2 = 2.
function cases(line){
 const list1=line.items;
 const key=e=>e.c+'/'+(list1.every(q=>q.index)?e.index:'');
 return [...new Set(list1.map(key))].map(k=>list1.filter(e=>key(e)===k));
}
function solveLine(line,names){
 const points=[],keep=q=>{if(!points.some(p=>p.every((v,i)=>near(v,q[i]))))points.push(q)};
 if(line.items.every(e=>e.t==='many'))return {many:true};
 for(const c of cases(line)){
  if(c.some(e=>e.t==='none'))continue;
  if(c.some(e=>e.t==='all'||e.t==='many'||e.t==='set'))throw Error('Цей рядок системи перевірте самі.');
  if(c.every(e=>e.t==='pair')){c.forEach(e=>keep(e.at.map(v=>value(v,new Map()))));continue}
  const r=solve(c.filter(e=>e.t==='eq'),names);
  if(!r.points){if(cases(line).length>1)throw Error(HARD);return r}
  r.points.filter(p=>c.filter(e=>e.t==='rel').every(e=>holds(e,new Map(names.map((v,i)=>[v,p[i]]))))).forEach(keep);
 }
 return {points};
}
function judgeSystem(task,line,at){
 const other=strange(line,task),names=task.names,found=task.found,eqs=line.items.filter(e=>e.t==='eq');
 if(other)return {s:'bad',note:'У системі немає такої букви: '+other+'.'};
 if(!found)throw Error(task.cannot);
 if(line.items.every(e=>e.t==='rel'))throw Error('У цьому рядку має бути рівняння.');
 const wrong={s:'bad',note:'Розв’язок системи з рядка '+at+' цього рівняння не справджує. Перевірте знаки й обчислення.'};
 // One equation that follows from the system, or the values of one letter
 const used=new Set(eqs.flatMap(e=>letters(e.diff.n))),single=line.items.length===1||used.size===1&&eqs.every(e=>e.lone);
 if(eqs.length&&eqs.length===line.items.length&&single){
  if(!found.points){
   if(eqs.length===1&&found.kept&&degree(eqs[0].diff.n)<2&&!hasMade(eqs[0].diff.n)&&!eqs[0].poles.length){
    const row=names.map(v=>eqs[0].diff.n.get(v+'1')||ZERO),more=linear([...kept(found,names),eqs[0]],names);
    return more.key===found.key?{s:'ok',note:''}:{...wrong,note:row.every(c=>!c[0])?'Ця рівність неправильна.':'Це рівняння з системи не випливає.'};
   }
   throw Error(HARD);
  }
  const points=found.points.map(p=>()=>new Map(names.map((v,i)=>[v,p[i]])));
  if(!points.length)return eqs.every(e=>e.lone)?{s:'bad',note:'Система рядка '+at+' розв’язків не має.'}:{s:'ok',note:''};
  const fit=points.every(p=>eqs.some(e=>holds(e,p()))),reached=eqs.every(e=>points.some(p=>holds(e,p())));
  if(fit&&(reached||!eqs.every(e=>e.lone)))return {s:'ok',note:''};
  if(reached&&eqs.every(e=>e.lone))return {s:'warn',note:'Це ще не всі значення '+[...used][0]+'.'};
  return wrong;
 }
 const mine=solveLine(line,names);
 if(mine.many||found.key||mine.key){
  if(mine.many?found.key:mine.key===found.key)return {s:'ok',note:'',done:mine.many&&DONE.system};
  return {s:'bad',note:found.key?'Система рядка '+at+' має безліч розв’язків, а ця ні.':'Ця система вже не рівносильна рядку '+at+': розв’язків стало безліч.'};
 }
 const has=(list1,q)=>list1.some(p=>p.every((v,i)=>near(v,q[i]))),lost=found.points.some(p=>!has(mine.points,p)),extra=mine.points.some(p=>!has(found.points,p));
 if(!lost&&!extra)return {s:'ok',note:'',done:(line.closed||line.pairs)&&DONE.system};
 if(!mine.points.length)return {s:'bad',note:'Тут розв’язків немає, а система рядка '+at+' розв’язок має.'};
 if(!found.points.length)return {s:'bad',note:'Система рядка '+at+' розв’язків не має.'};
 if(!extra&&line.closed&&!line.answer&&!line.pairs)return {s:'warn',note:'Система має ще розв’язки.'};
 return {s:'bad',note:extra&&lost?'Розв’язки вже не ті, що в рядку '+at+'. Перевірте знаки й обчислення.':lost?'Загубився розв’язок. Система рядка '+at+' має їх більше.':'З’явився зайвий розв’язок. Підставте його в рядок 1.'};
}
const kept=(found,names)=>found.kept.map(row=>({diff:{n:row.reduce((p,c,i)=>plus(p,c[0]?new Map([[i<names.length?names[i]+'1':'',i<names.length?c:neg(c)]]):new Map()),new Map()),d:UNIT}}));
const conditionsFit=(line,task)=>{
 if(!line.conditions.length&&!line.rels)return true;
 if(line.advanced||task.advanced)return boundsFit(line,task);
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
 if(line.domain)return judgeDomain(task,line);
 if(task.type==='system')return judgeSystem(task,line,at);
 if(task.type!=='expr'&&(task.advanced||line.advanced))return judgeSet(task,line,at);
 const fit=conditionsFit(line,task);
 if(fit===false)return {s:'bad',note:'Умова з ≠ не відповідає знаменникам.'};
 if(task.type==='expr'){
  if(task.advanced||line.advanced){const other=compareValues(task,line,at);if(other)return other}
  else if(!line.values.every(v=>equal(task.values[0],v)))return {s:'bad',note:sample(task,line,at)};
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
 return {s:'ok',note:'',done:line.closed&&DONE.equation};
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
   if(result.s==='bad'&&task.type==='equation'&&!line.domain&&line.items.every(e=>e.t==='rel'))throw Error(ONLY);
   if(result.s==='bad'){
    wrong=true;
    const fits=options=>{try{return judge(task,read(row.expr,task,options),at).s!=='bad'}catch{return false}};
    if(/\//.test(row.expr)&&fits({tight:true}))result.note=TIGHT;
    else if(line.rels&&!line.domain&&fits({flip:true}))result.note=FLIP;
    else if(line.rels>1&&!line.domain&&fits({any:true}))result.note=ANY;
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
  }else if(n.t==='r'){
   const inside=measure(c,n.s,f);m={w:inside.w+f*.72,a:Math.max(f*.75,inside.a)+f*.14,d:inside.d,inside};
  }else if(n.t==='b'){
   const inside=measure(c,n.s,f);m={w:inside.w+f*.4,a:inside.a+f*.04,d:inside.d+f*.02,inside};
  }else if(n.t==='s'){
   const rows=n.rows.map(r=>measure(c,r,f)),gap=f*.22,tall=rows.reduce((t,r)=>t+r.a+r.d,gap*(rows.length-1));
   m={w:Math.max(...rows.map(r=>r.w))+f*.62,a:tall/2+f*.28,d:tall/2-f*.28,rows,gap};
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
  }else if(n.t==='r'){
   const top=y-m.a+f*.06,low=y+Math.min(m.d,f*.16+Math.max(0,m.d-f*.22));c.lineWidth=Math.max(1.2,f/16);
   c.beginPath();c.moveTo(at+f*.06,y-f*.24);c.lineTo(at+f*.18,y-f*.32);c.lineTo(at+f*.34,low);c.lineTo(at+f*.54,top);c.lineTo(at+m.w-f*.06,top);c.stroke();
   paint(c,m.inside,at+f*.6,y,f);
  }else if(n.t==='b'){
   c.lineWidth=Math.max(1.2,f/16);c.beginPath();for(const px of [at+f*.11,at+m.w-f*.11]){c.moveTo(px,y-m.a);c.lineTo(px,y+m.d)}c.stroke();paint(c,m.inside,at+f*.2,y,f);
  }else if(n.t==='s'){
   const top=y-m.a,low=y+m.d,mid=(top+low)/2,a=at+f*.12,b=at+f*.28,e=at+f*.42,r=f*.2;c.lineWidth=Math.max(1.3,f/15);
   c.beginPath();c.moveTo(e,top);c.quadraticCurveTo(b,top,b,top+r);c.lineTo(b,mid-r);c.quadraticCurveTo(b,mid,a,mid);c.quadraticCurveTo(b,mid,b,mid+r);c.lineTo(b,low-r);c.quadraticCurveTo(b,low,e,low);c.stroke();
   let line=top;for(const r of m.rows){paint(c,r,at+f*.6,line+r.a,f);line+=r.a+r.d+m.gap}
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
  // A line with a fraction is taller.
  let deep=-6;for(const n of l.notes){const extra=n.line.includes('/')?6:0;deep+=18+extra;n.y=deep;deep+=extra}
  l.h=Math.max(2*MARK+8,tall)+(l.notes.length?deep+10:0);l.y=y;l.base=y+(Math.max(2*MARK+8,tall)+(l.f.a-l.f.d)*l.k)/2;l.mid=y+Math.max(2*MARK+8,tall)/2;l.under=y+Math.max(2*MARK+8,tall);
  y+=l.h+GAP;
 });
 c.restore();
 const plan={w,h:Math.ceil(y+FOOT-GAP),lines,left,foot:y+2,hide:s.hide,done:!s.hide&&lines.length>1&&lines.every(l=>l.s!=='bad')&&lines.at(-1).done};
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
  l.notes.forEach(n=>words(n.line,plan.left,l.under+n.y,n.own?GREY:color,'14'));
 });
 if(plan.done)words('✓ '+plan.done,PAD,plan.foot+24,GOOD,'600 15');
 if(button){
  const b=writeBox(plan);c.beginPath();c.roundRect(b.x,b.y,b.w,b.h,9);c.fillStyle=NAME;c.fill();
  words(plan.lines.length>1?'✎ Наступний рядок':'✎ Писати розв’язання',b.x+b.w/2,b.y+24,'#ffffff','600 15','center');
 }
 c.restore();
 c.save();c.setLineDash([]);c.strokeStyle=LINE;c.lineWidth=1.4;c.beginPath();c.roundRect(x,y,w,h,r);c.stroke();c.restore();
}

/* Window: a new task, or the lines of a solution that stands on the board */
let dialog=null,line=null,card=null,shown='',editing=-1,taskMode=false;
const KEYS=[['дріб','Дріб'],['( )','Дужки'],['→','Далі: до знаменника, за дріб або до наступних дужок'],['^','Степінь'],['x','x'],['+','Плюс'],['−','Мінус'],['·','Помножити'],[':','Поділити'],['=','Дорівнює'],['≠','Не дорівнює'],['або','Або'],
 ['√','Квадратний корінь'],['| |','Модуль'],['<','Менше'],['>','Більше'],['≤','Менше або дорівнює'],['≥','Більше або дорівнює'],
 [';','Крапка з комою: між рівняннями системи, між числами'],['±','Плюс-мінус'],['∞','Нескінченність'],['∈','Належить'],['∪','Об’єднання проміжків'],['∅','Розв’язків немає']];
const get=s=>dialog.querySelector(s);
function press(key){
 if(key==='дріб')line.fraction();else if(key==='→')line.next();
 else if(key==='( )')line.insert('(',')');else if(key==='√')line.insert('√(',')');else if(key==='| |')line.insert('|','|');
 else line.insert(key===';'?'; ':key==='або'?' або ':key);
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
 const text=line.value,view=get('.mbsc-look canvas'),note=get('[role=status]');view.hidden=true;note.textContent='';note.dataset.bad='';
 if(!text.trim())return;
 if(line.unfinished){note.textContent='Допишіть дріб.';return}
 try{const {tree}=understood(text);view.hidden=false;picture(view,tree,24)}catch(e){note.textContent=e.message}
}
function say(text){const note=get('[role=status]');note.textContent=text;note.dataset.bad='1'}
function save(s){if(root.mb19.saveSteps(card,s))return true;say('Не вдалося зберегти: картку прибрали, закрили для змін або ви перейшли на іншу сторінку.');return false}
function submit(){
 const text=line.value.trim();
 if(line.unfinished){say('Допишіть дріб.');return}
 try{understood(text)}catch(e){say(e.message);line.focus();return}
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
 editing=i;const row=i<0?null:steps().rows[i];
 line.value=row?row.expr:'';
 get('[data-save]').textContent=taskMode?'Поставити на дошку':i<0?'Додати рядок':'Зберегти рядок '+(i+1);
 get('[data-cancel]').hidden=i<0;get('.mbsc-ask').textContent=line.label=taskLine()?'Вираз, рівняння, нерівність або система':i<0?'Наступний рядок':'Рядок '+(i+1);
 line.placeholder=taskLine()?'наприклад, √48+√12 або 2x+y=5; x-y=1':'';
 // Simplifying an expression needs no ∞ or ±.
 const simple1=!taskLine()&&(()=>{try{return prepare(steps().rows[0].expr).type==='expr'}catch{return false}})();
 [...get('.mbsc-keys').children].forEach((b,k)=>{b.hidden=simple1&&k>=18});
 render();preview();line.focus();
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
  if(m.done&&i===s.rows.length-1&&marks.every(q=>q.s!=='bad')){const small=document.createElement('small');small.textContent=m.done+'.';body.append(small)}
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
#mb-steps .mbsc-ask{font-weight:600;margin-bottom:4px}
#mb-steps .mbf-field{display:flex;width:100%;min-height:46px;padding:0 10px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:inherit}
#mb-steps .mbf-field input{font:19px system-ui,sans-serif;color:inherit}#mb-steps .mbf-field.mbf-plain{height:46px}#mb-steps .mbf-field.mbf-plain input{padding:0}
#mb-steps .mbf-field input:focus-visible{outline:none}#mb-steps .mbf-field:focus-within{outline:2px solid var(--accent);outline-offset:1px}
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
 line=root.mbFractions.field({placeholder:'',maxLength:CHARS});
 dialog=document.createElement('dialog');dialog.id='mb-steps';dialog.setAttribute('aria-label','Розв’язання по рядках');
 dialog.innerHTML='<header><h2>Розв’язання по рядках</h2><button type="button" aria-label="Закрити">×</button></header><ol class="mbsc-rows"></ol><form><div class="mbsc-ask"></div><div class="mbsc-look"><canvas hidden></canvas><p role="status"></p></div><div class="mbsc-keys"></div><footer><button type="submit" data-save></button><button type="button" data-cancel hidden>Не змінювати</button></footer></form><label class="mbsc-hide"><input type="checkbox"> Приховати рядки на дошці</label>';
 for(const [key,title] of KEYS){const b=document.createElement('button');b.type='button';b.textContent=key;b.title=title;b.setAttribute('aria-label',title);b.onpointerdown=e=>e.preventDefault();b.onclick=()=>press(key);get('.mbsc-keys').append(b)}
 get('header button').onclick=()=>dialog.close();
 get('form').onsubmit=e=>{e.preventDefault();submit()};
 get('.mbsc-ask').after(line.root);line.root.addEventListener('input',preview);get('[data-cancel]').onclick=()=>edit(-1);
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
