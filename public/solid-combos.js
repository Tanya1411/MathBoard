/* Ready combinations of solids: one inscribed in the other, with true proportions from every side.
   A combination on the board keeps its id, size and view; the shape is here.
   Do not rename or remove an id: saved lessons refer to it. */
(function(root){
'use strict';
const DR=Math.PI/180,LETTERS='ABCDEFGH',HEIGHT='#d92d20',OUTER='#e8890c',INNER='#1e8a4c';
const clamp=(v,low,high)=>Math.max(low,Math.min(high,v));

/* Parts of a combination. y is the height of the middle; a pyramid has rt = 0.
   The size of the smaller solid always follows from the larger one.
   base is the first number of sides, yaw the first turn: no edge may stand right in front of the axis. */
const ball=(r,y=0)=>({kind:'ball',r,y});
const round=(r,rt,h,y=0)=>({kind:'round',r,rt,h,y});
const poly=(n,r,rt,h,y=0)=>({kind:'poly',n,r,rt,h,y});
const across=n=>Math.cos(Math.PI/n);
// A cone or a pyramid under a sphere of radius 1: the apex is on the top of the sphere.
const cap=k=>{const h=clamp(1.5*k,.4,1.9);return {h,r:Math.sqrt(h*(2-h)),y:1-h/2}};
// A cylinder or a prism under a sphere of radius 1.
const drum=k=>{const half=clamp(.62*k,.2,.95);return {h:2*half,r:Math.sqrt(1-half*half)}};
// The sphere that touches the base and the sides; r is the distance from the axis to a side of the base.
const inside=(r,h)=>{const q=r*h/(r+Math.hypot(r,h));return ball(q,q-h/2)};
const slant=(r,h)=>{const L=Math.hypot(r,h);return [h/L,r/L]};

const combos=[
{id:'ball-in-cylinder',group:'Вписана куля',title:'Куля в циліндрі',make:()=>({outer:round(.75,.75,1.5),inner:ball(.75),touch:[1,0]})},
{id:'ball-in-cone',group:'Вписана куля',title:'Куля в конусі',make:(n,k)=>{const h=1.6*k;return {outer:round(.85,0,h),inner:inside(.85,h),touch:slant(.85,h)}}},
{id:'ball-in-cube',group:'Вписана куля',title:'Куля в кубі',make:()=>({outer:poly(4,.62*Math.SQRT2,.62*Math.SQRT2,1.24),inner:ball(.62),touch:[1,0]})},
{id:'ball-in-prism',group:'Вписана куля',title:'Куля в призмі',base:3,yaw:50,make:n=>{const r=Math.min(.7,.95*across(n));return {outer:poly(n,r/across(n),r/across(n),2*r),inner:ball(r),touch:[1,0]}}},
{id:'ball-in-pyramid',group:'Вписана куля',title:'Куля в піраміді',base:4,make:(n,k)=>{const h=1.6*k,r=.95*across(n);return {outer:poly(n,.95,0,h),inner:inside(r,h),touch:slant(r,h)}}},
{id:'cylinder-in-ball',group:'Описана куля',title:'Циліндр у кулі',make:(n,k)=>{const d=drum(k);return {outer:ball(1),inner:round(d.r,d.r,d.h)}}},
{id:'cone-in-ball',group:'Описана куля',title:'Конус у кулі',make:(n,k)=>{const d=cap(k);return {outer:ball(1),inner:round(d.r,0,d.h,d.y)}}},
{id:'cube-in-ball',group:'Описана куля',title:'Куб у кулі',make:()=>({outer:ball(1),inner:poly(4,Math.sqrt(2/3),Math.sqrt(2/3),2/Math.sqrt(3))})},
{id:'prism-in-ball',group:'Описана куля',title:'Призма в кулі',base:3,yaw:50,make:(n,k)=>{const d=drum(k);return {outer:ball(1),inner:poly(n,d.r,d.r,d.h)}}},
{id:'pyramid-in-ball',group:'Описана куля',title:'Піраміда в кулі',base:4,make:(n,k)=>{const d=cap(k);return {outer:ball(1),inner:poly(n,d.r,0,d.h,d.y)}}},
{id:'pyramid-in-cone',group:'Без кулі',title:'Піраміда в конусі',base:4,make:(n,k)=>({outer:round(.85,0,1.6*k),inner:poly(n,.85,0,1.6*k)})},
{id:'cone-in-pyramid',group:'Без кулі',title:'Конус у піраміді',base:4,make:(n,k)=>({outer:poly(n,.95,0,1.6*k),inner:round(.95*across(n),0,1.6*k)})},
{id:'prism-in-cylinder',group:'Без кулі',title:'Призма в циліндрі',base:3,yaw:50,make:(n,k)=>({outer:round(.8,.8,1.35*k),inner:poly(n,.8,.8,1.35*k)})},
{id:'cylinder-in-prism',group:'Без кулі',title:'Циліндр у призмі',base:4,make:(n,k)=>({outer:poly(n,.9,.9,1.3*k),inner:round(.9*across(n),.9*across(n),1.3*k)})},
{id:'cylinder-in-cone',group:'Без кулі',title:'Циліндр у конусі',make:(n,k)=>{const h=1.6*k;return {outer:round(.85,0,h),inner:round(.425,.425,h/2,-h/4)}}}
];
const find=id=>combos.find(q=>q.id===id)||null;
const number=(v,other)=>Number.isFinite(v)?v:other;
const baseOf=it=>{const q=find(it.combo),n=Math.round(number(it.m,0));return !q?.base?4:n>=3&&n<=8?n:q.base};
const innerColor=it=>/^#[0-9a-f]{6}$/i.test(it.innerColor||'')?it.innerColor:it.color==='#1f5fd6'?'#d92d20':'#1f5fd6';

function scene(it){
 const q=find(it.combo);if(!q)return null;
 return q.make(baseOf(it),clamp(number(it.hh,1),.3,2.5));
}
// The same view as in the other solids of the board: a turn around the vertical axis, then a tilt towards the viewer.
function view(it){
 const yaw=number(it.yaw,30)*DR,tilt=clamp(number(it.pit,25),0,90)*DR,cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(tilt),sp=Math.sin(tilt);
 const w=Math.abs(it.b.x-it.a.x),h=Math.abs(it.b.y-it.a.y),s=Math.min(w,h)/2.4,x0=(it.a.x+it.b.x)/2,y0=(it.a.y+it.b.y)/2;
 const at=(x,y,z)=>{const u=x*cy+z*sy,v=z*cy-x*sy;return {x:x0+s*u,y:y0-s*(y*cp-v*sp),z:y*sp+v*cp}};
 return {at,s,cp,sp,yaw,center:y=>at(0,y,0)};
}
// Points of a horizontal circle; the angle is counted on the screen, from 0 to π is the half near the viewer.
function arc(v,r,y,from=0,to=2*Math.PI){
 const c=v.center(y),n=Math.max(2,Math.ceil((to-from)/(Math.PI/36))),out=[];
 for(let i=0;i<=n;i++){const a=from+(to-from)*i/n;out.push({x:c.x+v.s*r*Math.cos(a),y:c.y+v.s*r*v.sp*Math.sin(a)})}
 return out;
}
function corners(p){
 const V=[],ring=(r,y)=>{for(let i=0;i<p.n;i++){const a=2*Math.PI*i/p.n;V.push([r*Math.cos(a),y,r*Math.sin(a)])}};
 ring(p.r,p.y-p.h/2);if(p.rt)ring(p.rt,p.y+p.h/2);else V.push([0,p.y+p.h/2,0]);
 return V;
}
// Lines of one solid: near ones are solid, the ones behind the solid itself are dashed.
function lines(p,v){
 const near=[],far=[];
 if(p.kind==='ball'){
  const c=v.center(p.y),edge=[];for(let i=0;i<=96;i++){const a=Math.PI*i/48;edge.push({x:c.x+v.s*p.r*Math.cos(a),y:c.y+v.s*p.r*Math.sin(a)})}
  near.push(edge,arc(v,p.r,p.y,0,Math.PI));far.push(arc(v,p.r,p.y,Math.PI,2*Math.PI));return {near,far};
 }
 const low=p.y-p.h/2,high=p.y+p.h/2;
 if(p.kind==='round'){
  if(p.rt){
   near.push(arc(v,p.rt,high),arc(v,p.r,low,0,Math.PI));far.push(arc(v,p.r,low,Math.PI,2*Math.PI));
   for(const a of [0,Math.PI])near.push([arc(v,p.r,low,a,a+.1)[0],arc(v,p.rt,high,a,a+.1)[0]]);
  }else{
   // The outline of a cone goes along the tangents from the apex to the base.
   const up=p.h*v.cp,b=p.r*v.sp;
   if(up<=b)near.push(arc(v,p.r,low));
   else{
    const t=Math.asin(b/up),front=arc(v,p.r,low,-t,Math.PI+t),S=v.center(high);
    near.push(front,[S,front[0]],[S,front[front.length-1]]);far.push(arc(v,p.r,low,Math.PI+t,2*Math.PI-t));
   }
  }
  return {near,far};
 }
 const n=p.n,P=corners(p).map(q=>v.at(...q)),base=[...Array(n).keys()],faces=[base];
 if(p.rt)faces.push(base.map(i=>i+n));
 for(const i of base){const j=(i+1)%n;faces.push(p.rt?[i,j,j+n,i+n]:[i,j,n])}
 const mid=v.center(p.y),edges=new Map();
 for(const f of faces){
  const [a,b,c]=f.map(i=>P[i]),k=v.s,ux=(b.x-a.x)/k,uy=(b.y-a.y)/k,uz=b.z-a.z,wx=(c.x-a.x)/k,wy=(c.y-a.y)/k,wz=c.z-a.z;
  const N=[uy*wz-uz*wy,uz*wx-ux*wz,ux*wy-uy*wx],out=N[0]*(a.x-mid.x)/k+N[1]*(a.y-mid.y)/k+N[2]*(a.z-mid.z);
  const front=(out<0?-N[2]:N[2])>1e-9;
  f.forEach((i,at)=>{const j=f[(at+1)%f.length],key=Math.min(i,j)+'_'+Math.max(i,j);edges.set(key,edges.get(key)||front)});
 }
 for(const [key,front] of edges)(front?near:far).push(key.split('_').map(i=>P[i]));
 return {near,far};
}
function hull(points){
 const s=points.slice().sort((a,b)=>a.x-b.x||a.y-b.y),turn=(o,a,b)=>(a.x-o.x)*(b.y-o.y)-(a.y-o.y)*(b.x-o.x);
 const half=list=>{const out=[];for(const p of list){while(out.length>1&&turn(out[out.length-2],out[out.length-1],p)<=0)out.pop();out.push(p)}out.pop();return out};
 return half(s).concat(half(s.reverse()));
}
function stroke(c,list,dashed){
 c.setLineDash(dashed?[7,5]:[]);c.beginPath();
 for(const l of list)l.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));
 c.stroke();c.setLineDash([]);
}

