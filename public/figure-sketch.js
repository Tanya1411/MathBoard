/* Figures drawn by hand: finds which figure a pen line shows and returns its exact shape.
   Everything is computed here, in the browser. It knows nothing about the board itself:
   points go in, {type, vertices} or {type, a, b, rot} comes out, or null when unsure. */
(function(root){
'use strict';
const DEG=Math.PI/180;
const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y}),sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y}),mul=(a,k)=>({x:a.x*k,y:a.y*k});
const dot=(a,b)=>a.x*b.x+a.y*b.y,cross=(a,b)=>a.x*b.y-a.y*b.x,len=a=>Math.hypot(a.x,a.y),dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const mid=(a,b)=>mul(add(a,b),.5),unit=a=>mul(a,1/(len(a)||1)),turned=(a,t)=>({x:a.x*Math.cos(t)-a.y*Math.sin(t),y:a.x*Math.sin(t)+a.y*Math.cos(t)});
const mean=v=>v.reduce((s,x)=>s+x,0)/v.length,center=P=>({x:mean(P.map(p=>p.x)),y:mean(P.map(p=>p.y))});
const near=(a,b,tolerance)=>Math.abs(a-b)<=tolerance,ratio=(a,b)=>Math.min(a,b)/Math.max(a,b,1e-9);

function box(P){const x=P.map(p=>p.x),y=P.map(p=>p.y),b={x0:Math.min(...x),x1:Math.max(...x),y0:Math.min(...y),y1:Math.max(...y)};b.w=b.x1-b.x0;b.h=b.y1-b.y0;b.d=Math.hypot(b.w,b.h);return b}
function pathLength(P){let s=0;for(let i=1;i<P.length;i++)s+=dist(P[i],P[i-1]);return s}
function resample(P,n){
 const step=pathLength(P)/(n-1),out=[P[0]];if(!(step>0))return out;
 let left=step,at=P[0];
 for(let i=1;i<P.length;){
  const d=dist(at,P[i]);
  if(d>=left){at=add(at,mul(sub(P[i],at),left/d));out.push(at);left=step;if(out.length===n)break}
  else{left-=d;at=P[i];i++}
 }
 while(out.length<n)out.push(P[P.length-1]);
 return out;
}
function toSegment(p,a,b){const d=sub(b,a),t=Math.max(0,Math.min(1,dot(sub(p,a),d)/(dot(d,d)||1)));return dist(p,add(a,mul(d,t)))}
function simplify(P,tolerance){
 const keep=new Set([0,P.length-1]),stack=[[0,P.length-1]];
 while(stack.length){
  const [i,j]=stack.pop();let far=0,k=-1;
  for(let m=i+1;m<j;m++){const d=toSegment(P[m],P[i],P[j]);if(d>far){far=d;k=m}}
  if(far>tolerance){keep.add(k);stack.push([i,k],[k,j])}
 }
 return [...keep].sort((a,b)=>a-b);
}

/* Lines */
function straight(P){
 const a=P[0],b=P[P.length-1],L=dist(a,b);
 if(!(L>0)||pathLength(P)>L*1.12)return null;
 return Math.max(...P.map(p=>toSegment(p,a,b)))<=L*.045?{a,b}:null;
}
// A shaft and then a short head drawn back from its tip without lifting the pen.
function arrow(P){
 const b=box(P),S=simplify(P,b.d*.04).map(i=>P[i]);
 if(S.length<4||S.length>7)return null;
 const a=S[0],tip=S[1],L=dist(a,tip),back=unit(sub(a,tip));
 const sides=new Set();
 for(const p of S.slice(2)){
  const d=sub(p,tip),l=len(d);if(l>L*.45)return null;if(l<L*.07)continue;
  const angle=Math.acos(Math.max(-1,Math.min(1,dot(d,back)/l)))/DEG;if(angle<10||angle>75)return null;
  sides.add(Math.sign(cross(back,d)));
 }
 const shaft=P.slice(0,P.indexOf(tip)+1);
 return sides.size===2&&straight(shaft)?{type:'arrow',a,b:tip}:null;
}
// The ends of a closed line may miss each other or cross: cut the tails at the closest place.
function closed(P){
 const b=box(P),n=P.length,cut=Math.floor(n*.12);let best=[0,n-1],d=dist(P[0],P[n-1]);
 for(let i=0;i<=cut;i++)for(let j=n-1-cut;j<n;j++){const e=dist(P[i],P[j])+b.d*.0005*(i+n-1-j);if(e<d){d=e;best=[i,j]}}
 return d<=b.d*.2?P.slice(best[0],best[1]+1):null;
}

