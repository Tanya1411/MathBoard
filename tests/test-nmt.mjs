// The mock НМТ: form of the paper, scoring, and answers recomputed from the visible text.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{places,variant}=require('../public/nmt-variant.js'),nmt=require('../public/nmt-score.js'),lib=require('../public/topic-tasks.js'),{kind}=require('../public/task-check.js');
const digits='⁰¹²³⁴⁵⁶⁷⁸⁹',subs='₀₁₂₃₄₅₆₇₈₉';
const js=t=>t.replace(/−/g,'-').replace(/(\d),(\d)/g,'$1.$2').replace(/ · /g,'*').replace(/ : /g,'/')
 .replace(/√\(([^)]*)\)/g,'Math.sqrt($1)').replace(/√(\d+)/g,'Math.sqrt($1)').replace(/log([₀-₉]+) (\d+)/g,(_,b,n)=>`(Math.log(${n})/Math.log(${[...b].map(c=>subs.indexOf(c)).join('')}))`)
 .replace(/([)\dx])([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g,(_,b,p)=>b+'**'+[...p].map(c=>digits.indexOf(c)).join('')).replace(/([\dx)])(?=[x(])/g,'$1*').replace(/(^|[(+-] ?)-(?=x\*\*)/g,'$1-1*');
const value=(t,x=0)=>Function('x','return '+js(t))(x);
const near=(a,b)=>Math.abs(a-b)<1e-6*Math.max(1,Math.abs(a),Math.abs(b));
const n=t=>Number(t.replace('−','-').replace(',','.').replace(/[^\d.-].*$/,''));
const right=t=>t.options['АБВГД'.indexOf(t.answer)];
const nums=t=>(t.match(/−?\d+(?:,\d+)?/g)||[]).map(n);
const changes=(f,a,b,step)=>{let c=0,last=f(a);for(let x=a+step;x<b;x+=step){const v=f(x);if(last*v<0)c++;last=v}return c};
let recomputed=0;
const same=(a,b,t)=>{assert(near(a,b),`${t.text} => ${t.answer} (${a} and ${b})`);recomputed++};
const proof={
 '4.0':t=>{const [,b,r]=t.text.match(/log([₀-₉]) x = (\d+)/);same(subs.indexOf(b)**r,n(right(t)),t)},
 '4.1':t=>{const m=t.text.match(/(\d)ˣ([⁺⁻])([⁰¹²³⁴⁵⁶⁷⁸⁹]) = 1\/(\d+)/);same(m[1]**(n(right(t))+(m[2]==='⁺'?1:-1)*digits.indexOf(m[3])),1/m[4],t)},
 '4.2':t=>{const m=t.text.match(/рівняння (√.*) = (\d+)\./);same(value(m[1],n(right(t))),+m[2],t)},
 '6.1':t=>{const [x1,y1,x2,y2]=t.fig.l.at(-1).map((v,i)=>i%2?(75-v)/14:(v-80)/14),f=right(t).slice(4);same(value(f,x1),y1,t);same(value(f,x2),y2,t);assert.equal(t.options.filter(o=>near(value(o.slice(4),x1),y1)&&near(value(o.slice(4),x2),y2)).length,1)},
 '6.0':t=>{const points=t.fig.l.slice(9,29).map(([x,y])=>[(x-80)/14,(75-y)/14]),fits=o=>points.every(([x,y])=>Math.abs(value(o.slice(4).replace(/^−/,'0 − '),x)-y)<.05);assert.deepEqual(t.options.filter(fits),[right(t)],t.text);recomputed++},
 '8.0':t=>{const v=nums(t.text),r=nums(right(t));for(const i of [0,1,2])same(v[i+3]-v[i],r[i],t)},
 '8.1':t=>{const v=nums(t.text),r=nums(right(t));for(const i of [0,1])same((v[i+2]+v[i])/2,r[i],t)},
 '8.2':t=>same(Math.hypot(...nums(t.text)),n(right(t)),t),
 '9.0':t=>same(value(t.text.slice(11)),n(right(t)),t),
 '9.1':t=>{const [a,b,c]=[...t.text.slice(11).matchAll(/(\d)([⁰-⁹¹²³]+)/g)].map(m=>value(m[0]));same(a*b/c,n(right(t)),t)},
 '9.2':t=>same(value(t.text.slice(11)),n(right(t)),t),
 '12.2':t=>{const [k,b,,,h]=nums(t.text);let s=0;for(let i=0;i<1000;i++)s+=(k*(i+.5)*h/1000+b)*h/1000;same(s,n(right(t)),t)},
 '13.1':t=>{const f=t.text.match(/: (.*) < 0/)[1],[p,q]=nums(right(t));same(value(f,p),0,t);same(value(f,q),0,t);assert(value(f,(p+q)/2)<0)},
 '14.0':t=>{const f=t.text.split(': ')[1];for(const x of [1.3,17.7])same(value(f,x),value(right(t),x),t);assert.equal(t.options.filter(o=>near(value(f,1.3),value(o,1.3))).length,1)},
 '19.0':t=>{const f=t.text.match(/= (.*) у точці/)[1],x=n(t.text.match(/x₀ = (−?\d)/)[1]);assert(Math.abs((value(f,x+1e-4)-value(f,x-1e-4))/2e-4-n(t.answer))<1e-3,t.text);recomputed++},
 '22.0':t=>{const f=a=>x=>value(t.text.match(/рівняння (.*) = 0/)[1].replace('a','('+a+')'),x),a=n(t.answer),b=nums(t.text.match(/x² (.*)x/)[1].replace('− ','−'))[0]/-2;assert(f(a)(b)<0&&f(a+1)(b)>=0,t.text);recomputed++},
 '22.1':t=>{const k=nums(t.text)[1]*-1||0,b=+t.text.match(/− (\d+) · 2ˣ/)[1];let c=0;for(let a=-60;a<=60;a++){const roots=[...new Set([1,-1].map(s=>(b+s*Math.sqrt(b*b-4*a))/2).filter(v=>v>0))];if(roots.length===2)c++}same(c,n(t.answer),t)},
 '22.2':t=>{const f=t.text.match(/\|(.*)\|/)[1],a=n(t.answer),g=d=>changes(x=>Math.abs(value(f,x))-a-d,-20.0137,30,.01);assert(g(-.1)===4&&g(.1)===2,t.text+t.answer);recomputed++}
};
proof['14.1']=proof['14.2']=proof['14.0'];
for(const [i,list] of places.entries())for(const [j,make] of list.entries())for(let round=0;round<300;round++){
 const t=make(),at=`${i+1}.${j} ${t.text} => ${t.answer}`,wanted=i<15?'choice':i<18?'match':'short';
 assert.equal(t.kind,wanted,at);assert(!/undefined|NaN|Infinity|null|\+ −|− −/.test([t.text,t.options,t.rows,t.answer].flat().join(" | ")),at);
 assert(t.text.length<600,at);assert.equal(nmt.clean(t.kind,t.answer)!=='',true,at);assert.equal(nmt.points(t.kind,t.answer,t.answer),nmt.worth(t.kind),at);
 if(i<18){assert.equal(new Set(t.options).size,5,at);assert(t.options.every(o=>o.length<=60),at)}
 if(i>14&&i<18){assert.equal(t.rows.length,3);assert.equal(new Set(t.answer).size,3,at)}
 if(t.fig)assert(t.fig.l.length<=40&&t.fig.e.length<=12&&t.fig.t.length<=24&&t.fig.t.every(p=>p[2]),at);
 const like=lib.similar(t.ref);assert(like&&like.topic===t.topic,at+' '+t.ref);assert.notEqual(kind(like.answer),'manual',t.ref);
 if(round<60)proof[`${i+1}.${j}`]?.(t);
}
assert(recomputed>1200,String(recomputed));
for(let k=0;k<50;k++){const v=variant();assert.equal(v.length,nmt.count);assert.equal(v.reduce((s,t)=>s+nmt.worth(t.kind),0),nmt.total)}
// Scoring.
assert.equal(nmt.scaled(4),null);assert.equal(nmt.scaled(5),100);assert.equal(nmt.scaled(20),152);assert.equal(nmt.scaled(32),200);
assert.equal(nmt.points('match','АГД','АДД'),2);assert.equal(nmt.points('match','АГД','-Г-'),1);assert.equal(nmt.clean('match','---'),'');
for(const [typed,expected] of [['−2,5',2],['-2.50',2],['2,5',0],['-5/2',0],['',0]])assert.equal(nmt.points('short','−2,5',typed),expected,typed);
assert.equal(nmt.points('choice','Б','Б'),1);assert.equal(nmt.points('choice','Б','АБ'),0);
console.log(`PASS mock НМТ: ${places.flat().length} generators, ${recomputed} answers recomputed, scoring`);