// Named points and the height with the radii, in the letters of a school drawing.
function marks(it,v,{outer,inner}){
 const parts=[outer,inner],sphere=parts.find(p=>p.kind==='ball'),body=parts.find(p=>p.kind!=='ball'&&p.h===Math.max(...parts.map(q=>q.h||0))),names=[],radii=[];
 const top=body.y+body.h/2,low=body.y-body.h/2,right=(p,y,r=p.r)=>arc(v,r,y,0,.1)[0];
 const name=(text,p,dx,dy)=>names.push({text,p,dx,dy});
 if(sphere)name('O',v.center(sphere.y),13,-11);
 name(sphere?'O₁':'O',v.center(low),14,13);
 if(body.rt)name(sphere?'O₂':'O₁',v.center(top),14,-11);else name('S',v.center(top),0,-15);
 const lid=!sphere&&parts.find(p=>p!==body&&p.rt&&Math.abs(p.y+p.h/2-top)>1e-6);if(lid)name('O₁',v.center(lid.y+lid.h/2),14,-11);
 const solid=parts.find(p=>p.kind==='poly');
 if(solid){
  const C=corners(solid).map(q=>v.at(...q)),mid=v.center(solid.y);
  C.forEach((p,i)=>{
   if(!solid.rt&&i===solid.n)return;
   const L=Math.hypot(p.x-mid.x,p.y-mid.y)||1;name(LETTERS[i%solid.n]+(i>=solid.n?'₁':''),p,(p.x-mid.x)/L*18,(p.y-mid.y)/L*18);
  });
 }
 // The middle of the side of the base, where a round solid touches the polygon around it; else the right side of the screen.
 const a=solid?Math.PI/solid.n:v.yaw,side=(r,y)=>v.at(r*Math.cos(a),y,r*Math.sin(a));
 if(sphere===inner){
  const [out,up]=scene(it).touch;radii.push(['r',v.center(inner.y),side(inner.r*out,inner.y+inner.r*up),INNER]);
  if(outer.kind==='round'&&!outer.rt)radii.push(['R',v.center(low),right(outer,low),OUTER]);
 }else if(sphere){
  const p=inner.kind==='poly'?v.at(inner.r,inner.y-inner.h/2,0):right(inner,inner.y-inner.h/2);
  radii.push(['R',v.center(sphere.y),p,OUTER]);if(inner.kind==='round')radii.push(['r',v.center(low),p,INNER]);
 }else if(inner.kind==='poly')radii.push(['R',v.center(low),v.at(inner.r,low,0),OUTER]);
 else if(outer.kind==='poly')radii.push(['r',v.center(low),side(inner.r,low),INNER]);
 else radii.push(['R',v.center(low),right(outer,low),OUTER],['r',v.center(inner.y+inner.h/2),right(inner,inner.y+inner.h/2),INNER]);
 return {names,radii,height:[v.center(low),v.center(top)]};
}

