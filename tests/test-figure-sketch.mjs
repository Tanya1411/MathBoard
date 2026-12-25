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

// Untidy squares a teacher really drew (traced from a screenshot): wavy sides, rounded corners, a gap.
const drawn={"wavy":[[61,35],[61,30],[61,25],[61,20],[65,17],[70,16],[75,16],[79,15],[83,13],[88,14],[92,15],[96,15],[100,16],[104,16],[108,17],[111,19],[114,20],[117,20],[120,21],[124,22],[126,22],[129,21],[133,20],[136,19],[139,19],[143,19],[146,19],[150,19],[153,20],[157,20],[161,20],[166,20],[172,18],[177,19],[181,21],[182,26],[184,30],[186,34],[186,38],[186,42],[186,47],[185,51],[185,55],[185,58],[185,62],[185,66],[185,69],[185,72],[185,76],[185,79],[185,82],[185,85],[184,89],[183,92],[183,95],[182,99],[182,102],[181,106],[181,109],[180,113],[180,117],[180,122],[180,126],[179,131],[178,136],[176,141],[171,141],[163,138],[156,133],[151,130],[147,130],[144,130],[141,130],[138,131],[135,132],[132,133],[129,134],[127,134],[124,134],[120,134],[117,134],[114,135],[111,136],[108,137],[104,139],[100,140],[96,140],[92,139],[88,139],[84,138],[80,138],[76,137],[72,136],[67,135],[63,134],[62,128],[61,124],[61,119],[60,115],[60,111],[59,107],[59,103],[58,100],[58,96],[58,93],[58,89],[58,86],[58,82],[58,79],[58,76],[58,72],[58,69],[58,65],[58,62],[59,58],[59,55],[59,51],[59,47],[60,44]],"rounded":[[64,163],[67,161],[71,159],[75,157],[79,156],[83,155],[87,154],[91,154],[95,154],[99,154],[102,154],[106,155],[110,155],[113,155],[116,156],[120,156],[124,156],[127,156],[130,157],[133,158],[137,159],[140,160],[144,160],[147,160],[151,161],[154,162],[158,163],[162,164],[167,164],[171,164],[174,167],[175,172],[176,176],[177,180],[178,184],[178,188],[179,192],[179,195],[179,199],[180,202],[180,206],[181,209],[182,212],[183,215],[184,219],[184,222],[185,226],[185,229],[185,233],[185,237],[185,240],[185,244],[184,248],[184,252],[183,256],[182,260],[182,264],[181,268],[177,271],[174,273],[171,276],[167,278],[163,279],[159,280],[156,281],[151,281],[147,281],[144,281],[140,282],[137,282],[133,283],[130,283],[127,283],[124,284],[120,284],[117,284],[113,284],[110,284],[107,284],[103,284],[99,285],[95,286],[91,287],[86,287],[82,287],[77,287],[73,287],[69,285],[64,284],[61,281],[59,277],[58,272],[57,268],[56,263],[56,258],[56,254],[56,250],[56,246],[56,242],[56,239],[56,235],[56,232],[56,229],[56,225],[56,222],[56,219],[56,216],[56,212],[56,209],[56,205],[55,202],[55,198],[54,194],[53,189],[52,184],[52,180],[53,175],[53,170],[54,166]]};
for(const [name,points] of Object.entries(drawn))for(const deg of [-6,0,6]){
 const f=recognise(turn(points.map(([x,y])=>P(x,y)),deg));assert.equal(f?.type,'sq',name+' '+deg);
}
// The same untidy hand for any figure: corners cut off, waves along the sides, open at the start.
function untidy(V){
 const out=[],n=V.length,cut=()=>.05+random()*.09,ends=V.map(()=>[cut(),cut()]);
 for(let i=0;i<n;i++){
  const a=V[i],b=V[(i+1)%n],l=Math.hypot(b.x-a.x,b.y-a.y),from=ends[i][1],to=1-ends[(i+1)%n][0],w=shake(.03),v=shake(.015),phase=random()*6;
  for(let j=0;j<=20;j++){const t=from+(to-from)*j/20,s=l*(w*Math.sin(t*Math.PI)+v*Math.sin(t*9+phase));out.push(P(a.x+(b.x-a.x)*t-(b.y-a.y)/l*s,a.y+(b.y-a.y)*t+(b.x-a.x)/l*s))}
 }
 return out;
}
const rough={};
for(const type of ['sq','rect','eq','scal','rtri']){
 const seen=rough[type]={};for(let i=0;i<RUNS;i++){const got=recognise(untidy(turn(figures[type],shake(5))))?.type??'none';seen[got]=(seen[got]||0)+1}
}
if(process.argv.includes('--report'))console.log('untidy',rough);
for(const type of ['sq','rect'])assert.ok((rough[type][type]||0)>=RUNS*.9,'untidy '+type+' '+JSON.stringify(rough[type]));
for(const type of ['eq','scal','rtri'])assert.ok(['eq','tri','rtri','scal'].reduce((n,t)=>n+(rough[type][t]||0),0)>=RUNS*.9,'untidy '+type+' '+JSON.stringify(rough[type]));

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
 house:hand([P(200,400),P(400,400),P(400,260),P(300,150),P(200,260)]),
 letterD:curve(80,t=>t<.4?P(250,200+500*t):P(250+130*Math.sin((t-.4)/.6*Math.PI),300+100*Math.cos((t-.4)/.6*Math.PI))),
 heart:curve(100,t=>{const a=t*2*Math.PI;return P(300+7*16*Math.sin(a)**3,300-7*(13*Math.cos(a)-5*Math.cos(2*a)-2*Math.cos(3*a)-Math.cos(4*a)))}),
 cross:hand([P(260,200),P(340,200),P(340,260),P(400,260),P(400,340),P(340,340),P(340,400),P(260,400),P(260,340),P(200,340),P(200,260),P(260,260)]),
 point:[P(5,5)],still:[P(5,5),P(5,5)],nothing:[],
};
for(const [name,points] of Object.entries(others))assert.equal(recognise(points),null,name+' '+recognise(points)?.type);
console.log('figure sketch: ok');
