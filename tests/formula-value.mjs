// The value of a formula written as in ref-cards.js, to check that the exercises and the cards are right.
import assert from 'node:assert/strict';
const LETTERS={a:1.7,b:2.9,c:3.7,d:1.3,m:5,n:3,x:2.3,y:1.9};
// `own` gives letters of its own, for formulas whose letters depend on each other.
export function value(text,shift=0,own){
 let js=text.replace(/\^\{([^{}]*)\}/g,'^($1)').replace(/\[/g,'(').replace(/\]/g,')').replace(/,/g,'.');
 js=js.replace(/\{([^{}|]*)\|([^{}|]*)\}/g,'(($1)/($2))').replace(/\|([^|]*)\|/g,'@($1)').replace(/ /g,'').replace(/[−‒]/g,'-').replace(/·/g,'*').replace(/:/g,'/');
 // √49, √a, √(…) and |a|; the cards write the minus of a number with a figure dash.
 js=js.replace(/√(\d+(?:\.\d+)?|[a-z])/g,'√($1)').replace(/([\da-z)])(?=[a-z(√@])/g,'$1*').replace(/\^\*?/g,'**').replace(/√/g,'Math.sqrt').replace(/@/g,'Math.abs');
 assert.match(js.replace(/Math\.(?:sqrt|abs)/g,''),/^[\d.a-z+\-*/()]+$/,text);
 const letters=own||Object.fromEntries(Object.entries(LETTERS).map(([k,v])=>[k,v+shift]));
 return Function(...Object.keys(letters),'return '+js)(...Object.values(letters));
}
const near=(a,b)=>Math.abs(a-b)<1e-6*Math.max(1,Math.abs(a),Math.abs(b));
export const same=(a,b)=>[0,.6,-7.1].every(s=>near(value(a,s),value(b,s)));
export const sides=text=>{const parts=text.split('=');assert.equal(parts.length,2,text);return parts};
// The root of a linear equation with x. An equation with x in a denominator is not linear: check its root with `holds`.
export function root(text){
 const [l,r]=sides(text),f=x=>value(l,x-LETTERS.x)-value(r,x-LETTERS.x),k=f(1)-f(0);
 assert(near(f(5)-f(4),k),text);return -f(0)/k;
}
export function holds(text,x){const [l,r]=sides(text);return near(value(l,x-LETTERS.x),value(r,x-LETTERS.x))}
// The numbers that solve a line with x: an equation of any kind, or several joined with «;». The ask may exclude some («x ≠ 1», «x > 0»).
// Only multiples of 1/6 from −40 to 40 are looked at, so the exercises keep to such roots.
export function solutions(text,ask=''){
 const parts=text.split(';').map(sides),not=[...ask.matchAll(/x ≠ ([−\d]+)/g)].map(m=>+m[1].replace('−','-')),out=[];
 for(let k=-240;k<=240;k++){
  const x=k/6;if(not.includes(x)||/x > 0/.test(ask)&&x<=0)continue;
  if(parts.some(([l,r])=>{const a=value(l,x-LETTERS.x),b=value(r,x-LETTERS.x);return Number.isFinite(a)&&Number.isFinite(b)&&near(a,b)}))out.push(k);
 }
 return out.join();
}
// Two lines say the same: equal solutions, and when there are none of this kind, both sides differ by the same factor everywhere.
export function agreeing(a,b,ask){
 const s=solutions(a,ask);if(s!==solutions(b,ask))return false;if(s)return true;
 const gap=(t,x)=>{const [l,r]=sides(t);return value(l,x-LETTERS.x)-value(r,x-LETTERS.x)},k=gap(a,1)/gap(b,1);
 return [2,3.5,-4].every(x=>near(gap(a,x),k*gap(b,x)));
}