function draw(c,it,label){
 const parts=scene(it);if(!parts||!it.a||!it.b)return;
 const v=view(it),out=lines(parts.outer,v),inn=lines(parts.inner,v),tint=innerColor(it);
 c.save();c.lineJoin='round';c.lineCap='butt';
 stroke(c,out.far,true);
 c.save();c.strokeStyle=c.fillStyle=tint;
 c.save();c.globalAlpha*=.12;c.beginPath();hull(inn.near.concat(inn.far).flat()).forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));c.closePath();c.fill();c.restore();
 stroke(c,inn.far,true);stroke(c,inn.near,false);c.restore();
 stroke(c,out.near,false);
 if(it.vl||it.comboSizes){
  const m=marks(it,v,parts),put=(text,p,dx,dy,point,role)=>label?.(text,p,{x:p.x+dx,y:p.y+dy},point,role);
  if(it.comboSizes){
   c.lineWidth=2;
   const line=(p,q,color,dashed)=>{c.strokeStyle=color;stroke(c,[[p,q]],dashed)};
   line(...m.height,HEIGHT,true);
   const [p,q]=m.height;put('H',{x:p.x+(q.x-p.x)*.62,y:p.y+(q.y-p.y)*.62},-14,0,false,'height');
   for(const [text,p,q,color] of m.radii){line(p,q,color,false);put(text,{x:(p.x+q.x)/2,y:(p.y+q.y)/2},0,-13,false,'radius-'+text)}
   c.strokeStyle=it.color;
  }
  c.fillStyle=it.color;
  for(const n of m.names){
   if(/^[OS]/.test(n.text)){c.beginPath();c.arc(n.p.x,n.p.y,2.5,0,7);c.fill()}
   if(it.vl)put(n.text,n.p,n.dx,n.dy,true,'solid:'+n.text);
  }
 }
 c.restore();
}

