const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync(__dirname+'/board.html','utf8'),s=html.split('<script id="mb399-fit-algorithm-js">')[1].split('</script>')[0];
const ctx=vm.createContext({});vm.runInContext(s.slice(s.indexOf('function mb641FontFit'),s.indexOf('let list=null')),ctx);
let n=0;function eq(a,b){assert.equal(a,b);n++}function ok(a){assert.ok(a);n++}
for(let cap=0;cap<=35;cap++)eq(ctx.mb641FontFit(x=>x<=cap),Math.max(13,Math.min(24,cap)));
for(const view of [64,96,160,400])for(const total of [40,96,300,1000])for(const old of [0,20,80,200,999])for(const top of [0,10,50,200,900])for(const len of [20,80,200])for(const follow of [false,true]){
 const bottom=top+len,r=ctx.mb641ScrollPosition(old,view,total,top,bottom,follow),limit=Math.max(0,total-view);ok(r>=0&&r<=limit);
 if(!follow)eq(r,Math.min(old,limit));else if(bottom<=total&&len<=view){ok(r<=top);ok(r+view>=bottom)}else if(len>view)eq(r,Math.min(top,limit));
}
eq(ctx.mb641ScrollPosition(120,100,500,NaN,NaN,true),120);eq(ctx.mb641ScrollPosition(50,100,30,0,20,true),0);
ok(html.includes('flex:1 0 96px'));ok(html.includes('overflow-anchor:none'));ok(s.includes('ar.bottom>before.top&&ar.top<before.bottom'));ok(s.includes('removeProperty(\'--mb399-font\')'));console.log(`${n} assertions passed`);
