/* MathBoard: records the lesson (this tab, the call and the teacher's microphone) into a video file on the teacher's computer.
   The recording never leaves the browser. Parts are kept in IndexedDB while recording, so a crash does not lose the lesson. */
(()=>{'use strict';
const media=navigator.mediaDevices;
// Phones have no screen capture, so the button appears only on a computer.
if(!window.isSecureContext||!media?.getDisplayMedia||typeof MediaRecorder!=='function'||!window.indexedDB)return;
const MAX_W=1920,MAX_H=1080,FPS=30,PART_MS=4000;
const NOISE='./vendor/noise-0.4.2/',FILTERS=['gtcrn','rnnoise'];
// H.264 in MP4 opens everywhere; WebM is for browsers that cannot write MP4.
const TYPES=['video/mp4;codecs=avc1.640028,mp4a.40.2','video/mp4;codecs=avc1.640028,opus','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'];
const pad=n=>String(n).padStart(2,'0');
const lockName=id=>'mathboard-recording-'+id;
let active=null,starting=false,leaving=null,button=null,note=null,noteTimer=0;

// ---- Storage of parts: meta {id,started,type,saved}, parts [id,n] -> Blob
let dbPromise=null;
function db(){
 return dbPromise||=new Promise((resolve,reject)=>{
  const r=indexedDB.open('mathboard-recordings',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('meta',{keyPath:'id'});r.result.createObjectStore('parts');};
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 }).catch(e=>{dbPromise=null;throw e;});
}
async function store(names,mode,work){
 const d=await db();
 return new Promise((resolve,reject)=>{
  const t=d.transaction(names,mode),r=work(t);
  t.oncomplete=()=>resolve(r?.result);t.onerror=t.onabort=()=>reject(t.error||Error('IndexedDB'));
 });
}
const range=id=>IDBKeyRange.bound([id,0],[id,Infinity]);
const putMeta=meta=>store(['meta'],'readwrite',t=>{t.objectStore('meta').put(meta);});
const putPart=(id,n,blob)=>store(['parts'],'readwrite',t=>{t.objectStore('parts').put(blob,[id,n]);});
const listMeta=()=>store(['meta'],'readonly',t=>t.objectStore('meta').getAll());
const readParts=async id=>{
 const [keys,blobs]=await Promise.all([store(['parts'],'readonly',t=>t.objectStore('parts').getAllKeys(range(id))),store(['parts'],'readonly',t=>t.objectStore('parts').getAll(range(id)))]);
 return keys.map((k,i)=>[k[1],blobs[i]]);
};
const remove=id=>store(['meta','parts'],'readwrite',t=>{t.objectStore('meta').delete(id);t.objectStore('parts').delete(range(id));});

// ---- Messages
function say(text,actions=[],keep=false){
 clearTimeout(noteTimer);note?.remove();
 note=document.createElement('div');note.id='mb-recorder-note';note.setAttribute('role','status');
 const p=document.createElement('span');p.textContent=text;note.append(p);
 for(const [label,run] of [...actions,['Закрити',()=>{}]]){
  const b=document.createElement('button');b.type='button';b.textContent=label;
  b.onclick=()=>{hush();run();};note.append(b);
 }
 document.body.append(note);
 if(!keep)noteTimer=setTimeout(hush,9000);
}
function hush(){clearTimeout(noteTimer);note?.remove();note=null;}

// ---- Saving
function fileName(meta){
 const d=new Date(meta.started);
 return `Урок ${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}.${meta.type.includes('mp4')?'mp4':'webm'}`;
}
async function save(meta,extra=new Map()){
 const parts=new Map(extra);
 try{for(const [n,blob] of await readParts(meta.id))parts.set(n,blob);}catch(e){if(!parts.size)throw e;}
 const blobs=[...parts].sort((a,b)=>a[0]-b[0]).map(x=>x[1]);
 if(!blobs.length)return false;
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob(blobs,{type:meta.type.split(';')[0]}));a.download=fileName(meta);
 a.style.display='none';document.body.append(a);a.click();a.remove();
 // Copying a long lesson to disk takes a while, so the link stays valid for an hour.
 setTimeout(()=>URL.revokeObjectURL(a.href),3600000);
 // The parts remain until the next recording, in case the download was cancelled.
 await putMeta({...meta,saved:true}).catch(()=>{});
 return true;
}
async function recover(){
 let pending=[];
 try{pending=await listMeta();}catch{return;}
 for(const meta of pending){
  if(meta.saved||active?.meta.id===meta.id)continue;
  // Another tab may still be recording this lesson; it holds the lock.
  const free=!navigator.locks||await navigator.locks.request(lockName(meta.id),{ifAvailable:true},lock=>!!lock);
  if(!free)continue;
  if(!(await readParts(meta.id).catch(()=>[])).length){await remove(meta.id).catch(()=>{});continue;}
  if(active||starting)return;
  say('Є незбережений запис уроку: '+new Date(meta.started).toLocaleString('uk-UA',{dateStyle:'short',timeStyle:'short'})+'.',[
   ['Зберегти на ПК',()=>save(meta).catch(()=>say('Не вдалося зберегти запис.'))],
   ['Видалити',async()=>{
    if(await window.mbDialogs?.confirm?.('Видалити незбережений запис уроку? Відновити його не можна.'))await remove(meta.id).catch(()=>{});
   }]
  ],true);
  return;
 }
}

// ---- Picture: the encoder corrupts the file when the window is resized, so every frame is fitted into one fixed size.
// That size is 16:9 like the screen, so a player opened on the full screen adds no black bands of its own.
function fixedPicture(track){
 const video=document.createElement('video');video.muted=true;video.playsInline=true;video.srcObject=new MediaStream([track]);
 const canvas=document.createElement('canvas'),c=canvas.getContext('2d',{alpha:false});
 let stopped=false,worker=null,url='';
 function draw(){
  const w=video.videoWidth,h=video.videoHeight;if(stopped||!w||!h)return;
  const W=canvas.width,H=canvas.height,k=Math.min(W/w,H/h),dw=Math.round(w*k),dh=Math.round(h*k);
  const x=Math.floor((W-dw)/2);
  // Out of the full screen the page is wider than 16:9. It stays at the top, and the rest takes the colour of its corner.
  if(H>dh)c.drawImage(video,0,h-1,1,1,0,dh-1,W,H-dh+1);
  if(x>0){c.drawImage(video,0,0,1,h,0,0,x+1,H);c.drawImage(video,w-1,0,1,h,x+dw-1,0,W-x-dw+1,H);}
  c.drawImage(video,x,0,dw,dh);
 }
 return {
  async start(atLeast){
   await video.play();
   if(!video.videoWidth)await new Promise(resolve=>{video.addEventListener('resize',resolve,{once:true});setTimeout(resolve,3000);});
   const width=Math.min(MAX_W,Math.max(atLeast,video.videoWidth||1280,(video.videoHeight||720)*16/9));
   canvas.width=Math.round(width/2)*2;canvas.height=Math.round(width*9/32)*2;draw();
   if(video.requestVideoFrameCallback){
    const next=()=>{if(stopped)return;draw();video.requestVideoFrameCallback(next);};
    video.requestVideoFrameCallback(next);
   }
   // Page timers are throttled in a hidden tab, worker timers are not. A still board also needs a frame now and then.
   url=URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),66)'],{type:'text/javascript'}));
   worker=new Worker(url);let ticks=0;
   worker.onmessage=()=>{if(document.hidden||!video.requestVideoFrameCallback||++ticks%15===0)draw();};
   return canvas.captureStream(FPS).getVideoTracks()[0];
  },
  stop(){stopped=true;worker?.terminate();if(url)URL.revokeObjectURL(url);video.srcObject=null;}
 };
}

