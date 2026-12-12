const fs=require('fs'),vm=require('vm'),assert=require('assert');
const html=fs.readFileSync(__dirname+'/board.html','utf8'),ctx={module:{exports:{}}};
vm.runInNewContext(html.match(/<script id="mb455-models">([\s\S]*?)<\/script>/)[1],ctx);
const {models,solve,encode,decode,rollPoint,prismCut}=ctx.module.exports;
let n=0;const ok=(v)=>{assert(v);n++},near=(a,b)=>Math.abs(a-b)<1e-7,dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
for(const r of [1,3,10])for(const h of [1,5,12]){
 for(const kind of ['rollcyl','rollcone']){
  for(const t of [0,.01,.25,.5,1]){
   const a=rollPoint(kind,r,h,t,0,0),b=rollPoint(kind,r,h,t,0,1);
   ok(near(dist(a,b),kind==='rollcyl'?h:Math.hypot(r,h)));
   const out=solve(kind,[r,h,t*100,25]);ok(!/NaN|Infinity/.test(JSON.stringify(out)));ok(out.shapes.length===26); // mesh is compact
  }
  ok(near(dist(rollPoint(kind,r,h,1,0,1),rollPoint(kind,r,h,1,1,1)),0));
 }
 for(const k of [0,1,2])for(const t of [0,90,180,360]){const o=solve('revolve',[k,r,h,t,25]);ok(!/NaN|Infinity/.test(JSON.stringify(o)));}
 for(const level of [0,.25,.5,1]){const cut=prismCut(r,h,level,0,0);ok(cut.out.length===4);ok(near(cut.area,r*r));}
 for(const tilt of [-.9,-.3,.3,.9])for(const az of [0,.5,1.2]){const cut=prismCut(r,h,.5,tilt,az);ok(cut.out.length>=3&&cut.out.length<=6);ok(cut.out.every(([x,y,z])=>Math.abs(z-h*.5-Math.tan(tilt)*(x*Math.cos(az)+y*Math.sin(az)))<1e-7));ok(Number.isFinite(cut.area)&&cut.area>0);}
}
for(const v of [[0,0,0,0,0],[5,0,0,0,0],[1,2,3,4,5]])for(const mode of [0,1,2]){let r=solve('chart',[mode,...v]);ok(!/NaN|Infinity/.test(JSON.stringify(r)));ok(r.rows.length===5);ok(r.rows.every((row,i)=>row[1]===v[i]));}
for(const key of ['chart','rollcyl','rollcone','cutprism','revolve']){const v=models[key][1].map(p=>p[1]);ok(decode(encode(key,v)).key===key);ok(decode(encode(key,[999,...v.slice(1)]))===null);}
console.log(n+' assertions passed');