/* Window with the combinations */
let dialog=null;
function build(){
 const style=document.createElement('style');style.textContent=`
#mb-solid-combos{width:min(820px,94vw);max-height:88dvh;overflow:auto;box-sizing:border-box;padding:14px 16px 16px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);font:14px/1.4 system-ui,sans-serif}
#mb-solid-combos::backdrop{background:#0006}
#mb-solid-combos header{display:flex;align-items:center;justify-content:space-between;gap:10px}
#mb-solid-combos h2{margin:0;font-size:18px}
#mb-solid-combos h3{margin:10px 0 6px;font-size:14px}
#mb-solid-combos header button{width:40px;height:40px;padding:0;border:0;background:none;color:inherit;font-size:24px;line-height:1;cursor:pointer}
#mb-solid-combos .mbsc-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}
#mb-solid-combos .mbsc-list button{display:grid;gap:6px;padding:6px 6px 8px;height:auto;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:inherit;font:600 13px/1.3 system-ui,sans-serif;text-align:center;cursor:pointer}
#mb-solid-combos .mbsc-list button:is(:hover,:focus-visible){border-color:var(--accent)}
#mb-solid-combos :focus-visible{outline:2px solid var(--accent);outline-offset:1px}
#mb-solid-combos canvas{display:block;width:100%;height:112px;border-radius:7px;background:#fff}`;
 document.head.append(style);
 dialog=document.createElement('dialog');dialog.id='mb-solid-combos';dialog.setAttribute('aria-label','Комбінації тіл');
 dialog.innerHTML='<header><h2>Комбінації тіл</h2><button type="button" aria-label="Закрити">×</button></header>';
 dialog.querySelector('header button').onclick=()=>dialog.close();
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 for(const group of new Set(combos.map(q=>q.group))){
  const title=document.createElement('h3'),list=document.createElement('div');title.textContent=group;list.className='mbsc-list';
  for(const q of combos.filter(q=>q.group===group)){
   const button=document.createElement('button'),picture=document.createElement('canvas');
   button.type='button';button.dataset.combo=q.id;button.append(picture,q.title);picture.setAttribute('aria-hidden','true');
   button.onclick=()=>{dialog.close();root.mb19.addSolidCombo(q.id)};list.append(button);
  }
  dialog.append(title,list);
 }
 document.body.append(dialog);
}
function open(){
 if(document.querySelector('dialog[open]'))return;
 if(!dialog)build();
 dialog.showModal();
 for(const button of dialog.querySelectorAll('[data-combo]')){
  const picture=button.querySelector('canvas'),w=picture.clientWidth,h=picture.clientHeight,k=Math.min(3,Math.max(2,root.devicePixelRatio||1));
  picture.width=w*k;picture.height=h*k;const c=picture.getContext('2d'),color='#1d2433',r=h*.52;c.scale(k,k);c.strokeStyle=color;c.lineWidth=1.5;
  draw(c,{combo:button.dataset.combo,color,yaw:find(button.dataset.combo).yaw,a:{x:w/2-r,y:h/2-r},b:{x:w/2+r,y:h/2+r}});
 }
}
const api={combos,find,scene,baseOf,innerColor,draw,open};
if(typeof module==='object'&&module.exports)module.exports=api;else root.mbSolidCombos=api;
})(typeof window==='object'?window:globalThis);