// ---- Sound: the tab (or the call itself when the browser gives no tab sound) and the microphone.
// Browsers leave hiss, hum and clicks in the microphone. Two filters trained on speech keep the voice (GTCRN, then RNNoise,
// both need 48 kHz), and the gate makes the pauses silent.
async function voiceOnly(ctx){
 const make=(name,processorOptions)=>new AudioWorkletNode(ctx,name,{channelCount:1,channelCountMode:'explicit',outputChannelCount:[1],processorOptions});
 const get=async()=>{
  const [first,second]=await Promise.all([...FILTERS.map(name=>fetch(NOISE+name+'.wasm').then(r=>{if(!r.ok)throw Error(r.status);return r.arrayBuffer();})),
   ...FILTERS.map(name=>ctx.audioWorklet.addModule(NOISE+name+'.js')),ctx.audioWorklet.addModule('./voice-gate.js')]);
  await Promise.all([first,second].map(wasm=>WebAssembly.compile(wasm)));
  const nodes=[first,second].map((wasmBinary,i)=>make('@sapphi-red/web-noise-suppressor/'+FILTERS[i],{maxChannels:1,wasmBinary}));
  nodes.push(make('mathboard-voice-gate'));
  nodes.reduce((a,b)=>a.connect(b));
  return nodes;
 };
 // Without it the lesson is still recorded, only with the noise.
 return Promise.race([get(),new Promise(resolve=>setTimeout(resolve,4000,null))]).catch(()=>null);
}
async function mixer(tabTracks,mic){
 const ctx=new AudioContext({sampleRate:48000}),out=ctx.createMediaStreamDestination(),remote=new Map();
 const source=track=>ctx.createMediaStreamSource(new MediaStream([track]));
 for(const track of tabTracks)source(track).connect(out);
 const micGain=ctx.createGain();micGain.connect(out);
 if(mic){const clean=await voiceOnly(ctx);if(clean){source(mic).connect(clean[0]);clean.at(-1).connect(micGain);}else source(mic).connect(micGain);}
 function sync(){
  if(ctx.state==='suspended')ctx.resume().catch(()=>{});
  const call=window.mbLivekitPanel?.callAudio?.()||{inCall:false,mic:false,tracks:[]};
  // A microphone muted in the call must be silent in the recording too.
  micGain.gain.value=call.inCall&&!call.mic?0:1;
  if(tabTracks.length)return;
  const now=new Set(call.tracks);
  for(const [track,node] of remote)if(!now.has(track)){node.disconnect();remote.delete(track);}
  for(const track of now)if(!remote.has(track)&&track.readyState==='live'){const node=source(track);node.connect(out);remote.set(track,node);}
 }
 sync();
 return {track:out.stream.getAudioTracks()[0],sync,stop:()=>ctx.close().catch(()=>{})};
}

