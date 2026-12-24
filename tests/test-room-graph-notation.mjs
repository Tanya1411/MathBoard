import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// The graph input accepts the notation used in Ukrainian school textbooks.
const source=readFileSync(new URL('../public/board-core-v718.js',import.meta.url),'utf8');
const start=source.indexOf('function mb994Tan('),end=source.indexOf('\n}',source.indexOf('function compile(src){'))+2;
assert(start>0&&end>start);
const context=vm.createContext({});
vm.runInContext(source.slice(start,end),context);
const value=(expr,x)=>context.compile(expr)?.(x);

for(const [expr,x,expected] of [
  ['|x-2|',0,2],['||x|-3|',1,2],['2|x|+1',-2,5],['|x||x-1|',-2,6],['|x+|x-1||',-3,1],['x^|x|',2,4],['-|x|',-3,-3],
  ['√x',9,3],['√(x+1)',8,3],['lg(x)',100,2],['log(x)',1000,3],['ln(x)',Math.E,1],
  ['2x+1',3,7],['−x²+3',2,-1],['0,5x^3',2,4],['2^-x',1,.5],['sqrt(x)',16,4],['abs(x)',-4,4]
])assert(Math.abs(value(expr,x)-expected)<1e-9,`${expr} at ${x}: ${value(expr,x)}`);
for(const expr of ['|x','x|','|','||','|x(|)','sin','xx+',''])assert.equal(context.compile(expr),null,expr);
console.log('PASS: school notation in graph expressions');
