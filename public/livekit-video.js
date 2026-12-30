(()=>{'use strict';
const api=()=>window.mbRoomVideo;
let measureTimer=null;
const peerModules=new Map();
// A trial call goes through Cloudflare Realtime. Everything else in this panel is common to both services.
const trial=()=>state?.provider==='cloudflare';
let panel=null,room=null,sdkPromise=null,poll=null,busy=false,epoch=0,state=null,collapsed=false,tiles=new Map(),media=new Map();
const $=sel=>panel?.querySelector(sel);
const say=msg=>{const out=$('[data-status]');if(out)out.textContent=msg;};
const connected=()=>!!room&&room.state==='connected';
// While LiveKit restores a dropped link the call is still on, so its controls stay.
const inCall=()=>connected()||!!room&&['reconnecting','signalReconnecting'].includes(room.state);
// A failed access check is not a refusal. The provider enforces revocation itself,
// so a live call survives a short outage of the board server, but not a long one.
const ACCESS_GRACE=60000;
let unverifiedSince=0,notice='';
// What went wrong with the camera's picture stays readable for a while: the regular check must not wipe it off.
let trouble='',troubleUntil=0;
// The teacher ends the lesson for everyone. A pupil who has asked to come in waits here with the chosen devices.
let preview=null,waiting=null,prompting=false,soundBlocked=false,teacherSeen=false,teacherGone=0,relayWhy='';
const TEACHER_GRACE=120000;
// The door: a pupil who is called to a lesson sees a whole screen with one large button. Nothing is switched on before
// the pupil touches it. It opens for the lesson once and gives way to the usual panel inside the call.
let door='',wish={mic:true,camera:true};
const atDoor=()=>!!panel?.hasAttribute('data-door');
const refused=e=>!api()?.available()||[400,401,403,404,409,410].includes(e?.code);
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
 return !!(connected()&&state?.canShareScreen&&
  navigator.mediaDevices?.getDisplayMedia&&(room.peer||room.localParticipant?.setScreenShareEnabled));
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
 const ok=!!state?.configured,active=!!state?.active,online=inCall(),steady=connected();
 const local=room?.localParticipant;
 if(online||state?.owner)door='';
 setDoor(!!door&&(state?ok&&active:door==='invited'));
 const here=atDoor();
 $('[data-privacy]').hidden=!(state?.cloud&&ok&&!online);
 $('[data-carrier]').textContent=trial()?'Пробний відеозв’язок забезпечує Cloudflare.':state?.direct?'Удвох відео йде прямо між браузерами, інакше через LiveKit Cloud.':'Відеозв’язок забезпечує LiveKit Cloud.';
 const report=$('[data-report]'),u=active&&trial()?state.usage:!active&&state?.trial?state.lastCall:null;
 report.hidden=!u;
 if(u)report.textContent=(active?'Пробна зустріч':'Остання пробна зустріч')+': '+u.minutes+' хв, учасників '+u.people+', трафік '+(u.bytes/1e9).toLocaleString('uk-UA',{minimumFractionDigits:3,maximumFractionDigits:3})+' ГБ';
 if(!online||!state?.owner)$('[data-quality]').hidden=true;
 $('[data-board-demo]').hidden=!state?.boardDemo;
 for(const [key,show,enabled] of [
  ['start',!!state?.owner&&ok&&!active&&!state?.stopping,!busy],
  ['trial',!!state?.owner&&!!state?.trial&&!active&&!state?.stopping,!busy],
  // In the call the red button already ends the lesson, so this one is for a teacher outside of it.
  ['end',!!state?.owner&&(active&&!room||state?.stopping),!busy],
  ['join',ok&&active&&!online&&!waiting,!busy&&!room],['quiet',ok&&active&&!online&&!waiting&&!preview&&!here,!busy&&!room],
  ['leave',!!room,!busy||!!room],
  // During a reconnect media can only be switched off.
  ['mic',online||!!preview||here,!busy&&!waiting&&(!!preview||here||steady||!!local?.isMicrophoneEnabled)],['camera',online||!!preview||here,!busy&&!waiting&&(!!preview||here||steady||!!local?.isCameraEnabled)],
  ['check',ok&&!room&&!preview&&!waiting&&!state?.stopping,!busy],
  ['share',canShare()||online&&!!local?.isScreenShareEnabled,!busy],['sound',online&&soundBlocked,!busy],['refresh',true,!busy]
 ]){
  const el=$('[data-'+key+']');el.hidden=!show;el.disabled=!enabled;
 }
 panel.toggleAttribute('data-online',online);panel.toggleAttribute('data-preview',!!preview&&!room);
 $('[data-level]').hidden=!preview||!!room;$('[data-self]').hidden=!preview?.camera;
 // Make-up is for the teacher: pupils may be children.
 if(state){$('[data-dress]').hidden=!state.owner;window.mbCamera?.offer(!!state.owner)}
 const back=$('[data-background]');back.hidden=!online&&!preview;if(preview&&!back.seen&&!here){back.seen=true;back.open=true}
 $('[data-join]').textContent=state?.owner?'Повернутися у відеоурок':here?busy&&state?'Приєднуємося…':'Приєднатися до відеоуроку':'Увійти у відеоурок';
 $('[data-check]').textContent=here?'Показати мене':'Перевірити камеру й мікрофон';
 panel.toggleAttribute('data-waiting',here&&(!!waiting||busy));
 $('[data-leave] span').textContent=state?.owner?'Кінець':'Вийти';
 $('[data-leave]').setAttribute('aria-label',state?.owner?'Завершити відеоурок для всіх':'Вийти з відеоуроку');
 $('[data-leave]').title=$('[data-leave]').getAttribute('aria-label');
 const now=(state?.members||[]).filter(m=>m.online!==false).map(m=>m.alias||m.number||m.label);
 const entry=$('[data-entry]');
 entry.hidden=!ok||online||!!waiting||!!state?.stopping||!active&&!state?.owner;
 entry.textContent=(state?.owner&&!active?now.length?'Запрошені: '+now.join(', ')+'. ':'Учні отримають запрошення на свою дошку. ':'')+(preview?'Увійдете так, як налаштували тут.':here&&!(wish.mic&&wish.camera)?wish.mic?'Увійдете зі звуком, але без камери.':wish.camera?'Увійдете з камерою, але без звуку.':'Увійдете без камери й звуку.':'Камера й мікрофон увімкнуться одразу.');
 const set=room?{mic:local?.isMicrophoneEnabled,camera:local?.isCameraEnabled}:preview||(here?wish:{}),{mic,camera}=set;
 markControl('mic',mic,mic?'Вимкнути мікрофон':'Увімкнути мікрофон');
 markControl('camera',camera,camera?'Вимкнути камеру':'Увімкнути камеру');
 const sharing=!!room?.localParticipant?.isScreenShareEnabled;
 markControl('share',sharing,sharing?'Зупинити показ екрана':'Показати екран');
 $('[data-share] span').textContent=sharing?'Стоп':'Екран';
 const close=$('[data-close]');
 close.title=room?state?.owner?'Завершити відеоурок і закрити панель':'Вийти з відеоуроку й закрити панель':'Закрити відеопанель';
 close.setAttribute('aria-label',close.title);
 updateParticipants();
 $('[data-stop-share]').hidden=!sharing||!collapsed;
 $('[data-usage]').hidden=!(state?.owner&&state?.cloud&&!trial())||online;
 $('[data-backup]').hidden=!!room||!state?.owner||!window.mbGoogleMeet?.available?.();
 renderRoster();
}
function setDoor(on){
 if(on===atDoor())return;
 panel.toggleAttribute('data-door',on);
 for(const [name,value] of [['role','dialog'],['aria-modal','true']])on?panel.setAttribute(name,value):panel.removeAttribute(name);
 if(on)collapsed&&collapse(false);
 (on?$('[data-stage]'):panel).append($('.mb-lk-controls'));
 if(on){
  // The board puts the focus on the first field of a dialog, which would raise the keyboard of a phone.
  panel.tabIndex=-1;panel.focus({preventScroll:true});
  const input=$('[data-name] input'),me=api()?.me?.();
  $('[data-name]').hidden=!me;input.value=me?.alias||'';
 }
}
// The name typed at the door reaches the teacher before the pupil comes in. A lost request does not hold up the lesson.
async function introduce(){
 const input=$('[data-name] input'),me=api()?.me?.(),name=input.value.trim().replace(/ +/g,' ');
 if(!atDoor()||!me||name===(me.alias||''))return true;
 try{await api().introduce(name);return true}
 catch(e){if(!e?.wrongName)return true;say(e.message);input.focus();return false}
}
let accessTimer;
function refreshAccess(){
 if(!panel||!state?.owner)return;
 clearTimeout(accessTimer);
 const host=panel;
 accessTimer=setTimeout(async()=>{
  if(host!==panel)return;
  if(busy){refreshAccess();return}
  const expected=state;
  try{
   const next=await api().request('video-state');
   if(host!==panel||expected!==state||busy||!next.owner||next.generation!==expected.generation)return;
   state={...expected,members:next.members};renderRoster();
  }catch{} // The regular meeting poll retries and checks access.
 },180);
}
function writeButton(member,write,compact=false){
 const button=document.createElement('button');
 button.type='button';button.dataset.boardWrite=write?'editor':'viewer';
 const action=write?'Дозволити писати':'Лише перегляд';
 button.title=action+' · '+member.number;
 button.setAttribute('aria-label',button.title);
 if(compact){
  button.dataset.tileWrite='';
  button.innerHTML=icon(write?'pencil':'eye');
 }else button.textContent=action;
 button.disabled=busy;
 button.onclick=()=>{
  if(!button.isConnected||!state?.owner||!state.members?.some(m=>m.id===member.id))return;
  const host=panel;
  run(async()=>{
   await api().setWriting(member.id,write);
   if(panel!==host)return;
   const next=await api().request('video-state');
   if(panel!==host||next.generation!==state?.generation||!next.owner)return;
   state={...state,members:next.members};
   const current=state.members?.find(m=>m.id===member.id);
   say(current?.canEdit===write?(member.alias||member.number)+(write?' може писати.':' має лише перегляд.'):'Перевірте поточний доступ у списку учасників.');
  });
 };
 return button;
}
// The teacher sees the name of a pupil. The number takes its place while the teacher shows the screen or hides the names.
function memberName(m){
 const out=document.createDocumentFragment(),number=document.createElement('span');
 if(m.alias){const alias=document.createElement('bdi');alias.dataset.privateName='';alias.textContent=m.alias;out.append(alias)}
 number.dataset.number='';number.textContent=m.number||'Учасник';out.append(number);
 return out;
}
function renameButton(m){
 const b=document.createElement('button');b.type='button';b.dataset.rename='';b.disabled=busy;
 b.title='Перейменувати';b.setAttribute('aria-label','Перейменувати · '+(m.alias||m.number));b.innerHTML=icon('pencil');
 b.onclick=()=>run(async()=>{const name=await api().rename(m.id,m.alias||'');if(name!==undefined){refreshAccess();say(name?'Нове ім’я: '+name:'Ім’я прибрано.')}});
 return b;
}
const shownName=p=>p.name==='Власник'?'Учитель':p.name||'Учасник';
function tileName(el,member){
 const key=member?JSON.stringify([member.alias,member.number]):'';
 const pen=el.querySelector('.mb-lk-name [data-rename]');if(pen)pen.disabled=busy;
 if((el.nameKey||'')===key)return;
 el.nameKey=key;pen?.remove();
 const name=member?.alias||shownName(el.participant),box=el.querySelector('.mb-lk-name>bdi');
 if(member){
  box.replaceChildren(memberName(member));
  if(api()?.rename)box.after(renameButton(member));
 }else box.textContent=name;
 const face=el.querySelector('[data-avatar]');face.textContent=initial(name);
}
const initial=name=>name.match(/^Учасник (\d+)$/)?.[1]||name.charAt(0).toUpperCase();
function tileAccess(el){
 const member=state?.owner&&state.members?.find(m=>m.videoIdentity&&m.videoIdentity===el.participant.identity);
 if(!el.hasAttribute('data-local'))tileName(el,member&&typeof member.number==='string'?member:null);
 const previous=el.querySelector('[data-tile-write]');
 const enabled=!!(member&&typeof member.canEdit==='boolean'&&api()?.setWriting);
 const key=enabled?[member.id,member.canEdit,member.requested].join('/'):'';
 if(previous&&el.accessKeyValue===key){previous.disabled=busy;return}
 previous?.remove();el.accessKeyValue=key;
 el.toggleAttribute('data-wants-write',!!member?.requested);
 if(enabled)el.append(writeButton(member,!member.canEdit,true));
}
function renderRoster(){
 const box=$('[data-admissions]'),list=$('[data-roster]');
 for(const el of tiles.values())tileAccess(el);
 nameScreens();
 const people=state?.owner?[...(state.members||[])].sort((a,b)=>Number(!!b.requested)-Number(!!a.requested)||Number(!!b.online)-Number(!!a.online)):[];
 const board=!!(state?.owner&&api()?.setWriting&&(people.some(m=>typeof m.canEdit==='boolean')||!people.length));
 const waiting=people.filter(m=>m.requested).length;
 box.hidden=!state?.owner||!board&&!state.active;
 box.querySelector('summary').textContent=board?'Учасники · '+people.length+(waiting?' · Запити '+waiting:''):'Допуск до відео';
 if(waiting>Number(box.dataset.pending||0)){box.open=true;list.scrollTop=0}
 box.dataset.pending=String(waiting);
 const seen=new Set(tiles.keys());
 const stamp=JSON.stringify([state?.active,state?.generation,board,people,inCall()&&[...seen]]);
 if(list.stamp===stamp){for(const b of list.querySelectorAll('button'))b.disabled=busy;return}
 list.stamp=stamp;list.replaceChildren();
 for(const m of people){
  const row=document.createElement('div'),name=document.createElement('strong');
  const access=board&&typeof m.canEdit==='boolean';
  if(access){
   row.dataset.boardRow='';row.toggleAttribute('data-requested',!!m.requested);
   name.append(memberName(m));if(api()?.rename)name.append(renameButton(m));
   const info=document.createElement('small');
   info.textContent=(m.online===false?'Неактивний · ':'')+(m.requested?'Просить писати':m.canEdit?'Може писати':'Лише перегляд');
   row.append(name,info);
   if(!m.canEdit)row.append(writeButton(m,true));
   if(m.requested||m.canEdit)row.append(writeButton(m,false));
  }else{
   name.textContent=m.label||'Учасник';row.append(name);
  }
  if(state.active){
   const group=document.createElement('div'),button=document.createElement('button');
   group.dataset.members='';button.type='button';button.disabled=busy;
   if(access){
    const where=document.createElement('small');
    where.textContent=m.asks?'Просить у відеоурок':!m.allowed?'Не у відеоуроці':seen.has(m.videoIdentity)?'У відеоуроці':'Ще не увійшов у відео';
    group.append(where);
   }
   button.textContent=m.allowed?'Прибрати з відео':'Впустити у відео';
   button.setAttribute('aria-label',(m.allowed?'Від’єднати від відео':'Допустити до відео')+' · '+(m.number||m.label||'Учасник'));
   button.onclick=()=>run(async()=>{
    const host=panel,generation=state?.generation;
    if(m.allowed&&!state.cloud&&window.mbDialogs?.confirm&&!await window.mbDialogs.confirm('Відкликання доступу завершить цей відеодзвінок для всіх. Дошка залишиться відкритою. Продовжити?'))return;
    if(host!==panel||generation!==state?.generation)return;
    if(await changeState('video-admit',{id:m.id,allowed:!m.allowed}))say(m.allowed?(state.active?'Доступ учасника до відеозустрічі відкликано.':'Відеозустріч завершено для всіх. Почніть нову зустріч за потреби.'):'Учасник тепер може увійти у відеоурок.');
   });
   group.append(button);row.append(group);
  }
  list.append(row);
 }
 if(!people.length)list.textContent='Учасники з’являться після входу до спільної дошки.';
}
function clearMedia(){
 for(const track of media.keys())detach(track);
 tiles.clear();$('[data-tiles]')?.replaceChildren();$('[data-audio]')?.replaceChildren();
}
function tile(p,local=false){
 if(!panel||!p)return null;
 let el=tiles.get(p.identity);if(el)return el;
 el=document.createElement('div');el.className='mb-lk-tile';el.participant=p;el.toggleAttribute('data-local',local);
 el.innerHTML='<span data-avatar aria-hidden="true"></span><span class="mb-lk-name"><span data-muted-mark aria-label="Мікрофон вимкнено">'+icon('mic')+'</span><bdi></bdi></span>';
 const name=local?'Ви':shownName(p);
 el.querySelector('bdi').textContent=name;
 el.querySelector('[data-avatar]').textContent=initial(name);
 tiles.set(p.identity,el);$('[data-tiles]').append(el);tileAccess(el);updateParticipants();return el;
}
// A browser may refuse to play sound before a tap. The next tap anywhere then turns it on.
function listen(el){Promise.resolve(el.play?.()).catch(e=>{if(e?.name==='NotAllowedError'&&el.isConnected){soundBlocked=true;render()}})}
async function unblockSound(){
 if(!soundBlocked||!room)return;
 try{await room.startAudio();soundBlocked=false;render()}catch{}
}
document.addEventListener('pointerup',unblockSound,true);
function attach(track,p,local=false){
 if(!panel||!track||media.has(track)||local&&track.kind==='audio')return;
 const el=track.attach();el.autoplay=true;
 if(track.kind==='video'){
  el.playsInline=true;el.muted=local;
  if(track.source==='screen_share'){
   el.dataset.screen=p.identity;
   el.toggleAttribute('data-own',local);
   el.setAttribute('aria-label',local?'Ваш екран':'Екран учасника');
   $('[data-screen]').append(el);
  }else{tile(p,local)?.prepend(el);if(local)setTimeout(showSelf)}
 }
 else if(track.kind==='audio'){$('[data-audio]').append(el);listen(el);}
 else {track.detach(el);el.remove();return}
 media.set(track,el);
 if(el.dataset.screen){
  showScreens();
  if(!local){
   if(teacherIs(p))yieldScreen();
   // The teacher has asked to see this screen, so it opens large at once, unless it was made small a moment ago.
   if(state?.owner&&!(shrunk?.id===p.identity&&Date.now()-shrunk.at<20000)){if(collapsed)collapse(false);enlarge(true)}
  }
 }
}
function detach(track){
 const el=media.get(track);if(!el)return;
 if(el.dataset.screen&&document.fullscreenElement===el.parentElement)document.exitFullscreen().catch(()=>{});
 if(big?.track===track)enlarge(false);
 if(shrunk&&shrunk.id===el.dataset.screen)shrunk.at=Date.now();
 try{track.detach(el)}catch{}el.remove();media.delete(track);
 if(el.dataset.screen)showScreens();
}
const teacherIs=p=>!!(p.teacher||p.name==='Власник');
// Everybody in the call may show a screen. One is seen at a time: the newest of the others, otherwise the own one.
let big=null,shrunk=null;
const otherScreen=()=>[...media].filter(([,el])=>el.dataset.screen&&!el.hasAttribute('data-own')).at(-1);
function showScreens(){
 const all=[...media].filter(([,el])=>el.dataset.screen),top=otherScreen()||all.at(-1);
 for(const [,el] of all)el.hidden=el!==top?.[1];
 if(!panel)return;
 $('[data-enlarge]').hidden=!otherScreen();
 // When two are shown at once, the large picture goes on with the one that is left.
 if(big&&top&&big.track!==top[0]&&otherScreen()){enlarge(false);enlarge(true)}
 nameScreens();
}
function nameScreens(){
 const id=otherScreen()?.[1].dataset.screen,member=id&&state?.owner&&state.members?.find(m=>m.videoIdentity===id);
 const person=tiles.get(id)?.participant,key=id?JSON.stringify([id,member?.alias,member?.number,person?.name]):'';
 for(const out of [$('[data-screen-name]'),big?.box.querySelector('[data-screen-name]')]){
  if(!out||out.key===key)continue;
  out.key=key;out.hidden=!id;out.textContent='Екран: ';
  const name=document.createElement('bdi');
  if(member&&typeof member.number==='string')name.append(memberName(member));else name.textContent=person?shownName(person):'Учасник';
  out.append(name);
 }
}
// The large picture lies over the board and leaves the toolbar, the call and the notices of the lesson in sight.
function enlarge(on){
 if(!on){
  if(!big)return;
  const {box,track,video}=big;big=null;
  if(document.fullscreenElement===box)document.exitFullscreen().catch(()=>{});
  try{track.detach(video)}catch{}box.remove();panel?.removeAttribute('data-large-screen');return;
 }
 const shown=otherScreen();if(big||!panel||!shown)return;
 const box=document.createElement('section'),video=shown[0].attach();
 video.autoplay=video.playsInline=video.muted=true;
 box.id='mb-livekit-screen';box.setAttribute('aria-label','Екран учасника');
 box.innerHTML='<header><strong data-screen-name></strong><button type="button" data-small>'+icon('small')+'<span>Зменшити</span></button><button type="button" data-whole title="На весь екран" aria-label="На весь екран">'+icon('full')+'</button></header>';
 box.append(video);video.play?.().catch(()=>{});
 box.querySelector('[data-small]').onclick=()=>{shrunk={id:shown[1].dataset.screen,at:Date.now()};enlarge(false)};
 const whole=box.querySelector('[data-whole]');whole.hidden=!document.fullscreenEnabled;
 whole.onclick=()=>fullScreen(box);
 big={box,video,track:shown[0]};panel.setAttribute('data-large-screen','');
 document.body.append(box);nameScreens();positionPanel();
}
async function fullScreen(box){
 try{
  if(document.fullscreenElement===box)await document.exitFullscreen();
  else if(box.querySelector('video:not([hidden])'))await box.requestFullscreen();
 }catch{say('Повноекранний режим недоступний.')}
}
// The teacher's screen comes first: a pupil who is showing one stops.
function yieldScreen(){
 const p=room?.localParticipant;if(state?.owner||!p?.isScreenShareEnabled)return;
 Promise.resolve(p.setScreenShareEnabled(false)).then(()=>{if(panel){render();say('Екран показує вчитель, тому ваш показ зупинено.')}},()=>{});
}
function screenTaken(){
 const id=!state?.owner&&otherScreen()?.[1].dataset.screen;if(!id)return '';
 const p=tiles.get(id)?.participant;
 return (p&&teacherIs(p)?'Зараз екран показує вчитель':'Зараз екран показує інший учень')+'. Свій можна показати після нього.';
}
function removeParticipant(p){
 for(const pub of p.trackPublications?.values?.()||[])if(pub.track)detach(pub.track);
 for(const [track,el] of media)if(el.dataset.screen===p.identity||el.parentElement===tiles.get(p.identity))detach(track);
 tiles.get(p.identity)?.remove();tiles.delete(p.identity);updateParticipants();
}
function disconnect(){const old=room;room=null;soundBlocked=false;teacherSeen=false;teacherGone=0;epoch++;clearInterval(measureTimer);clearMedia();if(old)Promise.resolve(old.disconnect()).catch(()=>{});render();}
function shutdown(){endPreview();shrunk=null;trouble='';door='';wish={mic:true,camera:true};clearTimeout(accessTimer);releaseDock();clearTimeout(poll);poll=null;notice='';unverifiedSince=0;disconnect();waiting=null;panel?.remove();panel=null;state=null;busy=false;collapsed=false;window.dispatchEvent(new Event('mb-call-panel'));document.querySelector('#mb-livekit-open')?.setAttribute('aria-expanded','false');}
function description(){
 if(state?.stopping)return 'Завершення відеозустрічі не підтверджено. Власник може повторити дію.';
 if(!state?.configured)return 'Відеозв’язок ще не налаштовано на сервері.';
 if(!state.active)return notice||(state.owner?'Відеоурок ще не почався.':'Учитель ще не почав відеоурок.');
 if(waiting)return 'Чекаємо, поки вчитель вас впустить…';
 if(!state.allowed)return notice||'Почався відеоурок. Учитель підтвердить ваш вхід.';
 if(connected())return 'Ви у відеозустрічі.';
 if(inCall())return 'Відновлюємо відеозв’язок…';
 return notice||(atDoor()?'':'Можна увійти.');
}
// The reason for a drop matters only while the same meeting can be rejoined.
function accept(next){
 if(state&&(!!state.active!==!!next.active||!!state.allowed!==!!next.allowed||state.generation!==next.generation))notice='';
 state=next;relayWhy=next.relayWhy||'';
 if(waiting&&(!next.active||next.generation!==waiting.generation))waiting=null;
 else if(waiting&&next.allowed)admitted(waiting);
 else if(waiting&&!next.asked){waiting=null;notice='Учитель поки не впустив вас. Можна попросити ще раз.';}
}
async function changeState(action,fields){
 const host=panel;if(!host)return false;
 const next=await api().request(action,{...fields,generation:state?.generation});
 if(host!==panel)return false;
 accept(next);
 if(room&&(!next.active||!next.allowed||!next.configured))disconnect();
 return true;
}
async function refresh(){
 const host=panel,old=state;
 let next;
 try{
  const peer=room?.peer,sent=peer?.attempt;
  next=await api().request('video-state',sent?{attempt:sent,received:await peer.received()}:{});
  // A repair enters the call anew, and an answer about the previous entry says nothing.
  if(next.replaced&&room?.peer?.attempt!==sent)next={...next,replaced:false,people:undefined};
 }
 catch(e){
  if(host!==panel)return;
  if(room&&inCall()&&!refused(e)){
   unverifiedSince||=Date.now();
   if(Date.now()-unverifiedSince<ACCESS_GRACE)throw Error('Сервер дошки тимчасово не відповідає. Відеозустріч триває.');
  }
  unverifiedSince=0;
  state=null;if(room)disconnect();else render();
  throw Error('Не підтверджено доступ до відеозв’язку. Спробуйте оновити.');
 }
 if(host!==panel)return;
 unverifiedSince=0;
 if(old!==state)return;
 const wasIn=!!room||!!waiting,wasAtDoor=atDoor()&&!!old;
 accept(next);
 // The teacher has ended the lesson: camera and microphone go off here too, and the board gets its place back.
 if((wasIn||wasAtDoor)&&!next.owner&&!next.active){finished(wasIn?'Учитель завершив відеоурок. Камеру й мікрофон вимкнено.':'Учитель завершив відеоурок.');return true;}
 if(room&&(!next.configured||!next.active||!next.allowed||old?.generation!==next.generation||old?.cloudUrl!==next.cloudUrl))disconnect();
 if(room?.peer&&next.replaced){disconnect();notice=ELSEWHERE;}
 if(room?.direct&&next.direct===false)moveToServer(room);
 else room?.accept?.(next.people);
 watchTeacher();
 if(!panel)return true;
 render();say(trouble&&Date.now()<troubleUntil?trouble:description());
 return true;
}
function finished(message){shutdown();api()?.tell?.(message);}
// A teacher who closes the page without ending the lesson must not leave a pupil's camera on. A reload is fine.
function watchTeacher(){
 if(!room||state?.owner)return;
 const here=[...tiles.values()].some(el=>!el.hasAttribute('data-local')&&teacherIs(el.participant));
 if(here){teacherSeen=true;teacherGone=0;return}
 if(!teacherSeen)return;
 teacherGone||=Date.now();
 if(Date.now()-teacherGone>TEACHER_GRACE)finished('Учитель вийшов з відеоуроку. Камеру й мікрофон вимкнено.');
}
const ELSEWHERE='Ви приєдналися до цієї зустрічі в іншій вкладці або на іншому пристрої.';
// Names follow DisconnectReason in the packaged LiveKit SDK.
function dropMessage(reason){
 const why=window.LivekitClient?.DisconnectReason?.[reason];
 if(why==='DUPLICATE_IDENTITY')return ELSEWHERE;
 if(why==='PARTICIPANT_REMOVED')return 'Вас від’єднано від відеозустрічі.';
 if(why==='ROOM_DELETED'||why==='ROOM_CLOSED')return 'Відеозустріч завершено.';
 return 'Відеозв’язок перервався. Увійдіть ще раз, щоб повернутися.';
}
function mediaError(kind,e){
 if(kind==='share')return 'Браузер не змінив показ екрана. Перевірте дозвіл або повторіть вибір вікна.';
 const camera=kind==='camera';
 if(e?.name==='NotAllowedError'||e?.name==='SecurityError')return 'Браузер заборонив '+(camera?'камеру':'мікрофон')+'. Дозвольте доступ у налаштуваннях сайту біля адреси й повторіть.';
 if(e?.name==='NotFoundError'||e?.name==='OverconstrainedError')return (camera?'Камеру':'Мікрофон')+' не знайдено. Підключіть пристрій і повторіть.';
 if(e?.name==='NotReadableError'||e?.name==='AbortError')return (camera?'Камера зайнята':'Мікрофон зайнятий')+' іншою програмою. Закрийте її та повторіть.';
 return 'Перевірте доступ до камери й мікрофона в браузері.';
}
async function run(fn){
 if(busy||!panel)return;const host=panel;busy=true;render();
 try{await fn();}catch(e){if(host===panel){say(e?.message||'Не вдалося виконати дію.');if(e?.limit)window.mbSupport?.offer($('[data-status]'),e.message)}}
 finally{if(host===panel){busy=false;render()}}
}
function schedule(){
 clearTimeout(poll);const host=panel;if(!host)return;
 poll=setTimeout(async()=>{if(host!==panel)return;if(!busy||prompting){try{await refresh()}catch(e){if(host===panel)say(e.message);}}if(host===panel)schedule();},10000);
}
function loadPeer(file,name){
 if(window[name])return Promise.resolve(window[name]);
 if(!peerModules.has(name))peerModules.set(name,new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  const fail=()=>{script.remove();reject(Error('Модуль відеозв’язку не завантажився. Спробуйте ще раз.'))};
  script.src=file;script.onload=()=>window[name]?resolve(window[name]):fail();script.onerror=fail;document.head.append(script);
 }).catch(e=>{peerModules.delete(name);throw e}));
 return peerModules.get(name);
}
function nativeTrack(track,kind){
 return {kind:track.kind,native:track,source:kind==='screen'?'screen_share':kind,
  attach(){const el=document.createElement(track.kind==='video'?'video':'audio');el.srcObject=new MediaStream([track]);return el},
  detach(el){el.srcObject=null}};
}
// Calls without LiveKit: straight to the other browser, or the trial through Cloudflare.
async function joinPeer(direct){
 const host=panel,start=++epoch,generation=state?.generation;
 notice='';unverifiedSince=0;say('Підключення…');
 const module=await (direct?loadPeer('./direct-peer.js','mbDirectPeer'):loadPeer('./realtime-peer.js','mbRealtimePeer'));if(host!==panel||start!==epoch||generation!==state?.generation)return;
 const people=new Map(),remote=new Map(),own=new Map();let r;
 const me={identity:'peer-local',name:'Ви'};
 const peer=module.create({request:(action,fields)=>api().request(action,fields),generation,
  onTrack:(track,about)=>{
   const p=people.get(about.person);if(room!==r||!p)return;
   const old=remote.get(about.id);if(old)detach(old);
   const t=nativeTrack(track,about.kind);remote.set(about.id,t);attach(t,p);
   media.get(t)?.play?.().catch(()=>{if(room===r&&track.kind==='audio')say('Натисніть «Увімкнути звук», щоб чути учасників.')});
  },
  onEnd:id=>{const t=remote.get(id);remote.delete(id);if(t)detach(t);},
  onLocal:(track,kind)=>{
   if(room!==r)return;
   const old=own.get(kind);own.delete(kind);if(old)detach(old);
   if(track){const t=nativeTrack(track,kind);own.set(kind,t);attach(t,me,true);}
   render();
  },
  onChange:()=>{if(room===r){render();say(description());}},
  onMic:(id,on)=>{const p=people.get(id);if(p&&room===r){p.isMicrophoneEnabled=on;updateParticipants();}},
  ask:()=>{if(room===r)refreshCall();},
  onSpeaking:ids=>{for(const [id,el] of tiles)el.toggleAttribute('data-speaking',room===r&&ids.has(id));},
  onLost:message=>{if(room===r){disconnect();notice=message;render();say(message);}}
 });
 r={peer,direct,get state(){return peer.state},
  localParticipant:{identity:me.identity,get isCameraEnabled(){return peer.camera},get isMicrophoneEnabled(){return peer.mic},get isScreenShareEnabled(){return peer.screen},
   setCameraEnabled:peer.setCamera,setMicrophoneEnabled:peer.setMic,setScreenShareEnabled:peer.setScreen},
  disconnect(){peer.silence();return peer.leave()},
  startAudio:()=>Promise.all([...media.values()].filter(el=>el.tagName==='AUDIO').map(el=>el.play())),
  // The server lists who is in the call and what each of them sends.
  accept(list){
   if(!Array.isArray(list))return;
   const now=new Set(list.map(p=>p.id));
   for(const [id,p] of people)if(!now.has(id)){people.delete(id);removeParticipant(p);}
   for(const p of list){
    if(!people.has(p.id))people.set(p.id,{identity:p.id,name:p.name,teacher:p.owner===true});
    if(!direct)people.get(p.id).isMicrophoneEnabled=p.mic;
    tile(people.get(p.id));
   }
   peer.sync(list);updateParticipants();
  }};
 room=r;
 try{
  const here=await peer.join();
  if(host!==panel||room!==r||start!==epoch){await peer.leave();return}
  if(here===false){disconnect();return joinServer();}
  tile(me,true);await refresh();measure();
  // Ready in case the networks let no direct connection through.
  if(direct)sdk().catch(()=>{});
  say(description());
 }catch(e){if(room===r)disconnect();throw Error('Не вдалося підключити відеозв’язок. Перевірте мережу.');}
}
// The teacher sees the same numbers for both services, to compare them by more than an impression.
function measure(){
 clearInterval(measureTimer);
 const r=room;let lost=0,all=0;
 measureTimer=setInterval(async()=>{
  if(room!==r||!panel){clearInterval(measureTimer);return}
  if(!state?.owner)return;
  const reports=await Promise.all(r.peer?r.peer.reports():[...media.keys()].map(t=>t.getRTCStatsReport?.())).catch(()=>[]);
  if(room!==r||!panel)return;
  let delay,width=0,height=0,l=0,n=0;
  for(const report of reports)for(const row of report?.values?.()||[]){
   if(row.type==='candidate-pair'&&row.nominated&&row.currentRoundTripTime!==undefined)delay=row.currentRoundTripTime*1000;
   if(row.type==='inbound-rtp'){
    l+=row.packetsLost||0;n+=(row.packetsLost||0)+(row.packetsReceived||0);
    if(row.frameWidth>width){width=row.frameWidth;height=row.frameHeight}
   }
  }
  const share=n>all?Math.max(0,l-lost)/(n-all)*100:0;lost=l;all=n;
  const out=$('[data-quality]');out.hidden=delay===undefined;
  out.textContent=(r.direct?'Напряму. ':r.peer?'':'Через LiveKit'+(relayWhy.startsWith('network')?' (мережа не дала з’єднатися напряму)':relayWhy==='group'?' (учасників більше двох)':'')+'. ')+'Затримка '+Math.round(delay||0)+' мс, втрати '+share.toLocaleString('uk-UA',{maximumFractionDigits:1})+' %'+(width?', відео '+width+'×'+height:'');
 },5000);
}
async function join(){
 if(trial())return joinPeer(false);
 if(state?.direct&&window.RTCPeerConnection)return joinPeer(true);
 return joinServer();
}
// A direct call that cannot go on continues through LiveKit, with the same devices switched on.
async function moveToServer(r){
 if(room!==r||r.moving)return;
 r.moving=true;const host=panel,generation=state?.generation;
 while(busy&&host===panel)await new Promise(done=>setTimeout(done,100));
 if(host!==panel||room!==r||generation!==state?.generation)return;
 await run(async()=>{
  const kept=r.peer.handOver(),taken=new Set();
  try{
   disconnect();say('Підключаємо через сервер…');
   await joinServer();
   const now=room,p=now?.localParticipant;if(!p||host!==panel||!connected())return;
   const publish=async(kind,source)=>{
    const track=kept[kind];if(track?.readyState!=='live')return false;
    const sent=await p.publishTrack(track,{source}).catch(()=>null);
    if(!sent||room!==now)return false;
    taken.add(track);if(kind==='camera')now.ownCamera=sent.track||track;
    return true;
   };
   const [mic,camera]=await Promise.all([publish('mic','microphone'),publish('camera','camera'),publish('screen','screen_share')]);
   if(room!==now)return;
   if(kept.mic&&!mic)await p.setMicrophoneEnabled(true);
   if(kept.camera&&!camera)await setCamera(now,true);
   render();say(description());
  }finally{for(const track of [kept.mic,kept.camera,kept.screen])if(track&&!taken.has(track))track.stop();}
 });
}
async function joinServer(){
 const start=++epoch,host=panel;
 notice='';unverifiedSince=0;
 say('Підключення…');
 const LK=await sdk();
 if(start!==epoch||host!==panel)return;
 const data=await api().request('video-token',{generation:state?.generation});
 if(start!==epoch||host!==panel)return;
 if(!trustedEndpoint(data.url)||typeof data.token!=='string'||!data.token||data.generation!==state?.generation)throw Error('Не підтверджено параметри відеозустрічі.');
 const r=new LK.Room({
  // Twice the size of the small window: otherwise the smallest and blurred version would be chosen for it.
  adaptiveStream:{pixelDensity:Math.max(2,Math.min(3,window.devicePixelRatio||1))},dynacast:true,
  // LiveKit still lowers the picture on a weak network. The limit keeps two cameras within the free traffic.
  publishDefaults:{videoEncoding:{maxBitrate:1200000,maxFramerate:30},...(LK.VideoPreset?{videoSimulcastLayers:[new LK.VideoPreset(320,180,160000,20),new LK.VideoPreset(640,360,700000,30)]}:{})}
 });room=r;
 const E=LK.RoomEvent;
 r.on(E.TrackSubscribed,(t,pub,p)=>{if(room===r)attach(t,p)});
 r.on(E.TrackUnsubscribed,t=>{if(room===r)detach(t)});
 r.on(E.ParticipantConnected,p=>{if(room===r)tile(p)});
 if(E.ActiveSpeakersChanged)r.on(E.ActiveSpeakersChanged,speakers=>{
  if(room!==r)return;
  const active=new Set(speakers.map(p=>p.identity));
  for(const [id,el] of tiles)el.toggleAttribute('data-speaking',active.has(id));
 });
 for(const event of [E.TrackMuted,E.TrackUnmuted])if(event)r.on(event,()=>{if(room===r)updateParticipants()});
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
 for(const event of [E.SignalReconnecting,E.Reconnecting])if(event)r.on(event,()=>{if(room===r){render();say('Відновлюємо відеозв’язок…');}});
 if(E.Reconnected)r.on(E.Reconnected,()=>{if(room===r)run(refresh);});
 r.on(E.Disconnected,reason=>{if(room===r){room=null;clearMedia();notice=dropMessage(reason);render();say(notice);}});
 try{
  await r.connect(data.url,data.token);
  if(room!==r||start!==epoch||host!==panel){await r.disconnect();return}
  tile(r.localParticipant,true);for(const p of r.remoteParticipants.values()){tile(p);for(const pub of p.trackPublications.values())if(pub.track)attach(pub.track,p)}
  measure();say(description());
 }catch{if(room===r)disconnect();throw Error('Не вдалося підключити LiveKit. Перевірте мережу.');}
}
// The browser asks for camera and microphone together, and before the call: an open question must not hold up
// the connection to the other person. The devices are let go again and taken by the call itself.
async function allowDevices(hold=false,want={mic:true,camera:true}){
 const media=navigator.mediaDevices;
 if(!media?.getUserMedia)return {mic:false,camera:false,problem:'Цей браузер не дає доступу до камери й мікрофона.'};
 const tracks=[],ask=async kinds=>{for(const t of (await media.getUserMedia(kinds)).getTracks())if(hold)tracks.push(t);else t.stop()};
 if(!want.mic||!want.camera){
  const kind=want.mic?'mic':'camera';
  try{await ask(want.mic?{audio:true}:{video:true});return {...want,tracks}}catch(e){return {mic:false,camera:false,problem:mediaError(kind,e)}}
 }
 try{await ask({audio:true,video:hold?HD.video:true});return {mic:true,camera:true,tracks}}
 catch(first){
  try{await ask({audio:true});return {mic:true,camera:false,tracks,problem:mediaError('camera',first)}}catch(second){
   if(first?.name==='NotAllowedError'&&second?.name==='NotAllowedError')return {mic:false,camera:false,problem:'Браузер заборонив камеру й мікрофон. Дозвольте їх у налаштуваннях сайту біля адреси.'};
   try{await ask({video:true});return {mic:false,camera:true,tracks,problem:mediaError('mic',second)}}catch{return {mic:false,camera:false,problem:mediaError('mic',second)}}
  }
 }
}
const HD={video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}}};
const cameraView=()=>loadPeer('./camera-view.js','mbCamera').then(view=>{view.onTrouble(message=>{trouble=message;troubleUntil=Date.now()+20000;if(panel)say(message)});if(state)view.offer(!!state.owner);return view},()=>null);
// LiveKit opens the plain camera itself. A picture with a background, or a camera that is already being checked, is given to it.
async function setCamera(r,on){
 const p=r.localParticipant;
 if(r.peer){await cameraView();return p.setCameraEnabled(on)}
 if(!on){const own=r.ownCamera;r.ownCamera=null;return own?p.unpublishTrack(own,true):p.setCameraEnabled(false)}
 const view=await cameraView();
 if(!view||view.plain&&!view.live)return p.setCameraEnabled(true);
 const track=(await view.open(HD)).getVideoTracks()[0];
 if(room!==r){track.stop();return}
 const plain=[...(p.trackPublications?.values?.()||[])].find(pub=>pub.source==='camera'&&pub.track);
 if(plain)await p.unpublishTrack(plain.track,true);
 r.ownCamera=(await p.publishTrack(track,{source:'camera'}))?.track||track;
}
// Before the lesson: the own picture, the loudness of the microphone and the background. Nobody else sees or hears it.
async function startPreview(){
 const host=panel;if(room||preview)return;
 say('Дозвольте браузеру камеру й мікрофон.');prompting=true;
 let got;const view=await cameraView();
 try{got=await allowDevices(true)}finally{prompting=false}
 if(host!==panel||room||preview){for(const t of got.tracks||[])t.stop();return}
 if(!got.mic&&!got.camera)return say(got.problem);
 const p=preview={mic:got.mic,camera:got.camera,sound:null,context:null,timer:null};
 for(const t of got.tracks){
  if(t.kind==='audio')p.sound=t;
  else if(view)view.adopt(t);
  else{t.stop();p.camera=false}
 }
 hearPreview(p);render();
 let problem=got.problem;
 if(p.camera)try{await showPreview(p)}catch(e){if(preview===p){p.camera=false;problem=e.background?e.message:mediaError('camera',e)}}
 if(preview!==p)return;
 render();say(problem||'Так вас побачать. Скажіть щось: смужка має рухатися.');
}
async function showPreview(p){
 const stream=await window.mbCamera.open(HD);if(preview!==p||!p.camera){if(!room)window.mbCamera.close();return}
 const el=$('[data-self]');el.srcObject=stream;el.play?.().catch(()=>{});showSelf();
 stream.getVideoTracks()[0].onended=()=>{if(preview===p){p.camera=false;el.srcObject=null;render()}};
}
function hearPreview(p){
 const Context=window.AudioContext||window.webkitAudioContext;if(!p.sound||!Context)return;
 const c=p.context=new Context(),ear=c.createAnalyser(),data=new Uint8Array(ear.fftSize=1024);
 c.createMediaStreamSource(new MediaStream([p.sound])).connect(ear);c.resume?.().catch(()=>{});let level=0;
 p.timer=setInterval(()=>{
  if(preview!==p)return;
  ear.getByteTimeDomainData(data);let top=0;for(const v of data)top=Math.max(top,Math.abs(v-128)/128);
  // Quiet speech is already well visible.
  level=Math.max(Math.min(1,Math.sqrt(top)*1.15),level*.8);if(!p.mic||top<.012&&level<.15)level=0;
  $('[data-level] i').style.transform='scaleX('+level.toFixed(2)+')';
 },80);
}
async function togglePreview(kind){
 const p=preview;if(!p)return;
 if(kind==='mic'){
  if(!p.sound||p.sound.readyState!=='live'){
   prompting=true;let t;try{t=(await navigator.mediaDevices.getUserMedia({audio:true})).getAudioTracks()[0]}catch(e){throw Error(mediaError('mic',e))}finally{prompting=false}
   if(preview!==p){t.stop();return}
   clearInterval(p.timer);p.context?.close().catch(()=>{});p.sound=t;hearPreview(p);p.mic=true;
  }else p.mic=!p.mic;
  p.sound.enabled=p.mic;
 }else if(p.camera){p.camera=false;$('[data-self]').srcObject=null;window.mbCamera?.close()}
 else{
  p.camera=true;prompting=true;
  try{await showPreview(p)}catch(e){p.camera=false;throw Error(e.background?e.message:mediaError('camera',e))}finally{prompting=false}
 }
}
// The camera goes on into the call. Otherwise it is switched off here.
function endPreview(keepCamera=false){
 const p=preview;if(!p)return;preview=null;
 clearInterval(p.timer);p.sound?.stop();p.context?.close().catch(()=>{});if(panel)$('[data-background]').open=false;
 const el=$('[data-self]');if(el)el.srcObject=null;
 if(!keepCamera)window.mbCamera?.close();
}
async function paintBackgrounds(){
 const host=panel,view=await cameraView(),box=$('[data-choices]');if(!view||host!==panel||!box)return;
 const looks=$('[data-looks]');
 if(!looks.children.length)for(const [level,name] of view.LOOKS){
  const b=document.createElement('button');b.type='button';b.dataset.look=level;b.textContent=['Ні','Легко','Виразно'][level];b.title=name;b.setAttribute('aria-label',name);
  b.onclick=()=>run(()=>changeLook(Number(level)));looks.append(b);
 }
 for(const b of host.querySelectorAll('[data-makeup]'))b.setAttribute('aria-pressed',String(view.makeup===(b.dataset.makeup==='1')));
 for(const b of looks.children)b.setAttribute('aria-pressed',String(view.look===Number(b.dataset.look)));
 if(!box.children.length)for(const [id,name] of view.CHOICES){
  const b=document.createElement('button');b.type='button';b.dataset.choice=id;b.setAttribute('aria-label',name);b.title=name;
  b.innerHTML='<i></i><span></span>';b.lastElementChild.textContent=name;
  b.onclick=()=>{if(id==='own'&&(!window.localStorage.getItem('mb-camera-own-background')||view.choice==='own'))$('[data-own]').click();else run(()=>chooseBackground(id))};
  box.append(b);
 }
 for(const b of box.children){
  const id=b.dataset.choice,picture=await view.sample(id);
  if(picture)b.firstElementChild.style.backgroundImage='url("'+picture+'")';
  b.setAttribute('aria-pressed',String(view.choice===id));
 }
 const own=box.querySelector('[data-choice="own"]');if(view.choice==='own')own.title='Натисніть ще раз, щоб змінити картинку';
}
// The own picture, before the lesson and in it, carries «− / +». In front of a ready background it is shown so that
// the writing on the background can be read, although the person sees themselves as in a mirror.
function showSelf(){
 if(!panel)return;
 const view=window.mbCamera,home=preview&&!room?$('[data-lobby]'):$('.mb-lk-tile[data-local]'),video=home?.querySelector('video');
 if(!view||!video){panel.zoomBox?.remove();return}
 let box=panel.zoomBox;
 if(!box){
  box=panel.zoomBox=document.createElement('div');box.dataset.zoom='';box.setAttribute('role','group');box.setAttribute('aria-label','Наближення відео');
  for(const [by,name,sign] of [[-1,'Віддалити','−'],[1,'Наблизити','+']]){
   const b=document.createElement('button');b.type='button';b.dataset.by=by;b.title=name;b.setAttribute('aria-label',name);b.textContent=sign;
   b.onclick=()=>run(()=>zoomCamera(by));box.append(b);
  }
 }
 if(box.parentElement!==home)home.append(box);
 if(view.face&&view.face.previousElementSibling!==video)video.after(view.face);
 panel.toggleAttribute('data-zoomed',view.zoom!==1);
}
async function zoomCamera(by){
 const view=await cameraView();if(!view)return;
 const done=await changeCamera(view,()=>view.step(by),()=>view.step(-by));
 if(!panel)return;
 if(done===false)say(by>0?'Ближче вже не можна.':view.far?'Далі вже не можна.':'Камера далі не бачить. Із готовим фоном можна віддалити себе ще.');
 else say((view.zoom===1?'Звичайний розмір.':'Розмір '+Math.round(view.zoom*100)+' %. Картинку можна посунути.'));
}
// The camera may be checked, sent directly or sent by LiveKit. The new picture goes wherever the old one went.
async function changeCamera(view,change,undo){
 const host=panel,byLiveKit=!!room&&!room.peer&&!room.ownCamera&&!!room.localParticipant?.isCameraEnabled&&!view.live;
 trouble='';
 const track=await change(),r=room;
 if(host!==panel||track===false)return track;
 if(preview?.camera&&!r)await showPreview(preview);
 else if(r&&byLiveKit){if(!view.plain)try{await setCamera(r,true)}catch(e){await undo();throw e}}
 else if(r&&track){if(r.peer)await r.peer.swap(track);else await r.ownCamera?.replaceTrack?.(track,true)}
 showSelf();
}
async function changeLook(level){
 const host=panel,view=await cameraView();if(!view)return;const before=view.look;
 try{
  const done=await changeCamera(view,()=>view.improve(level),()=>view.improve(before));
  if(host===panel)say(done===false?'Цей пристрій не вміє покращувати відео.':level?'Вигляд покращено. Так вас бачать і інші.':'Звичайний вигляд.');
 }finally{if(host===panel)paintBackgrounds()}
}
async function changeMakeup(on){
 const host=panel,view=await cameraView();if(!view)return;const before=view.makeup;
 try{
  await changeCamera(view,()=>view.dress(on),()=>view.dress(before));
  // On a slow device the model may have failed by now, and its explanation stays.
  if(host===panel&&!(on&&view.unpainted))say(on?'Легкий мейк увімкнено. Він з’явиться за кілька секунд, і так вас бачитимуть інші.':'Без мейку.');
 }finally{if(host===panel)paintBackgrounds()}
}
async function chooseBackground(id){
 const host=panel,view=await cameraView();if(!view)return;
 if(id!=='none')say('Готуємо фон…');
 try{
  await changeCamera(view,()=>view.choose(id),()=>view.choose('none'));
  if(host===panel)say(preview&&!room?'Так вас побачать.':description());
 }finally{if(host===panel)paintBackgrounds()}
}
// One tap: devices, the lesson itself when the teacher begins it, the teacher's consent when it is needed, and the call.
async function enter(quiet=false,service={direct:!!window.RTCPeerConnection}){
 const host=panel;if(!state)await refresh();
 if(host!==panel||room||!state?.configured&&!state?.trial)return;
 if(!await introduce()||host!==panel)return;
 let devices={mic:false,camera:false};const want=atDoor()?wish:undefined;
 if(want&&!want.mic&&!want.camera)quiet=true;
 if(preview)devices={mic:preview.mic,camera:preview.camera};
 else if(!quiet){say('Дозвольте браузеру камеру й мікрофон.');prompting=true;try{devices=await allowDevices(false,want)}finally{prompting=false}}
 if(host!==panel||room)return;
 if(state?.owner&&!state.active){
  if(state.cloud&&!window.RTCPeerConnection)await sdk();
  const admit=(state.members||[]).filter(m=>m.online!==false).map(m=>m.id);
  if(host!==panel||!await changeState('video-start',{...service,admit}))return;
 }
 if(!state?.active)return say(description());
 if(!state.allowed){
  if(!await changeState('video-ask'))return;
  if(!state.allowed){waiting={...devices,generation:state.generation};render();return say(description());}
 }
 await enterWith(devices);
}
async function enterWith(devices){
 if(preview)devices={mic:preview.mic,camera:preview.camera};
 const host=panel;await join();
 const r=room,p=r?.localParticipant;if(!p||host!==panel||!connected())return;
 const problems=devices.problem?[devices.problem]:[];endPreview(devices.camera);
 for(const kind of ['mic','camera'])if(devices[kind]){
  try{kind==='mic'?await p.setMicrophoneEnabled(true):await setCamera(r,true)}catch(e){problems.push(e?.background?e.message:mediaError(kind,e))}
  if(room!==r||panel!==host){try{await p.setMicrophoneEnabled(false)}catch{}try{await setCamera(r,false)}catch{}window.mbCamera?.close();return}
 }
 render();say(problems[0]||description());
}
async function admitted(devices){
 waiting=null;const host=panel,generation=state?.generation;
 while(busy&&host===panel)await new Promise(done=>setTimeout(done,100));
 if(host===panel&&!room&&state?.allowed&&state.generation===generation)await run(()=>enterWith(devices));
}
async function toggleMedia(kind){
 if(kind==='share'&&!canShare()&&!room?.localParticipant?.isScreenShareEnabled)return;
 const host=panel,r=room,p=r?.localParticipant;
 if(!p||!inCall())return;
 const [method,enabled]=kind==='share'?['setScreenShareEnabled',p.isScreenShareEnabled]:
  kind==='camera'?['setCameraEnabled',p.isCameraEnabled]:['setMicrophoneEnabled',p.isMicrophoneEnabled];
 if(!enabled&&!connected())return;
 if(kind==='share'&&!enabled&&screenTaken())throw Error(screenTaken());
 // Mask private cursor labels before the browser can capture its first frame.
 if(kind==='share'&&!enabled)host.setAttribute('data-starting-share','');
 try{
  prompting=!enabled;
  if(kind==='share'){
   await p.setScreenShareEnabled(!enabled,{audio:false});
   // Somebody else may have begun while the browser was still asking what to show.
   if(!enabled&&room===r&&screenTaken()){await p.setScreenShareEnabled(false);say(screenTaken())}
  }
  else if(kind==='camera')await setCamera(r,!enabled);
  else await p[method](!enabled);
 }catch(e){
  // Only the trial transport words its own network failures.
  throw Error((r.peer||e?.background)&&e?.constructor===Error?e.message:mediaError(kind,e));
 }
 finally{
  prompting=false;
  // A permission prompt can outlive the panel or room. Never leave that old
  // participant's media enabled after the awaited operation completes.
  if(!enabled&&(room!==r||panel!==host))try{kind==='camera'?await setCamera(r,false):await p[method](false)}catch{}
  if(kind==='share'&&!enabled){
   if(host===panel)render();
   host.removeAttribute('data-starting-share');
  }
 }
}
// The video column and the drawing surface share a row under the current toolbar.
// Keep #wrap in place so drawing tools and docked inspectors retain their references.
let dockObserver=null,leavingPanel=null;
function positionPanel(){
 if(!panel)return;
 const bounds=document.getElementById('wrap')?.getBoundingClientRect();
 if(!bounds)return;
 const top=Math.max(0,Math.ceil(bounds.top)),bottom=Math.min(innerHeight,Math.floor(bounds.bottom));
 panel.style.top=top+'px';panel.style.height=Math.max(0,bottom-top)+'px';
 if(big)Object.assign(big.box.style,{top:top+'px',height:Math.max(0,bottom-top)+'px',left:bounds.left+'px',width:Math.max(0,Math.min(innerWidth,bounds.right)-bounds.left)+'px'});
 const badge=document.getElementById('mb311-sync-badge');
 if(badge)document.body.style.setProperty('--mb-lk-sync',Math.ceil(badge.getBoundingClientRect().height)+'px');
}
function mountDock(){
 document.body.classList.add('mb-lk-docked');
 positionPanel();
 if(typeof ResizeObserver!=='undefined'){
  dockObserver=new ResizeObserver(positionPanel);
  for(const node of document.querySelectorAll('#wrap,.bar,#mb1708-toolbar,#page-strip,#mb311-sync-badge'))dockObserver.observe(node);
 }
}
function releaseDock(){
 dockObserver?.disconnect();dockObserver=null;
 document.body.classList.remove('mb-lk-docked','mb-lk-mini');
 document.body.style.removeProperty('--mb-lk-sync');
}
function collapse(value){
 collapsed=value;
 panel.classList.toggle('mb-lk-collapsed',value);
 document.body.classList.toggle('mb-lk-mini',value);
 const button=$('[data-collapse]');
 button.setAttribute('aria-expanded',String(!value));
 button.title=value?'Розгорнути відеопанель':'Згорнути відеопанель';
 button.setAttribute('aria-label',button.title);
 render();positionPanel();
}
async function confirmExit(closePanel){
 const host=panel,meeting=room,generation=state?.generation,ends=!!meeting&&!!state?.owner;
 if(!host||leavingPanel===host)return;
 if(meeting){
  if(!window.mbDialogs?.confirm){say('Не вдалося відкрити підтвердження виходу.');return}
  leavingPanel=host;
  try{
   if(!await (api()?.confirmExit||window.mbDialogs.confirm)(ends?'Завершити відеоурок? Відео вимкнеться в усіх. Дошка залишиться відкритою.':'Вийти з відеоуроку? Камера й мікрофон вимкнуться. Дошка залишиться відкритою.'))return;
  }finally{if(leavingPanel===host)leavingPanel=null}
  if(panel!==host||room!==meeting||state?.generation!==generation)return;
 }
 if(ends){
  // The own camera goes off at once, even when the server is slow to confirm the end for the others.
  // It does not wait for an open question of the browser either, such as the choice of a screen.
  disconnect();say('Завершуємо відеоурок…');
  try{if(!await changeState('video-stop'))return}catch(e){if(panel===host)say(e.message);return}
  render();say('Відеоурок завершено.');
  if(!closePanel)return;
 }
 if(closePanel)shutdown();
 else{disconnect();say(description());}
}
const glyphs={
 pencil:'<path d="m4 15 12-12 5 5-12 12-6 1zM13 6l5 5"/>',
 eye:'<path d="M2 12Q12-3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>',
 camera:'<rect x="2.5" y="5.5" width="13" height="13" rx="2.5"/><path d="m15.5 10 6-3.5v11l-6-3.5Z"/>',
 mic:'<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6"/>',
 share:'<rect x="2" y="3" width="20" height="15" rx="3"/><path d="M8 21h8M12 14V7m-4 4 4-4 4 4"/>',
 leave:'<path fill="currentColor" stroke="none" d="M1 13Q12 3 23 13q1 1-.3 2.6l-2.1 2q-1 1-2.2.2l-3-2q-.9-.6-.6-1.6l.3-1.6a14 14 0 0 0-6.2 0l.3 1.6q.3 1-.6 1.6l-3 2q-1.1.8-2.2-.2l-2.1-2Q0 14 1 13Z"/>',
 collapse:'<path d="m14 6-6 6 6 6M4 4v16"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',
 stop:'<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/>',
 sound:'<path d="M3 9h4l5-4v14l-5-4H3zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
 refresh:'<path d="M21 11a9 9 0 1 0-2.6 7M21 5v6h-6"/>',
 people:'<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0M16 5a3.5 3.5 0 0 1 0 7M18 14q4 1 4 6"/>',
 large:'<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>',
 small:'<path d="M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7"/>',
 full:'<path d="M9 4H4v5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'
};
function icon(name){
 return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+glyphs[name]+
 (name==='mic'||name==='camera'?'<path class="mb-lk-strike" d="M2 2l20 20" stroke-width="2.7"/>':'')+'</svg>';
}
function setupControls(){
 for(const b of panel.querySelectorAll('[data-icon]')){
  const text=b.textContent;b.title=b.getAttribute('aria-label')||text;
  b.setAttribute('aria-label',b.title);
  b.innerHTML=icon(b.dataset.icon)+'<span></span>';b.lastElementChild.textContent=text;
 }
 const full=$('[data-full]');
 full.hidden=!document.fullscreenEnabled;
 full.onclick=()=>fullScreen($('[data-screen]'));
 $('[data-enlarge]').onclick=()=>{shrunk=null;enlarge(true)};
}
function markControl(key,enabled,title){
 const b=$('[data-'+key+']');
 b.setAttribute('aria-pressed',String(!!enabled));b.title=title;b.setAttribute('aria-label',title);
}
function updateParticipants(){
 if(!panel)return;
 $('[data-count]').textContent=String(tiles.size);
 $('[data-tiles]').classList.toggle('mb-lk-grid',tiles.size>2);
 for(const el of tiles.values()){
  const person=el.participant;
  const mic=el.hasAttribute('data-local')?room?.localParticipant?.isMicrophoneEnabled:person.isMicrophoneEnabled;
  el.toggleAttribute('data-muted',mic===false);
  el.querySelector('[data-muted-mark]').hidden=mic!==false;
 }
 // LiveKit keeps the last frame of a camera that was switched off. The initial of the name says more.
 for(const [track,el] of media)if(track.kind==='video'&&!el.dataset.screen)el.hidden=!!track.isMuted;
}
function open(invited=false){
 if(!api()?.available())return;
 if(panel){collapse(false);return}
 door||='open';
 panel=document.createElement('aside');panel.id='mb-livekit-panel';panel.setAttribute('aria-label','Відеозв’язок MathBoard');
 panel.innerHTML=`
  <header>
   <strong>Відеозустріч</strong><span data-head-count>${icon('people')}<span data-count>0</span></span>
   <button type="button" data-stop-share data-icon="stop" hidden>Зупинити показ</button>
   <button type="button" data-collapse data-icon="collapse" aria-expanded="true" aria-controls="mb-lk-body">Згорнути відеопанель</button>
   <button type="button" data-close data-icon="close">Закрити відеопанель</button>
  </header>
  <div class="mb-lk-body" id="mb-lk-body">
   <div data-door-head>
    <p><img src="./assets/mmco-logo.svg" alt="">MathBoard</p>
    <h2>Учитель запрошує вас на відеоурок</h2>
    <span>Ви з учителем побачите й почуєте одне одного, а дошка буде поруч.</span>
   </div>
   <div data-stage>
   <div data-lobby>${icon('camera')}<video data-self muted autoplay playsinline aria-label="Ваше відео"></video></div>
   <div data-level hidden role="img" aria-label="Гучність мікрофона">${icon('mic')}<b><i></i></b></div>
   <button type="button" data-check hidden>Перевірити камеру й мікрофон</button>
   </div>
   <div data-screen><p data-screen-name hidden></p><button type="button" data-enlarge data-icon="large" hidden>Збільшити</button><button type="button" data-full data-icon="full">На весь екран</button></div>
   <div data-tiles></div><div data-audio hidden></div>
   <div data-side>
   <label data-name>Ваше ім’я<input type="text" maxlength="24" autocomplete="given-name" placeholder="Як вас звати?"><small>Його побачить лише вчитель.</small></label>
   <p data-status role="status" aria-live="polite">Перевірка доступу…</p>
   <p data-board-demo hidden>Демонстрація дошки ввімкнена</p>
   <p data-privacy hidden><span data-carrier></span> <a href="/privacy#video" target="_blank" rel="noopener noreferrer">Як передаються дані</a></p>
   <button type="button" data-start hidden>Почати відеоурок</button>
   <button type="button" data-join hidden>Увійти у відеоурок</button>
   <button type="button" data-quiet hidden>Увійти без камери й звуку</button>
   <p data-entry hidden></p>
   <button type="button" data-later>Не зараз, залишитися на дошці</button>
   </div>
   <button type="button" data-trial hidden>Пробна зустріч через Cloudflare</button>
   <p data-report hidden></p>
   <details data-background hidden><summary>Фон і вигляд</summary><small>Покращити вигляд</small><div data-looks role="group" aria-label="Покращити вигляд"></div><div data-dress><small>Легкий мейк</small><div data-looks-pair role="group" aria-label="Легкий мейк"><button type="button" data-makeup="0">Ні</button><button type="button" data-makeup="1">Так</button></div></div><small>Фон</small><div data-choices role="group" aria-label="Фон відео"></div><input type="file" data-own accept="image/*" hidden></details>
   <p data-quality hidden></p>
   <details data-admissions open hidden><summary>Учасники</summary><div data-roster></div></details>
   <div class="mb-lk-tools">
    <button type="button" data-sound data-icon="sound" hidden>Увімкнути звук</button>
    <button type="button" data-backup hidden>Google Meet</button>
    <button type="button" data-refresh data-icon="refresh">Оновити стан</button>
   </div>
   <button type="button" data-end hidden>Завершити для всіх</button>
   <small data-usage hidden>Перевірити квоту у <a href="https://cloud.livekit.io/" target="_blank" rel="noopener noreferrer">LiveKit Cloud → Usage</a></small>
  </div>
  <div class="mb-lk-controls" role="group" aria-label="Керування відеозустріччю">
   <button type="button" data-mic data-icon="mic" hidden>Звук</button>
   <button type="button" data-camera data-icon="camera" hidden>Відео</button>
   <button type="button" data-share data-icon="share" hidden>Екран</button>
   <button type="button" data-leave data-icon="leave" hidden>Вийти</button>
  </div>`;
 setupControls();
 document.body.append(panel);mountDock();
 document.querySelector('#mb-livekit-open')?.setAttribute('aria-expanded','true');
 $('[data-close]').onclick=()=>confirmExit(true);
 $('[data-collapse]').onclick=()=>collapse(!collapsed);
 $('[data-share]').onclick=$('[data-stop-share]').onclick=()=>run(()=>toggleMedia('share'));
 $('[data-backup]').onclick=()=>{if(!room&&state?.owner&&window.mbGoogleMeet?.available?.())window.mbGoogleMeet.open();};
 $('[data-refresh]').onclick=()=>run(refresh);
 $('[data-start]').onclick=()=>run(async()=>{
  // Verify the packaged SDK before allocating a Cloud room.
  if(state?.cloud&&!window.RTCPeerConnection)await sdk();
  await enter();
 });
 $('[data-trial]').onclick=()=>run(()=>enter(false,{provider:'cloudflare'}));
 $('[data-end]').onclick=()=>run(async()=>{const host=panel,generation=state?.generation;if(!await window.mbDialogs?.confirm?.('Завершити відеозустріч для всіх? Дошка залишиться відкритою.'))return;if(host!==panel||generation!==state?.generation||!await changeState('video-stop'))return;disconnect();say('Зустріч завершено.');});
 $('[data-join]').onclick=()=>run(()=>enter());
 $('[data-quiet]').onclick=()=>run(()=>enter(true));
 $('[data-leave]').onclick=()=>confirmExit(false);
 for(const kind of ['camera','mic'])$('[data-'+kind+']').onclick=()=>run(()=>preview&&!room?togglePreview(kind):atDoor()?void(wish[kind]=!wish[kind]):toggleMedia(kind));
 $('[data-later]').onclick=()=>shutdown();
 $('[data-name] input').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('[data-join]').click()}};
 $('[data-check]').onclick=()=>run(startPreview);
 $('[data-own]').onchange=e=>{const file=e.target.files?.[0];e.target.value='';if(file)run(async()=>{const view=await cameraView();if(!view)return;await view.setOwn(file);await chooseBackground('own')})};
 for(const b of $('[data-dress]').querySelectorAll('button'))b.onclick=()=>run(()=>changeMakeup(b.dataset.makeup==='1'));
 $('[data-background]').addEventListener('toggle',e=>{if(e.target.open)paintBackgrounds()});
 $('[data-sound]').onclick=()=>run(async()=>{await room?.startAudio();});
 panel.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'&&atDoor()&&!busy)shutdown()});
 // Dragging the own picture chooses what stays in it. The picture is a mirror, so left and right change places.
 let grip=null;
 panel.addEventListener('pointerdown',e=>{
  const at=e.target.closest?.('[data-self],[data-face],.mb-lk-tile[data-local] video');
  if(at&&panel.hasAttribute('data-zoomed')){grip={x:e.clientX,y:e.clientY,at};at.setPointerCapture?.(e.pointerId);e.preventDefault()}
 });
 panel.addEventListener('pointermove',e=>{
  if(!grip)return;const box=grip.at.getBoundingClientRect();
  window.mbCamera?.move((grip.x-e.clientX)/box.width,(e.clientY-grip.y)/box.height);grip.x=e.clientX;grip.y=e.clientY;
 });
 for(const end of ['pointerup','pointercancel'])panel.addEventListener(end,()=>{grip=null});
 window.dispatchEvent(new Event('mb-call-panel'));
 if(!invited)cameraView();run(refresh).then(()=>{if(atDoor()&&document.activeElement===panel)$('[data-join]').focus({preventScroll:true})});schedule();
}
// The teacher has begun: the door opens by itself.
function invite(){if(!panel&&api()?.available()){door='invited';open(true)}}
// From the invitation on the board straight into the lesson.
async function openAndEnter(){
 if(panel)collapse(false);else open();const host=panel;
 while(busy&&panel===host)await new Promise(done=>setTimeout(done,50));
 if(host&&panel===host&&!room&&!waiting)await run(()=>enter());
}
const css=document.createElement('style');
css.textContent=`
body.mb-lk-docked{
 --lk-gap:6px;--lk-width:clamp(216px,21vw,312px);--lk-offset:calc(var(--lk-width) + 2 * var(--lk-gap));
 --lk-space:calc(100vw - var(--lk-offset) - 22px);
}
@media(max-width:840px){body.mb-lk-docked{--lk-width:clamp(156px,25vw,208px);--lk-gap:4px}}
@media(max-width:580px){body.mb-lk-docked{--lk-width:clamp(112px,34vw,160px);--lk-gap:3px}}
body.mb-lk-docked.mb-lk-mini{--lk-width:50px}
/* Flex stretch accounts for existing right or bottom inspectors as well as the left dock. */
html body.mb-lk-docked #wrap#wrap{margin-left:var(--lk-offset)!important;width:auto!important;min-width:0!important;align-self:stretch!important}
html body.mb-lk-docked #mb311-sync-badge,html body.mb-lk-docked #mb-room-participant,html body.mb-lk-docked #mb-room-write-feedback{
 max-width:var(--lk-space)!important;box-sizing:border-box;white-space:normal;overflow-wrap:anywhere
}
html body.mb-lk-docked:has(>#mb-room-access) #mb311-sync-badge{max-width:calc(var(--lk-space) - 52px)!important}
html body.mb-lk-docked #mb-room-participant{bottom:calc(73px + var(--mb-lk-sync,40px) + var(--mb-lift,0px))}
html body.mb-lk-docked>#mb-room-waiting{left:calc((100vw + var(--lk-offset))/2);max-width:var(--lk-space);white-space:normal;box-sizing:border-box}
@media(max-width:560px){
 html body.mb-lk-docked #mb311-sync-badge,html body.mb-lk-docked #mb-room-participant button,html body.mb-lk-docked>#mb-room-waiting{font-size:12px;line-height:1.25;padding:6px}
 html body.mb-lk-docked #mb-room-participant [data-ask-write]{max-width:60%;white-space:normal}
 html body.mb-lk-docked #mb-room-write-feedback{font-size:12px}
 html body.mb-lk-docked #wrap :is(#mb18-page-pill,#view-controls){overflow-x:auto;overflow-y:hidden;scrollbar-width:none;justify-content:flex-start}
 html body.mb-lk-docked #wrap :is(#mb18-page-pill,#view-controls)>button{min-width:31px!important}
}
#mb-livekit-panel{
 color-scheme:dark;position:fixed;top:var(--lk-gap);left:var(--lk-gap);width:var(--lk-width);
 height:calc(100dvh - 2 * var(--lk-gap));max-width:calc(100vw - 2 * var(--lk-gap));z-index:4;
 display:flex;flex-direction:column;container:lk / inline-size;isolation:isolate;overflow:hidden;
 font:500 13px/1.4 Inter,"Segoe UI",system-ui,sans-serif;color:#f4f6fb;background:#15181f;
 box-sizing:border-box;border:1px solid #333945;border-radius:12px;text-align:left;
 --lk-edge:#343943;--lk-muted:#bdc6d6;--lk-green:#49d69b
}
#mb-livekit-panel *{box-sizing:border-box;min-width:0}
#mb-livekit-panel [hidden]{display:none!important}
#mb-livekit-panel a{color:#a9caff;text-decoration:underline}
#mb-livekit-panel p,#mb-livekit-panel small{margin:0;overflow-wrap:anywhere}
#mb-livekit-panel svg{width:20px;height:20px;flex:none;display:block;color:inherit;pointer-events:none}
#mb-livekit-panel button{
 display:inline-flex;justify-content:center;align-items:center;gap:5px;min-height:36px;margin:0;padding:7px;
 border:1px solid transparent;border-radius:9px;background:#292e39;color:#f6f8fe;
 line-height:1.24;font-family:inherit;font-size:12px;font-weight:600;
 cursor:pointer;white-space:normal;overflow-wrap:anywhere;box-shadow:none;text-align:center;
 touch-action:manipulation
}
#mb-livekit-panel button:hover:not(:disabled){background:#373e4c}
#mb-livekit-panel button:active:not(:disabled){filter:brightness(.89)}
#mb-livekit-panel button:focus-visible,#mb-livekit-panel summary:focus-visible{outline:2px solid #ffe27a;outline-offset:-2px}
#mb-livekit-panel button:disabled{opacity:.55;cursor:default}
#mb-livekit-panel header{position:static;display:flex;flex:0 0 auto;align-items:center;padding:5px 6px 5px 11px;gap:3px;border-bottom:1px solid var(--lk-edge);color:#fff;background:#1e222b}
#mb-livekit-panel header strong{font-size:13px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
#mb-livekit-panel header button,#mb-livekit-panel :is([data-full],[data-enlarge]){min-width:32px;width:32px;min-height:34px;padding:4px;background:transparent}
#mb-livekit-panel header button span,#mb-livekit-panel :is([data-full],[data-enlarge]) span{display:none}
#mb-livekit-panel [data-close]:hover{background:#a83041}
#mb-livekit-panel [data-head-count]{display:none;color:var(--lk-muted);font-size:12px;align-items:center;gap:3px;margin:0 3px}
#mb-livekit-panel [data-head-count] svg{width:16px;height:16px}
#mb-livekit-panel[data-online] [data-head-count]{display:flex}
#mb-livekit-panel [data-stop-share]{background:#b82840}
#mb-livekit-panel .mb-lk-body{
 display:flex;flex:1 1 auto;flex-direction:column;gap:9px;padding:9px;min-height:0;
 overscroll-behavior:contain;overflow:auto;scrollbar-width:thin;scrollbar-color:#565f72 transparent
}
#mb-livekit-panel .mb-lk-body>*{flex:none}
#mb-livekit-panel [data-lobby]{display:grid;place-items:center;min-height:80px;aspect-ratio:16/9;width:100%;border-radius:10px;background:radial-gradient(ellipse at 50% 100%,#273b56,#202634 75%)}
#mb-livekit-panel [data-lobby] svg{width:52px;height:52px;border-radius:50%;padding:13px;background:#3e5473;color:#dbeafe}
#mb-livekit-panel [data-lobby]>*{grid-area:1/1}
#mb-livekit-panel [data-lobby]{overflow:hidden}
#mb-livekit-panel [data-self]{width:100%;height:100%;object-fit:cover;transform:scaleX(-1);background:#12151a}
#mb-livekit-panel [data-lobby]{position:relative}
#mb-livekit-panel [data-face]{width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}
#mb-livekit-panel .mb-lk-tile [data-face]{position:absolute;inset:0;object-fit:contain;background:#12151a}
#mb-livekit-panel [data-zoom]{position:absolute;right:4px;bottom:4px;z-index:1;display:flex;gap:4px}
#mb-livekit-panel :is([data-lobby]:has([data-self][hidden]),.mb-lk-tile:not(:has(video:not([hidden])))) [data-zoom]{display:none}
#mb-livekit-panel [data-zoom] button{width:30px;min-height:30px;padding:0;border-radius:50%;background:#0b0e16b8;font-size:20px;line-height:1}
#mb-livekit-panel[data-zoomed] :is([data-self],[data-face],.mb-lk-tile[data-local] video){cursor:grab;touch-action:none}
#mb-livekit-panel :is([data-stage],[data-side]){display:contents}
#mb-livekit-panel :is([data-stage],[data-side])>*{flex:none}
#mb-livekit-panel:not([data-door]) :is([data-door-head],[data-name],[data-later]){display:none}
#mb-livekit-panel[data-door]:focus{outline:none}
#mb-livekit-panel[data-door]{
 inset:0;width:100%;height:100%!important;top:0!important;max-width:none;max-height:none!important;z-index:10040;border:0;border-radius:0;display:block;overflow:auto;
 background:radial-gradient(ellipse at 78% 12%,#392c78 0,#15163a 42%,#070a1c 78%);font-size:16px
}
#mb-livekit-panel[data-door]>header,#mb-livekit-panel[data-door] :is([data-tiles],[data-screen],[data-admissions],.mb-lk-tools,[data-board-demo],[data-quality]){display:none}
#mb-livekit-panel[data-door] .mb-lk-body{
 display:grid;grid-template:"stage head" 1fr "stage side" 1fr "more side" auto/minmax(0,1.35fr) minmax(290px,1fr);align-content:center;
 gap:18px clamp(24px,4vw,56px);width:min(1080px,100%);min-height:100%;margin:auto;padding:max(20px,env(safe-area-inset-top)) clamp(16px,3vw,32px) max(20px,env(safe-area-inset-bottom));overflow:visible
}
#mb-livekit-panel[data-door] [data-door-head]{grid-area:head;align-self:end;display:grid;gap:12px}
#mb-livekit-panel[data-door] [data-door-head] p{display:flex;align-items:center;gap:9px;font-weight:700;color:#d9d5f5}
#mb-livekit-panel[data-door] [data-door-head] img{height:30px;width:auto}
#mb-livekit-panel[data-door] h2{margin:0;font:750 clamp(25px,3.1vw,36px)/1.18 Inter,"Segoe UI",system-ui,sans-serif;color:#fff;text-wrap:balance}
#mb-livekit-panel[data-door] [data-door-head] span{color:#c9cbe4;line-height:1.45}
#mb-livekit-panel[data-door] [data-side]{grid-area:side;display:grid;gap:12px;align-content:start}
#mb-livekit-panel[data-door] [data-background]{grid-area:more}
#mb-livekit-panel[data-door] [data-stage]{grid-area:stage;align-self:center;position:relative;display:grid;gap:12px}
#mb-livekit-panel[data-door] [data-lobby]{grid-area:1/1;display:grid;min-height:min(250px,38dvh);aspect-ratio:4/3;max-height:62dvh;border-radius:20px;border:1px solid #ffffff24;box-shadow:0 18px 50px #0007}
#mb-livekit-panel[data-door] [data-lobby] svg{width:104px;height:104px;padding:27px;margin-bottom:112px;background:#654db5;color:#fff}
#mb-livekit-panel[data-door] [data-check]{grid-area:1/1;place-self:center;margin-top:62px;z-index:1;width:auto;min-height:44px;padding:8px 20px;border-radius:22px;font-size:15px;background:#ffffff1f;border-color:#ffffff40;color:#fff}
#mb-livekit-panel[data-door] .mb-lk-controls{position:relative;grid-area:1/1;display:flex;align-items:flex-end;justify-content:center;gap:16px;padding:16px;background:none;border:0;pointer-events:none}
#mb-livekit-panel[data-door] .mb-lk-controls button{pointer-events:auto;flex:none;width:68px;height:68px;min-height:0;border-radius:50%;gap:2px;font-size:11.5px;background:#262b45e6;border-color:#ffffff38}
#mb-livekit-panel[data-door] .mb-lk-controls button[aria-pressed=false]{background:#ba3045}
#mb-livekit-panel[data-door] .mb-lk-controls .mb-lk-strike{stroke:#fff}
#mb-livekit-panel[data-door] [data-zoom]{right:10px;top:10px;bottom:auto}
#mb-livekit-panel[data-door] [data-name]{display:grid;gap:6px;font-weight:600}
#mb-livekit-panel[data-door] [data-name] input{min-height:50px;width:100%;padding:8px 14px;border:1px solid #6f6aa3;border-radius:12px;background:#0b0e24;color:#fff;font:500 17px Inter,"Segoe UI",system-ui,sans-serif}
#mb-livekit-panel[data-door] [data-name] input:focus-visible{outline:2px solid #a5b4fc;outline-offset:1px}
#mb-livekit-panel[data-door] [data-name] small{font-size:13px;font-weight:450;color:var(--lk-muted)}
#mb-livekit-panel[data-door] [data-join]{min-height:60px;border-radius:16px;font-size:19px;font-weight:700;background:#654db5;border-color:#a08be8;box-shadow:0 8px 26px #654db580}
#mb-livekit-panel[data-door] [data-entry]{font-size:14px;order:1;text-align:center}
#mb-livekit-panel[data-door] [data-later]{order:2;min-height:46px;font-size:15px;background:transparent;color:#d9d5f5}
#mb-livekit-panel[data-door] [data-privacy]{order:3;font-size:12.5px;text-align:center}
#mb-livekit-panel[data-door] [data-status]{font-size:15px}
#mb-livekit-panel[data-door] [data-status]:empty{display:none}
#mb-livekit-panel[data-door][data-waiting] [data-status]{display:flex;align-items:center;gap:12px;padding:14px 16px;border-radius:14px;background:#ffffff14;font-size:17px;font-weight:600}
#mb-livekit-panel[data-door][data-waiting] [data-status]::before{content:'';flex:none;width:20px;height:20px;border:3px solid #ffffff3d;border-top-color:#c4b5fd;border-radius:50%;animation:mb-lk-turn 1s linear infinite}
@keyframes mb-lk-turn{to{transform:rotate(1turn)}}
@media(prefers-reduced-motion:reduce){#mb-livekit-panel[data-door] [data-status]::before{animation-duration:4s!important}}
@media(max-width:760px){
 #mb-livekit-panel[data-door] .mb-lk-body{grid-template:"head" auto "stage" auto "side" auto "more" auto/minmax(0,1fr);gap:14px;max-width:520px}
 #mb-livekit-panel[data-door] [data-door-head]{text-align:center;gap:8px}
 #mb-livekit-panel[data-door] [data-door-head] p{justify-content:center}
 #mb-livekit-panel[data-door] [data-door-head] span{font-size:14.5px}
 #mb-livekit-panel[data-door] [data-lobby]{aspect-ratio:16/11;min-height:210px;max-height:38dvh}
 #mb-livekit-panel[data-door] [data-lobby] svg{width:64px;height:64px;padding:16px;margin-bottom:124px}
 #mb-livekit-panel[data-door] [data-check]{margin-top:0;min-height:40px}
 #mb-livekit-panel[data-door] .mb-lk-controls{padding:10px}
 #mb-livekit-panel[data-door] .mb-lk-controls button{width:62px;height:62px}
}
@media(max-height:460px) and (min-width:600px){
 #mb-livekit-panel[data-door] .mb-lk-body{gap:10px 24px;padding-top:12px;padding-bottom:12px}
 #mb-livekit-panel[data-door] h2{font-size:22px}
 #mb-livekit-panel[data-door] :is([data-door-head] :is(p,span),[data-name] small){display:none}
 #mb-livekit-panel[data-door] [data-side]{gap:8px}
 #mb-livekit-panel[data-door] [data-lobby]{aspect-ratio:4/3;min-height:0;max-height:calc(100dvh - 70px)}
 #mb-livekit-panel[data-door] [data-lobby] svg{width:64px;height:64px;padding:16px;margin-bottom:124px}
 #mb-livekit-panel[data-door] [data-check]{margin-top:0}
 #mb-livekit-panel[data-door] [data-name] input{min-height:44px}
 #mb-livekit-panel[data-door] [data-join]{min-height:52px}
}
#mb-livekit-panel [data-level]{display:flex;align-items:center;gap:7px;color:var(--lk-muted)}
#mb-livekit-panel [data-level] b{flex:1;height:8px;border-radius:4px;background:#2c323f;overflow:hidden}
#mb-livekit-panel [data-level] i{display:block;height:100%;background:var(--lk-green);transform:scaleX(0);transform-origin:left;transition:transform .08s linear}
#mb-livekit-panel [data-level] .mb-lk-strike{display:none}
#mb-livekit-panel [data-check]{min-height:40px;background:transparent;border-color:#4c5a75;color:#dbe5f6}
#mb-livekit-panel [data-looks-pair]{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;padding:4px 0}
#mb-livekit-panel [data-looks]{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;padding:4px 0}
#mb-livekit-panel :is([data-looks],[data-looks-pair]) button{min-height:34px;padding:4px 2px;font-size:12px;overflow-wrap:anywhere}
#mb-livekit-panel :is([data-looks],[data-looks-pair]) [aria-pressed=true]{outline:2px solid #a5b4fc;outline-offset:-2px;background:#654db5;color:#fff}
#mb-livekit-panel [data-choices]{display:grid;grid-template-columns:repeat(auto-fill,minmax(58px,1fr));gap:6px;padding:4px 0}
#mb-livekit-panel [data-choice]{flex-direction:column;justify-content:flex-start;gap:3px;padding:3px;font-size:10.5px;font-weight:500;background:transparent}
#mb-livekit-panel [data-choice] i{display:block;width:100%;aspect-ratio:16/10;border-radius:6px;background:#3a4252 center/cover no-repeat}
#mb-livekit-panel [data-choice="none"] i{background-image:linear-gradient(to top right,transparent 47%,#ff6978 48% 52%,transparent 53%)}
#mb-livekit-panel [data-choice="blur"] i{background-image:radial-gradient(circle at 50% 60%,#aeb9ce 12%,#6c7891 32%,#465066 70%)}
#mb-livekit-panel [data-choice="own"] i:not([style]){background-image:linear-gradient(#dbe5f6,#dbe5f6),linear-gradient(#dbe5f6,#dbe5f6);background-size:16px 2px,2px 16px}
#mb-livekit-panel [data-choice][aria-pressed="true"]{background:#654db5}
#mb-livekit-panel[data-online] [data-lobby],#mb-livekit-panel:has(.mb-lk-tile) [data-lobby]{display:none}
#mb-livekit-panel [data-status]{font-size:13px;color:#e5eaf4}
#mb-livekit-panel[data-online] [data-status]{font-size:12px;color:var(--lk-muted)}
#mb-livekit-panel[data-online] [data-status]::before{content:'';display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:5px;background:var(--lk-green)}
#mb-livekit-panel [data-board-demo]{padding:6px 8px;border-radius:7px;background:#123931;color:#9cf5ce;font-size:12px;font-weight:600}
#mb-livekit-panel :is([data-privacy],[data-usage],[data-report],[data-quality]){font-size:11.5px;color:var(--lk-muted);line-height:1.45}
#mb-livekit-panel :is([data-start],[data-join]){font-size:14px;background:#654db5;color:white;min-height:42px;border-radius:9px}
#mb-livekit-panel :is([data-start],[data-join]):hover:not(:disabled){background:#755cc9}
#mb-livekit-panel [data-quiet]{min-height:40px;background:transparent;border-color:#4c5a75;color:#dbe5f6}
#mb-livekit-panel [data-entry]{font-size:12px;color:var(--lk-muted)}
#mb-livekit-panel [data-trial]{min-height:40px;background:transparent;border-color:#4c5a75;color:#bcd7ff}
#mb-livekit-panel [data-end]{color:#ff9aa4;border:1px solid #6d3643;background:transparent}
#mb-livekit-panel [data-admissions]{border-block:1px solid var(--lk-edge);padding:6px 0}
#mb-livekit-panel summary{cursor:pointer;font-weight:650;min-height:28px;padding:5px 0}
#mb-livekit-panel [data-roster]{max-height:min(280px,35dvh);overflow:auto;scrollbar-width:thin;overflow-wrap:anywhere;font-size:12px;color:var(--lk-muted)}
#mb-livekit-panel [data-roster]>div{display:grid;gap:5px;padding:8px 0;border-top:1px solid var(--lk-edge)}
#mb-livekit-panel [data-roster] strong{color:#f6f8fe;line-height:1.3}
#mb-livekit-panel [data-roster] small{font-size:11.5px}
#mb-livekit-panel [data-members]{display:flex;align-items:center;gap:5px;flex-wrap:wrap;justify-content:space-between}
#mb-livekit-panel [data-members] button{color:#bcd7ff;background:#253654}
#mb-livekit-panel [data-admissions]:not([data-pending="0"]) summary,#mb-livekit-panel [data-requested] small{color:#ffe27a}
#mb-livekit-panel [data-admissions]:not([data-pending="0"]){order:-3}
#mb-livekit-panel [data-board-write="editor"]{color:#111b28;background:#ffe27a}
#mb-livekit-panel [data-board-write="editor"]:hover:not(:disabled){background:#ffedac}
#mb-livekit-panel [data-board-write="viewer"]{background:#3a4355;color:#eff3fd}
#mb-livekit-panel [data-tile-write]{position:absolute;right:4px;top:4px;z-index:1;min-height:32px;width:32px;padding:6px;border-radius:50%}
#mb-livekit-panel [data-tile-write] svg{width:17px;height:17px}
#mb-livekit-panel [data-tile-write][data-board-write="viewer"]{background:#106a52}
#mb-livekit-panel [data-wants-write] [data-tile-write]{box-shadow:0 0 0 2px #fff}
#mb-livekit-panel [data-tiles]{max-height:44dvh;overflow:auto;scrollbar-width:thin}
#mb-livekit-panel:is([data-starting-share],:has([data-share][aria-pressed=true])) [data-private-name],
body:has(#mb310-rooms [data-cursor-names]:not(:checked),#mb-livekit-panel[data-starting-share],#mb-livekit-panel [data-share][aria-pressed=true]) #mb-livekit-screen [data-private-name],
body:has(#mb310-rooms [data-cursor-names]:not(:checked)) #mb-livekit-panel [data-private-name]{display:none}
body:not(:has(#mb310-rooms [data-cursor-names]:not(:checked),#mb-livekit-panel[data-starting-share],#mb-livekit-panel [data-share][aria-pressed=true])) #mb-livekit-screen [data-private-name]~[data-number]{display:none}
body:not(:has(#mb310-rooms [data-cursor-names]:not(:checked))) #mb-livekit-panel:not([data-starting-share],:has([data-share][aria-pressed=true])) [data-private-name]~[data-number]{display:none}
#mb-livekit-panel [data-rename]{display:inline-grid;place-items:center;width:28px;min-height:28px;padding:5px;margin-left:4px;vertical-align:middle;border-radius:50%;background:none;color:#c7cede;flex:none}
#mb-livekit-panel [data-rename]:hover:not(:disabled){background:#ffffff24;color:#fff}
#mb-livekit-panel [data-rename] svg{width:15px;height:15px;pointer-events:none}
#mb-livekit-panel .mb-lk-name [data-rename]{width:24px;min-height:24px;padding:4px;margin:-3px -4px -3px 0}
#mb-livekit-panel .mb-lk-tools{display:flex;flex-wrap:wrap;gap:5px}
#mb-livekit-panel .mb-lk-tools button{flex:1 1 auto;font-size:11.5px;padding:5px 4px}
#mb-livekit-panel .mb-lk-tools svg{width:16px;height:16px}
#mb-livekit-panel [data-tiles]{display:grid;gap:6px;grid-template-columns:minmax(0,1fr)}
#mb-livekit-panel [data-tiles]:empty,#mb-livekit-panel [data-screen]:not(:has(video)){display:none}
#mb-livekit-panel [data-screen]{position:relative;background:#06080c;border-radius:8px;overflow:hidden}
#mb-livekit-panel [data-screen] video{display:block;width:100%;max-height:40dvh;object-fit:contain}
#mb-livekit-panel [data-screen]:fullscreen video{height:100%;max-height:none}
#mb-livekit-panel :is([data-full],[data-enlarge]){position:absolute;right:4px;bottom:4px;z-index:1;background:#0009}
#mb-livekit-panel [data-enlarge]{right:40px}
#mb-livekit-panel [data-screen]:fullscreen [data-enlarge],#mb-livekit-panel[data-large-screen] [data-screen]{display:none}
#mb-livekit-panel [data-screen]>[data-screen-name]{padding:4px 7px;font-size:12px;color:#fff;background:#1e222b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#mb-livekit-screen{
 position:fixed;z-index:4;display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;color-scheme:dark;
 background:#0b0d12;border:1px solid #333945;border-radius:12px;color:#f4f6fb;font:500 13px/1.4 Inter,"Segoe UI",system-ui,sans-serif
}
#mb-livekit-screen [hidden]{display:none!important}
/* The board's own bars would lie over the picture. */
body:has(>#mb-livekit-screen) :is(#wrap,#wrap *){visibility:hidden!important}
#mb-livekit-screen header{position:static;display:flex;flex:none;align-items:center;gap:6px;padding:5px 6px 5px 12px;background:#1e222b;border-bottom:1px solid #343943}
#mb-livekit-screen strong{flex:1;min-width:0;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#mb-livekit-screen button{display:inline-flex;align-items:center;gap:6px;min-height:36px;margin:0;padding:6px 10px;border:0;border-radius:9px;background:#292e39;color:#f6f8fe;font:600 13px Inter,"Segoe UI",system-ui,sans-serif;cursor:pointer;touch-action:manipulation}
#mb-livekit-screen button:hover{background:#373e4c}
#mb-livekit-screen button:focus-visible{outline:2px solid #ffe27a;outline-offset:-2px}
#mb-livekit-screen svg{width:18px;height:18px;flex:none}
#mb-livekit-screen video{flex:1;min-height:0;width:100%;object-fit:contain}
#mb-livekit-screen:fullscreen{border:0;border-radius:0}
#mb-livekit-screen:fullscreen [data-small]{display:none}
#mb-livekit-panel .mb-lk-tile{
 position:relative;isolation:isolate;display:grid;place-items:center;aspect-ratio:16/10;
 overflow:hidden;border-radius:9px;background:#272d39;color:#fff
}
#mb-livekit-panel .mb-lk-tile[data-speaking]::after{content:'';position:absolute;inset:0;box-shadow:inset 0 0 0 2px var(--lk-green);border-radius:inherit;pointer-events:none}
#mb-livekit-panel .mb-lk-tile video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#12151a}
#mb-livekit-panel .mb-lk-tile[data-local] video{transform:scaleX(-1)}
#mb-livekit-panel .mb-lk-tile [data-avatar]{display:grid;place-items:center;font:600 clamp(14px,9cqi,25px) system-ui;border-radius:50%;width:27%;aspect-ratio:1;margin-bottom:6%;background:#526aa9}
#mb-livekit-panel .mb-lk-tile:nth-child(even) [data-avatar]{background:#476e74}
#mb-livekit-panel .mb-lk-tile:has(video:not([hidden])) [data-avatar]{visibility:hidden}
#mb-livekit-panel .mb-lk-name{display:flex;align-items:center;gap:3px;position:absolute;bottom:5px;left:5px;max-width:calc(100% - 10px);font-size:12px;line-height:1.3;border-radius:5px;background:#090b10cf;padding:3px 6px;color:white}
#mb-livekit-panel .mb-lk-name bdi{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#mb-livekit-panel .mb-lk-name svg{width:14px;height:14px}
#mb-livekit-panel .mb-lk-controls{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);flex:none;padding:7px 5px;gap:3px;background:#1f232b;border-top:1px solid var(--lk-edge)}
#mb-livekit-panel .mb-lk-controls:not(:has(button:not([hidden]))){display:none}
#mb-livekit-panel .mb-lk-controls button{flex-direction:column;gap:4px;font-size:11px;font-weight:550;min-height:50px;padding:4px 0;background:transparent}
#mb-livekit-panel .mb-lk-controls svg{height:22px;width:22px}
#mb-livekit-panel .mb-lk-strike{display:none;stroke:#ff6978}
#mb-livekit-panel [data-muted-mark] .mb-lk-strike,#mb-livekit-panel [aria-pressed="false"] .mb-lk-strike{display:block}
#mb-livekit-panel [data-share]{color:var(--lk-green)}
#mb-livekit-panel .mb-lk-controls :is([data-leave],[data-share][aria-pressed="true"]){color:white;background:#ba3045}
#mb-livekit-panel .mb-lk-controls :is([data-leave],[data-share][aria-pressed="true"]):hover{background:#d23c4f}
@container lk (min-width:221px){
 #mb-livekit-panel [data-tiles].mb-lk-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
 #mb-livekit-panel .mb-lk-grid .mb-lk-name{font-size:10px;bottom:3px;left:3px;padding:2px 4px}
}
@container lk (max-width:210px){
 #mb-livekit-panel header{padding:4px;justify-content:space-between}
 #mb-livekit-panel header strong{font-size:12px}
 #mb-livekit-panel .mb-lk-controls button span{display:none}
 #mb-livekit-panel .mb-lk-controls button{min-height:42px}
 #mb-livekit-panel .mb-lk-body{padding:6px;gap:7px}
 #mb-livekit-panel [data-head-count]{margin-right:auto}
 #mb-livekit-panel[data-online] header strong{display:none}
}
@container lk (max-width:178px){
 #mb-livekit-panel .mb-lk-controls{grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-flow:row;padding:4px}
 #mb-livekit-panel .mb-lk-controls:not(:has([data-share]:not([hidden]))) [data-leave]{grid-column:1/-1}
 #mb-livekit-panel header strong{display:none}
 #mb-livekit-panel header{justify-content:space-evenly;padding:3px;gap:2px}
 #mb-livekit-panel header button{width:36px;min-height:38px}
 #mb-livekit-panel .mb-lk-body{padding:5px;gap:6px;font-size:12px}
 #mb-livekit-panel [data-members]{flex-direction:column;align-items:stretch}
 #mb-livekit-panel :is([data-status],[data-start],[data-join],[data-board-demo],[data-privacy]){font-size:12px;padding-inline:2px}
 #mb-livekit-panel .mb-lk-tile{aspect-ratio:4/3}
 #mb-livekit-panel .mb-lk-name{font-size:10px;bottom:3px;left:3px;padding:2px 4px}
 #mb-livekit-panel [data-head-count]{display:none!important}
 #mb-livekit-panel .mb-lk-tools button{flex:1 1 100%}
}
#mb-livekit-panel.mb-lk-collapsed{overflow-y:auto;scrollbar-width:none}
#mb-livekit-panel.mb-lk-collapsed header{padding:4px 3px;flex-direction:column;gap:4px;border:0}
#mb-livekit-panel.mb-lk-collapsed header strong,#mb-livekit-panel.mb-lk-collapsed [data-head-count],#mb-livekit-panel.mb-lk-collapsed .mb-lk-body,#mb-livekit-panel.mb-lk-collapsed [data-share]{display:none}
#mb-livekit-panel.mb-lk-collapsed [data-collapse]{order:-1}
#mb-livekit-panel.mb-lk-collapsed [data-collapse] svg{transform:rotate(180deg)}
#mb-livekit-panel.mb-lk-collapsed .mb-lk-controls{grid-template-columns:1fr;grid-auto-flow:row;margin-top:auto;padding:4px 3px}
#mb-livekit-panel.mb-lk-collapsed button{min-height:40px;width:100%}
@media(max-height:460px){
 #mb-livekit-panel:not(.mb-lk-collapsed){overflow-y:auto}
 #mb-livekit-panel:not(.mb-lk-collapsed) .mb-lk-body{min-height:60px}
 #mb-livekit-panel:not(.mb-lk-collapsed) .mb-lk-controls{position:sticky;bottom:0}
}
`;
document.head.append(css);
window.addEventListener('resize',positionPanel);
window.addEventListener('pagehide',shutdown);
// Checking the client never constructs a Room, obtains a token or captures media.
async function checkClient(){
 const client=await sdk();
 return typeof client.Room==='function'&&!!client.RoomEvent;
}
// The lesson recorder mixes the call's sound and follows the call's microphone switch.
function callAudio(){
 const tracks=[];
 for(const [track,el] of media)if(track.kind==='audio')tracks.push(...(el.srcObject?.getAudioTracks?.()||[]));
 return {inCall:inCall(),mic:!!room?.localParticipant?.isMicrophoneEnabled,tracks};
}
// The server says that a trial call has changed: somebody joined, turned a camera on or left.
let changeTimer;
function refreshCall(){
 clearTimeout(changeTimer);
 changeTimer=setTimeout(()=>{
  if(!panel)return;
  if(busy&&!prompting){refreshCall();return}
  const host=panel;
  // Another check that began before the change may have answered first. Then ask once more.
  refresh().then(applied=>{if(!applied&&host===panel)refreshCall()},e=>{if(host===panel)say(e.message)});
 },120);
}
// Pictures for the recording: cameras in the order of the call, and a shown screen.
function callVideos(){
 const list=[];
 for(const [track,el] of media)if(track.kind==='video'&&el.videoWidth&&!track.isMuted&&!el.hidden)list.push({el,screen:!!el.dataset.screen});
 return list;
}
window.mbLivekitPanel=Object.freeze({open:()=>open(),invite,enter:openAndEnter,close:shutdown,checkClient,refreshAccess,refreshCall,callAudio,callVideos});
})();
