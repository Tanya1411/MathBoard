/* MathBoard: records the lesson (the board, the call and the teacher's microphone) into a video file on the teacher's computer or Android phone.
   The picture is drawn here from the board itself. Capturing the tab would make Chrome show its sharing bar and shrink the board.
   The recording never leaves the browser. Parts are kept in IndexedDB while recording, so a crash does not lose the lesson. */
(()=>{'use strict';
const media=navigator.mediaDevices;
// Only computers have screen capture, which tells them from phones. Of the phones only Android is supported; an iPhone is not tried.
const PHONE=!media?.getDisplayMedia;
if(!window.isSecureContext||PHONE&&!/Android/.test(navigator.userAgent)||!media?.getUserMedia||typeof MediaRecorder!=='function'||!window.indexedDB)return;
const WIDTH=1920,HEIGHT=1080,PART_MS=4000;
// A phone also runs the call, so its file is smaller: 1280×720, fewer frames and one noise filter. Everything is still laid out in 1920×1080.
const SCALE=PHONE?2/3:1,FPS=PHONE?15:30,BITS=PHONE?1000000:2000000;
const NOISE='./vendor/noise-0.4.2/',FILTERS=PHONE?['rnnoise']:['gtcrn','rnnoise'];
// H.264 in MP4 opens everywhere; WebM is for browsers that cannot write MP4.
const TYPES=['video/mp4;codecs=avc1.640028,mp4a.40.2','video/mp4;codecs=avc1.640028,opus','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'];
const pad=n=>String(n).padStart(2,'0');
const lockName=id=>'mathboard-recording-'+id;
let active=null,starting=false,button=null,note=null,noteTimer=0;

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
 return `Урок ${meta.name?meta.name.replace(/[\\/:*?"<>|]+/g,' ').trim()+' ':''}${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}.${meta.type.includes('mp4')?'mp4':'webm'}`;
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
   [PHONE?'Зберегти':'Зберегти на ПК',()=>save(meta).catch(()=>say('Не вдалося зберегти запис.'))],
   ['Видалити',async()=>{
    if(await window.mbDialogs?.confirm?.('Видалити незбережений запис уроку? Відновити його не можна.'))await remove(meta.id).catch(()=>{});
   }]
  ],true);
  return;
 }
}