async function start(){
 if(active||starting)return;
 starting=true;paint();hush();
 const streams=[];let picture=null,sound=null,ownFullscreen=false;
 const release=()=>{picture?.stop();sound?.stop();for(const s of streams)for(const t of s.getTracks())t.stop();document.body.classList.remove('mb-recording');if(ownFullscreen&&document.fullscreenElement===document.documentElement)leaving=document.exitFullscreen().catch(()=>{});};
 try{
  // Hide private names of pupils before the first captured frame.
  document.body.classList.add('mb-recording');
  let screen;
  try{
   screen=await media.getDisplayMedia({
    video:{frameRate:{max:FPS},width:{max:MAX_W},height:{max:MAX_H}},
    audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},
    preferCurrentTab:true,selfBrowserSurface:'include',surfaceSwitching:'exclude',systemAudio:'include'
   });
  }catch(e){
   if(e?.name!=='NotAllowedError')throw e;
   release();say('Запис не почато: браузер не отримав дозволу на показ цієї вкладки.');return;
  }
  streams.push(screen);
  // On the full screen the board fills the whole 16:9 picture. The browser refuses if its question was answered slowly;
  // then one more click offers the same, and the recording goes on either way.
  // The previous recording may still be leaving the full screen.
  await leaving;leaving=null;
  const wholeTab=screen.getVideoTracks()[0]?.getSettings().displaySurface==='browser'&&document.fullscreenEnabled&&!document.fullscreenElement;
  const expand=async()=>{
   if(!document.fullscreenElement)ownFullscreen=await document.documentElement.requestFullscreen({navigationUI:'hide'}).then(()=>true,()=>false);
  };
  if(wholeTab)await expand();
  let mic=null;
  try{mic=await media.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});streams.push(mic);}catch{}
  const view=screen.getVideoTracks()[0];
  if(view.readyState!=='live')throw Error('Показ вкладки зупинено.');
  picture=fixedPicture(view);
  sound=await mixer(screen.getAudioTracks(),mic?.getAudioTracks()[0]);
  // The board may reach the full screen only later, so a small window does not limit the sharpness.
  const track=await picture.start(wholeTab?window.screen.width*devicePixelRatio:0);
  const type=TYPES.find(t=>MediaRecorder.isTypeSupported(t));
  if(!type)throw Error('Цей браузер не вміє записувати відео.');
  // MP4 parts come out only at key frames; without a fixed interval a still board would keep the whole lesson in memory.
  const recorder=new MediaRecorder(new MediaStream([track,sound.track]),{mimeType:type,videoBitsPerSecond:2000000,audioBitsPerSecond:96000,videoKeyFrameIntervalDuration:PART_MS});
  const meta={id:Date.now()+'-'+Math.random().toString(36).slice(2,8),started:Date.now(),type,saved:false};
  for(const old of await listMeta().catch(()=>[]))if(old.saved)await remove(old.id).catch(()=>{});
  await putMeta(meta).catch(()=>{});
  let unlock=()=>{};
  navigator.locks?.request(lockName(meta.id),()=>new Promise(resolve=>{unlock=resolve;})).catch(()=>{});
  const memory=new Map();let n=0,writes=Promise.resolve();
  recorder.ondataavailable=e=>{
   if(!e.data.size)return;
   const at=n++;
   memory.set(at,e.data);
   // A part that did not fit on disk stays in memory and still gets into the file.
   writes=writes.then(()=>putPart(meta.id,at,e.data)).then(()=>{memory.delete(at);},()=>{});
  };
  recorder.onstop=async()=>{
   const failed=active?.failed;
   clearInterval(active?.timer);active=null;release();paint();
   await writes;
   try{
    const ok=await save(meta,memory);
    if(!ok)say('Запис порожній, файл не створено.');
    else say((failed?'Запис перервався. ':'')+'Запис уроку збережено: «'+fileName(meta)+'». Шукайте його в завантаженнях.',[['Зберегти ще раз',()=>save(meta,memory).catch(()=>say('Не вдалося зберегти запис.'))]],true);
   }catch{say('Не вдалося зберегти запис.',[['Повторити',()=>save(meta,memory).catch(()=>say('Не вдалося зберегти запис.'))]],true);}
   finally{unlock();}
  };
  recorder.onerror=()=>{if(active)active.failed=true;if(recorder.state!=='inactive')recorder.stop();};
  // «Stop sharing» in the browser bar also ends and saves the recording.
  view.addEventListener('ended',stop);
  recorder.start(PART_MS);
  active={recorder,meta,failed:false,timer:setInterval(()=>{sound.sync();paint();},500)};
  // The board's own button or Esc may close the full screen by accident; the video then has an empty strip.
  if(wholeTab){
   const left=()=>{if(active&&!document.fullscreenElement)say('Дошка вже не на весь екран, тому внизу відео буде порожня смуга.',[['На весь екран',expand]]);else if(active)hush();};
   document.addEventListener('fullscreenchange',left);
   recorder.addEventListener('stop',()=>document.removeEventListener('fullscreenchange',left));
  }
  const offer=wholeTab&&!document.fullscreenElement?[['На весь екран',expand]]:[];
  if(!mic)say('Запис іде, але без вашого голосу: браузер не дав доступу до мікрофона.',offer,true);
  else if(offer.length)say('Розгорніть дошку, щоб вона заповнила все відео.',offer);
 }catch(e){
  release();say('Не вдалося почати запис. '+(e?.message&&/[а-яіїє]/i.test(e.message)?e.message:'Спробуйте ще раз у Chrome або Edge.'));
 }finally{starting=false;paint();}
}
function stop(){if(active&&active.recorder.state!=='inactive')active.recorder.stop();}

