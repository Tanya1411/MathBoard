// The camera of a video lesson with a chosen background. The picture is changed on this device before it is sent,
// so others never receive the room behind the person.
(()=>{'use strict';
const HOME=document.currentScript.src.replace(/[^/]*$/,''),KEY='mb-camera-background',OWN='mb-camera-own-background',SIZE=256,LONG=640;
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
const keep=(key,value)=>{try{localStorage.setItem(key,value);return true}catch{return false}};
const kept=key=>{try{return localStorage.getItem(key)}catch{return null}};
// Drawn here, so there are no pictures to download and no one else's rights in them.
const DRAW={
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
const CHOICES=[['none','Без фону'],['blur','Розмити'],['violet','Фіолетовий'],['paper','Клітинка'],['chalk','Шкільна дошка'],['shelf','Книжки'],['own','Своя картинка']];
let choice=kept(KEY)||'none',raw=null,output=null,effect=null,closing=0,trouble=()=>{},ownPicture=null;
if(!CHOICES.some(c=>c[0]===choice)||choice==='own'&&!kept(OWN))choice='none';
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
 if(id==='blur')return null;
 const c=canvas(w,h),x=c.getContext('2d');
 if(id==='own'){const img=await own();if(!img)throw Error('Спершу виберіть картинку.');const k=Math.max(w/img.width,h/img.height);x.drawImage(img,(w-img.width*k)/2,(h-img.height*k)/2,img.width*k,img.height*k)}
 else DRAW[id](x,w,h);
 return c;
}
function until(test,ms){return new Promise((done,fail)=>{const from=Date.now(),t=setInterval(()=>{let ok;try{ok=test()}catch(e){clearInterval(t);return fail(e)}if(ok){clearInterval(t);done()}else if(Date.now()-from>ms){clearInterval(t);fail(Error('timeout'))}},30)})}
async function build(source,id){
 const video=document.createElement('video');video.muted=true;video.playsInline=true;video.srcObject=new MediaStream([source]);
 const e={video,worker:null,busy:true,frames:0,slow:0,said:false,failed:null,track:null,
  stop(){this.worker?.terminate();this.worker=null;video.srcObject=null;if(this.track&&this.track!==output)this.track.release()}};
 try{
  await video.play();await until(()=>video.videoWidth>0,8000);
  const k=LONG/Math.max(video.videoWidth,video.videoHeight),w=Math.round(video.videoWidth*k/2)*2,h=Math.round(video.videoHeight*k/2)*2;
  const out=canvas(w,h),frame=canvas(w,h),small=canvas(SIZE,SIZE),mask=canvas(SIZE,SIZE),soft=[canvas(w/4,h/4),canvas(w/16,h/16)];
  const draw=out.getContext('2d'),fx=frame.getContext('2d'),sx=small.getContext('2d'),mx=mask.getContext('2d');
  e.set=async next=>{const picture=await backdrop(next,w,h);e.back=picture};
  await e.set(id);
  const compose=()=>{
   draw.globalCompositeOperation='copy';draw.drawImage(mask,0,0,w,h);
   draw.globalCompositeOperation='source-in';draw.drawImage(frame,0,0);
   draw.globalCompositeOperation='destination-over';
   if(e.back)draw.drawImage(e.back,0,0);
   else{
    // Shrinking and stretching blurs the same way in every browser, unlike canvas filters.
    let from=frame;for(const c of [...soft,soft[0]]){const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(from,0,0,c.width,c.height);from=c}
    draw.drawImage(from,0,0,w,h);
   }
  };
  const worker=e.worker=new Worker(HOME+'camera-worker.js');let sent=0;
  worker.onerror=()=>{e.failed=Error('worker');if(e.track)trouble('Фон перестав працювати. Увімкніть камеру ще раз або виберіть «Без фону».')};
  worker.onmessage=async({data})=>{
   if(!e.worker)return;
   if(data.error){worker.onerror();e.busy=true;return}
   if(data.ready){e.busy=false;return}
   if(data.mask){
    mx.putImageData(new ImageData(new Uint8ClampedArray(data.mask),SIZE,SIZE),0,0);compose();e.busy=false;e.frames++;
    e.slow=e.slow*.9+(performance.now()-sent)*.1;
    if(e.frames>40&&e.slow>220&&!e.said){e.said=true;trouble('Пристрій не встигає за фоном, тож відео може смикатися. Плавніше буде «Без фону».')}
    return;
   }
   if(e.busy||video.readyState<2)return;
   e.busy=true;sent=performance.now();
   try{
    // A turned phone changes the shape of the picture in the middle of a lesson: it is cropped, never stretched.
    const z=Math.max(w/video.videoWidth,h/video.videoHeight),vw=video.videoWidth*z,vh=video.videoHeight*z;
    fx.drawImage(video,(w-vw)/2,(h-vh)/2,vw,vh);sx.drawImage(frame,0,0,SIZE,SIZE);
    const picture=await createImageBitmap(small);if(e.worker)worker.postMessage({picture},[picture]);else picture.close();
   }catch{e.busy=false}
  };
  worker.postMessage({});
  // Nothing leaves before the first finished picture: the room must not flash by.
  await until(()=>{if(e.failed)throw e.failed;return e.frames>0},30000);
  e.track=guard(out.captureStream(20).getVideoTracks()[0]);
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
// The picture to send. An open camera is used again, so that checking it before the lesson does not blink.
async function open(constraints){
 const turn=closing;
 if(!live()){
  const stream=await navigator.mediaDevices.getUserMedia(constraints),track=stream.getVideoTracks()[0];
  if(turn!==closing){track.stop();throw new DOMException('closed','AbortError')}
  adopt(track);
 }else if(choice==='none'&&constraints?.video&&typeof constraints.video==='object')raw.applyConstraints?.(constraints.video).catch(()=>{});
 try{await apply()}catch(e){if(turn===closing)close();throw e}
 return new MediaStream([output]);
}
let line=Promise.resolve();
function apply(){const p=line.then(run);line=p.catch(()=>{});return p}
async function run(){
 if(!live())throw new DOMException('closed','AbortError');
 const source=raw,want=choice;
 if(want==='none'){const old=effect;effect=null;output=raw;old?.stop();return output}
 if(effect){await effect.set(want);return output}
 let next;
 try{next=await build(source,want)}catch{if(raw!==source)throw new DOMException('closed','AbortError');throw Object.assign(Error(REFUSED),{background:true})}
 if(raw!==source||!live()){next.stop();throw new DOMException('closed','AbortError')}
 effect=next;output=next.track;return output;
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
window.mbCamera=Object.freeze({open,adopt,close,choose,setOwn,sample,CHOICES,get choice(){return choice},get live(){return live()},get track(){return output},onTrouble(fn){trouble=fn}});
})();
