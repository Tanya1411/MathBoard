(()=>{'use strict';
const api=()=>window.mbRoomVideo;
let provider='undecided',peerPromise=null;
let panel=null,room=null,sdkPromise=null,poll=null,busy=false,epoch=0,state=null,collapsed=false,tiles=new Map(),media=new Map();
const $=sel=>panel?.querySelector(sel);
const say=msg=>{const out=$('[data-status]');if(out)out.textContent=msg;};
const connected=()=>!!room&&room.state==='connected';
function trustedEndpoint(url){
 try{
  const u=new URL(url);
  if(state?.cloud===true){
   return location.protocol==='https:'&&window.isSecureContext&&url===state.cloudUrl&&
    u.origin===url&&/^wss:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.livekit\.cloud$/.test(url);
  }
  return ['http:','https:'].includes(location.protocol)&&location.hostname==='127.0.0.1'&&
   u.protocol==='ws:'&&u.hostname==='127.0.0.1'&&!!u.port&&u.origin===url;
 }catch{return false;}
}
function canShare(){
 return !!(connected()&&!room.peer&&state?.owner&&state?.canShareScreen&&
  navigator.mediaDevices?.getDisplayMedia&&room.localParticipant?.setScreenShareEnabled);
}
function sdk(){
 if(window.LivekitClient?.Room)return Promise.resolve(window.LivekitClient);
 if(!sdkPromise)sdkPromise=new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src='./vendor/livekit-client.umd.js';s.async=true;
  const fail=()=>{clearTimeout(timer);s.remove();reject(Error('Модуль LiveKit не завантажився. Спробуйте ще раз.'))};
  const timer=setTimeout(fail,10000);
  s.onload=()=>{clearTimeout(timer);window.LivekitClient?.Room?resolve(window.LivekitClient):fail()};
  s.onerror=fail;document.head.append(s);
 }).catch(e=>{sdkPromise=null;throw e;});
 return sdkPromise;
}
function render(){
 if(!panel)return;
 const ok=!!state?.configured,active=!!state?.active,online=connected();
 $('[data-privacy]').hidden=!(state?.cloud&&ok&&!online);
 $('[data-board-demo]').hidden=!state?.boardDemo;
 for(const [key,show,enabled] of [
  ['start',!!state?.owner&&ok&&!active&&!state?.stopping,!busy],
  ['end',!!state?.owner&&(active||state?.stopping),!busy],
  ['join',ok&&active&&!!state?.allowed&&!online,!busy&&!room],
  ['leave',!!room,!busy||!!room],
  ['mic',online,!busy],['camera',online,!busy],
  ['share',canShare(),!busy],['sound',online,!busy],['refresh',true,!busy]
 ]){
  const el=$('[data-'+key+']');el.hidden=!show;el.disabled=!enabled;
 }
 for(const [k,enabled] of [['mic',room?.localParticipant?.isMicrophoneEnabled],['camera',room?.localParticipant?.isCameraEnabled]]){
  const el=$('[data-'+k+']');el.setAttribute('aria-pressed',String(!!enabled));el.textContent=k==='mic'?(enabled?'Мікрофон увімк.':'Мікрофон вимк.'):(enabled?'Камера увімк.':'Камера вимк.');
 }
 const sharing=!!room?.localParticipant?.isScreenShareEnabled;
 const share=$('[data-share]');
 share.setAttribute('aria-pressed',String(sharing));
 share.textContent=sharing?'Зупинити показ':'Показати екран';
 $('[data-stop-share]').hidden=!sharing||!collapsed;
 $('[data-usage]').hidden=!(state?.owner&&state?.cloud);
 $('[data-backup]').hidden=!!room||!state?.owner||!window.mbGoogleMeet?.available?.();
 const box=$('[data-admissions]');box.hidden=!state?.owner||!active;
 const list=$('[data-members]');list.replaceChildren();
 if(!box.hidden){
  for(const m of state.members||[]){
   const row=document.createElement('div'),name=document.createElement('span'),button=document.createElement('button');
   name.textContent=m.label;button.type='button';button.textContent=m.allowed?'Відкликати':'Допустити';button.disabled=busy;
   button.onclick=()=>run(async()=>{
    const host=panel,generation=state?.generation;
    if(m.allowed&&window.mbDialogs?.confirm&&!await window.mbDialogs.confirm(state.cloud?'Від’єднати цього учасника від відео? Доступ до дошки збережеться.':'Відкликання доступу завершить цей відеодзвінок для всіх. Дошка залишиться відкритою. Продовжити?'))return;
    if(host!==panel||generation!==state?.generation)return;
    if(await changeState('video-admit',{id:m.id,allowed:!m.allowed}))say(m.allowed?(state.active?'Доступ учасника до відеозустрічі відкликано.':'Відеозустріч завершено для всіх. Почніть нову зустріч за потреби.'):'Учаснику дозволено приєднатися.');
   });row.append(name,button);list.append(row);
  }
  if(!list.children.length)list.textContent='Учасники з’являться після входу до спільної дошки.';
 }
}
function clearMedia(){
 for(const [track,el] of media){try{track.detach(el)}catch{}el.remove()}media.clear();tiles.clear();$('[data-tiles]')?.replaceChildren();$('[data-audio]')?.replaceChildren();
}
function tile(p,local=false){
 if(!panel||!p)return null;
 let el=tiles.get(p.identity);if(el)return el;
 el=document.createElement('div');el.className='mb-lk-tile';const label=document.createElement('span');label.textContent=local?'Ви':p.name||'Учасник';el.append(label);tiles.set(p.identity,el);$('[data-tiles]').append(el);return el;
}
function attach(track,p,local=false){
 if(!panel||!track||media.has(track)||local&&track.kind==='audio')return;
 const el=track.attach();el.autoplay=true;
 if(track.kind==='video'){
  el.playsInline=true;el.muted=local;
  if(track.source==='screen_share'){
   el.dataset.screen=p.identity;
   el.setAttribute('aria-label',local?'Ваш екран':'Екран власника');
   $('[data-screen]').append(el);
  }else tile(p,local)?.prepend(el);
 }
 else if(track.kind==='audio')$('[data-audio]').append(el);
 else {track.detach(el);el.remove();return}
 media.set(track,el);
}
function detach(track){
 const el=media.get(track);if(!el)return;try{track.detach(el)}catch{}el.remove();media.delete(track);
}
function removeParticipant(p){
 for(const pub of p.trackPublications?.values?.()||[])if(pub.track)detach(pub.track);
 for(const [track,el] of media)if(el.dataset.screen===p.identity||el.parentElement===tiles.get(p.identity))detach(track);
 tiles.get(p.identity)?.remove();tiles.delete(p.identity);
}
function disconnect(){const old=room;room=null;epoch++;clearMedia();if(old)Promise.resolve(old.disconnect()).catch(()=>{});render();}
function shutdown(){clearTimeout(poll);provider='undecided';poll=null;disconnect();panel?.remove();panel=null;state=null;busy=false;collapsed=false;document.querySelector('#mb-livekit-open')?.setAttribute('aria-expanded','false');}
function description(){
 if(state?.stopping)return 'Завершення відеозустрічі не підтверджено. Власник може повторити дію.';
 if(!state?.configured)return 'Відеозв’язок ще не налаштовано на сервері.';
 if(!state.active)return state.owner?'Почніть відеозустріч для цієї дошки.':'Очікуємо, поки власник почне відеозустріч.';
 if(!state.allowed)return 'Очікуємо дозволу власника на відеозв’язок.';
 return connected()?'Ви у відеозустрічі.':'Можна приєднатися. Камера й мікрофон спочатку вимкнені.';
}
async function changeState(action,fields){
 const host=panel;if(!host)return false;
 const target=provider==='realtime'?(action==='video-admit'?(fields.allowed?'realtime-admit':'realtime-revoke'):action.replace('video-','realtime-')):action;
 const next=await api().request(target,{...fields,generation:state?.generation});
 if(host!==panel)return false;
 state=next;
 if(room&&(!next.active||!next.allowed||!next.configured))disconnect();
 return true;
}
async function refresh(){
 const host=panel,old=state;
 let next;
 try{
  if(provider==='undecided'){
   if(location.hostname==='127.0.0.1'){const probe=await api().request('realtime-state').catch(()=>null);if(host!==panel)return;if(probe?.provider==='realtime'&&probe.configured===true){provider='realtime';next=probe;}}
   if(provider==='undecided')provider='livekit';
  }
  if(!next)next=await api().request(provider==='realtime'?'realtime-state':'video-state');
 }
 catch{
  if(host!==panel)return;
  state=null;if(room)disconnect();else render();
  throw Error('Не підтверджено доступ до відеозв’язку. Спробуйте оновити.');
 }
 if(host!==panel||old!==state)return;
 state=next;
 if(room&&(!next.configured||!next.active||!next.allowed||old?.generation!==next.generation||old?.cloudUrl!==next.cloudUrl))disconnect();
 if(room?.peer&&next.active&&next.allowed)await room.peer.sync(next.publications);
 if(host!==panel)return;render();say(description());
}
async function run(fn){
 if(busy||!panel)return;const host=panel;busy=true;render();
 try{await fn();}catch(e){if(host===panel)say(e?.message||'Не вдалося виконати дію.');}
 finally{if(host===panel){busy=false;render()}}
}
function schedule(){
 clearTimeout(poll);const host=panel;if(!host)return;
 poll=setTimeout(async()=>{if(host!==panel)return;if(!busy){try{await refresh()}catch(e){if(host===panel)say(e.message);}}if(host===panel)schedule();},10000);
}
function loadPeer(){
 if(window.mbRealtimePeer)return Promise.resolve(window.mbRealtimePeer);
 if(!peerPromise)peerPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='./realtime-peer.js';script.onload=()=>window.mbRealtimePeer?resolve(window.mbRealtimePeer):reject(Error('Модуль Realtime недоступний.'));script.onerror=()=>{script.remove();reject(Error('Модуль Realtime недоступний.'))};document.head.append(script);
 }).catch(e=>{peerPromise=null;throw e});
 return peerPromise;
}
function nativeTrack(track){
 return {kind:track.kind,attach(){const el=document.createElement(track.kind==='video'?'video':'audio');el.srcObject=new MediaStream([track]);return el;},detach(el){el.srcObject=null;}};
}
async function joinRealtime(){
 const host=panel,start=++epoch,generation=state?.generation;
 const module=await loadPeer();if(host!==panel||start!==epoch||generation!==state?.generation)return;
 const local={identity:'realtime-local',name:'Ви'},localTracks=new Map();let r;
 const peer=module.create({request:(action,fields)=>api().request(action,fields),generation,
  onTrack:(track,id)=>{if(room===r)attach(nativeTrack(track),{identity:id,name:'Учасник'});},
  onLocal:(track,kind)=>{if(room!==r)return;const old=localTracks.get(kind);if(old)detach(old);localTracks.delete(kind);if(track){const t=nativeTrack(track);localTracks.set(kind,t);attach(t,local,true);}},
  onError:message=>{if(room===r){disconnect();say(message);}}
 });
 r={peer,get state(){return peer.state;},localParticipant:{get isCameraEnabled(){return peer.camera;},get isMicrophoneEnabled(){return peer.mic;}},disconnect:()=>peer.disconnect(),startAudio:async()=>{for(const el of media.values())if(el.tagName==='AUDIO')await el.play();}};
 room=r;
 try{await peer.join();if(host!==panel||room!==r||start!==epoch){await peer.disconnect();return;}tile(local,true);await peer.sync(state?.publications);say('Ви у відеозустрічі. Камера й мікрофон вимкнені.');}
 catch(e){if(room===r)disconnect();throw e;}
}
async function join(){
 if(provider==='realtime')return joinRealtime();
 const start=++epoch,host=panel;
 say('Підключення…');
 const LK=await sdk();
 if(start!==epoch||host!==panel)return;
 const data=await api().request('video-token',{generation:state?.generation});
 if(start!==epoch||host!==panel)return;
 if(!trustedEndpoint(data.url)||typeof data.token!=='string'||!data.token||data.generation!==state?.generation)throw Error('Не підтверджено параметри відеозустрічі.');
 const r=new LK.Room({adaptiveStream:true,dynacast:true});room=r;
 const E=LK.RoomEvent;
 r.on(E.TrackSubscribed,(t,pub,p)=>{if(room===r)attach(t,p)});
 r.on(E.TrackUnsubscribed,t=>{if(room===r)detach(t)});
 r.on(E.ParticipantConnected,p=>{if(room===r)tile(p)});
 r.on(E.ParticipantDisconnected,p=>{if(room===r)removeParticipant(p)});
 r.on(E.LocalTrackPublished,pub=>{
  if(room!==r)return;
  if(pub.track)attach(pub.track,r.localParticipant,true);
  render();
 });
 r.on(E.LocalTrackUnpublished,pub=>{
  if(room!==r)return;
  if(pub.track)detach(pub.track);
  else for(const [track,el] of media){
   if(track.source===pub.source&&(el.parentElement===tiles.get(r.localParticipant.identity)||el.dataset.screen===r.localParticipant.identity))detach(track);
  }
  render();
 });
 if(E.Reconnecting)r.on(E.Reconnecting,()=>{if(room===r){render();say('Відновлюємо відеозв’язок…');}});
 if(E.Reconnected)r.on(E.Reconnected,()=>{if(room===r)run(refresh);});
 r.on(E.Disconnected,()=>{if(room===r){room=null;clearMedia();render();say('Відеозустріч від’єднано.');}});
 try{
  await r.connect(data.url,data.token);
  if(room!==r||start!==epoch||host!==panel){await r.disconnect();return}
  tile(r.localParticipant,true);for(const p of r.remoteParticipants.values()){tile(p);for(const pub of p.trackPublications.values())if(pub.track)attach(pub.track,p)}
  say('Ви у відеозустрічі. Камера й мікрофон вимкнені.');
 }catch{if(room===r)disconnect();throw Error('Не вдалося підключити LiveKit. Перевірте мережу.');}
}
async function toggleMedia(kind){
 if(kind==='share'&&!canShare())return;
 if(room?.peer){await room.peer.toggle(kind==='camera'?'video':'audio');return;}
 const host=panel,r=room,p=r?.localParticipant;
 if(!p||!connected())return;
 const [method,enabled]=kind==='share'?['setScreenShareEnabled',p.isScreenShareEnabled]:
  kind==='camera'?['setCameraEnabled',p.isCameraEnabled]:['setMicrophoneEnabled',p.isMicrophoneEnabled];
 // Mask private cursor labels before the browser can capture its first frame.
 if(kind==='share'&&!enabled)host.setAttribute('data-starting-share','');
 try{
  if(kind==='share')await p.setScreenShareEnabled(!enabled,{audio:false});
  else await p[method](!enabled);
 }catch{
  throw Error(kind==='share'?'Браузер не змінив показ екрана. Перевірте дозвіл або повторіть вибір вікна.':'Перевірте доступ до камери й мікрофона в браузері.');
 }
 finally{
  // A permission prompt can outlive the panel or room. Never leave that old
  // participant's media enabled after the awaited operation completes.
  if(!enabled&&(room!==r||panel!==host))try{await p[method](false)}catch{}
  if(kind==='share'&&!enabled){
   if(host===panel)render();
   host.removeAttribute('data-starting-share');
  }
 }
}
function positionPanel(){
 if(!panel)return;
 const nav=document.body.classList.contains('mb1708-mobile')?document.getElementById('mb1708-toolbar'):document.querySelector('.bar > .top');
 const visible=nav?.getClientRects().length;
 const top=visible?Math.max(8,Math.min(nav.getBoundingClientRect().bottom+8,innerHeight-180)):Math.min(105,Math.max(8,innerHeight-180));
 panel.style.setProperty('--mb-lk-top',Math.round(top)+'px');
 panel.style.left='';panel.style.right='12px';panel.style.top='';
}
function open(){
 if(!api()?.available())return;if(panel){collapsed=false;panel.classList.remove('mb-lk-collapsed');render();$('[data-collapse]').textContent='−';$('[data-collapse]').setAttribute('aria-expanded','true');$('[data-collapse]').setAttribute('aria-label','Згорнути відеопанель');return}
 panel=document.createElement('section');panel.id='mb-livekit-panel';panel.setAttribute('aria-label','Відеозв’язок MathBoard');
 panel.innerHTML='<header><strong>Відеозустріч</strong><button type="button" data-stop-share hidden>Зупинити показ</button><button type="button" data-collapse aria-label="Згорнути відеопанель" aria-expanded="true" aria-controls="mb-lk-body">−</button><button type="button" data-close aria-label="Закрити відеопанель і вийти із зустрічі">×</button></header><div class="mb-lk-body" id="mb-lk-body"><p data-status role="status" aria-live="polite">Перевірка доступу…</p><p data-board-demo hidden>Демонстрація дошки ввімкнена</p><p data-privacy hidden>Відеозв’язок забезпечує LiveKit Cloud. Камера й мікрофон спочатку вимкнені. <a href="/privacy#video" target="_blank" rel="noopener noreferrer">Як передаються дані</a></p><details data-admissions open hidden><summary>Допуск до відео</summary><div data-members></div></details><div data-screen></div><div data-tiles></div><div data-audio hidden></div><div class="mb-lk-controls"><div class="mb-lk-group"><button type="button" data-start hidden>Почати зустріч</button><button type="button" data-join hidden>Приєднатися</button></div><div class="mb-lk-group mb-lk-media"><button type="button" data-mic hidden>Мікрофон вимк.</button><button type="button" data-camera hidden>Камера вимк.</button><button type="button" data-share hidden>Показати екран</button><button type="button" data-sound hidden>Увімкнути звук</button></div><div class="mb-lk-group"><button type="button" data-leave hidden>Вийти із зустрічі</button><button type="button" data-end hidden>Завершити для всіх</button></div><div class="mb-lk-group"><button type="button" data-backup hidden>Google Meet</button><button type="button" data-refresh>Оновити стан</button></div><small data-usage hidden>Перевірити квоту у <a href="https://cloud.livekit.io/" target="_blank" rel="noopener noreferrer">LiveKit Cloud → Usage</a></small></div></div>';
 document.body.append(panel);positionPanel();document.querySelector('#mb-livekit-open')?.setAttribute('aria-expanded','true');
 $('[data-close]').onclick=shutdown;
 $('[data-collapse]').onclick=()=>{collapsed=!collapsed;panel.classList.toggle('mb-lk-collapsed',collapsed);render();$('[data-collapse]').textContent=collapsed?'+':'−';$('[data-collapse]').setAttribute('aria-expanded',String(!collapsed));$('[data-collapse]').setAttribute('aria-label',collapsed?'Розгорнути відеопанель':'Згорнути відеопанель');};
 $('[data-share]').onclick=$('[data-stop-share]').onclick=()=>run(()=>toggleMedia('share'));
 $('[data-backup]').onclick=()=>{if(!room&&state?.owner&&window.mbGoogleMeet?.available?.())window.mbGoogleMeet.open();};
 $('[data-refresh]').onclick=()=>run(refresh);
 $('[data-start]').onclick=()=>run(async()=>{
  const host=panel;
  // Verify the packaged SDK before allocating a Cloud room.
  if(state?.cloud)await sdk();
  if(panel===host&&await changeState('video-start'))say(description());
 });
 $('[data-end]').onclick=()=>run(async()=>{const host=panel,generation=state?.generation;if(window.mbDialogs?.confirm&&!await window.mbDialogs.confirm('Завершити відеозустріч для всіх? Дошка залишиться відкритою.'))return;if(host!==panel||generation!==state?.generation||!await changeState('video-stop'))return;disconnect();say('Зустріч завершено.');});
 $('[data-join]').onclick=()=>run(join);
 $('[data-leave]').onclick=()=>{disconnect();say(description());};
 $('[data-camera]').onclick=()=>run(()=>toggleMedia('camera'));
 $('[data-mic]').onclick=()=>run(()=>toggleMedia('mic'));
 $('[data-sound]').onclick=()=>run(async()=>{await room?.startAudio();});
 panel.addEventListener('keydown',e=>e.stopPropagation());
 const header=$('header');let drag=null;
 header.addEventListener('pointerdown',e=>{if(e.target.closest('button')||e.button!==0)return;const r=panel.getBoundingClientRect();drag={x:e.clientX-r.left,y:e.clientY-r.top};header.setPointerCapture(e.pointerId);});
 header.addEventListener('pointermove',e=>{if(!drag||!panel)return;const r=panel.getBoundingClientRect();panel.style.right='auto';panel.style.left=Math.max(4,Math.min(innerWidth-r.width-4,e.clientX-drag.x))+'px';panel.style.top=Math.max(4,Math.min(innerHeight-r.height-4,e.clientY-drag.y))+'px';});
 header.addEventListener('pointerup',()=>{drag=null});header.addEventListener('lostpointercapture',()=>{drag=null});
 run(refresh);schedule();
}
const css=document.createElement('style');css.textContent='#mb-livekit-panel{position:fixed;top:var(--mb-lk-top,105px);right:12px;z-index:1100;width:min(360px,calc(100vw - 16px));min-width:min(230px,calc(100vw - 16px));max-width:calc(100vw - 16px);max-height:calc(100dvh - var(--mb-lk-top,105px) - 8px);resize:both;overflow:auto;box-sizing:border-box;background:var(--panel,#182136);color:var(--ink,#fff);border:1px solid var(--line,#546579);border-radius:12px;box-shadow:0 10px 32px #0005;font:13px system-ui}#mb-livekit-panel *{box-sizing:border-box}#mb-livekit-panel [data-board-demo]{margin:0;padding:6px 9px;border-left:3px solid #20b287;font-weight:600}#mb-livekit-panel [data-admissions] summary{cursor:pointer;font-weight:700}#mb-livekit-panel [data-members]{max-height:145px;overflow:auto}#mb-livekit-panel [data-privacy]{margin:0;font-size:12px;line-height:1.45}#mb-livekit-panel [data-privacy] a{color:inherit;text-decoration:underline}#mb-livekit-panel [hidden]{display:none!important}#mb-livekit-panel header{display:flex;align-items:center;gap:6px;padding:8px;background:var(--panel,#182136);border-bottom:1px solid var(--line,#546579);touch-action:none;cursor:move;position:sticky;top:0;z-index:1}#mb-livekit-panel header strong{flex:1}#mb-livekit-panel button{background:var(--panel,#182136);color:inherit;border:1px solid var(--line,#546579);border-radius:8px;padding:6px;min-height:36px;cursor:pointer;font:inherit}#mb-livekit-panel button:disabled{opacity:.5}#mb-livekit-panel [data-start],#mb-livekit-panel [data-join]{background:#087f69;color:white}#mb-livekit-panel [data-end]{color:#e25d5d}#mb-livekit-panel .mb-lk-body{padding:10px;display:grid;gap:8px}#mb-livekit-panel p{margin:0;overflow-wrap:anywhere}#mb-livekit-panel [data-tiles]{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;max-height:40dvh;overflow:auto}#mb-livekit-panel .mb-lk-tile{background:#233047;color:#fff;aspect-ratio:4/3;overflow:hidden;border-radius:8px;position:relative;display:grid;place-items:center}#mb-livekit-panel .mb-lk-tile video{width:100%;height:100%;object-fit:contain;position:absolute}#mb-livekit-panel .mb-lk-tile span{position:absolute;bottom:4px;left:6px;padding:2px 5px;background:#101828b3;border-radius:4px}#mb-livekit-panel .mb-lk-controls{display:grid;gap:8px}#mb-livekit-panel .mb-lk-group{display:flex;flex-wrap:wrap;gap:6px}#mb-livekit-panel .mb-lk-group:not(:has(button:not([hidden]))){display:none}#mb-livekit-panel .mb-lk-group button{flex:1 1 auto}#mb-livekit-panel .mb-lk-media button[aria-pressed="true"]{background:#087f69;color:#fff}#mb-livekit-panel .mb-lk-media button[aria-pressed="false"]{border-style:dashed}#mb-livekit-panel [data-refresh]{justify-self:end;color:var(--muted,var(--ink))}#mb-livekit-panel [data-tiles]:empty{display:none}#mb-livekit-panel [data-leave]{color:#e25d5d}#mb-livekit-panel header button{min-width:36px}#mb-livekit-panel [data-members]>div{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:4px 0}#mb-livekit-panel.mb-lk-collapsed{resize:none;height:auto!important}#mb-livekit-panel.mb-lk-collapsed .mb-lk-body{display:none}@media(max-width:600px),(pointer:coarse){#mb-livekit-panel{resize:none}#mb-livekit-panel button{min-height:44px}}';
css.textContent+='#mb-livekit-panel [data-screen]:empty{display:none}#mb-livekit-panel [data-screen] video{display:block;width:100%;max-height:40dvh;object-fit:contain;background:#111827;border-radius:8px}#mb-livekit-panel [data-usage] a{color:inherit;text-decoration:underline}#mb-livekit-panel [data-stop-share]{background:#a32838;color:#fff}#mb-livekit-panel [data-screen]:not(:empty)+[data-tiles]{max-height:16dvh}#mb-livekit-panel header strong{min-width:0;overflow-wrap:anywhere}';
document.head.append(css);
window.addEventListener('resize',positionPanel);
window.addEventListener('pagehide',shutdown);
// Checking the client never constructs a Room, obtains a token or captures media.
async function checkClient(){
 const client=await sdk();
 return typeof client.Room==='function'&&!!client.RoomEvent;
}
window.mbLivekitPanel=Object.freeze({open,close:shutdown,checkClient});
})();