// ---- Button beside the board tabs
function allowed(){
 const p=new URLSearchParams(location.search);
 if(p.has('mbSharedCopy')||document.body.matches('.mb128-student-mode'))return false;
 // Pupils in a shared room do not get the button.
 return !p.has('mbOnlineRoom')||window.mbRoomAccess?.().role==='owner';
}
function paint(){
 if(!button)return;
 button.hidden=!active&&!allowed();button.disabled=starting;
 button.toggleAttribute('data-on',!!active);
 let text='Запис',title='Записати урок у відеофайл на цей комп’ютер';
 if(active){
  const s=Math.floor((Date.now()-active.meta.started)/1000),h=Math.floor(s/3600);
  text='Стоп '+(h?h+':':'')+pad(Math.floor(s/60)%60)+':'+pad(s%60);title='Зупинити запис і зберегти файл';
 }
 const label=button.lastElementChild;
 if(label.textContent!==text)label.textContent=text;
 if(button.title!==title){button.title=title;button.setAttribute('aria-label',title);}
}
function install(){
 const nav=document.getElementById('mb709-board-tabs');if(!nav)return;
 if(!button){
  button=document.createElement('button');button.type='button';button.id='mb-recorder';
  button.append(document.createElement('i'),document.createElement('span'));
  button.onclick=()=>active?stop():start();
 }
 if(button.parentNode!==nav)nav.append(button);
 paint();
}
const css=document.createElement('style');
css.textContent=`
#mb709-board-tabs>#mb-recorder{display:inline-flex;align-items:center;gap:6px;flex:0 0 auto;order:10;min-height:28px;padding:3px 11px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--ink);font:600 12px system-ui;font-variant-numeric:tabular-nums;white-space:nowrap;cursor:pointer}
#mb709-board-tabs>#mb-recorder[hidden]{display:none}
#mb709-board-tabs>#mb-recorder:hover{background:var(--accent-soft)}
#mb709-board-tabs>#mb-recorder:disabled{opacity:.6;cursor:default}
#mb-recorder i{width:9px;height:9px;border-radius:50%;background:#d6334a}
#mb709-board-tabs>#mb-recorder[data-on]{background:#b82840;border-color:#b82840;color:#fff}
#mb-recorder[data-on] i{border-radius:2px;background:#fff}
#mb-recorder-note{position:fixed;z-index:2147483000;left:50%;bottom:84px;transform:translateX(-50%);box-sizing:border-box;width:max-content;max-width:min(620px,calc(100vw - 24px));display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 14px;border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--ink);font:14px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px #0004}
#mb-recorder-note span{flex:1 1 240px;overflow-wrap:anywhere}
#mb-recorder-note button{min-height:34px;padding:4px 11px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit;font:600 13px system-ui;cursor:pointer}
#mb-recorder-note button:hover{background:var(--accent-soft)}
body.mb-recording #mb-livekit-panel [data-private-name]{display:none}
`;
document.head.append(css);
window.addEventListener('beforeunload',e=>{if(active){e.preventDefault();e.returnValue='';}});
// The room role arrives later than the page, so the button follows it.
setInterval(install,1000);install();
setTimeout(recover,2500);
window.mbLessonRecorder=Object.freeze({start,stop,recording:()=>!!active});
})();