/* Corners of a closed line */
// With `limit`, the least noticeable corners go first until so many are left: waves on a side and rounded corners.
function corners(P,tolerance,limit=0){
 const n=P.length,c=center(P);let start=0;P.forEach((p,i)=>{if(dist(p,c)>dist(P[start],c))start=i});
 const Q=[...P.slice(start),...P.slice(0,start+1)];
 let ids=simplify(Q,tolerance).slice(0,-1);
 const turn=(i)=>{const k=ids.length,a=Q[ids[(i+k-1)%k]],v=Q[ids[i]],b=Q[ids[(i+1)%k]],u=sub(v,a),w=sub(b,v);return Math.abs(Math.atan2(cross(u,w),dot(u,w)))/DEG};
 // Leave out points on a slightly bent side and doubled corners.
 for(;;){
  if(ids.length<=3)break;
  let weakest=-1,least=24;for(let i=0;i<ids.length;i++){const t=turn(i);if(t<least){least=t;weakest=i}}
  if(weakest<0){
   const k=ids.length,total=ids.reduce((s,id,i)=>s+dist(Q[id],Q[ids[(i+1)%k]]),0);
   const short=ids.findIndex((id,i)=>dist(Q[id],Q[ids[(i+1)%k]])<total*.055);
   if(short<0)break;
   weakest=turn(short)<turn((short+1)%k)?short:(short+1)%k;
  }
  ids.splice(weakest,1);
 }
 while(limit&&ids.length>limit){
  let least=Infinity,weakest=0;
  for(let i=0;i<ids.length;i++){const k=ids.length,a=Q[ids[(i+k-1)%k]],v=Q[ids[i]],b=Q[ids[(i+1)%k]],area=Math.abs(cross(sub(v,a),sub(b,a)));if(area<least){least=area;weakest=i}}
  ids.splice(weakest,1);
 }
 const k=ids.length;if(k<3||k>9||limit&&k<limit)return null;
 // Each side is the best line through its middle part, so rounded or crossed corners do not move it.
 const lines=ids.map((id,i)=>{
  const to=i+1<k?ids[i+1]:ids[0]+n,m=to-id,pad=Math.max(1,Math.floor(m*.16)),part=[];
  for(let j=id+pad;j<=to-pad;j++)part.push(Q[j%n]);
  if(part.length<3)return {p:Q[id],u:unit(sub(Q[to%n],Q[id]))};
  const o=center(part);let xx=0,yy=0,xy=0;for(const p of part){const d=sub(p,o);xx+=d.x*d.x;yy+=d.y*d.y;xy+=d.x*d.y}
  const t=Math.atan2(2*xy,xx-yy)/2;return {p:o,u:{x:Math.cos(t),y:Math.sin(t)}};
 });
 const size=box(P).d;
 return ids.map((id,i)=>{
  const A=lines[(i+k-1)%k],B=lines[i],z=cross(A.u,B.u);if(Math.abs(z)<.12)return Q[id];
  const q=add(A.p,mul(A.u,cross(sub(B.p,A.p),B.u)/z));return dist(q,Q[id])<=size*.16?q:Q[id];
 });
}
function measure(V){
 const n=V.length,area=V.reduce((s,p,i)=>s+cross(p,V[(i+1)%n]),0)/2,sides=V.map((p,i)=>dist(p,V[(i+1)%n]));
 const angles=V.map((p,i)=>{const a=sub(V[(i+n-1)%n],p),b=sub(V[(i+1)%n],p),t=Math.atan2(cross(b,a),dot(b,a))/DEG;return area>0?(t+360)%360:(360-t)%360});
 return {area,sides,angles};
}
const offPolygon=(P,V)=>mean(P.map(p=>Math.min(...V.map((v,i)=>toSegment(p,v,V[(i+1)%V.length])))));

