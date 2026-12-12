const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const s=fs.readFileSync(require('path').join(__dirname,'board.html'),'utf8');
const a=s.match(/function angleDegrees\([^\n]+/)[0],b=s.match(/function angle70\([^\n]+/)[0];
const ctx={Math,Number};vm.createContext(ctx);vm.runInContext(a+'\n'+b,ctx);
let n=0;const p=(x,y)=>({x,y}),O=p(0,0);
function check(ok){assert.ok(ok);n++}
for(const scale of [1e-150,1e-30,1,1e30,1e150])for(const deg of [0,1e-9,1e-6,.1,30,45,90,120,179.999999,180]){
 const t=deg*Math.PI/180,A=p(scale,0),B=p(scale*Math.cos(t),scale*Math.sin(t));
 for(const f of [ctx.angleDegrees,ctx.angle70]){check(Math.abs(f(O,A,B)-deg)<1e-11);check(Math.abs(f(O,B,A)-deg)<1e-11);}
}
check(Number.isNaN(ctx.angleDegrees(O,O,p(1,1))));check(Number.isNaN(ctx.angleDegrees(O,p(1,1),O)));check(Number.isNaN(ctx.angleDegrees(O,p(Infinity,1),p(1,1))));
for(const n0 of [363,364,365,403]){const m=s.match(new RegExp('version:(.*?),diagnosticVersion:'+n0+','));check(!!m);for(const [title,want] of [['MathBoard v638',638],['MathBoard v123',123],['MathBoard',null]])check(vm.runInNewContext(m[1],{document:{title}})===want);}
console.log(`${n} assertions passed`);
