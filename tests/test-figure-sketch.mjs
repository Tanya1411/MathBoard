import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

vm.runInThisContext(readFileSync(new URL('../public/figure-sketch.js',import.meta.url),'utf8'));
const {recognise,chain,exact}=globalThis.mbFigureSketch;

// The same "hand" on every run.
let seed=1;const random=()=>(seed=(seed*16807)%2147483647)/2147483647,shake=n=>(random()-.5)*2*n;
const P=(x,y)=>({x,y}),turn=(V,deg,c=P(300,300))=>{const t=deg*Math.PI/180;return V.map(p=>P(c.x+(p.x-c.x)*Math.cos(t)-(p.y-c.y)*Math.sin(t),c.y+(p.x-c.x)*Math.sin(t)+(p.y-c.y)*Math.cos(t)))};
// A line through the corners: corners miss, sides bend, the pen trembles, the ends do not meet.
function hand(V,{closed=true,wobble=1}={}){
 const corner=V.map(p=>P(p.x+shake(4*wobble),p.y+shake(4*wobble))),out=[],n=closed?V.length:V.length-1;
 for(let i=0;i<n;i++){
  const a=corner[i],b=i+1<corner.length?corner[i+1]:P(corner[0].x+shake(7*wobble),corner[0].y+shake(7*wobble)),l=Math.hypot(b.x-a.x,b.y-a.y),bend=shake(.018*l*wobble),k=Math.ceil(l/6);
  for(let j=0;j<k;j++){const t=j/k,s=Math.sin(t*Math.PI)*bend;out.push(P(a.x+(b.x-a.x)*t-(b.y-a.y)/l*s+shake(.7),a.y+(b.y-a.y)*t+(b.x-a.x)/l*s+shake(.7)))}
  if(i===n-1)out.push(b);
 }
 return out;
}
function oval(rx,ry,deg=0,{from=random()*6,over=.15}={}){
 const out=[],k=[shake(.02),shake(.02),random()*6];
 for(let i=0;i<=90;i++){const t=from+i/90*(2*Math.PI+over),r=1+k[0]*Math.cos(2*t)+k[1]*Math.sin(3*t+k[2]);out.push(P(300+rx*r*Math.cos(t)+shake(.7),300+ry*r*Math.sin(t)+shake(.7)))}
 return turn(out,deg);
}
const figures={
 eq:[P(200,360),P(400,360),P(300,187)],
 tri:[P(230,400),P(370,400),P(300,180)],
 rtri:[P(200,400),P(440,400),P(200,240)],
 scal:[P(180,380),P(480,380),P(250,290)],
 sq:[P(200,400),P(400,400),P(400,200),P(200,200)],
 rect:[P(150,380),P(450,380),P(450,220),P(150,220)],
 par:[P(150,380),P(380,380),P(470,240),P(240,240)],
 rhomb:[P(150,300),P(300,390),P(450,300),P(300,210)],
 trap:[P(150,380),P(450,380),P(380,230),P(220,230)],
 rtrap:[P(150,380),P(450,380),P(300,230),P(150,230)],
 kite:[P(300,450),P(400,250),P(300,180),P(200,250)],
 pent:Array.from({length:5},(_,i)=>P(300+130*Math.sin(i*2*Math.PI/5),300-130*Math.cos(i*2*Math.PI/5))),
 hex:Array.from({length:6},(_,i)=>P(300+130*Math.cos(i*Math.PI/3),300+130*Math.sin(i*Math.PI/3))),
};
const RUNS=200,report={};
for(const [type,V] of Object.entries(figures)){
 const seen={};
 for(let i=0;i<RUNS;i++){
  // Any starting corner, either direction, any place on a sloping sheet.
  let W=V.slice(i%V.length).concat(V.slice(0,i%V.length));if(i%2)W.reverse();
  const f=recognise(hand(turn(W,shake(5)))),got=f?.type??'none';seen[got]=(seen[got]||0)+1;
 }
 report[type]=seen;
}
{const c={},e={};for(let i=0;i<RUNS;i++){const a=recognise(oval(120,120))?.type??'none',b=recognise(oval(160,95,shake(30)))?.type??'none';c[a]=(c[a]||0)+1;e[b]=(e[b]||0)+1}report.circle=c;report.ellipse=e}
if(process.argv.includes('--report'))console.log(report);
for(const [type,seen] of Object.entries(report))assert.ok((seen[type]||0)>=RUNS*.9,type+' '+JSON.stringify(seen));

// Exact, whatever the hand: the properties the board's own templates have.
const same=(a,b)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a));
for(const [type,V] of Object.entries(figures))for(let i=0;i<60;i++){
 const f=recognise(hand(turn(V,i*6,P(300,300))));if(f?.vertices)assert.ok(exact(f.type,f.vertices),type+' '+f.type+' turned by '+i*6);
}

// Lines and vectors.
let f=recognise(hand([P(100,300),P(400,308)],{closed:false}));assert.equal(f.type,'line');assert.ok(same(f.a.y,f.b.y),'an almost level line becomes level');
f=recognise(hand([P(100,300),P(300,180)],{closed:false}));assert.equal(f.type,'line');
f=recognise(hand([P(100,300),P(400,200),P(350,190),P(400,200),P(367,240)],{closed:false,wobble:.5}));
assert.equal(f.type,'arrow');assert.ok(Math.hypot(f.b.x-400,f.b.y-200)<20&&Math.hypot(f.a.x-100,f.a.y-300)<20);

// Sides drawn one after another, each in its own direction.
const side=(a,b)=>hand([a,b],{closed:false,wobble:.8}),[A,B,C]=figures.scal;
let joined=chain([side(A,C),side(C,B),side(A,B)]);assert.equal(joined.used.length,3);assert.equal(recognise(joined.path,{closed:true}).type,'scal');
const [K,L,M,N]=figures.rect;
joined=chain([side(N,K),side(L,M),side(N,M),side(K,L),side(P(700,700),P(800,700))]);assert.equal(joined.used.length,4);assert.equal(recognise(joined.path,{closed:true}).type,'rect');
assert.equal(chain([side(A,C),side(A,B)]),null);

// Not figures: open curves, scribbles, letters and digits.
const curve=(n,fn)=>Array.from({length:n},(_,i)=>fn(i/(n-1)));
const others={
 parabola:curve(60,t=>P(200+200*t,200+600*(t-.5)**2)),
 wave:curve(90,t=>P(100+400*t,300+60*Math.sin(t*12))),
 scribble:curve(150,t=>P(250+100*t+60*Math.cos(t*40),300+60*Math.sin(t*40))),
 eight:curve(90,t=>P(300+60*Math.sin(4*Math.PI*t),300-120*Math.cos(2*Math.PI*t))),
 angle:hand([P(400,250),P(200,380),P(430,380)],{closed:false}),
 star:hand(Array.from({length:5},(_,i)=>P(300+130*Math.sin(i*4*Math.PI/5),300-130*Math.cos(i*4*Math.PI/5)))),
 six:curve(80,t=>t<.45?P(340-90*Math.sin(t/.45*1.57),160+170*t/.45):P(300-50*Math.cos((t-.45)/.55*6.3),330+50*Math.sin((t-.45)/.55*6.3))),
 point:[P(5,5)],still:[P(5,5),P(5,5)],nothing:[],
};
for(const [name,points] of Object.entries(others))assert.equal(recognise(points),null,name+' '+recognise(points)?.type);
console.log('figure sketch: ok');
