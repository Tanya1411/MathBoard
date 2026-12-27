// The camera of a video lesson with a chosen background. The picture is changed on this device before it is sent,
// so others never receive the room behind the person.
(()=>{'use strict';
const HOME=document.currentScript.src.replace(/[^/]*$/,''),KEY='mb-camera-background',ZOOM='mb-camera-zoom',LOOK='mb-camera-look',MAKEUP='mb-camera-makeup',OWN='mb-camera-own-background',SIZE=256,SMALL=640,LARGE=960;
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
const keep=(key,value)=>{try{localStorage.setItem(key,value);return true}catch{return false}};
const kept=key=>{try{return localStorage.getItem(key)}catch{return null}};
// Drawn here, so there are no pictures to download and no one else's rights in them.
const LOGO=['110000011','111000111','111101111','111111111','110111011','110010011','110000011','110000011','110000011'];
const SPARKS=[[-1.3,.7,.7],[-1.3,3,.7],[-1.3,4.5,.5],[-1.3,6.1,.7],[-2.7,1.8,.7],[-2.7,-1,.65],[-2.7,4.9,.7],[-4.2,.7,.65],[-4.4,3.9,.65],[-5.9,1.8,.6],[-6.3,-.2,.42],[-6.2,5.3,.45],[-3.9,6.6,.42],[-2.1,7.5,.42]];
const DRAW={
 // The board's navy and violet with its logo at the side, where the person does not cover it.
 brand(x,w,h){
  const g=x.createLinearGradient(0,0,w,h);g.addColorStop(0,'#070a1c');g.addColorStop(.5,'#1d1a4a');g.addColorStop(1,'#654db5');x.fillStyle=g;x.fillRect(0,0,w,h);
  const glow=x.createRadialGradient(w*.82,h*.35,0,w*.82,h*.35,h*.75);glow.addColorStop(0,'#8b6fe06b');glow.addColorStop(1,'#8b6fe000');x.fillStyle=glow;x.fillRect(0,0,w,h);
  x.strokeStyle='#a5b4fc1c';x.lineWidth=Math.max(1,h/360);x.beginPath();
  for(let i=1;i<14;i++){x.moveTo(0,i*h/14);x.lineTo(w,i*h/14)}for(let i=1;i*h/14<w;i++){x.moveTo(i*h/14,0);x.lineTo(i*h/14,h)}x.stroke();
  const p=h*.026,left=w*.045,top=h*.085,dot=(cx,cy,s)=>{x.beginPath();x.roundRect?x.roundRect(left+(cx+.5-s/2)*p,top+(cy+.5-s/2)*p,s*p,s*p,s*p*.24):x.rect(left+(cx+.5-s/2)*p,top+(cy+.5-s/2)*p,s*p,s*p);x.fill()};
  x.fillStyle='#e63974';LOGO.forEach((row,r)=>[...row].forEach((on,c)=>{if(on==='1')dot(c,r,.86)}));
  // Here the M scatters to the right, over its own name, as the teacher wished. The logo of the site scatters to the left.
  for(const [c,r,s] of SPARKS)dot(8-c,r,s);
  x.fillStyle='#ffffff';x.font='700 '+h*.075+'px Inter,"Segoe UI",system-ui,sans-serif';x.textBaseline='alphabetic';x.fillText('MathBoard',w*.045,top+p*9+h*.105);
  // A quiet parabola on the other side.
  x.strokeStyle='#c4b5fd8c';x.lineWidth=h/150;x.lineCap='round';x.beginPath();for(let i=-20;i<=20;i++){const t=i/20,a=w*(.86+t*.08),b=h*(.44-t*t*.32);i===-20?x.moveTo(a,b):x.lineTo(a,b)}x.stroke();
  x.fillStyle='#ffdf70';x.beginPath();x.arc(w*.86,h*.44,h/60,0,7);x.fill();
 },
 violet(x,w,h){
  const g=x.createLinearGradient(0,0,w,h);g.addColorStop(0,'#2b2358');g.addColorStop(.55,'#654db5');g.addColorStop(1,'#a78bda');x.fillStyle=g;x.fillRect(0,0,w,h);
  for(const [a,b,r,c] of [[.12,.2,.34,'#ffffff12'],[.88,.75,.42,'#ffffff14'],[.8,.1,.2,'#ffdf7026']]){x.fillStyle=c;x.beginPath();x.arc(a*w,b*h,r*h,0,7);x.fill()}
 },
 paper(x,w,h){
  x.fillStyle='#fbfaf4';x.fillRect(0,0,w,h);x.strokeStyle='#b9c8ea';x.lineWidth=1;x.beginPath();
  const s=h/18;for(let i=.5;i*s<w;i++){x.moveTo(i*s,0);x.lineTo(i*s,h)}for(let i=.5;i*s<h;i++){x.moveTo(0,i*s);x.lineTo(w,i*s)}x.stroke();
  x.strokeStyle='#e08a94';x.lineWidth=2;x.beginPath();x.moveTo(w-3.5*s,0);x.lineTo(w-3.5*s,h);x.stroke();
 },
 chalk(x,w,h){
  const g=x.createRadialGradient(w*.4,h*.35,h*.1,w/2,h/2,w*.7);g.addColorStop(0,'#33604f');g.addColorStop(1,'#1f4236');x.fillStyle=g;x.fillRect(0,0,w,h);
  x.strokeStyle=x.fillStyle='#eef4ecc8';x.lineWidth=h/160;x.lineCap='round';x.font='italic '+h/13+'px Georgia,serif';
  x.fillText('a² + b² = c²',w*.05,h*.16);x.fillText('S = πr²',w*.07,h*.32);
  x.beginPath();x.moveTo(w*.74,h*.5);x.lineTo(w*.97,h*.5);x.moveTo(w*.84,h*.66);x.lineTo(w*.84,h*.1);
  for(let i=-20;i<=20;i++){const t=i/20,px=w*(.84+t*.09),py=h*(.55-t*t*.4);i===-20?x.moveTo(px,py):x.lineTo(px,py)}x.stroke();
  x.beginPath();x.moveTo(w*.05,h*.78);x.lineTo(w*.2,h*.78);x.lineTo(w*.05,h*.5);x.closePath();x.stroke();
 },
 shelf(x,w,h){
  x.fillStyle='#5b4334';x.fillRect(0,0,w,h);
  const colours=['#8c3b3b','#2f5d62','#c9a24b','#3f4a7a','#7a4f7a','#d8cdb4','#4d6b45','#a8623a'];let n=7;const next=()=>(n=n*16807%2147483647)/2147483647;
  for(let row=0;row<4;row++){
   const top=row*h/4,floor=top+h/4-h/45;x.fillStyle='#3a2a21';x.fillRect(0,top,w,h/4-h/45);
   for(let at=w*.01;at<w;){const wide=w*(.013+next()*.017),tall=h*(.14+next()*.065);
    if(next()<.09){at+=wide*2;continue}
    x.fillStyle=colours[Math.floor(next()*8)];x.fillRect(at,floor-tall,wide-1,tall);x.fillStyle='#ffffff30';x.fillRect(at+wide*.2,floor-tall*.85,wide*.5,h/110);at+=wide}
   x.fillStyle='#8a674e';x.fillRect(0,floor,w,h/45);
  }
  x.fillStyle='#120c0852';x.fillRect(0,0,w,h);
 }
};
const CHOICES=[['none','Без фону'],['blur','Розмити'],['brand','MathBoard'],['violet','Фіолетовий'],['paper','Клітинка'],['chalk','Шкільна дошка'],['shelf','Книжки'],['own','Своя картинка']];
let choice=kept(KEY)||'none',raw=null,output=null,effect=null,closing=0,trouble=()=>{},ownPicture=null;
if(!CHOICES.some(c=>c[0]===choice)||choice==='own'&&!kept(OWN))choice='none';
// Closer cuts the camera's picture. Farther than the camera sees is possible only in front of a ready background.
const STEPS=[.5,.6,.7,.8,.9,1,1.2,1.4,1.7,2,2.5,3];
let zoom=1,panX=0,panY=-.3;
{const z=Number(kept(ZOOM));if(STEPS.includes(z))zoom=z}
// A kinder picture: more light in the shadows, a warmer tone and softer skin. Features and shapes stay as they are.
const LOOKS=[['0','Звичайний'],['1','Легке покращення'],['2','Виразне покращення']];
let look=Number(kept(LOOK));if(!LOOKS[look])look=0;
// Light make-up. It is kept in the browser but works only where the page has offered it.
let makeup=kept(MAKEUP)==='1',offered=false;
const painted=()=>makeup&&offered;
let lens;
const VERTEX='attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0,1);}';
// Neighbours of a similar colour are averaged, so edges, eyes and hair keep their sharpness. Skin is told by its hue,
// which hardly depends on how light or dark it is.
const FRAGMENT=`precision mediump float;varying vec2 v;uniform sampler2D t;uniform vec2 s;uniform float a;
float skin(vec3 c){float u=dot(c,vec3(-.169,-.331,.5)),w=dot(c,vec3(.5,-.419,-.081));
 return smoothstep(.0,.045,w)*(1.-smoothstep(.2,.27,w))*(1.-smoothstep(-.02,.03,u))*smoothstep(-.26,-.2,u)*smoothstep(.08,.2,c.r);}
void main(){vec3 c=texture2D(t,v).rgb,sum=c;float n=1.;
 for(int i=0;i<14;i++){float f=float(i),r=1.2+sqrt(f)*1.6,g=f*2.39996;vec3 q=texture2D(t,v+vec2(cos(g),sin(g))*r*s).rgb;vec3 d=q-c;float w=exp(-dot(d,d)*90.);sum+=q*w;n+=w;}
 vec3 m=sum/n;float k=skin(m);vec3 soft=mix(c,m,k*a*.8);
 // Dark parts that are not skin, hair above all: clearer strands, deeper colour, a little shine on what is light.
 float y=dot(m,vec3(.299,.587,.114)),hair=(1.-k)*smoothstep(.03,.1,y)*(1.-smoothstep(.45,.65,y))*a;
 vec3 fine=c+(c-m)*.9;fine=mix(vec3(dot(fine,vec3(.299,.587,.114))),fine,1.14);fine+=fine*smoothstep(0.,.12,dot(c-m,vec3(.333)))*.18;
 c=mix(soft,fine,hair);
 float l=dot(c,vec3(.299,.587,.114));c+=c*(1.-l)*(1.-l)*a*(.22+.28*k-.12*hair);
 c*=mix(vec3(1.),vec3(1.015,1.,.985),a);
 gl_FragColor=vec4(clamp(c,0.,1.),1.);}`;
// The person is cut out along the colours of the picture and not along the small mask, so hair does not look torn.
// At the edge the colour is taken from the person's side, without a rim of the room.
const EDGE=`precision mediump float;varying vec2 v;uniform sampler2D t,m;uniform vec2 s;
void main(){vec3 c=texture2D(t,v).rgb,own=vec3(0.);float a=texture2D(m,v).a,all=1.,sum=a,o=.0001;
 if(a<.004||a>.996){float near=0.;for(int i=0;i<4;i++){float g=float(i)*1.5708+.785;near+=texture2D(m,v+vec2(cos(g),sin(g))*7.*s).a;}
  if(a<.004&&near<.01){gl_FragColor=vec4(0.);return;}if(a>.996&&near>3.98){gl_FragColor=vec4(c,1.);return;}}
 for(int i=0;i<22;i++){float f=float(i),r=1.+sqrt(f)*2.1,g=f*2.39996;vec2 at=v+vec2(cos(g),sin(g))*r*s;
  vec3 q=texture2D(t,at).rgb;float b=texture2D(m,at).a;vec3 d=q-c;float w=exp(-dot(d,d)*60.-r*r*.012);sum+=b*w;all+=w;float k=b*b*b;own+=q*k;o+=k;}
 a=smoothstep(.25,.9,sum/all);
 gl_FragColor=vec4(mix(own/o,c,smoothstep(.6,1.,a))*a,a);}`;
// One picture through one small program on the graphics chip.
function glass(fragment,alpha,names){
 const c=canvas(2,2),gl=c.getContext('webgl',{alpha,premultipliedAlpha:true,antialias:false,depth:false,stencil:false});if(!gl)return null;
 const program=gl.createProgram();
 for(const [type,text] of [[gl.VERTEX_SHADER,VERTEX],[gl.FRAGMENT_SHADER,fragment]]){const s=gl.createShader(type);gl.shaderSource(s,text);gl.compileShader(s);gl.attachShader(program,s)}
 gl.bindAttribLocation(program,0,'p');gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))return null;
 gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
 gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
 names.forEach((name,i)=>{
  gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());gl.uniform1i(gl.getUniformLocation(program,name),i);
  for(const [k,to] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,to);
 });
 const size=gl.getUniformLocation(program,'s'),amount=gl.getUniformLocation(program,'a');
 return {lost:()=>gl.isContextLost(),show(pictures,strength=0){
  const {width:w,height:h}=pictures[0];
  if(c.width!==w||c.height!==h){c.width=w;c.height=h;gl.viewport(0,0,w,h)}
  pictures.forEach((from,i)=>{gl.activeTexture(gl.TEXTURE0+i);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,from)});
  const k=Math.max(w,h)/SMALL;gl.uniform2f(size,k/w,k/h);if(amount)gl.uniform1f(amount,strength);
  gl.drawArrays(gl.TRIANGLES,0,3);return c;
 }};
}
const makeLens=()=>glass(FRAGMENT,false,['t']);
let scissors,cutCost=0;
// Answers with the person alone, or nothing where the graphics chip is missing and the simple way is quicker.
function cutOut(frame,mask){
 if(scissors===undefined||scissors?.lost())scissors=glass(EDGE,true,['t','m']);
 return scissors&&cutCost<30?scissors.show([frame,mask]):null;
}
// A device that cannot do it sends the usual picture.
// Without a graphics chip the work falls on the processor: then there are fewer pictures, so that the board stays quick.
let cost=0,rest=0;
function beautify(x){
 if(!look)return;
 if(lens===undefined||lens?.lost())lens=makeLens();
 if(!lens)return;
 const from=performance.now();x.drawImage(lens.show([x.canvas],look===2?1:.55),0,0);
 const now=performance.now();cost=cost*.8+(now-from)*.2;rest=cost>12?now+cost*1.5:0;
}
// Points of the face by their numbers in the model: the outline, the lips, the lids and the folds above them.
const OVAL=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
const LIPS=[61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185],MOUTH=[78,95,88,178,87,14,317,402,318,324,308,415,310,311,312,13,82,81,80,191];
const EYES=[{lid:[33,246,161,160,159,158,157,173,133],fold:[247,30,29,27,28,56,190],low:[33,7,163,144,145]},{lid:[263,466,388,387,386,385,384,398,362],fold:[467,260,259,257,258,286,414],low:[263,249,390,373,374]}];
const CHEEKS=[{at:[50,205],side:123,front:36},{at:[280,425],side:352,front:266}];
const BROWS=[[70,63,105,66,107,190,56,28,27,29,30,247],[300,293,334,296,336,414,286,258,257,259,260,467]];
// How dark each part is. The teacher wants the cheeks and lips barely tinted, the brows and lashes a little stronger.
const CHEEK=.1,LIP=.12,BROW=.6,LASH=.42;
let unpainted=false,marks=null,hairs=null,spot=null,strength=0;
// The brows get darker by their own hairs: what is darker than the skin around it is laid over the picture once more.
// So nothing is drawn beside a brow, whatever its shape, and the skin keeps its colour.
function brows(x,at,mw,mh){
 hairs||=canvas(mw,mh);spot||=canvas(8,4);
 if(hairs.width!==mw||hairs.height!==mh){hairs.width=mw;hairs.height=mh}
 const m=hairs.getContext('2d'),s=spot.getContext('2d'),k=x.canvas.width/mw;m.globalCompositeOperation='source-over';m.clearRect(0,0,mw,mh);m.imageSmoothingQuality=s.imageSmoothingQuality='high';
 for(const brow of BROWS){
  const list=brow.map(at),xs=list.map(p=>p[0]),ys=list.map(p=>p[1]),left=Math.max(0,Math.floor(Math.min(...xs))),top=Math.max(0,Math.floor(Math.min(...ys))),w=Math.min(mw,Math.ceil(Math.max(...xs)))-left,h=Math.min(mh,Math.ceil(Math.max(...ys)))-top;
  if(w<4||h<3)continue;
  m.globalCompositeOperation='source-over';m.drawImage(x.canvas,left*k,top*k,w*k,h*k,left,top,w,h);
  s.globalCompositeOperation='source-over';s.drawImage(hairs,left,top,w,h,0,0,8,4);
  s.globalCompositeOperation='difference';s.fillStyle='#fff';s.fillRect(0,0,8,4);
  m.globalCompositeOperation='color-dodge';m.drawImage(spot,0,0,8,4,left,top,w,h);
 }
 m.globalCompositeOperation='destination-in';m.beginPath();
 for(const brow of BROWS){brow.forEach((i,n)=>n?m.lineTo(...at(i)):m.moveTo(...at(i)));m.closePath()}
 m.fill();
}
// Colour is laid over the picture by multiplying, so the skin, the light on the lips and the features show through.
// Half of the picture's size makes the edges soft. Without a face there is nothing to paint.
function paint(x,points){
 if(!points){strength=0;return}
 strength=Math.min(1,strength+.25);
 const {width:w,height:h}=x.canvas,mw=Math.round(w/2),mh=Math.round(h/2);marks||=canvas(mw,mh);
 if(marks.width!==mw||marks.height!==mh){marks.width=mw;marks.height=mh}
 const m=marks.getContext('2d'),at=i=>[points[i*2]*mw,points[i*2+1]*mh],away=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 const line=list=>list.forEach((i,n)=>n?m.lineTo(...at(i)):m.moveTo(...at(i)));
 const size=away(at(10),at(152));if(!(size>12))return;
 m.clearRect(0,0,mw,mh);
 // The cheeks: a round glow, narrower where the head is turned away, and never outside the face.
 m.save();m.beginPath();line(OVAL);m.closePath();m.clip();
 const tilt=Math.atan2(at(263)[1]-at(33)[1],at(263)[0]-at(33)[0]);
 CHEEKS.forEach((c,n)=>{
  const [a,b]=c.at.map(at),r=size*.17,wide=Math.min(1,away(at(c.side),at(c.front))/(size*.24));if(wide<.25)return;
  m.save();m.translate((a[0]*2+b[0])/3,(a[1]*2+b[1])/3);m.rotate(tilt+(n?-.35:.35));m.scale(wide,.72);
  const g=m.createRadialGradient(0,0,0,0,0,r);g.addColorStop(0,`rgba(240,120,130,${CHEEK})`);g.addColorStop(.5,`rgba(240,120,130,${CHEEK*.6})`);g.addColorStop(1,'rgba(240,120,130,0)');
  m.fillStyle=g;m.fillRect(-r,-r,r*2,r*2);m.restore();
 });
 m.restore();
 m.lineCap=m.lineJoin='round';
 for(const eye of EYES){
  m.fillStyle='rgba(140,95,100,.1)';m.beginPath();line([...eye.lid,...[...eye.fold].reverse()]);m.closePath();m.fill();
  m.strokeStyle=`rgba(50,32,36,${LASH})`;m.lineWidth=Math.max(.7,size*.011);m.beginPath();line(eye.lid);m.stroke();
  // Lashes: short hairs along the outer part of the lid, longer towards the corner. They go down with a closing eye.
  const outer=at(eye.lid[0]),inner=at(eye.lid.at(-1)),span=away(outer,inner);
  if(span>size*.08){
   const open=Math.min(1,away(at(eye.lid[4]),at(eye.low[3]))/(span*.22)),ox=(outer[0]-inner[0])/span,oy=(outer[1]-inner[1])/span,side=ox<0?-1:1,ux=oy*side,uy=-ox*side,up=open*2-1;
   m.lineWidth=Math.max(.5,size*.0045);m.beginPath();
   for(let n=0;n<5;n+=.5){
    const a=at(eye.lid[Math.floor(n)]),b=at(eye.lid[Math.ceil(n)]),px=(a[0]+b[0])/2,py=(a[1]+b[1])/2,out=.9-n*.16,long=span*(.15-n*.014);
    m.moveTo(px,py);m.lineTo(px+(ox*out+ux*up)*long,py+(oy*out+uy*up)*long);
   }
   m.stroke();
  }
  m.strokeStyle='rgba(70,45,50,.12)';m.lineWidth=Math.max(.5,size*.007);m.beginPath();line(eye.low);m.stroke();
 }
 m.fillStyle=`rgba(205,70,100,${LIP})`;m.beginPath();line(LIPS);m.closePath();line(MOUTH);m.closePath();m.fill('evenodd');
 brows(x,at,mw,mh);
 x.save();x.globalCompositeOperation='multiply';x.imageSmoothingQuality='high';x.globalAlpha=strength*BROW;x.drawImage(hairs,0,0,w,h);x.globalAlpha=strength;x.drawImage(marks,0,0,w,h);x.restore();
}
// Looks for the face beside the rest of the work. Whatever goes wrong here, the picture itself goes on.
function finder(){
 const worker=new Worker(HOME+'camera-worker.js');let ready=false,waiting=null,timer=0;
 const answer=points=>{clearTimeout(timer);const w=waiting;waiting=null;w?.(points)};
 const f={dead:false,
  look(from){
   if(!ready||waiting||f.dead)return Promise.resolve(null);
   return new Promise(done=>{
    waiting=done;timer=setTimeout(answer,1500,null);
    const k=Math.min(1,480/Math.max(from.width,from.height)),c=f.small||=canvas(1,1),w=Math.round(from.width*k),h=Math.round(from.height*k);
    if(c.width!==w||c.height!==h){c.width=w;c.height=h}
    c.getContext('2d').drawImage(from,0,0,w,h);
    createImageBitmap(c).then(picture=>f.dead?picture.close():worker.postMessage({face:true,picture},[picture])).catch(()=>answer(null));
   });
  },
  stop(){f.dead=true;worker.terminate();answer(null)}
 };
 const fail=()=>{if(f.dead)return;f.stop();unpainted=true;trouble('Мейк на цьому пристрої не вмикається. Відео працює без нього.')};
 worker.onerror=fail;
 worker.onmessage=({data})=>{if(data.error)fail();else if(data.ready)ready=true;else answer(data.points)};
 worker.postMessage({face:true});
 return f;
}
const far=()=>choice!=='none'&&choice!=='blur',scale=()=>far()?zoom:Math.max(1,zoom),plain=()=>choice==='none'&&scale()===1&&!look&&!painted();
const live=()=>raw?.readyState==='live';
// Whoever sends the picture may stop it. The camera goes off only when that is still the picture in use.
function guard(track){
 const native=track.stop.bind(track);
 track.stop=()=>{if(track===output)close();else if(track!==raw)native()};
 track.release=native;return track;
}
function own(){
 const data=kept(OWN);if(!data)return Promise.resolve(null);
 if(ownPicture?.data===data)return Promise.resolve(ownPicture.img);
 return new Promise((done,fail)=>{const img=new Image();img.onload=()=>{ownPicture={data,img};done(img)};img.onerror=()=>fail(Error('Картинка не відкрилася.'));img.src=data});
}
async function backdrop(id,w,h){
 if(id==='blur'||id==='none')return null;
 const c=canvas(w,h),x=c.getContext('2d');
 if(id==='own'){const img=await own();if(!img)throw Error('Спершу виберіть картинку.');const k=Math.max(w/img.width,h/img.height);x.drawImage(img,(w-img.width*k)/2,(h-img.height*k)/2,img.width*k,img.height*k)}
 else DRAW[id](x,w,h);
 return c;
}
// A larger picture is worth it only with a real graphics chip. A device that falls behind gets the small one until the page is closed.
let large;
const long=()=>{
 if(large===undefined)try{large=(navigator.hardwareConcurrency||4)>=4&&!!canvas(1,1).getContext('webgl',{failIfMajorPerformanceCaveat:true})}catch{large=false}
 return large?LARGE:SMALL;
};
function until(test,ms){return new Promise((done,fail)=>{const from=Date.now(),t=setInterval(()=>{let ok;try{ok=test()}catch(e){clearInterval(t);return fail(e)}if(ok){clearInterval(t);done()}else if(Date.now()-from>ms){clearInterval(t);fail(Error('timeout'))}},30)})}
async function build(source,id){
 const video=document.createElement('video');video.muted=true;video.playsInline=true;video.srcObject=new MediaStream([source]);
 const e={video,worker:null,busy:true,frames:0,slow:0,said:false,failed:null,track:null,
  plain:id==='none',face:null,finder:null,
  stop(){this.face?.remove();this.finder?.stop();this.finder=null;this.worker?.terminate();this.worker=null;video.srcObject=null;if(this.track&&this.track!==output)this.track.release()}};
 try{
  await video.play();await until(()=>video.videoWidth>0,8000);
  let w,h,shown=id;
  const out=canvas(2,2),frame=canvas(2,2),small=canvas(SIZE,SIZE),mask=canvas(SIZE,SIZE),soft=[canvas(2,2),canvas(2,2)],person=canvas(2,2),face=e.face=canvas(2,2);
  const fit=()=>{
   const k=long()/Math.max(video.videoWidth,video.videoHeight);w=Math.round(video.videoWidth*k/2)*2;h=Math.round(video.videoHeight*k/2)*2;
   for(const [c,by] of [[out,1],[frame,1],[person,1],[face,1],[soft[0],4],[soft[1],16]]){c.width=w/by;c.height=h/by}
  };
  fit();
  // The same track goes on with a smaller picture.
  const shrink=async()=>{large=false;e.slow=0;cost=0;const next=shown;fit();await e.set(next)};
  const draw=out.getContext('2d'),fx=frame.getContext('2d'),sx=small.getContext('2d'),mx=mask.getContext('2d'),px=person.getContext('2d'),self=face.getContext('2d');
  face.dataset.face='';face.setAttribute('aria-hidden','true');
  e.set=async next=>{const picture=await backdrop(next,w,h);shown=next;e.back=picture;face.hidden=!picture};
  e.size=()=>{const s=scale();if(s<1)return {w:w*s,h:h*s,W:w,H:h};const z=Math.max(w/video.videoWidth,h/video.videoHeight)*s;return {w:video.videoWidth*z,h:video.videoHeight*z,W:w,H:h}};
  await e.set(id);
  const compose=()=>{
   const from=performance.now(),cut=cutOut(frame,mask);
   px.globalCompositeOperation='copy';
   if(cut){px.drawImage(cut,0,0);cutCost=cutCost*.9+(performance.now()-from)*.1}
   else{px.drawImage(mask,0,0,w,h);px.globalCompositeOperation='source-in';px.drawImage(frame,0,0)}
   if(e.back){
    // A smaller person stands on the lower edge.
    const s=Math.min(1,scale()),pw=w*s,ph=h*s,left=(w-pw)/2*(1+(s<1?panX:0));
    draw.drawImage(e.back,0,0);draw.drawImage(person,left,h-ph,pw,ph);
    // The own view is a mirror. The background is turned beforehand, so its writing can be read there too.
    self.save();self.translate(w,0);self.scale(-1,1);self.drawImage(e.back,0,0);self.restore();self.drawImage(person,left,h-ph,pw,ph);
   }else{
    // Shrinking and stretching blurs the same way in every browser, unlike canvas filters.
    let from=frame;for(const c of [...soft,soft[0]]){const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(from,0,0,c.width,c.height);from=c}
    draw.drawImage(from,0,0,w,h);draw.drawImage(person,0,0);
   }
  };
  const late=()=>{
   e.slow=e.slow*.9+(performance.now()-sent)*.1;
   if(!large||e.frames<=25||e.slow<=90)return false;
   e.busy=true;shrink().catch(()=>{}).then(()=>{e.busy=false});return true;
  };
  const worker=e.worker=new Worker(HOME+'camera-worker.js');let sent=0,points=null;
  worker.onerror=()=>{e.failed=Error('worker');if(e.track)trouble(e.plain?'Обробка відео перестала працювати. Увімкніть камеру ще раз.':'Фон перестав працювати. Увімкніть камеру ще раз або виберіть «Без фону».')};
  worker.onmessage=async({data})=>{
   if(!e.worker)return;
   if(data.error){worker.onerror();e.busy=true;return}
   if(data.ready){e.busy=false;return}
   if(data.mask){
    const found=await points;if(!e.worker)return;if(painted())paint(fx,found);
    mx.putImageData(new ImageData(new Uint8ClampedArray(data.mask),SIZE,SIZE),0,0);compose();e.busy=false;e.frames++;
    if(late())return;
    if(e.frames>40&&e.slow>220&&!e.said){e.said=true;trouble(painted()?'Пристрій не встигає, тож відео може смикатися. Плавніше буде без мейку або без фону.':'Пристрій не встигає за фоном, тож відео може смикатися. Плавніше буде «Без фону».')}
    return;
   }
   if(e.busy||video.readyState<2||look&&performance.now()<rest)return;
   e.busy=true;sent=performance.now();
   try{
    // A turned phone changes the shape of the picture in the middle of a lesson: it is cropped, never stretched.
    if(!painted()){e.finder?.stop();e.finder=null}else e.finder||=finder();
    // While the face is being looked for, the picture waits aside, so the colours sit exactly on it.
    const aside=!e.plain||!!e.finder,to=aside?fx:draw;
    const z=Math.max(w/video.videoWidth,h/video.videoHeight)*Math.max(1,scale()),vw=video.videoWidth*z,vh=video.videoHeight*z,closer=scale()>1;
    to.drawImage(video,(w-vw)/2*(1+(closer?panX:0)),(h-vh)/2*(1+(closer?panY:0)),vw,vh);
    beautify(to);
    if(large&&look&&cost>30&&e.frames>25){await shrink();e.busy=false;return}
    if(look&&cost>70&&e.frames>20&&!e.said){e.said=true;trouble('Пристрій не встигає покращувати відео, тож воно може смикатися. Плавніше буде «Звичайний».')}
    points=e.finder?e.finder.look(frame):null;
    if(e.plain){
     if(aside){
      const found=await points;if(!e.worker)return;
      if(painted())paint(fx,found);draw.drawImage(frame,0,0);
     }
     e.busy=false;e.frames++;
     if(aside&&!late()&&e.frames>40&&e.slow>220&&!e.said){e.said=true;trouble('Пристрій не встигає за мейком, тож відео може смикатися. Плавніше буде без нього.')}
     return;
    }
    sx.drawImage(frame,0,0,SIZE,SIZE);
    const picture=await createImageBitmap(small);if(e.worker)worker.postMessage({picture},[picture]);else picture.close();
   }catch{e.busy=false}
  };
  worker.postMessage(e.plain?{clock:true}:{});
  // Nothing leaves before the first finished picture: the room must not flash by.
  await until(()=>{if(e.failed)throw e.failed;return e.frames>0},30000);
  e.track=guard(out.captureStream(25).getVideoTracks()[0]);
  try{e.track.contentHint='motion'}catch{}
  return e;
 }catch(error){e.stop();throw error}
}
const REFUSED='Фон не вмикається на цьому пристрої. Виберіть «Без фону» і ввімкніть камеру.';
function close(){
 closing++;const old=[raw,effect?.track];raw?.removeEventListener('ended',lost);raw=output=null;
 for(const t of old)t?.release?.();effect?.stop();effect=null;
}
function lost(){const t=output;if(t&&t!==raw){close();t.dispatchEvent(new Event('ended'))}else{raw=output=null}}
function adopt(track){close();raw=output=guard(track);raw.addEventListener('ended',lost);return track}
const WIDE={video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}}};
// The picture to send. An open camera is used again, so that checking it before the lesson does not blink.
async function open(constraints){
 const turn=closing;if(!plain())constraints=WIDE;
 if(!live()){
  const stream=await navigator.mediaDevices.getUserMedia(constraints),track=stream.getVideoTracks()[0];
  if(turn!==closing){track.stop();throw new DOMException('closed','AbortError')}
  adopt(track);
 }else if(plain()&&constraints?.video&&typeof constraints.video==='object')raw.applyConstraints?.(constraints.video).catch(()=>{});
 try{await apply()}catch(e){if(turn===closing)close();throw e}
 return new MediaStream([output]);
}
let line=Promise.resolve();
function apply(){const p=line.then(run);line=p.catch(()=>{});return p}
async function run(){
 if(!live())throw new DOMException('closed','AbortError');
 const source=raw,want=choice;
 const old=effect;
 if(plain()){effect=null;output=raw;old?.stop();return output}
 if(old&&old.plain===(want==='none')){await old.set(want);return output}
 // More detail to cut from.
 if(want==='none')source.applyConstraints?.(WIDE.video).catch(()=>{});
 let next;
 try{next=await build(source,want)}catch{if(raw!==source)throw new DOMException('closed','AbortError');
  if(want==='none'){zoom=1;look=0;makeup=false;old?.stop();effect=null;return output=raw}
  throw Object.assign(Error(REFUSED),{background:true})}
 if(raw!==source||!live()){next.stop();throw new DOMException('closed','AbortError')}
 effect=next;output=next.track;old?.stop();return output;
}
// Answers with the picture to send from now on, or nothing when the camera is off.
async function choose(id){
 const before=choice;if(!CHOICES.some(c=>c[0]===id))return null;
 if(id==='own'&&!kept(OWN))return null;
 choice=id;
 if(live())try{const track=await apply();keep(KEY,id);return track}
 catch(e){if(choice===id)choice=before;throw e}
 keep(KEY,id);return null;
}
// How the person looks: 0 as the camera sees, 1 or 2 for more. Answers like choose, and with false when it cannot be done.
async function improve(level){
 if(!LOOKS[level])return null;
 if(level&&(lens===undefined||lens?.lost()))lens=makeLens();
 if(level&&!lens)return false;
 look=level;keep(LOOK,String(level));
 return live()?apply():null;
}
// Light make-up, on or off. Answers like choose.
async function dress(on){makeup=!!on;unpainted=false;keep(MAKEUP,on?'1':'0');return live()?apply():null}
// The page says whether this person may use make-up here.
function offer(on){offered=!!on}
// One step closer (1) or farther (-1). Answers like choose, and with false at the end of the way.
async function step(by){
 const now=scale(),next=STEPS[STEPS.indexOf(now)+by];
 if(!next||next<1&&!far())return false;
 zoom=next;if(next===1){panX=0;panY=-.3}
 keep(ZOOM,String(next));
 return live()?apply():null;
}
// Moves the cut, or the smaller person, along with a finger. Distances are shares of the picture's width and height.
function move(dx,dy){
 if(!effect||scale()===1)return;
 const {w,h,W,H}=effect.size(),to=(v,d,size,full)=>Math.abs(full-size)<1?v:Math.max(-1,Math.min(1,v+2*d*full/(full-size)));
 panX=to(panX,dx,w,W);if(scale()>1)panY=to(panY,dy,h,H);
}
// The own picture stays in this browser. A smaller copy is enough behind a person.
async function setOwn(file){
 const address=URL.createObjectURL(file);
 try{
  const img=new Image();await new Promise((done,fail)=>{img.onload=done;img.onerror=()=>fail(Error('Не вдалося відкрити цю картинку. Виберіть JPG або PNG.'));img.src=address});
  const k=Math.min(1,1280/Math.max(img.naturalWidth,img.naturalHeight)),c=canvas(Math.max(1,Math.round(img.naturalWidth*k)),Math.max(1,Math.round(img.naturalHeight*k)));
  const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);
  if(!keep(OWN,c.toDataURL('image/jpeg',.82)))throw Error('У браузері забракло місця для картинки. Виберіть меншу.');
 }finally{URL.revokeObjectURL(address)}
}
async function sample(id){
 if(id==='own')return kept(OWN);
 if(!DRAW[id])return null;
 const c=canvas(160,90);DRAW[id](c.getContext('2d'),160,90);return c.toDataURL();
}
window.mbCamera=Object.freeze({dress,offer,get makeup(){return painted()},get unpainted(){return unpainted},improve,LOOKS,get look(){return look},step,move,get zoom(){return scale()},get far(){return far()},get plain(){return plain()},get face(){return effect?.face||null},open,adopt,close,choose,setOwn,sample,CHOICES,get choice(){return choice},get live(){return live()},get track(){return output},onTrouble(fn){trouble=fn}});
})();
