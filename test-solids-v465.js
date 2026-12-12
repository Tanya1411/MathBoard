const fs=require('fs'),vm=require('vm'),assert=require('assert');
const html=fs.readFileSync(__dirname+'/board.html','utf8'),ctx={module:{exports:{}}};
vm.runInNewContext(html.match(/<script id="mb455-models">([\s\S]*?)<\/script>/)[1],ctx);
const {solve,encode,decode}=ctx.module.exports;let n=0;const ok=v=>{assert(v);n++};
const value=s=>Number(s.split(' = ').at(-1));const near=(x,y)=>Math.abs(x-y)<1e-5;
for(let kind=0;kind<4;kind++)for(const a of [1,4,10])for(const h of [1,6,12]){
 const base=kind===1||kind===2?Math.PI*a*a:a*a;
 const r=solve('solid',[kind,a,h]);ok(near(value(r.lines[2]),base*h/(kind>=2?3:1)));
 for(const p of [0,25,50,100]){const x=solve('section',[kind,a,h,p]);ok(near(value(x.lines[3]),base*(kind>=2?(1-p/100)**2:1)));ok(!/NaN|Infinity/.test(JSON.stringify(x.shapes)));}
}
for(let p=0;p<=100;p++){let r=solve('fold',[3,p]);ok(r.shapes.filter(x=>x.tag==='polygon').length===6);ok(!/NaN|Infinity/.test(JSON.stringify(r.shapes)));}
for(const c of [0,1,2]){ok(solve('criteria',[c,4,5,60]).lines.at(-1)==='Трикутники рівні');ok(solve('simcriteria',[c,4,5,60,20]).lines.at(-1).endsWith('4'));}
ok(solve('midline',[8,5,3]).lines[2].endsWith('4'));ok(decode(encode('net',[3])).key==='net');ok(decode(encode('section',[2,4,6,50])).v[3]===50);ok(decode('Модель 455: section 2,4,6,101')===null);console.log(`${n} assertions passed`);
