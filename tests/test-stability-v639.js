const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const s=fs.readFileSync(require('path').join(__dirname,'board.html'),'utf8');
const extract=(name,next)=>s.slice(s.indexOf('function '+name+'('),s.indexOf('\nfunction '+next+'(',s.indexOf('function '+name+'(')));
const ctx={Math,Number,Map,devicePixelRatio:1,mb48VertexPlacement:()=>null,mb55Obstacles:()=>[],mb55Clear:()=>true};vm.createContext(ctx);
vm.runInContext(s.match(/function mb18v18Same\([^\n]+/)[0]+'\n'+extract('mb639SameLabel','mb18v19Flush')+'\n'+extract('mb625RulerTicks','mb393PaintRuler'),ctx);
let n=0;function check(b){assert.ok(b);n++}
const owner={},owner2={},m={a:1,b:0,c:0,d:1,e:0,f:0};
const q=(x,y,extra={})=>({text:'A',scale:1,owner,key:'point',a:{x,y},p:{x:x+12,y:y-12},matrix:m,alpha:1,point:true,...extra});
check(ctx.mb639SameLabel(q(10,10),q(10,10)));check(!ctx.mb639SameLabel(q(10,10),q(10,10,{owner:owner2})));check(!ctx.mb639SameLabel(q(10,10),q(10,10,{key:'other'})));check(!ctx.mb639SameLabel(q(10,10),q(20,10)));
check(ctx.mb639SameLabel(q(10,10,{ref:{item:owner,kind:'point'}}),q(10,10,{owner:owner2,ref:{item:owner,kind:'point'}})));
const c={canvas:{width:400,height:300},save(){},restore(){},setTransform(){},measureText(t){return{width:t.length*12}}};
const layout=raw=>ctx.mb18v19Layout(c,raw);
let r=layout([q(120,120),q(120,120,{owner:owner2})]);check(r.length===2);check(r[0].box.x!==r[1].box.x||r[0].box.y!==r[1].box.y);
check(layout([q(120,120),q(120,120)]).length===1);
r=layout([q(120,120,{manual:true,p:{x:350,y:150}}),q(125,125,{manual:true,owner:owner2,p:{x:350,y:150}})]);check(r.length===2);check(r.every(v=>v.box.x>290));
r=layout([q(-10,150,{manual:true,p:{x:35,y:150}})]);check(r.length===1);check(layout([q(-10,150)]).length===0);
for(const x of [-100,0,5,50,399,900])for(const y of [-100,0,5,50,299,900]){const p=ctx.mb639LabelOrigin(q(10,10,{manual:true,p:{x,y}}),40,30,400,300);check(p.x>=22&&p.x<=378&&p.y>=17&&p.y<=283);}
for(const scale of [.05,.1,.25,.5,1,2,4])for(const L of [240,567,1100]){const t=ctx.mb625RulerTicks(L,scale);check(t.stride>=1&&t.labelStride%10===0);check(t.stride*3.78*scale>=Math.min(2,3.78*scale)||t.stride===1);}
check(s.includes('mb393PaintRuler(ctx,L,RH,Math.max(.05,viewZoom))'));
console.log(`${n} assertions passed`);