/* Ellipse */
function ellipse(P){
 const n=P.length,c=(()=>{ // Centre of the area, not of the points: a line drawn slowly in one place does not pull it.
  let s=0,x=0,y=0;const o=P[0];for(let i=0;i<n;i++){const a=sub(P[i],o),b=sub(P[(i+1)%n],o),z=cross(a,b);s+=z;x+=(a.x+b.x)*z;y+=(a.y+b.y)*z}
  return s?{x:o.x+x/(3*s),y:o.y+y/(3*s)}:center(P)})();
 let xx=0,yy=0,xy=0;for(const p of P){const d=sub(p,c);xx+=d.x*d.x;yy+=d.y*d.y;xy+=d.x*d.y}
 let t=Math.atan2(2*xy,xx-yy)/2;const Q=()=>P.map(p=>turned(sub(p,c),-t));
 const radii=R=>{let sxx=0,sxy=0,syy=0,bx=0,by=0;for(const q of R){const u=q.x*q.x,v=q.y*q.y;sxx+=u*u;sxy+=u*v;syy+=v*v;bx+=u;by+=v}
  const det=sxx*syy-sxy*sxy,a=(bx*syy-by*sxy)/det,b=(by*sxx-bx*sxy)/det;return a>0&&b>0?[1/Math.sqrt(a),1/Math.sqrt(b)]:null};
 let r=radii(Q());if(!r)return null;
 const off=(R,[a,b])=>mean(R.map(q=>{const l=len(q),k=Math.hypot(q.x/a,q.y/b)||1;return Math.abs(l-l/k)}));
 if(ratio(r[0],r[1])>.84){const m=mean(P.map(p=>dist(p,c)));return {type:'circle',c,r:m,off:mean(P.map(p=>Math.abs(dist(p,c)-m)))}}
 const drawn=off(Q(),r);
 // Almost level: make it level.
 const level=Math.round(t/(Math.PI/2))*Math.PI/2;if(Math.abs(t-level)<12*DEG){t=level;r=radii(Q())||r}
 return {type:'ellipse',c,r,rot:t/DEG,off:drawn};
}

/* Exact figures. The order of the vertices is the one the board's own shapes use:
   the base from left to right, then on around the figure. */
