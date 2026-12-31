// Answers are recomputed from the visible text, independently from the generators.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const module={exports:{}};
vm.runInNewContext(readFileSync(new URL('../public/topic-tasks.js',import.meta.url),'utf8'),{module,Math});
const {topics,sections,generate,warmup}=module.exports;
let seed=20261224;
const source=()=>{seed=(seed*1664525+1013904223)%4294967296;return seed/4294967296};
const digits='⁰¹²³⁴⁵⁶⁷⁸⁹';
const js=t=>t.replace(/(\d) (?=\d+\/)/g,'$1+').replace(/−/g,'-').replace(/(\d),(\d)/g,'$1.$2').replace(/ · /g,'*').replace(/ : /g,'/')
 .replace(/√\((.*)\)/g,'Math.sqrt($1)').replace(/√(\d+)/g,'Math.sqrt($1)').replace(/\|([^|]+)\|/g,'Math.abs($1)')
 .replace(/([)\dxy])([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g,(_,b,p)=>b+'**('+[...p].map(c=>c==='⁻'?'-':digits.indexOf(c)).join('')+')')
 .replace(/(\d)(Math|[x(])/g,'$1*$2').replace(/([x)])\(/g,'$1*(').replace(/(^|[-+(= ])-(\d+|x)\*\*/g,'$1-1*$2**');
const evaluate=(t,x=0)=>Function('x','return '+js(t))(x);
const near=(a,b)=>Math.abs(a-b)<1e-7*Math.max(1,Math.abs(a),Math.abs(b));
let sums=0,equations=0;
for(const grade of [5,6,7,8,9,10,11])assert(topics.filter(t=>t.grade===grade).length>=6);
assert.equal(new Set(topics.map(t=>t.grade+t.title)).size,topics.length);
// Every topic can be found by subject, and a subject mixes its own classes only.
for(const s of sections){assert(s.topics.every(Boolean),s.title);const tasks=generate(s,source),keys=tasks.map(t=>t.ref.slice(0,t.ref.lastIndexOf('|')));
 assert.equal([...new Set(keys)].sort().join(),[...s.refs].sort().join(),s.title);
 if(s.title==='Рівняння')assert(!tasks.some(t=>/нерівність|Спростіть/.test(t.text)));
 if(s.title==='Нерівності')assert(!tasks.some(t=>/рівняння/.test(t.text)));}
assert.equal(topics.filter(t=>!sections.some(s=>s.topics.includes(t))).map(t=>t.key).join(),'');
for(const topic of topics)for(let round=0;round<250;round++)for(const {text,answer} of generate(topic,source)){
 const at=topic.title+': '+text+' => '+answer;
 assert(!/undefined|NaN|Infinity|null|true|false|\+ −|− −|(^|[^\d,])1[xyabt]/.test(text+' | '+answer),at);
 assert(answer.length&&text.length<330&&answer.length<120,at);
 const sum=text.match(/^Обчисліть(?: зручним способом)?: ([-−\d\s,.+·:/()|√⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)$/);
 if(sum&&!/⁄/.test(text)){
  // A slash without spaces is a fraction and binds before division.
  const expression=sum[1].replace(/(?:(\d+) )?(\d+)\/(\d+)/g,(_,w,n,d)=>'('+(w?w+'+':'')+n+'/'+d+')');
  assert(near(evaluate(expression),evaluate(answer)),at);sums++;
 }
 const equation=text.match(/^Розв’яжіть рівняння: ([^=\n]+) = ([^=\n]+)$/);
 if(equation&&!/sin|cos|tg|log|ˣ/.test(text)){
  const sides=equation.slice(1).map(v=>v.replace(/ : /g,'/'));
  for(const root of answer.replace(/^x = /,'').split('; ')){
   const x=evaluate(root);assert(near(evaluate(sides[0],x),evaluate(sides[1],x)),at);equations++;
  }
 }
}
assert(sums>5000&&equations>4000,`${sums} ${equations}`);
// Warm-up: three to five different tasks, only from known topics below 80 %, the weakest first.
const plainOf=v=>JSON.parse(JSON.stringify(v));
for(let round=0;round<200;round++)for(const [progress,count,first] of [
 [{'Теорема Піфагора':[0,3]},3,'Теорема Піфагора'],
 [{'Теорема Вієта':[2,4],'Раціональні дроби':[0,4]},4,'Раціональні дроби'],
 [{'Теорема Вієта':[1,4],'Раціональні дроби':[2,4],'Квадратні корені':[5,5],'Площі фігур':[3,4],'Інші задачі':[0,9]},3,'Теорема Вієта'],
 [Object.fromEntries(topics.slice(0,9).map((t,i)=>[t.title,[i?2:0,6]])),5,topics[0].title]
]){
 const {weak,tasks}=plainOf(warmup(progress,source));
 assert.equal(tasks.length,count);assert.equal(new Set(tasks.map(t=>t.text)).size,count);
 assert.equal(weak[0].title,first);assert.equal(tasks[0].topic,first);assert.equal(new Set(tasks.map(t=>t.topic)).size,weak.length);
 assert(weak.every(w=>w.right/w.total<.8)&&tasks.every(t=>t.answer&&t.ref&&progress[t.topic]));
 if(count===5)assert(tasks.every(t=>t.level<3));
}
// Many mistakes weigh more than one slip in a single task.
assert.equal(warmup({'Теорема Вієта':[0,1],'Площі фігур':[1,9]},source).weak[0].title,'Площі фігур');
assert.deepEqual(plainOf(warmup({'Теорема Вієта':[4,5],'Інші задачі':[0,2]},source)),{weak:[],tasks:[]});
console.log(`PASS ${topics.length} topics: ${sums} calculations and ${equations} equation roots recomputed`);
