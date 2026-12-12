const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/board.html','utf8'),script=html.match(/<script id="mb615-native-dependencies">([\s\S]*?)<\/script>/)[1];
const pure={module:{exports:{}}};vm.runInNewContext(script,pure);const {pointOn,project645,perimeter645}=pure.module.exports;
let n=0;const ok=(v,m)=>{assert.ok(v,m);n++},eq=(a,b)=>{assert.equal(a,b);n++},near=(a,b,t=1e-5)=>ok(Math.abs(a-b)<t,`${a} != ${b}`);
for(const mode of ['line','ray','segment'])for(let i=-100;i<=100;i++){const s={type:'line',mode,a:{x:10,y:0},b:{x:20,y:0}},t=i/20;near(project645(s,{x:10+t*10,y:3}),mode==='segment'?Math.max(0,Math.min(1,t)):mode==='ray'?Math.max(0,t):t)}
const c={type:'circle',c:{x:3,y:4},r:5};for(let a=-720;a<=720;a+=5){const p=pointOn(c,a);near(project645(c,p,a-1),a)}eq(project645(c,c.c,725),725);
const poly=perimeter645([{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}]);eq(poly.segments.length,4);for(let i=0;i<=100;i++){const t=i/100;const p=pointOn(poly,t);near(project645(poly,p,t),t)}eq(perimeter645([{x:0,y:0},{x:1,y:0},{x:1,y:0}]),null);
const g={type:'graph',lo:-4,hi:4,origin:0,scale:1,y:x=>x*x};for(let i=-20;i<=20;i++){const p=pointOn(g,i/5);near(project645(g,p,0),i/5,1e-4)}
const curve={type:'path',at:t=>({x:Math.cos(t),y:Math.sin(t)}),segments:[],tMin:0,tMax:2*Math.PI};for(let i=0;i<=50;i++){let t=i/50*2*Math.PI;near(project645(curve,pointOn(curve,t),t),t,1e-4)}
eq(project645({type:'graph',lo:0,hi:1,origin:0,scale:1,y:()=>NaN},{x:0,y:0}),null);eq(project645(null,{x:0,y:0}),null);
// Exercise actual controller with mocked pointer-owner/board state, not browser interactions.
let commits=0,finished=0,draws=0,locked=false;const src={type:'line',a:{x:0,y:0},b:{x:100,y:0}},point={type:'geo-construction',kind:'mb615-math-point',refs:[src],mb615:{mode:'on',t:.5,branch:0}},polygon={type:'rect',v:[{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}]};
const ctx={document:{},window:{addEventListener(){},mb363Geometry:{}},items:[src,point,polygon],PK:{rect:4},verts:o=>o.v,geoConstructionGeometry:()=>null,layerHidden:()=>false,geoConstructionLabel:k=>k,mb65Locked:()=>locked,mb18v20CanEdit:()=>true,tool:'select',handMode:false,spaceHeld:false,geoConstructionState:null,v917Group:{active:()=>false},FACE:null,tp:null,pos:e=>e.p,hit:()=>point,clearTimeout(){},htm:null,commitHist(){commits++},sel:null,draw(){draws++},viewZoom:1,mb995MotionDraw(){draws++},redo:[1],mb86Finish(){finished++}};
vm.createContext(ctx);vm.runInContext(script,ctx);const d=ctx.window.mb645Drag,e=(x,y,type='pointermove')=>({p:{x,y},button:0,pointerId:1,type});
ok(d.down(e(50,0)));d.move(e(51,0));near(point.mb615.t,.5);d.move(e(75,20));near(point.mb615.t,.75);d.finish(e(75,20,'pointerup'));eq(finished,1);eq(commits,1);eq(ctx.redo.length,0);
ok(d.down(e(75,0)));d.move(e(20,0));near(point.mb615.t,.2);d.finish(e(20,0,'pointercancel'));near(point.mb615.t,.75);eq(finished,1);
ok(d.down(e(75,0)));d.move(e(30,0));d.cancel();near(point.mb615.t,.75);eq(finished,1);
locked=true;eq(d.down(e(75,0)),false);locked=false;point.mb615.mode='cross';eq(d.down(e(75,0)),false);point.mb615.mode='on';
point.refs=[polygon];point.mb615.t=.25;let p=ctx.geoConstructionGeometry(point).point;near(p.x,10);near(p.y,0);ok(d.down(e(10,0)));d.move(e(10,7));near(point.mb615.t,.425);d.finish(e(10,7,'pointerup'));eq(finished,2);polygon.v[2].y=20;ok(ctx.geoConstructionGeometry(point).point.y>7);
ok(d.down(e(10,7)));ctx.items=[];d.move(e(20,0));eq(finished,2);near(point.mb615.t,.425);
const val=html.slice(html.indexOf('function mbValidateLesson(raw)'),html.indexOf(' function mbStatus(state,detail)')),vc={mbImageIds:()=>[]};vm.createContext(vc);vm.runInContext(val,vc);const rawPoint={type:'geo-construction',kind:'mb615-math-point',_id:2,refs:[{$id:1}],mb615:{mode:'on',t:.25,branch:0}};ok(vc.mbValidateLesson(JSON.stringify({pages:[[{type:'rect',_id:1,a:{x:0,y:0},b:{x:10,y:10}},rawPoint]],pi:0})));assert.throws(()=>vc.mbValidateLesson(JSON.stringify({pages:[[{type:'rect',_id:1,a:{x:0,y:0},b:{x:10,y:10}}],[rawPoint]],pi:0})));n++;
ok(html.includes('if(owner.mathDrag){window.mb645Drag?.move(e)'));ok(html.includes('if(o.mathDrag)window.mb645Drag?.finish(e)'));ok(html.includes("if(t!==tool)window.mb645Drag?.cancel()"));console.log(`${n} assertions passed`);