function level(u,limit=8){const t=Math.atan2(u.y,u.x),q=Math.round(t/(Math.PI/2))*Math.PI/2;return Math.abs(t-q)<=limit*DEG?{x:Math.cos(q),y:Math.sin(q)}:u}
const spin=(V,k)=>V.map((_,i)=>V[(i+k)%V.length]);
// Counter-clockwise on the screen, so that the figure lies above its base.
const oriented=V=>measure(V).area>0?V.slice().reverse():V;
// Which side is the base: the most level one, and the lower of two alike.
function base(V,allowed=V.map((_,i)=>i)){
 let best=allowed[0],score=-Infinity;const c=center(V),size=box(V).d;
 for(const i of allowed){const u=sub(V[(i+1)%V.length],V[i]),m=mid(V[i],V[(i+1)%V.length]),s=Math.abs(unit(u).x)+(m.y-c.y)/size*.8;if(s>score+1e-9){score=s;best=i}}
 return best;
}
function triangle(V){
 const {sides:l,angles:a}=measure(V);
 if(Math.min(...a)<9)return null;
 const right=a.findIndex(x=>near(x,90,7.5));
 if(a.every(x=>near(x,60,8))){
  V=spin(V,base(V));const c=center(V),u=level(unit(sub(V[1],V[0]))),s=mean(l),h=s*Math.sqrt(3)/2,up={x:u.y,y:-u.x},o=add(c,mul(up,-h/3)); // the middle of the base
  return {type:'eq',vertices:[add(o,mul(u,-s/2)),add(o,mul(u,s/2)),add(o,mul(up,h))]};
 }
 if(right>=0){
  V=spin(V,right);let u=unit(sub(V[1],V[0])),w=unit(sub(V[2],V[0]));
  // Turn both legs by half of the error each.
  const m=unit(add(u,w)),side=Math.sign(cross(u,w))||1;u=level(turned(m,-side*Math.PI/4));w={x:-side*u.y,y:side*u.x};
  const p=dot(sub(V[1],V[0]),u),q=dot(sub(V[2],V[0]),w);return {type:'rtri',vertices:[V[0],add(V[0],mul(u,p)),add(V[0],mul(w,q))]};
 }
 let top=-1,best=.93;for(let i=0;i<3;i++){const r=ratio(l[i],l[(i+2)%3]);if(r>best){best=r;top=i}}
 if(top>=0){
  V=spin(V,(top+1)%3);const m=mid(V[0],V[1]),u=level(unit(sub(V[1],V[0]))),half=dist(V[0],V[1])/2,up={x:u.y,y:-u.x},h=dot(sub(V[2],m),up);
  return {type:'tri',vertices:[add(m,mul(u,-half)),add(m,mul(u,half)),add(m,mul(up,h))]};
 }
 V=spin(V,base(V));const u=unit(sub(V[1],V[0])),to=level(u),t=Math.atan2(cross(u,to),dot(u,to)),c=center(V);
 return {type:'scal',vertices:V.map(p=>add(c,turned(sub(p,c),t)))};
}
function quadrilateral(V){
 const {sides:l,angles:a}=measure(V);if(Math.min(...a)<14||Math.max(...a)>172)return null;
 const u=i=>unit(sub(V[(i+1)%4],V[i])),gap=i=>Math.abs(Math.asin(Math.max(-1,Math.min(1,cross(u(i),u(i+2))))))/DEG;
 const both=gap(0)<=13&&gap(1)<=13,c=center(V);
 if(a.every(x=>near(x,90,13))){
  V=spin(V,base(V));l.splice(0,4,...measure(V).sides);
  let e=unit(add(add(u(0),mul(u(2),-1)),add(turned(u(1),Math.PI/2),turned(u(3),-Math.PI/2))));e=level(e);
  let w=(l[0]+l[2])/2,h=(l[1]+l[3])/2;const type=ratio(w,h)>.88?'sq':'rect';if(type==='sq')w=h=(w+h)/2;
  const up={x:e.y,y:-e.x},at=(x,y)=>add(c,add(mul(e,x*w/2),mul(up,y*h/2)));return {type,vertices:[at(-1,-1),at(1,-1),at(1,1),at(-1,1)]};
 }
 if(both){
  const half=[mul(sub(V[0],V[2]),.5),mul(sub(V[1],V[3]),.5)],rhomb=ratio(l[0]+l[2],l[1]+l[3])>.86;
  if(rhomb){
   // The diagonals of a rhombus are perpendicular.
   const s=Math.sign(cross(half[0],half[1]))||1,m=unit(add(unit(half[0]),unit(half[1])));let d=level(turned(m,-s*Math.PI/4));const n={x:-s*d.y,y:s*d.x},p=len(half[0]),q=len(half[1]);
   V=[add(c,mul(d,p)),add(c,mul(n,q)),add(c,mul(d,-p)),add(c,mul(n,-q))];
   const left=V.reduce((b,p,i)=>p.x<V[b].x?i:b,0);return {type:'rhomb',vertices:spin(V,left)};
  }
  V=[add(c,half[0]),add(c,half[1]),sub(c,half[0]),sub(c,half[1])];V=spin(V,base(V));
  const e=u(0),to=level(e),t=Math.atan2(cross(e,to),dot(e,to));return {type:'par',vertices:V.map(p=>add(c,turned(sub(p,c),t)))};
 }
 const kite=()=>{
  for(const i of [0,1]){
   if(ratio(l[i],l[(i+3)%4])<.84||ratio(l[i+1],l[(i+2)%4])<.84)continue;
   let W=spin(V,i);const axis=sub(W[2],W[0]),e=level(unit(axis)),n={x:-e.y,y:e.x},o=mid(W[0],W[2]),half=len(axis)/2;
   const along=(dot(sub(W[1],o),e)+dot(sub(W[3],o),e))/2,wide=dist(W[1],W[3])/2,s=Math.sign(dot(sub(W[1],o),n))||1;
   if(Math.abs(along)>=half*.96)return null;
   W=[add(o,mul(e,-half)),add(o,add(mul(e,along),mul(n,s*wide))),add(o,mul(e,half)),add(o,add(mul(e,along),mul(n,-s*wide)))];
   if(W[0].y<W[2].y-1e-9)W=spin(W,2);return {type:'kite',vertices:W};
  }
  return null;
 };
 const best=gap(0)<=gap(1)?0:1;
 if(gap(best)<=13){
  // The longer of the two parallel sides is the base.
  const W=spin(V,l[best]>=l[best+2]?best:best+2),m=measure(W),long=m.sides[0],top=m.sides[2];let e=unit(sub(unit(sub(W[1],W[0])),unit(sub(W[3],W[2]))));e=level(e);
  const up={x:e.y,y:-e.x},h=(dot(sub(W[2],W[1]),up)+dot(sub(W[3],W[0]),up))/2,B=mid(W[0],W[1]);
  const at=(x,y)=>add(B,add(mul(e,x),mul(up,y)));
  const left=near(m.angles[0],90,10)&&near(m.angles[3],90,10),square=left||near(m.angles[1],90,10)&&near(m.angles[2],90,10);
  if(square){
   const vertices=[at(-long/2,0),at(long/2,0),at(-long/2+top,h),at(-long/2,h)];
   if(left)return {type:'rtrap',vertices};
   // The right angles are on the other side: the same figure in a mirror.
   return {type:'rtrap',vertices:[at(long/2,0),at(-long/2,0),at(long/2-top,h),at(long/2,h)]};
  }
  if(ratio(m.sides[1],m.sides[3])>.78)return {type:'trap',vertices:[at(-long/2,0),at(long/2,0),at(top/2,h),at(-top/2,h)]};
 }
 return kite();
}
function regular(V){
 const n=V.length,{sides:l,angles:a}=measure(V),type={5:'pent',6:'hex',7:'ngon',8:'oct'}[n],inner=180-360/n;
 if(!type||ratio(Math.min(...l),Math.max(...l))<.6||a.some(x=>!near(x,inner,20)))return null;
 const c=center(V),r=mean(V.map(p=>dist(p,c)));
 // One turn for all vertices, close to what was drawn.
 let sx=0,sy=0;V.forEach(p=>{const t=Math.atan2(p.y-c.y,p.x-c.x)*n;sx+=Math.cos(t);sy+=Math.sin(t)});
 const step=360/n;let t=Math.atan2(sy,sx)/n/DEG;
 // Upright: a vertex at the top or a level side at the bottom.
 for(const wanted of [-90,-90+step/2]){const d=((t-wanted)%step+step*1.5)%step-step/2;if(Math.abs(d)<=9){t=wanted;break}}
 while(t<-90-step/2)t+=step;while(t>-90+step/2+1e-9)t-=step;
 return {type,...(n===7?{n}:{}),vertices:V.map((_,i)=>add(c,mul({x:Math.cos((t+i*step)*DEG),y:Math.sin((t+i*step)*DEG)},r)))};
}

