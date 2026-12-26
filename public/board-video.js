/* YouTube videos on the board. A video is an ordinary picture object with its cover, so moving, saving,
   exporting and sharing work as for any picture. The player opens above it only after a press of ▶.
   Nothing is loaded from YouTube into this page itself: the player lives in its own frame and is
   spoken to by messages, so that no outside script can reach the board or the teacher's sign-in. */
(function(root){
'use strict';
const HOST='https://www.youtube-nocookie.com',ID=/^[\w-]{11}$/;
const BEAT=5000,DRIFT=2,WAIT=4000;

function seconds(v){
 if(!v)return 0;
 const m=/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(v);
 return m?Math.min(86400,(+m[1]||0)*3600+(+m[2]||0)*60+(+m[3]||0)):0;
}
// The whole text must be one link: a link inside a sentence stays text.
function parse(text){
 let u=String(text||'').trim();
 if(!u||/\s/.test(u)||u.length>2000)return null;
 if(!/^https?:\/\//i.test(u))u='https://'+u;
 try{u=new URL(u)}catch{return null}
 const host=u.hostname.replace(/^(www|m|music)\./,''),path=u.pathname.split('/').filter(Boolean);
 let id='',tall=false;
 if(host==='youtu.be')id=path[0];
 else if(host==='youtube.com'||host==='youtube-nocookie.com'){
  if(path[0]==='watch')id=u.searchParams.get('v');
  else if(['shorts','embed','live','v'].includes(path[0])){id=path[1];tall=path[0]==='shorts'}
 }
 if(!ID.test(id||''))return null;
 return {id,start:seconds(u.searchParams.get('t')||u.searchParams.get('start')),...(tall?{tall:true}:{})};
}
const known=v=>!!v&&ID.test(v.id);

/* Cover */
function picture(id){
 return new Promise(resolve=>{
  const im=new Image(),done=v=>{clearTimeout(timer);resolve(v)},timer=setTimeout(()=>done(null),WAIT);
  im.crossOrigin='anonymous';im.referrerPolicy='no-referrer';im.onload=()=>done(im);im.onerror=()=>done(null);
  im.src='https://i.ytimg.com/vi/'+id+'/hqdefault.jpg';
 });
}
async function cover(video){
 const c=document.createElement('canvas'),w=c.width=video.tall?360:640,h=c.height=video.tall?640:360,x=c.getContext('2d');
 function base(im){
  x.fillStyle='#1b2333';x.fillRect(0,0,w,h);
  if(im){
   // The picture is 4:3 with black bars; keep the part that has the shape of the video.
   const W=im.naturalWidth,H=im.naturalHeight,k=Math.min(W/w,H/h),sw=w*k,sh=h*k;
   x.drawImage(im,(W-sw)/2,(H-sh)/2,sw,sh,0,0,w,h);
  }else{x.fillStyle='#e8eff8';x.font='600 26px system-ui,sans-serif';x.textAlign='center';x.fillText('Відео YouTube',w/2,h/2+92)}
  x.fillStyle='rgba(0,0,0,.72)';x.beginPath();x.roundRect(w/2-54,h/2-38,108,76,20);x.fill();
  x.fillStyle='#fff';x.beginPath();x.moveTo(w/2-15,h/2-21);x.lineTo(w/2-15,h/2+21);x.lineTo(w/2+23,h/2);x.closePath();x.fill();
  return c.toDataURL('image/jpeg',.85);
 }
 return {url:base(await picture(video.id)),w,h};
}

/* Player */
let board=null,layer=null;
const spots=new Map(); // one entry for each video on the open page
const refused=new Map(); // shows the pupil has closed
function send(p,func,...args){p.frame.contentWindow?.postMessage(JSON.stringify({event:'command',func,args,id:p.key,channel:'widget'}),HOST)}
const stateOf=p=>({item:p.item,page:p.page,v:p.video.id,n:p.n});
function share(p,extra){root.mbRoomPlayback?.send({...stateOf(p),...extra})}
function tell(p){
 if(p.led||!root.mbRoomPlayback?.leads())return;
 if(p.state!==1&&p.state!==2&&p.state!==0)return;
 p.told=performance.now();p.toldAt=p.at;p.toldPlay=p.state===1;share(p,{at:Math.round(now(p)*10)/10,play:p.toldPlay});
}
// The player reports its time a few times a second; between reports it goes on.
const now=p=>p.at+(p.state===1?(performance.now()-p.seen)/1000:0);

function close(spot,own=true){
 const p=spot.player;if(!p)return;spot.player=null;clearInterval(p.timer);p.el.remove();spot.button.hidden=false;
 if(p.led){if(own)refused.set(p.item,p.n)}else if(root.mbRoomPlayback?.leads())share(p,{close:true});
}
function open(spot,led=null){
 close(spot,false);
 const v=spot.video,el=document.createElement('div'),bar=document.createElement('div'),hint=document.createElement('span'),x=document.createElement('button'),frame=document.createElement('iframe');
 const p=spot.player={el,frame,hint,key:'mb-video-'+spot.item,item:spot.item,page:spot.page,video:v,n:led?led.n:Date.now(),led,state:-1,at:led?led.at:v.start||0,seen:performance.now(),told:0,ready:false};
 el.className='mb-video-player';bar.className='mb-video-bar';
 hint.setAttribute('role','status');
 x.type='button';x.textContent='✕';x.title='Закрити відео';x.setAttribute('aria-label','Закрити відео');x.onclick=()=>close(spot);
 bar.append(hint,x);
 const q=new URLSearchParams({enablejsapi:1,autoplay:1,playsinline:1,rel:0,hl:'uk',origin:location.origin,start:Math.floor(led?place(led):v.start||0)});
 frame.title='Відео YouTube';frame.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';frame.allowFullscreen=true;
 frame.referrerPolicy='strict-origin-when-cross-origin'; // without it YouTube refuses to play (error 153)
 frame.src=HOST+'/embed/'+v.id+'?'+q;
 el.append(frame,bar);layer.append(el);spot.button.hidden=true;
 const opened=performance.now();
 p.timer=setInterval(()=>{
  if(!p.ready){frame.contentWindow?.postMessage(JSON.stringify({event:'listening',id:p.key,channel:'widget'}),HOST);if(performance.now()-opened<20000)return}
  if(p.led)hint.textContent=p.led.play&&p.ready&&p.state!==1&&p.state!==3&&performance.now()-p.asked>1500?'Натисніть ▶ у відео':'';
  else if(performance.now()-p.told>BEAT)tell(p);
 },500);
 position(spot);
}
// Where the teacher's video is by now.
const place=d=>d.at+(d.play?(performance.now()-d.got)/1000:0);
function obey(p){
 if(!p.ready)return;const d=p.led,to=place(d);
 // Before the first start only play: a jump would leave a blocked player without its picture.
 if(p.state!==-1&&p.state!==5&&Math.abs(now(p)-to)>(d.play?DRIFT:.5))send(p,'seekTo',to,true);
 if(d.play&&p.state!==1&&p.state!==3){send(p,'playVideo');p.asked||=performance.now()}
 if(d.play&&p.state===1)p.asked=0;
 if(!d.play&&(p.state===1||p.state===3))send(p,'pauseVideo');
}
root.addEventListener?.('message',e=>{
 if(e.origin!==HOST)return;
 let spot=null;for(const s of spots.values())if(s.player?.frame.contentWindow===e.source)spot=s;
 if(!spot)return;const p=spot.player;
 let d;try{d=typeof e.data==='string'?JSON.parse(e.data):e.data}catch{return}
 if(!d||typeof d!=='object')return;
 const first=!p.ready;p.ready=true;
 const was=p.state,before=now(p),info=d.info&&typeof d.info==='object'?d.info:null;
 const time=info?.currentTime??info?.progressState?.current;
 if(Number.isFinite(time)){p.at=time;p.seen=performance.now()}
 if(Number.isInteger(info?.playerState)){if(info.playerState!==p.state&&!Number.isFinite(time)){p.at=before;p.seen=performance.now()}p.state=info.playerState}
 if(p.led){if(first||p.state!==was)obey(p);return}
 // The others follow a start, a pause and a jump at once; the rest is kept together by the beat.
 if(p.state!==was||p.told&&Math.abs(now(p)-before)>1.5)tell(p);
});

/* What the teacher shows in a shared room. The server lets only the owner send it. */
function receive(d){
 if(!Number.isSafeInteger(d.item)||!Number.isSafeInteger(d.n)||!ID.test(d.v||''))return;
 const spot=spots.get(d.item);if(!spot||spot.video.id!==d.v||spot.page!==d.page)return;
 const p=spot.player;
 if(d.close===true){if(p?.led&&p.led.n===d.n)close(spot,false);return}
 if(!Number.isFinite(d.at)||d.at<0||d.at>1e6||refused.get(d.item)===d.n)return;
 const led={n:d.n,at:d.at,play:d.play===true,got:performance.now()};
 if(!p){if(led.play)open(spot,led);return}
 p.led=led;p.n=led.n;obey(p);
}

/* Places on the board */
function position(s){
 const b=s.box,P=s.player;
 // The button lies on the ▶ of the cover.
 const w=Math.max(44,b.w*(s.video.tall?.3:108/640)),h=Math.max(44,b.h*(s.video.tall?76/640:76/360));
 Object.assign(s.button.style,{left:b.x+b.w/2-w/2+'px',top:b.y+b.h/2-h/2+'px',width:w+'px',height:h+'px'});
 if(P){Object.assign(P.el.style,{left:b.x+'px',top:b.y+'px',width:b.w+'px',height:b.h+'px'});P.el.classList.toggle('low',b.y<40)}
}
// A tap plays. A drag or a pen line that begins on ▶ goes on to the board as if the button were not there.
function plays(spot){
 const b=spot.button;let from=null;
 b.addEventListener('pointerdown',e=>{spot.dragged=false;from=e.button===0?e:null;e.stopPropagation()});
 b.addEventListener('pointermove',e=>{
  if(!from||e.pointerId!==from.pointerId||Math.hypot(e.clientX-from.clientX,e.clientY-from.clientY)<6)return;
  const start=from;from=null;if(!board.canEdit())return;
  spot.dragged=true;board.canvas.dispatchEvent(new PointerEvent('pointerdown',start));
  try{board.canvas.setPointerCapture(start.pointerId)}catch{}
 });
 b.addEventListener('pointerup',()=>{from=null});b.addEventListener('pointercancel',()=>{from=null});
 b.addEventListener('dblclick',e=>e.stopPropagation());
 b.onclick=e=>{e.stopPropagation();if(spot.dragged){spot.dragged=false;return}refused.delete(spot.item);open(spot)};
}
// Called after every repaint of the board.
function sync(){
 if(!board)return;
 const list=board.list();if(!list.length&&!spots.size)return;
 const here=new Set();
 for(const o of list){
  if(!known(o.video)||!Number.isSafeInteger(o.item)||here.has(o.item))continue;here.add(o.item);
  let s=spots.get(o.item);
  if(s&&(s.video.id!==o.video.id||s.page!==o.page)){drop(s);s=null}
  if(!s){
   s={item:o.item,page:o.page,video:o.video,button:document.createElement('button'),player:null,box:null};
   s.button.type='button';s.button.className='mb-video-play';s.button.title='Дивитися відео';s.button.setAttribute('aria-label','Дивитися відео');
   plays(s);layer.append(s.button);spots.set(o.item,s);
  }
  const b=o.box,a=s.box;s.video=o.video;
  if(!a||a.x!==b.x||a.y!==b.y||a.w!==b.w||a.h!==b.h){s.box=b;position(s)}
 }
 for(const s of [...spots.values()])if(!here.has(s.item))drop(s);
}
function drop(s){close(s,false);s.button.remove();spots.delete(s.item)}

/* Adding a video */
let adding=false;
async function add(video){
 if(adding)return;adding=true;
 try{const target=board.target();if(!target)return;const c=await cover(video);board.insert(c.url,target,{video:{id:video.id,...(video.start?{start:video.start}:{}),...(video.tall?{tall:true}:{})}})}
 finally{adding=false}
}
async function ask(){
 if(!board?.canEdit())return;
 const text=await root.mbDialogs.prompt('Вставте посилання на відео YouTube');if(text===null)return;
 const video=parse(text);
 if(!video){root.mbDialogs.alert('Це не схоже на посилання YouTube. Скопіюйте його кнопкою «Поділитися» під відео.');return}
 return add(video);
}
// A link that was pasted or dropped on the board.
function take(text){const video=parse(text);if(!video)return false;add(video);return true}

function mount(api){
 board=api;layer=document.createElement('div');layer.id='mb-video-layer';api.wrap.append(layer);
 const css=document.createElement('style');css.textContent=
 '#mb-video-layer{position:absolute;inset:0;z-index:4;overflow:hidden;pointer-events:none}'+
 'html body #mb-video-layer .mb-video-play{position:absolute;margin:0;padding:0;min-width:0;min-height:0;border:0;border-radius:18%/26%;background:transparent;box-shadow:none;cursor:pointer;pointer-events:auto;touch-action:none}'+
 'html body #mb-video-layer .mb-video-play:hover{background:#ffffff2e}html body #mb-video-layer .mb-video-play:focus-visible{outline:3px solid var(--accent,#a5b4fc)}'+
 '#mb-video-layer .mb-video-play[hidden]{display:none!important}'+
 '#mb-video-layer .mb-video-player{position:absolute;pointer-events:auto;background:#000}#mb-video-layer iframe{display:block;width:100%;height:100%;border:0}'+
 '#mb-video-layer .mb-video-bar{position:absolute;right:0;bottom:100%;display:flex;align-items:center;gap:8px}'+
 '#mb-video-layer .low .mb-video-bar{bottom:auto;top:100%}'+
 '#mb-video-layer .mb-video-bar span:not(:empty){padding:7px 12px;border-radius:9px;background:#111827;color:#fff;font:600 14px/1.3 system-ui,sans-serif;white-space:nowrap}'+
 'html body #mb-video-layer .mb-video-bar button{width:40px;height:36px;min-height:0;margin:0 0 3px;padding:0;border:1px solid #475569;border-radius:9px;background:#111827;color:#fff;font:600 16px/1 system-ui,sans-serif;cursor:pointer}'+
 '#mb-video-layer .low .mb-video-bar button{margin:3px 0 0}';
 document.head.append(css);sync();
}
root.mbBoardVideo=Object.freeze({parse,mount,sync,ask,take,receive});
})(globalThis);