// ---- Picture: always 1920×1080, so a player adds no bands and a resized window does not corrupt the file.
const ARROW=new Path2D('M0 0V20L5 15.5L8.5 23.5L12 22L8.5 14.5H15.5Z');
function lessonPicture(){
 const canvas=document.createElement('canvas'),c=canvas.getContext('2d',{alpha:false}),paper=document.createElement('canvas'),clean=document.createElement('canvas'),scene=document.createElement('canvas'),b=scene.getContext('2d',{alpha:false});
 const board=document.getElementById('c');
 canvas.width=scene.width=WIDTH*SCALE;canvas.height=scene.height=HEIGHT*SCALE;c.scale(SCALE,SCALE);b.scale(SCALE,SCALE);
 let stopped=false,worker=null,url='',mouse=null,seen='',painted=0,shown='';
 const move=e=>{mouse=e.pointerType==='touch'?null:{x:e.clientX,y:e.clientY};},leave=()=>{mouse=null;};
 // Text is typed in a field above the board and gets onto it only when finished.
 function typed(box,k){
  for(const id of ['txt','mb19-sticky-editor']){
   const el=document.getElementById(id);if(!el?.value||!el.offsetWidth||el.hasAttribute('data-teacher-only'))continue;
   const r=el.getBoundingClientRect(),st=getComputedStyle(el),size=parseFloat(st.fontSize)||18,line=parseFloat(st.lineHeight)||size*1.25;
   c.save();c.beginPath();c.rect((r.left-box.left)*k,(r.top-box.top)*k,r.width*k,r.height*k);c.clip();
   c.scale(k,k);c.font=`${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;c.fillStyle=st.color;c.textBaseline='middle';
   if(st.filter!=='none')c.filter=st.filter;
   const x=r.left-box.left+parseFloat(st.paddingLeft)+parseFloat(st.borderLeftWidth),y=r.top-box.top+parseFloat(st.paddingTop)+parseFloat(st.borderTopWidth)-el.scrollTop;
   el.value.split('\n').forEach((text,i)=>c.fillText(text,x,y+(i+.5)*line));
   c.restore();
  }
 }
 function people(free){
  const list=window.mbLivekitPanel?.callVideos?.()||[],cameras=list.filter(v=>!v.screen),screen=list.find(v=>v.screen);
  // Cameras stand below the board when there is room, otherwise in its lower right corner.
  const h=free>=170?Math.min(260,free-24):180,w=Math.round(h*4/3);
  cameras.slice(0,Math.floor((WIDTH-12)/(w+12))).forEach(({el},i)=>{
   const x=WIDTH-(i+1)*(w+12),y=HEIGHT-h-12,k=Math.max(w/el.videoWidth,h/el.videoHeight),sw=w/k,sh=h/k;
   c.save();c.beginPath();c.roundRect(x,y,w,h,14);c.clip();
   c.drawImage(el,(el.videoWidth-sw)/2,(el.videoHeight-sh)/2,sw,sh,x,y,w,h);c.restore();
  });
  if(screen){
   const {el}=screen,k=Math.min(WIDTH*.45/el.videoWidth,HEIGHT*.6/el.videoHeight),w2=el.videoWidth*k,h2=el.videoHeight*k;
   c.drawImage(el,WIDTH-w2-12,12,w2,h2);
  }
 }
 // The colour filter of a dark board is costly, so the board is repainted only after a change, and twice a second to be sure.
 function repaint(s,box,k){
  const ink=document.getElementById('mb27-write'),writing=!!ink?.offsetWidth&&ink.width>0,now=performance.now();
  const key=[window.mbBoardDraws,board.width,board.height,board.style.filter,document.getElementById('theme')?.value,writing].join('|');
  if(now-painted<(key===seen&&!writing?500:45))return false;
  seen=key;painted=now;
  // Dark boards are the light one behind a colour filter of the page.
  b.filter=board.style.filter||'none';
  b.drawImage(paper,0,0,WIDTH,HEIGHT);b.drawImage(window.mbLessonBoard?.(clean)||board,0,0,board.width*s,board.height*s);
  if(writing){const r=ink.getBoundingClientRect();b.filter=getComputedStyle(ink).filter;b.drawImage(ink,(r.left-box.left)*k,(r.top-box.top)*k,r.width*k,r.height*k);}
  b.filter='none';
  if(document.getElementById('theme')?.value==='green'){b.globalCompositeOperation='screen';b.fillStyle='#1d5c3c';b.fillRect(0,0,WIDTH,HEIGHT);b.globalCompositeOperation='source-over';}
  return true;
 }
 function draw(){
  if(stopped||!board.width||!board.height)return;
  window.mbLessonPaper(paper,WIDTH/HEIGHT);
  const s=WIDTH/paper.width,box=board.getBoundingClientRect(),k=box.width?board.width*s/box.width:s;
  const fresh=repaint(s,box,k),state=JSON.stringify([mouse,document.getElementById('txt')?.value,document.getElementById('mb19-sticky-editor')?.value]);
  if(!fresh&&state===shown&&!window.mbLivekitPanel?.callVideos?.().length)return;
  shown=state;c.drawImage(scene,0,0,WIDTH,HEIGHT);
  if(box.width)typed(box,k);
  people(HEIGHT-board.height*s);
  if(mouse&&mouse.x>=box.left&&mouse.x<=box.right&&mouse.y>=box.top&&mouse.y<=box.bottom){
   c.save();c.translate((mouse.x-box.left)*k,(mouse.y-box.top)*k);c.scale(1.2,1.2);
   c.fillStyle='#fff';c.strokeStyle='#111';c.lineWidth=1.6;c.fill(ARROW);c.stroke(ARROW);c.restore();
  }
 }
 return {
  start(){
   draw();
   addEventListener('pointermove',move,true);document.addEventListener('pointerleave',leave);
   let last=0;
   const next=now=>{if(stopped)return;if(now-last>=1000/FPS-4){last=now;draw();}requestAnimationFrame(next);};
   requestAnimationFrame(next);
   // Page timers are throttled in a hidden tab, worker timers are not.
   url=URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),66)'],{type:'text/javascript'}));
   worker=new Worker(url);worker.onmessage=()=>{if(document.hidden)draw();};
   return canvas.captureStream(FPS).getVideoTracks()[0];
  },
  stop(){
   stopped=true;worker?.terminate();if(url)URL.revokeObjectURL(url);
   removeEventListener('pointermove',move,true);document.removeEventListener('pointerleave',leave);
  }
 };
}

// ---- Sound: the call and the microphone.
// Browsers leave hiss, hum and clicks in the microphone. Two filters trained on speech keep the voice (GTCRN, then RNNoise,
// both need 48 kHz), and the gate makes the pauses silent.
async function voiceOnly(ctx){
 const make=(name,processorOptions)=>new AudioWorkletNode(ctx,name,{channelCount:1,channelCountMode:'explicit',outputChannelCount:[1],processorOptions});
 const get=async()=>{
  const wasms=(await Promise.all([...FILTERS.map(name=>fetch(NOISE+name+'.wasm').then(r=>{if(!r.ok)throw Error(r.status);return r.arrayBuffer();})),
   ...FILTERS.map(name=>ctx.audioWorklet.addModule(NOISE+name+'.js')),ctx.audioWorklet.addModule('./voice-gate.js')])).slice(0,FILTERS.length);
  await Promise.all(wasms.map(wasm=>WebAssembly.compile(wasm)));
  const nodes=wasms.map((wasmBinary,i)=>make('@sapphi-red/web-noise-suppressor/'+FILTERS[i],{maxChannels:1,wasmBinary}));
  nodes.push(make('mathboard-voice-gate'));
  nodes.reduce((a,b)=>a.connect(b));
  return nodes;
 };
 // Without it the lesson is still recorded, only with the noise.
 return Promise.race([get(),new Promise(resolve=>setTimeout(resolve,4000,null))]).catch(()=>null);
}
async function mixer(mic){
 const ctx=new AudioContext({sampleRate:48000}),out=ctx.createMediaStreamDestination(),remote=new Map();
 const source=track=>ctx.createMediaStreamSource(new MediaStream([track]));
 const micGain=ctx.createGain();micGain.connect(out);
 if(mic){const clean=await voiceOnly(ctx);if(clean){source(mic).connect(clean[0]);clean.at(-1).connect(micGain);}else source(mic).connect(micGain);}
 function sync(){
  if(ctx.state==='suspended')ctx.resume().catch(()=>{});
  const call=window.mbLivekitPanel?.callAudio?.()||{inCall:false,mic:false,tracks:[]};
  // A microphone muted in the call must be silent in the recording too.
  micGain.gain.value=call.inCall&&!call.mic?0:1;
  const now=new Set(call.tracks);
  for(const [track,node] of remote)if(!now.has(track)){node.disconnect();remote.delete(track);}
  for(const track of now)if(!remote.has(track)&&track.readyState==='live'){const node=source(track);node.connect(out);remote.set(track,node);}
 }
 sync();
 return {track:out.stream.getAudioTracks()[0],sync,stop:()=>ctx.close().catch(()=>{})};
}

// A phone may promise a format and then fail to write it, so there each one is tried for a moment first.
function canWrite(type,stream){
 return new Promise(resolve=>{
  let size=0,timer=0;const done=ok=>{clearTimeout(timer);resolve(ok);};
  try{
   const r=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:BITS});
   r.ondataavailable=e=>{size+=e.data.size;};r.onerror=()=>done(false);r.onstop=()=>done(size>0);
   r.start();timer=setTimeout(()=>{if(r.state!=='inactive')r.stop();timer=setTimeout(done,2000,false);},700);
  }catch{done(false);}
 });
}
async function pickType(stream){
 const types=TYPES.filter(t=>MediaRecorder.isTypeSupported(t));
 if(!PHONE)return types[0];
 for(const type of types)if(await canWrite(type,stream))return type;
}
// The screen of a phone must not go out during the lesson: the system would then stop the page.
let awake=null;
async function keepAwake(){
 if(!PHONE||!active||document.hidden||awake&&!awake.released)return;
 try{awake=await navigator.wakeLock?.request('screen');}catch{}
 if(!active){awake?.release().catch(()=>{});awake=null;}
}
document.addEventListener('visibilitychange',keepAwake);

async function start(){
 if(active||starting)return;
 starting=true;paint();hush();
 let picture=null,sound=null,mic=null;
 const release=()=>{picture?.stop();sound?.stop();for(const t of mic?.getTracks()||[])t.stop();};
 try{
  try{mic=await media.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});}catch{}
  picture=lessonPicture();
  sound=await mixer(mic?.getAudioTracks()[0]);
  const track=picture.start();
  const stream=new MediaStream([track,sound.track]),type=await pickType(stream);
  if(!type)throw Error('Цей браузер не вміє записувати відео.');
  // MP4 parts come out only at key frames; without a fixed interval a still board would keep the whole lesson in memory.
  const recorder=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:BITS,audioBitsPerSecond:96000,videoKeyFrameIntervalDuration:PART_MS});
  const meta={id:Date.now()+'-'+Math.random().toString(36).slice(2,8),started:Date.now(),type,saved:false,name:window.mbLasting?.name()||''};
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
   clearInterval(active?.timer);active=null;awake?.release().catch(()=>{});awake=null;release();paint();
   await writes;
   try{
    const ok=await save(meta,memory);
    if(!ok)say('Запис порожній, файл не створено.');
    else say((failed?'Запис перервався. ':'')+'Запис уроку збережено: «'+fileName(meta)+'». Шукайте його в завантаженнях.',[['Зберегти ще раз',()=>save(meta,memory).catch(()=>say('Не вдалося зберегти запис.'))]],true);
   }catch{say('Не вдалося зберегти запис.',[['Повторити',()=>save(meta,memory).catch(()=>say('Не вдалося зберегти запис.'))]],true);}
   finally{unlock();}
  };
  recorder.onerror=()=>{if(active)active.failed=true;if(recorder.state!=='inactive')recorder.stop();};
  recorder.start(PART_MS);
  active={recorder,meta,failed:false,timer:setInterval(()=>{sound.sync();paint();},500)};
  keepAwake();
  const free=PHONE?await navigator.storage?.estimate?.().then(e=>e.quota-e.usage,()=>Infinity):Infinity;
  if(!mic)say('Запис іде, але без вашого голосу: браузер не дав доступу до мікрофона.',[],true);
  else if(free<700000000)say('Запис іде, але на телефоні мало вільного місця. Година уроку займає приблизно 500 МБ.',[],true);
  else if(PHONE)say('Запис іде. Не вимикайте екран і не переходьте в інші застосунки, поки триває урок.');
 }catch(e){
  release();say('Не вдалося почати запис. '+(e?.message&&/[а-яіїє]/i.test(e.message)?e.message:'Спробуйте ще раз у Chrome або Edge.'));
 }finally{starting=false;paint();}
}
function stop(){if(active&&active.recorder.state!=='inactive')active.recorder.stop();}

// ---- Button beside the board tabs; a shared board has no tabs, there it stands in the same place of the top row, before the search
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
 let text='Запис',title='Записати урок у відеофайл на цей '+(PHONE?'телефон':'комп’ютер');
 if(active){
  const s=Math.floor((Date.now()-active.meta.started)/1000),h=Math.floor(s/3600);
  text='Стоп '+(h?h+':':'')+pad(Math.floor(s/60)%60)+':'+pad(s%60);title='Зупинити запис і зберегти файл';
 }
 const label=button.lastElementChild;
 if(label.textContent!==text)label.textContent=text;
 if(button.title!==title){button.title=title;button.setAttribute('aria-label',title);}
}
function install(){
 const nav=document.getElementById('mb709-board-tabs')||(new URLSearchParams(location.search).has('mbOnlineRoom')?document.querySelector('.bar>.top'):null);if(!nav)return;
 if(!button){
  button=document.createElement('button');button.type='button';button.id='mb-recorder';
  button.append(document.createElement('i'),document.createElement('span'));
  button.onclick=()=>active?stop():start();
 }
 if(!button.isConnected)nav.append(button);
 paint();
}
const css=document.createElement('style');
css.textContent=`
:is(#mb709-board-tabs,#mb669-ribbon,.top)>#mb-recorder{display:inline-flex;align-items:center;gap:6px;flex:0 0 auto;order:10;min-height:28px;padding:3px 11px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--ink);font:600 12px system-ui;font-variant-numeric:tabular-nums;white-space:nowrap;cursor:pointer}
html body .bar>.top:has(>#mb-recorder:not([hidden]))>#mb-room-access{margin-left:0!important}
:is(#mb709-board-tabs,#mb669-ribbon,.top)>#mb-recorder[hidden]{display:none!important}
:is(#mb709-board-tabs,#mb669-ribbon,.top)>#mb-recorder:hover{background:var(--accent-soft)}
:is(#mb709-board-tabs,#mb669-ribbon,.top)>#mb-recorder:disabled{opacity:.6;cursor:default}
#mb-recorder i{width:9px;height:9px;border-radius:50%;background:#d6334a}
:is(#mb709-board-tabs,#mb669-ribbon,.top)>#mb-recorder[data-on]{background:#b82840;border-color:#b82840;color:#fff}
#mb-recorder[data-on] i{border-radius:2px;background:#fff}
#mb-recorder-note{position:fixed;z-index:2147483000;left:50%;bottom:84px;transform:translateX(-50%);box-sizing:border-box;width:max-content;max-width:min(620px,calc(100vw - 24px));display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 14px;border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--ink);font:14px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px #0004}
#mb-recorder-note span{flex:1 1 240px;overflow-wrap:anywhere}
#mb-recorder-note button{min-height:34px;padding:4px 11px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit;font:600 13px system-ui;cursor:pointer}
#mb-recorder-note button:hover{background:var(--accent-soft)}
`;
document.head.append(css);
window.addEventListener('beforeunload',e=>{if(active){e.preventDefault();e.returnValue='';}});
// The room role arrives later than the page, so the button follows it.
setInterval(install,1000);install();
setTimeout(recover,2500);
window.mbLessonRecorder=Object.freeze({start,stop,recording:()=>!!active});
})();
