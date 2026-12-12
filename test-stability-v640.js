const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync(__dirname+'/board.html','utf8');const ctx=vm.createContext({});
function extract(a,b){return html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)))}
vm.runInContext(extract('function mb52SquareFrame','function mb18v26Plan')+extract('function mb640ProtractorRadius','function mb625StrokeProgress'),ctx);
let n=0;const ok=(v)=>{assert.ok(v);n++};const near=(a,b)=>ok(Math.abs(a-b)<1e-7);
for(const w of [180,320,800])for(const h of [100,240,600])for(const x of [8,18,w/2,w-18,w-8])for(const y of [8,18,h/2,h-18,h-8])for(let i=0;i<24;i++)for(const sign of [-1,1]){
 const a=i*Math.PI/12,r=ctx.mb640ProtractorRadius({x,y},a,sign,112,w,h);ok(r>=0&&r<=112);let fits=true;
 for(let j=0;j<=180;j++){const t=a+sign*j*Math.PI/180,X=x+r*Math.cos(t),Y=y+r*Math.sin(t);if(X<8-1e-7||X>w-8+1e-7||Y<8-1e-7||Y>h-8+1e-7)fits=false}ok(fits);
}
near(ctx.mb640ProtractorRadius({x:50,y:20},0,-1,112,200,200),12);near(ctx.mb640ProtractorRadius({x:50,y:20},0,1,112,200,200),42);
ok(ctx.mb640ProtractorRadius({x:0,y:20},0,1,112,200,200)===0);ok(ctx.mb640ProtractorRadius({x:50,y:20},NaN,1,112,200,200)===0);
const P=(x,y)=>({x,y});for(let i=0;i<36;i++)for(const sign of [-1,1])for(const t of [-.2,.25,.75,1.2]){let a=i*Math.PI/18,u=P(Math.cos(a),Math.sin(a)),v=P(-u.y*sign,u.x*sign),f=P(t*100*u.x,t*100*u.y),e=P(f.x+60*v.x,f.y+60*v.y),g=ctx.mb52SquareFrame(P(0,0),P(100*u.x,100*u.y),f,e);ok(g);near(g.u.x*g.n.x+g.u.y*g.n.y,0);near(Math.hypot(g.n.x,g.n.y),1);near(g.h,60);near(g.length*Math.sqrt(3),g.h);near(g.n.x,v.x);near(g.n.y,v.y)}
ok(!ctx.mb52SquareFrame(P(0,0),P(100,0),P(50,0),P(60,80)));ok(!ctx.mb52SquareFrame(P(0,0),P(0,0),P(0,0),P(0,80)));ok(!ctx.mb52SquareFrame(P(0,0),P(100,0),P(50,0),P(50,0)));ok(html.includes('r=mb640ProtractorRadius(v,start,sign,')&&html.includes('overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere'));
console.log(`${n} assertions passed`);