// Whether the vertices have exactly the properties of this kind of figure, and not of a narrower one.
function exact(type,V){
 const {sides:l,angles:a}=measure(V),same=(x,y)=>Math.abs(x-y)<=1e-6*Math.max(x,y),right=x=>near(x,90,1e-5),even=l.every(x=>same(x,l[0]));
 if(!a.every(x=>x>1&&x<179)||!l.every(x=>x>0))return false;
 const level=(i,j)=>Math.abs(cross(unit(sub(V[(i+1)%V.length],V[i])),unit(sub(V[(j+1)%V.length],V[j]))))<1e-7;
 switch(type){
  case 'scal':return !a.some(right)&&!same(l[0],l[1])&&!same(l[1],l[2])&&!same(l[0],l[2]);
  case 'rtri':return right(a[0]);
  case 'tri':return same(l[1],l[2])&&!same(l[0],l[1])&&!a.some(right);
  case 'sq':return even&&a.every(right);
  case 'rect':return a.every(right)&&!even;
  case 'par':return level(0,2)&&level(1,3)&&!a.some(right)&&!even;
  case 'rhomb':return even&&!a.some(right);
  case 'trap':return level(0,2)&&same(l[1],l[3])&&l[0]>l[2]&&!right(a[0])&&!level(1,3);
  case 'rtrap':return level(0,2)&&right(a[0])&&right(a[3])&&l[0]>l[2]&&!same(l[0],l[2]);
  case 'kite':return same(l[0],l[3])&&same(l[1],l[2])&&!even;
 }
 return even&&a.every(x=>same(x,a[0]));
}

