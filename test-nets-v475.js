const fs=require('fs'),vm=require('vm'),assert=require('assert');
const ctx={module:{exports:{}}};vm.runInNewContext(fs.readFileSync(__dirname+'/board.html','utf8').match(/<script id="mb455-models">([\s\S]*?)<\/script>/)[1],ctx);
const {models,solve,encode,decode,task}=ctx.module.exports;let n=0;function ok(v){assert(v);n++}const val=s=>Number(s.split(' = ').at(-1)),near=(a,b)=>Math.abs(a-b)<1e-4;
for(const a of [1,3,10])for(const h of [1,5,12]){
for(const key of ['prismnet','pyramidnet'])for(const p of [0,25,50,75,100]){const r=solve(key,[a,h,p]);ok(r.shapes.filter(s=>s.tag==='polygon').length===(key==='prismnet'?6:5));ok(!/NaN|Infinity/.test(JSON.stringify(r)));ok(near(val(r.lines.at(-1)),a*a*h/(key==='prismnet'?1:3)));ok(near(val(r.lines.at(-2)),key==='prismnet'?2*a*a+4*a*h:a*a+2*a*Math.hypot(h,a/2)));ok(decode(encode(key,[a,h,p])).v[2]===p);}
for(const key of ['cylindernet','conenet']){const r=solve(key,[a,h]);ok(!/NaN|Infinity/.test(JSON.stringify(r)));ok(near(val(r.lines.at(-1)),Math.PI*a*a*h/(key==='conenet'?3:1)));ok(near(val(r.lines.at(-2)),Math.PI*a*(key==='conenet'?a+Math.hypot(a,h):2*(a+h))));ok(decode(encode(key,[a,h])).key===key);}}
for(const [key,[title,params]] of Object.entries(models)){const v=params.map(p=>p[1]);ok(task(key,v).length>10);ok(decode(encode(key,v)).key===key)}
ok(decode('Модель 455: prismnet 3,5,101')===null);console.log(n+' assertions passed');
