const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/board.html','utf8');let n=0;function ok(v){assert.ok(v);n++}function eq(a,b){assert.equal(a,b);n++}function near(a,b){ok(Math.abs(a-b)<1e-8)}
const extract=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
let calls=[],comp=[];const ctx=vm.createContext({PK:{},window:{mb290Compass:{paint(c,center,tip,hinge){comp.push({center,tip,hinge})}}}});
vm.runInContext(extract('function mb625RulerTicks','window.mb393PaintRuler=')+extract('function mb18v33Frame','function mb620DemoBounds'),ctx);
ctx.window.mb393PaintRuler=ctx.mb393PaintRuler;
const g=new Proxy({canvas:{closest:()=>null},measureText:s=>({width:String(s).length*7})},{get(o,k){return k in o?o[k]:(...args)=>{calls.push([k,...args]);for(const a of args)if(typeof a==='number')assert.ok(Number.isFinite(a),`${k} invalid ${a}`)}}});
for(const L of [1,100,240,2000,100000,1e7])for(const z of [.01,.05,.1,.5,1,2,40]){const r=ctx.mb625RulerTicks(L,z);eq(r.count,Math.floor(L/3.78));ok(r.stride===1||r.stride===5||r.stride%10===0);ok(r.count/r.stride<=1600);ok(r.labelStride%10===0);ok(r.labelStride>=r.stride);ok(r.stride*3.78*z>=2);calls=[];ctx.mb393PaintRuler(g,L,56,z);ok(calls.filter(a=>a[0]==='moveTo').length<=1602);}
eq(ctx.mb625RulerTicks(NaN).count,0);eq(ctx.mb625RulerTicks(10,0).count,0);
const S=ctx.mb625StrokeProgress;near(S(.22,.22,.72),0);near(S(.58,.22,.72),.5);near(S(.94,.22,.72),1);near(S(1,.22,.72),1);
const paint=(action,t,prev)=>{calls=[];comp=[];const steps=prev?[{action:prev,marks:[],shown:[]},{action,marks:[],shown:[]}]:[{action,marks:[],shown:[]}];ctx.mb18v26Paint(g,{target:{type:'line',color:'#172033',size:2},steps},steps.length-1,t,100,100,1,500,400);return calls};
for(const sweep of [Math.PI,-Math.PI,2*Math.PI])for(const t of [0,.1,.22,.4,.58,.8,.94,1]){let a={kind:'arc',c:{x:0,y:0},r:60,start:.3,sweep};let c=paint(a,t).filter(x=>x[0]==='arc');const f=S(t,.22,.72);eq(c.length,f>0?2:0);for(const x of c){near(x[4],a.start);near(x[5],a.start+sweep*f);eq(x[6],sweep<0)}eq(comp.length,1);let {center,tip,hinge}=comp[0];near(Math.hypot(tip.x-center.x,tip.y-center.y),60);near(Math.hypot(hinge.x-center.x,hinge.y-center.y),Math.hypot(hinge.x-tip.x,hinge.y-tip.y));}
for(const deg of [0,30,45,90,135,180,-30,-90])for(const mark of [false,true]){const rad=deg*Math.PI/180,a={kind:'angle',v:{x:0,y:0},a:{x:100,y:0},b:{x:100*Math.cos(rad),y:100*Math.sin(rad)},mark};let c=paint(a,1);ok(c.some(x=>x[0]==='fillText'&&x[1]===Math.abs(deg)+'°'));c=paint(a,.5);ok(!c.some(x=>x[0]==='fillText'&&x[1]===Math.abs(deg)+'°'));}
let c=paint({kind:'angle',v:{x:0,y:0},a:{x:0,y:0},b:{x:100,y:0}},1);ok(!c.some(x=>x[0]==='fillText'));
// Placed ruler does not repeat approach during drawing: first transform is at the same coordinates.
const a={x:0,y:0},b={x:100,y:0},place={kind:'ruler-place',a,b};const tr=paint(place,1).filter(x=>x[0]==='translate').slice(0,2);for(const t of [0,.1,.3,.6,1]){const q=paint({kind:'line',a,b},t,place).filter(x=>x[0]==='translate').slice(0,2);ok(JSON.stringify(q)===JSON.stringify(tr));}
console.log(`PASS: ${n} assertions for ruler tick density, compass sync, measured angles, stationary placed ruler`);