/* One line, or several that continue each other, as one figure. */
function recognise(points,options={}){
 const P0=(points||[]).filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)).map(p=>({x:p.x,y:p.y}));
 if(P0.length<2)return null;
 const size=box(P0).d;if(!(size>0))return null;
 const P=resample(P0,128),line=!options.closed&&straight(P);
 if(line){
  let {a,b}=line;const u=unit(sub(b,a)),to=level(u,4);if(to!==u){const m=mid(a,b),h=dist(a,b)/2;a=sub(m,mul(to,h));b=add(m,mul(to,h))}
  return {type:'line',a,b};
 }
 const pointer=!options.closed&&arrow(P);if(pointer)return pointer;
 let C=closed(P);if(!C)return null;
 const total=pathLength(C)+dist(C[0],C[C.length-1]);C=resample([...C,C[0]],129).slice(0,-1);
 const b=box(C),area=Math.abs(measure(C).area);
 // A scribble or a letter: the line is much longer than the outline it closes.
 if(Math.min(b.w,b.h)<b.d*.08||total>b.d*3.6||area<total*total*.022)return null;
 const round=ellipse(C),V=corners(C,b.d*.045),off=V?offPolygon(C,V):Infinity;
 const roundOff=round?round.off:Infinity,fits=V&&off<=b.d*.026;
 let figure=null;
 if(fits&&V.length<=4&&off<roundOff){const W=oriented(V);figure=W.length===3?triangle(W):quadrilateral(W)}
 else if(fits&&V.length>=5&&off<roundOff*.6)figure=regular(oriented(V));
 // An untidy drawing: a figure with fewer corners may still follow it closely, and better than an oval does.
 if(!figure&&V)for(const n of [4,3]){
  if(V.length<=n)continue;
  const W=corners(C,b.d*.045,n),d=W?offPolygon(C,W):Infinity;
  if(d>b.d*.03||d>=roundOff*.75)continue;
  // One very short side is a cut-off corner of a triangle.
  if(n===4){const l=measure(W).sides;if(Math.min(...l)<Math.max(...l)*.22)continue}
  figure=n===4?quadrilateral(oriented(W)):triangle(oriented(W));if(figure)break;
 }
 if(!figure&&round&&roundOff<=b.d*.03&&!(fits&&V.length<=4&&off<roundOff)){
  if(round.type==='circle')figure={type:'circle',a:round.c,b:{x:round.c.x+round.r,y:round.c.y}};
  else figure={type:'ellipse',a:{x:round.c.x-round.r[0],y:round.c.y-round.r[1]},b:{x:round.c.x+round.r[0],y:round.c.y+round.r[1]},rot:round.rot};
 }
 if(figure?.vertices&&!figure.vertices.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))return null;
 return figure;
}
// Sides drawn one by one. The last line comes first; returns the lines used and their common path.
function chain(strokes){
 const used=[strokes[0]],rest=strokes.slice(1);let path=strokes[0].slice();
 const all=box(strokes.flat()).d;
 for(;;){
  const reach=Math.min(all*.16,60*Math.max(.2,all/400));
  if(used.length>1&&dist(path[0],path[path.length-1])<=reach)return {path,used};
  let found=null;
  for(const s of rest)for(const [end,flip] of [[1,0],[1,1],[0,0],[0,1]]){
   const S=flip?s.slice().reverse():s,d=end?dist(path[path.length-1],S[0]):dist(path[0],S[S.length-1]);
   if(d<=reach&&(!found||d<found.d))found={d,s,S,end};
  }
  if(!found)return null;
  path=found.end?[...path,...found.S]:[...found.S,...path];used.push(found.s);rest.splice(rest.indexOf(found.s),1);
 }
}
root.mbFigureSketch=Object.freeze({recognise,chain,box,measure,exact});
})(typeof window==='undefined'?globalThis:window);
