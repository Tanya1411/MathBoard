(()=>{'use strict';
const valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const endpoint=()=>{try{const u=new URL(window.MB_ROOMS_CONFIG?.endpoint||'');return u.protocol==='https:'&&u.origin===u.href.replace(/\/$/,'')&&!u.username&&!u.password?u.origin:''}catch{return ''}};
const legacy=()=>window.MMCoMathBoard?.openCollaboration?.();
let dialog,session=null,busy=false,timer=null,confirmingReturn=false;
let waitingCount=0,editCount=0,accessPoll=null,statusSeq=0,joiningLink=false,accessFallback=false;
let syncTimer=null,syncBusy=false,baseline=null,revision=0,conflicted=false,stopped=false,badge=null,syncMessage="",lastSent=null;
const key='mb310-room-session', taskKey='mb315-owner-rooms';
// Only this tab stores owner credentials. Names are generated locally, not sent to the server.
function taskList(){try{const a=JSON.parse(sessionStorage.getItem(taskKey)||'[]');return Array.isArray(a)?a.filter(d=>d.endpoint===endpoint()&&d.role==='owner'&&valid(d.room)&&valid(d.token)&&d.expires>Date.now()):[]}catch{return []}}
function writeTasks(a){sessionStorage.setItem(taskKey,JSON.stringify(a))}
function rememberOwner(d){if(d?.role!=='owner'||d.permanent)return;const a=taskList(),i=a.findIndex(x=>x.room===d.room);const entry={...a[i],...d,label:d.label||a[i]?.label||'Звичайна дошка',lessonId:d.lessonId||a[i]?.lessonId||'',lessonName:a[i]?.lessonName||d.lessonName||''};if(i>=0)a[i]=entry;else a.push(entry);writeTasks(a)}
function lessonScope(tasks,selection){return selection==='all'?tasks:tasks.filter(t=>selection==='unassigned'?!t.lessonId:t.lessonId===selection)}
function reviewRecordMatches(record,revision,submittedAt){return !!record&&Number.isSafeInteger(revision)&&revision>0&&Number.isFinite(submittedAt)&&record.revision===revision&&record.submittedAt===submittedAt&&Array.isArray(record.tags)}

const lessonSelectionKey='mb-lesson-selection-v1',lessonReviewKey='mb-lesson-review-v1';
let selectedLesson='all';try{selectedLesson=sessionStorage.getItem(lessonSelectionKey)||'all'}catch{}
function lessonOptions(tasks){const map=new Map();for(const t of tasks)if(t.lessonId&&!map.has(t.lessonId))map.set(t.lessonId,t.lessonName||'Заняття');return [...map]}
function scopedTasks(){return lessonScope(taskList(),selectedLesson)}

const codeKey='mb-lesson-codes-v1';
function normalizeCode(v){if(typeof v!=='string'||v.length>32)return '';v=v.toUpperCase().replace(/[\s-]/g,'');return /^[2-9A-HJ-NP-Z]{12}$/.test(v)?v:''}
function codeLink(){const m=location.hash.match(/^#mbcode=([2-9A-HJ-NP-Z]{12})$/);return m?m[1]:''}
function codeRecords(){try{const data=JSON.parse(sessionStorage.getItem(codeKey)||'[]');return Array.isArray(data)?data.filter(r=>r.endpoint===endpoint()&&normalizeCode(r.code)&&valid(r.revoke)&&r.expires>Date.now()):[]}catch{return []}}
function activeCode(){return codeRecords().find(r=>r.lesson===selectedLesson)}
function saveCode(record){const all=codeRecords().filter(r=>r.lesson!==selectedLesson);if(record)all.push(record);sessionStorage.setItem(codeKey,JSON.stringify(all))}
function displayCode(code){return code.match(/.{1,4}/g).join('-')}
function joinURL(code){return new URL('/#'+code,location.origin).href}

const roomCodeKey='mb-room-short-invites-v2';
const roomCodeRequests=new Map();
let autoInviteKey='',autoInviteError='',autoInviteTimer=null,roomQRVisible=false,inviteRenewed=false;
function inviteRequestKey(d){return d?.role==='owner'&&valid(d.room)&&valid(d.token)&&valid(d.invite)&&d.expires>Date.now()&&endpoint()?endpoint()+'|'+d.room+'|'+d.invite:''}
let roomCodes=[];try{const a=JSON.parse(sessionStorage.getItem(roomCodeKey)||'[]');if(Array.isArray(a))roomCodes=a}catch{}
function currentRoomCode(d){
 // The code of a lasting board belongs to the board itself and never runs out.
 if(d?.role==='owner'&&d.permanent&&normalizeCode(d.code))return {code:d.code,openView:true,lasting:true,expires:d.expires};
 return d?.role==='owner'&&valid(d.invite)?roomCodes.find(r=>r.endpoint===endpoint()&&r.room===d.room&&r.invite===d.invite&&normalizeCode(r.code)&&valid(r.revoke)&&r.expires>Date.now()):null;
}
async function ensureRoomCode(d){
 const requestKey=inviteRequestKey(d);if(!requestKey)throw Error('Запрошення відсутнє або дошка недоступна.');
 const cached=currentRoomCode(d);if(cached)return cached;
 if(roomCodeRequests.has(requestKey))return roomCodeRequests.get(requestKey);
 const pending=(async()=>{
 const v=await call('code-create',{openView:true,rooms:[{room:d.room,token:d.token,invite:d.invite}]});
 if(!normalizeCode(v.code)||!valid(v.revoke)||!Number.isFinite(v.expires)||v.expires<=Date.now())throw Error('Некоректна відповідь сервера.');
 const rec={endpoint:endpoint(),room:d.room,invite:d.invite,openView:v.openView===true,code:v.code,revoke:v.revoke,expires:v.expires};
 roomCodes=roomCodes.filter(r=>r.expires>Date.now()&&!(r.endpoint===rec.endpoint&&r.room===rec.room&&r.invite===rec.invite));roomCodes.push(rec);
 try{sessionStorage.setItem(roomCodeKey,JSON.stringify(roomCodes))}catch{}
 return rec;
 })();
 roomCodeRequests.set(requestKey,pending);
 try{return await pending}finally{if(roomCodeRequests.get(requestKey)===pending)roomCodeRequests.delete(requestKey)}
}
function resetAutoRoomInvite(){
 clearTimeout(autoInviteTimer);autoInviteTimer=null;autoInviteKey='';autoInviteError='';inviteRenewed=false;roomQRVisible=false;
 if(dialog){
  clearInviteQR(q('[data-room-qr]'));
  const toggle=q('[data-room-show-qr]');
  toggle.setAttribute('aria-expanded','false');
  if(toggle.textContent!=='QR-код')toggle.textContent='QR-код';
  q('[data-room-invite]').removeAttribute('data-expanded');q('[data-room-invite]').removeAttribute('data-show-link');
 }
}
function inviteTimeLeft(ms){
 const total=Math.max(0,Math.ceil(ms/1000)),minutes=Math.floor(total/60),seconds=total%60;
 return minutes?minutes+' хв '+String(seconds).padStart(2,'0')+' с':seconds+' с';
}
function displayInviteTime(r){
 const timer=q('[data-room-invite-status]'),ms=r.expires-Date.now();
 if(r.lasting){timer.textContent='';timer.removeAttribute('data-ending');delete timer.dataset.until;return}
 if(timer.dataset.until!==String(r.expires)){
  timer.dataset.until=String(r.expires);
  timer.dataset.time=new Date(r.expires).toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'});
 }
 const value='Діє до '+timer.dataset.time+' · ще '+inviteTimeLeft(ms);
 if(timer.textContent!==value)timer.textContent=value;
 timer.toggleAttribute('data-ending',ms<=60000);
}
function scheduleInviteExpiry(r,requestKey){
 clearTimeout(autoInviteTimer);autoInviteTimer=null;
 if(!dialog?.open||roomScreen!=='active'||document.hidden||!requestKey||autoInviteKey!==requestKey)return;
 if(r.lasting){displayInviteTime(r);return}
 const remaining=r.expires-Date.now();
 if(remaining<=0){
  // Invalidate the displayed code immediately. Only renew for a visible, active owner.
  autoInviteKey='';autoInviteError='';inviteRenewed=true;
  renderRoomInvite();autoRoomInvite();return;
 }
 displayInviteTime(r);
 autoInviteTimer=setTimeout(()=>scheduleInviteExpiry(r,requestKey),Math.min(remaining,1000));
}
function autoRoomInvite(){
 const requestKey=dialog?.open&&roomScreen==='active'?inviteRequestKey(session):'';
 if(!requestKey){resetAutoRoomInvite();return}
 if(document.hidden||busy||autoInviteKey===requestKey)return;
 if(autoInviteKey)resetAutoRoomInvite();
 autoInviteKey=requestKey;
 const cached=currentRoomCode(session);if(cached){scheduleInviteExpiry(cached,requestKey);return}
 const pending=ensureRoomCode(session);renderRoomInvite();
 pending.then(r=>{if(autoInviteKey===requestKey){autoInviteError='';scheduleInviteExpiry(r,requestKey)}},e=>{if(autoInviteKey===requestKey)autoInviteError=e.message||'Не вдалося створити запрошення.'}).finally(()=>{if(dialog?.open&&roomScreen==='active'&&inviteRequestKey(session)===requestKey)renderRoomInvite()});
}
// Recheck the real expiry after background tabs have throttled their timers.
function resumeRoomInvite(){
 clearTimeout(autoInviteTimer);autoInviteTimer=null;
 if(document.hidden||!dialog?.open||roomScreen!=='active'||session?.role!=='owner')return;
 const r=currentRoomCode(session),requestKey=inviteRequestKey(session);
 if(!r&&autoInviteKey&&autoInviteKey===requestKey&&!roomCodeRequests.has(requestKey)){
  if(!autoInviteError)inviteRenewed=true;
  autoInviteKey='';autoInviteError='';
 }
 renderRoomInvite();
 if(r&&autoInviteKey===requestKey)scheduleInviteExpiry(r,requestKey);
 else autoRoomInvite();
}
document.addEventListener('visibilitychange',resumeRoomInvite);
window.addEventListener('pageshow',e=>{if(e.persisted)resumeRoomInvite()});
window.addEventListener('online',()=>{if(autoInviteError)resumeRoomInvite()});
async function copyRoomInvite(d,input,onlyCode=false){
 const r=await ensureRoomCode(d),value=onlyCode?displayCode(r.code):joinURL(r.code);
 if(dialog?.open&&roomScreen==='active'&&inviteRequestKey(session)===inviteRequestKey(d)){autoInviteKey=inviteRequestKey(d);autoInviteError='';scheduleInviteExpiry(r,autoInviteKey);renderRoomInvite()}
 try{await navigator.clipboard.writeText(value);note(onlyCode?'Код скопійовано.':'Коротке посилання скопійовано.')}
 catch{if(!onlyCode)input.closest('[data-room-invite]')?.setAttribute('data-show-link','');input.hidden=false;input.value=value;input.focus();input.select();note('Скопіюйте виділене значення.')}
}
function clearInviteQR(panel){
 if(!panel||panel.hidden&&!panel.dataset.code)return;
 clearTimeout(panel.qrExpiry);panel.hidden=true;panel.replaceChildren();delete panel.dataset.code;
}
function syncInviteQR(panel,r){if(panel&&panel.dataset.code&&(!r||panel.dataset.code!==r.code))clearInviteQR(panel)}
function qrInviteMatrix(value){
 const bytes=Array.from(value,c=>c.charCodeAt(0)),size=41;if(bytes.length>134||bytes.some(b=>b>127))throw Error('Посилання надто довге для QR-коду.');
 const bits=[],put=(v,n)=>{for(let i=n-1;i>=0;i--)bits.push((v>>>i)&1)};put(4,4);put(bytes.length,8);for(const b of bytes)put(b,8);put(0,Math.min(4,1088-bits.length));while(bits.length%8)bits.push(0);
 const data=[];for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((a,b)=>a*2+b,0));for(let i=0;data.length<136;i++)data.push(i%2?17:236);
 const mul=(a,b)=>{let r=0;while(b){if(b&1)r^=a;b>>>=1;a=(a<<1)^((a&128)?285:0)}return r};
 const divisor=Array(18).fill(0);divisor[17]=1;let root=1;for(let i=0;i<18;i++){for(let j=0;j<18;j++){divisor[j]=mul(divisor[j],root);if(j<17)divisor[j]^=divisor[j+1]}root=mul(root,2)}
 const blocks=[data.slice(0,68),data.slice(68)],ecc=blocks.map(block=>{const r=Array(18).fill(0);for(const b of block){const f=b^r.shift();r.push(0);for(let j=0;j<18;j++)r[j]^=mul(divisor[j],f)}return r});
 const words=[];for(let i=0;i<68;i++)for(const b of blocks)words.push(b[i]);for(let i=0;i<18;i++)for(const b of ecc)words.push(b[i]);
 const grid=Array.from({length:size},()=>Array(size).fill(null)),set=(x,y,b)=>{if(x>=0&&y>=0&&x<size&&y<size)grid[y][x]=+!!b};
 for(let i=0;i<size;i++){set(6,i,i%2===0);set(i,6,i%2===0)}
 for(const [cx,cy] of [[3,3],[size-4,3],[3,size-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const d=Math.max(Math.abs(dx),Math.abs(dy));set(cx+dx,cy+dy,d!==2&&d!==4)}
 for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(34+dx,34+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
 const fmt=0x77c4,bit=i=>(fmt>>>i)&1;for(let i=0;i<=5;i++)set(8,i,bit(i));set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));for(let i=9;i<15;i++)set(14-i,8,bit(i));for(let i=0;i<8;i++)set(size-1-i,8,bit(i));for(let i=8;i<15;i++)set(8,size-15+i,bit(i));set(8,size-8,1);
 let p=0,up=true;for(let right=size-1;right>=1;right-=2){if(right===6)right=5;for(let i=0;i<size;i++){const y=up?size-1-i:i;for(let j=0;j<2;j++){const x=right-j;if(grid[y][x]!==null)continue;const b=p<words.length*8?(words[p>>>3]>>>(7-p%8))&1:0;set(x,y,b^((x+y)%2===0?1:0));p++}}up=!up}
 return grid;
}
function showInviteQR(panel,r){
 if(!r||r.expires<=Date.now())throw Error('Код запрошення вже не чинний.');
 if(!panel.hidden&&panel.dataset.code===r.code){clearInviteQR(panel);return}
 const grid=qrInviteMatrix(joinURL(r.code)),ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
 svg.setAttribute('viewBox','0 0 49 49');svg.setAttribute('role','img');svg.setAttribute('aria-label','QR-код для приєднання');svg.setAttribute('shape-rendering','crispEdges');
 const bg=document.createElementNS(ns,'rect');bg.setAttribute('width','49');bg.setAttribute('height','49');bg.setAttribute('fill','#fff');svg.append(bg);
 const path=document.createElementNS(ns,'path');path.setAttribute('fill','#000');path.setAttribute('d',grid.flatMap((row,y)=>row.flatMap((b,x)=>b?['M'+(x+4)+' '+(y+4)+'h1v1h-1z']:[])).join(''));svg.append(path);
 const label=document.createElement('strong');label.textContent=displayCode(r.code);panel.replaceChildren(svg,label);panel.dataset.code=r.code;panel.hidden=false;
 clearTimeout(panel.qrExpiry);
 if(!panel.hasAttribute('data-room-qr'))panel.qrExpiry=setTimeout(()=>{if(panel.dataset.code===r.code)clearInviteQR(panel)},Math.max(0,r.expires-Date.now()+100));
}
function renderRoomInvite(){
 const input=q('[data-link]'),r=currentRoomCode(session),requestKey=inviteRequestKey(session),loading=roomCodeRequests.has(requestKey),error=autoInviteKey===requestKey?autoInviteError:'';
 const value=r?joinURL(r.code):'';if(input.value!==value)input.value=value;input.placeholder=loading?'Створюємо коротке посилання…':error?'Не вдалося створити посилання':'Коротке посилання';
 const codeInput=q('[data-room-code-value]');codeInput.hidden=!r;codeInput.value=r?displayCode(r.code):'';
 const timer=q('[data-room-invite-status]'),notice=q('[data-room-invite-notice]');
 timer.hidden=!r||!!r.lasting;
 if(r)displayInviteTime(r);
 q('[data-room-entry-hint]').textContent=r?.lasting?'Посилання постійне: надішліть його один раз.':r?.openView?'За посиланням одразу видно дошку. Редагування надаєте ви.':r?'Для входу потрібен ваш дозвіл.':'';
 const message=error?'Запрошення недоступне. Натисніть «Копіювати посилання», щоб повторити.':
  loading?'Створюємо запрошення…':!requestKey?'Запрошення недоступне.':
  r&&inviteRenewed?'Посилання оновлено. Надішліть нове тим, хто ще не приєднався.':'';
 if(notice.textContent!==message)notice.textContent=message;
 const panel=q('[data-room-qr]'),toggle=q('[data-room-show-qr]'),expanded=roomQRVisible&&!!r;
 if(!expanded)clearInviteQR(panel);
 else if(panel.dataset.code!==r.code)showInviteQR(panel,r);
 q('[data-room-invite]').toggleAttribute('data-expanded',expanded);
 toggle.setAttribute('aria-expanded',String(expanded));
 const caption=expanded?'Сховати QR':'QR-код';
 if(toggle.textContent!==caption)toggle.textContent=caption;
}
async function toggleRoomQR(){
 if(roomQRVisible&&!q('[data-room-qr]').hidden){roomQRVisible=false;renderRoomInvite();return}
 const owner=session,requestKey=inviteRequestKey(owner);
 const r=await ensureRoomCode(owner);
 if(!dialog?.open||roomScreen!=='active'||session!==owner||!requestKey||inviteRequestKey(session)!==requestKey)return;
 autoInviteKey=requestKey;autoInviteError='';roomQRVisible=true;
 scheduleInviteExpiry(r,requestKey);renderRoomInvite();
 const panel=q('[data-room-qr]');
 if(!panel.hidden)panel.scrollIntoView({block:'nearest'});
}

async function createLessonCode(){
 if(selectedLesson==='all'||selectedLesson==='unassigned')throw Error('Оберіть конкретне заняття.');
 if(activeCode())throw Error('Спочатку вимкніть чинний код.');
 const tasks=scopedTasks();if(!tasks.length||tasks.some(t=>!valid(t.invite)))throw Error('Немає активних дошок із дійсними запрошеннями.');
 const d=await call('code-create',{openView:tasks.length===1,rooms:tasks.map(t=>({room:t.room,token:t.token,invite:t.invite}))});
 if(!normalizeCode(d.code)||!valid(d.revoke)||!Number.isFinite(d.expires))throw Error('Некоректна відповідь сервера.');
 try{saveCode({lesson:selectedLesson,endpoint:endpoint(),code:d.code,revoke:d.revoke,expires:d.expires,rooms:d.rooms})}catch(e){await call('code-revoke',{code:d.code,revoke:d.revoke}).catch(()=>{});throw e;}
 renderTasks();note(d.openView?'Код створено. Перегляд доступний одразу.':'Код створено. Вхід за дозволом учителя.');
}
async function revokeLessonCode(){const r=activeCode();if(!r)throw Error('Немає чинного коду.');if(!await window.mbDialogs.confirm('Вимкнути код для нових входів? Уже приєднані учасники залишаться на дошках.'))return;await call('code-revoke',{code:r.code,revoke:r.revoke});saveCode(null);renderTasks();note('Код вимкнено.');}
async function copyLessonCode(link){const r=activeCode();if(!r)throw Error('Немає чинного коду.');const value=link?joinURL(r.code):displayCode(r.code);try{await navigator.clipboard.writeText(value);note(link?'Посилання скопійовано.':'Код скопійовано.')}catch{const input=q('[data-lesson-code-value]');input.value=value;input.focus();input.select();note('Скопіюйте виділене значення.');}}
async function joinLessonCode(){if(session)throw Error('Спочатку вийдіть з поточної дошки.');const code=normalizeCode(q('[data-join-code]').value);if(!code)throw Error('Введіть код із 12 символів.');let d;
 try{d=await call('code-join',{code})}catch(e){
  if(e.code!==401||!e.room)throw e;
  // The code of a lasting board: its own page asks the pupil to sign in.
  location.replace(boardURL({room:e.room,permanent:true,joinCode:code}));return;
 }
 if(!['pending','viewer'].includes(d.role)||!valid(d.room)||!valid(d.token))throw Error('Некоректна відповідь сервера.');save({...d,endpoint:endpoint(),joinCode:code,openOnApproval:true});q('[data-join-code]').value='';clearInvite();render();stopStatusTimer();startStatusTimer();await status();}
// A lasting board belongs to one pupil or group from the teacher's list and keeps one link for all lessons.
// The board's address holds the code, so a reload, a bookmark or another device opens the same board.
// The link alone opens nothing. A pupil signs in once, the teacher allows them once, and a device key does the rest.
const lastingKeysKey='mb-lasting-keys-v1';
let joiningLasting=false,lastingRejoined=0,lastingEntry=null,lastingAttempt=0;
function lastingCode(){const m=location.hash.match(/^#mbdoshka=([2-9A-HJ-NP-Z]{12})$/);return m?m[1]:''}
function boardURL(d){
 const u=new URL(location.pathname,location.origin),code=d.permanent&&d.role!=='owner'?normalizeCode(d.joinCode):'';
 u.searchParams.set('mbWorkspace',d.room.slice(0,32));u.searchParams.set('mbOnlineRoom',d.room);
 if(code)u.hash='mbdoshka='+code;
 return u.href;
}
function lastingKeys(){try{const d=JSON.parse(localStorage.getItem(lastingKeysKey));return d&&typeof d==='object'&&!Array.isArray(d)?d:{}}catch{return {}}}
function rememberLastingKey(room,value){
 const all=lastingKeys();if(value)all[room]=value;else delete all[room];
 try{localStorage.setItem(lastingKeysKey,JSON.stringify(all))}catch{}
}
async function enterLasting(code,room,proof){
 const saved=lastingKeys()[room];
 const d=await call('lasting-join',{code,...(proof||(valid(saved)?{key:saved}:{}))});
 if(d.permanent!==true||!['editor','viewer','pending'].includes(d.role)||!valid(d.token)||!valid(d.key)||d.room!==room)throw Object.assign(Error('Посилання веде на іншу дошку.'),{code:403});
 rememberLastingKey(room,d.key);
 const {key:_,...seat}=d;return seat;
}
const lastingGone=e=>[403,404,410].includes(e?.code);
async function joinLasting(proof){
 const code=lastingCode(),room=new URLSearchParams(location.search).get('mbOnlineRoom'),attempt=++lastingAttempt;
 joiningLasting=true;paintSync('Підключення до дошки…');
 try{
  let seat=await enterLasting(code,room,proof);
  if(seat.role==='pending'){
   showLastingWait(seat);
   seat=await waitForTeacher(code,room,seat,attempt);
   if(!seat)return;
  }
  if(attempt!==lastingAttempt)return;
  closeLastingEntry();
  save({...seat,endpoint:endpoint(),joinCode:code});joiningLasting=false;
  if(!inWorkspace())throw Error('Дошку не відкрито.');
  render();startRoomBoard();
 }catch(e){
  if(attempt!==lastingAttempt)return;
  if(lastingGone(e)){
   closeLastingEntry();joiningLasting=false;stopped=true;paintSync('Посилання вже не діє.');
   await window.mbDialogs.alert('Це посилання вже не діє. Попросіть учителя надіслати нове.');return;
  }
  if(e.code===401||proof){
   const known=!!lastingKeys()[room];
   if(e.code===401)rememberLastingKey(room,null);
   paintSync('Очікуємо на вхід.');
   showLastingSignIn(e.rejected?'Учитель не підтвердив вхід. Перевірте акаунт або ім’я та спробуйте ще раз.':
    proof?(e.code===401?'Google не підтвердив вхід. Спробуйте ще раз.':e.code===400?'Напишіть ім’я літерами.':e.code===409||e.code===429?'Зараз забагато охочих увійти. Спробуйте трохи згодом.':'Немає зв’язку. Спробуйте ще раз.'):
    known?'Увійдіть ще раз, щоб відкрити дошку.':'');
   return;
  }
  paintSync('Немає зв’язку. Підключимося автоматично.');setTimeout(()=>{if(attempt===lastingAttempt)joinLasting()},4000);
 }
}
// Asks every two seconds until the teacher decides. A rejected request no longer has a valid key.
async function waitForTeacher(code,room,seat,attempt){
 for(;;){
  await new Promise(done=>setTimeout(done,2000));
  if(attempt!==lastingAttempt)return null;
  try{
   const d=await call('status',{room:seat.room,token:seat.token});
   if(['editor','viewer'].includes(d.role))return {...seat,role:d.role};
  }catch(e){
   if(attempt!==lastingAttempt)return null;
   if(e.code===410)throw e;
   if(e.code!==403)continue;
   try{seat=await enterLasting(code,room)}catch(again){
    if(again.code===401)throw Object.assign(again,{rejected:true});
    if(lastingGone(again))throw again;
    continue;
   }
   if(seat.role!=='pending')return seat;
  }
 }
}
function closeLastingEntry(){lastingEntry?.remove();lastingEntry=null}
function lastingPanel(title,...lines){
 if(!lastingEntry){
  const style=document.createElement('style');
  style.textContent=`
#mb-lasting-entry{box-sizing:border-box;width:min(400px,calc(100vw - 24px));margin:auto;padding:22px;border:1px solid var(--line,#52647c);border-radius:14px;background:var(--panel,#15243a);color:var(--ink,var(--text,#e8eff8));font:14px/1.5 system-ui,sans-serif}
#mb-lasting-entry::backdrop{background:rgba(8,14,26,.72)}
#mb-lasting-entry h2{margin:0 0 8px;font-size:19px;color:inherit}
#mb-lasting-entry p{margin:0 0 12px;color:inherit}
#mb-lasting-entry [data-problem]{font-weight:700}
#mb-lasting-entry [data-google]{display:flex;justify-content:center;min-height:44px;margin:14px 0;color-scheme:light}
#mb-lasting-entry form{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
#mb-lasting-entry label{flex:1 0 100%}
#mb-lasting-entry input{box-sizing:border-box;flex:1 1 170px;min-width:0;min-height:44px;padding:8px 12px;border:1px solid var(--line,#52647c);border-radius:9px;background:transparent;color:inherit;font:inherit;font-size:16px}
#mb-lasting-entry button{min-height:44px;padding:8px 15px;border:1px solid var(--line,#52647c);border-radius:9px;background:transparent;color:inherit;font:inherit;cursor:pointer}
#mb-lasting-entry summary{padding:10px 0;cursor:pointer}
#mb-lasting-entry small{display:block;opacity:.8}`;
  lastingEntry=document.createElement('dialog');lastingEntry.id='mb-lasting-entry';lastingEntry.setAttribute('aria-labelledby','mb-lasting-title');
  lastingEntry.append(style,document.createElement('div'));
  // The board behind must stay closed until the person is let in: no shared close button and no Escape.
  lastingEntry.dataset.mb664Ready='1';
  lastingEntry.addEventListener('cancel',e=>e.preventDefault());
  for(const type of ['keydown','keyup','pointerdown','click','paste'])lastingEntry.addEventListener(type,e=>e.stopPropagation());
  document.body.append(lastingEntry);
 }
 if(!lastingEntry.open)lastingEntry.showModal();
 const heading=document.createElement('h2');heading.id='mb-lasting-title';heading.textContent=title;
 lastingEntry.lastElementChild.replaceChildren(heading,...lines.map(text=>{const p=document.createElement('p');p.textContent=text;return p}));
 return lastingEntry.lastElementChild;
}
function showLastingWait(seat){
 const box=lastingPanel('Очікуємо на вчителя','Учитель побачить ваш запит'+(seat.myAlias?' від «'+seat.myAlias+'»':'')+'. Щойно він дозволить вхід, дошка відкриється сама.','Не закривайте цю сторінку. Дозвіл потрібен лише один раз.');
 box.setAttribute('role','status');
 const other=document.createElement('button');other.type='button';other.textContent='Увійти інакше';
 other.onclick=()=>{lastingAttempt++;rememberLastingKey(seat.room,null);call('leave',{room:seat.room,token:seat.token}).catch(()=>{});showLastingSignIn('')};
 box.append(other);paintSync('Очікуємо на дозвіл учителя.');
}
function showLastingSignIn(problem){
 const box=lastingPanel('Увійдіть, щоб відкрити дошку','Учитель один раз підтвердить, що це ви. Далі дошка відкриватиметься одразу.');
 box.removeAttribute('role');
 if(problem){const p=document.createElement('p');p.dataset.problem='';p.setAttribute('role','alert');p.textContent=problem;box.append(p)}
 const host=document.createElement('div');host.dataset.google='';host.textContent='Завантажуємо вхід через Google…';
 const hint=document.createElement('small');hint.textContent='Якщо вікно Google не відкривається, відкрийте це посилання у Chrome або Safari.';
 const guest=document.createElement('details');
 guest.innerHTML='<summary>Немає акаунта Google</summary><form><label for="mb-lasting-name">Ваше ім’я для вчителя</label><input id="mb-lasting-name" maxlength="24" autocomplete="off" required><button>Попросити вхід</button></form><small>На іншому пристрої вчитель має підтвердити вас ще раз.</small>';
 guest.querySelector('form').onsubmit=e=>{
  e.preventDefault();const name=guest.querySelector('input').value.trim();if(!name)return;
  guest.querySelector('button').disabled=true;joinLasting({name});
 };
 box.append(host,hint,guest);
 loadTeacherGsi().then(()=>{
  const id=window.MMCO_GOOGLE_CONFIG?.clientId;if(!id||!window.google?.accounts?.id)throw Error();
  if(!host.isConnected)return;
  window.google.accounts.id.initialize({client_id:id,ux_mode:'popup',callback:d=>{
   if(typeof d?.credential!=='string'||!lastingEntry)return;
   lastingPanel('Перевіряємо вхід…');joinLasting({credential:d.credential});
  }});
  host.replaceChildren();
  window.google.accounts.id.renderButton(host,{theme:'filled_blue',size:'large',text:'signin_with',locale:'uk',width:280});
 }).catch(()=>{
  if(!host.isConnected)return;
  const again=document.createElement('button');again.type='button';again.textContent='Google не завантажився. Повторити';
  again.onclick=()=>showLastingSignIn('');host.replaceChildren(again);
 });
}
// The server forgets a pupil after ten quiet minutes. The device key lets the same tab come back.
// true: joined again, null: no connection yet, false: access has really ended.
async function rejoinLasting(old){
 if(!old?.permanent||old.role==='owner'||!normalizeCode(old.joinCode)||Date.now()-lastingRejoined<5000)return false;
 if(!lastingKeys()[old.room])return false;
 try{
  const d=await enterLasting(old.joinCode,old.room);if(session!==old||d.role==='pending')return false;
  lastingRejoined=Date.now();statusSeq++;modeVersion++;
  Object.assign(old,{token:d.token,role:d.role,myLabel:d.myLabel,myAlias:d.myAlias,requested:false,hand:false});
  try{sessionStorage.setItem(key,JSON.stringify(old))}catch{}
  stopLive();startLive();return true;
 }catch(e){
  if(e.code===401)rememberLastingKey(old.room,null);
  return e.code===401||lastingGone(e)?false:null;
 }
}
async function openLasting(sid){
 const d=await call('lasting-open',{...teacherCredentials(),sid});
 if(d.permanent!==true||d.role!=='owner'||![d.room,d.token,d.invite].every(valid)||!normalizeCode(d.code))throw Error('Сервер не підтвердив дошку.');
 return d;
}
// The label stays in this tab; the server only knows the random id from the teacher's list.
window.mbLasting=Object.freeze({
 available:()=>!!endpoint()&&!sharedCopyMode(),
 async link(sid){return joinURL((await openLasting(sid)).code)},
 // The entry of the teacher's list whose board is open.
 sid:()=>inWorkspace()&&session?.role==='owner'&&session.permanent&&ownLasting()?.sid||'',
 // What is on a lasting board, also while another one is open. Photos stay behind.
 async read(sid){
  if(this.sid()===sid&&bridge())return {raw:bridge().read(),page:window.mbBoardPages?.page};
  const d=await openLasting(sid),board=await call('board-read',{room:d.room,token:d.token,packed:true});return board.raw?{raw:board.raw}:null;
 },
 // Who answered which exercise there: the first answers of each person, under the names they go by on that board.
 async answers(sid){const d=this.sid()===sid?auth():await openLasting(sid);return (await call('exercise-list',{room:d.room,token:d.token})).people},
 // Which homework of that board every handed-in work is, [{key, ids}]; the teacher's grade is kept under such an id.
 async handed(sid){const d=this.sid()===sid?auth():await openLasting(sid);return (await call('exercise-list',{room:d.room,token:d.token})).handed||[]},
 // The same with the exercises of lessons put away: they still tell which topics are weak.
 async work(sid){
  const saved=await this.read(sid);if(!saved)return null;
  try{
   const d=this.sid()===sid?auth():await openLasting(sid),{exercises}=await call('archive-exercises',{room:d.room,token:d.token}),b=JSON.parse(saved.raw),here=new Set(b.pages.flat().map(o=>o._id));
   b.pages.push(exercises.filter(o=>!here.has(o._id)));return {...saved,raw:JSON.stringify(b)};
  }catch{return saved}
 },
 // Lessons put away from that board, for the summary for parents: what there is, and any of them whole.
 async archived(sid){
  const d=this.sid()===sid?auth():await openLasting(sid),ask=(action,extra)=>call(action,{room:d.room,token:d.token,...extra});
  return {lessons:(await ask('archive-list')).lessons,read:id=>ask('archive-read',{id})};
 },
 // Files made from this board carry the same name.
 name:()=>inWorkspace()&&session?.role==='owner'&&session.permanent&&session.label||'',
 // bring: the storage key of the personal board whose pages join this one.
 async start(sid,label,{bring='',demo=false,video=false,welcome=false}={}){
  const d=await openLasting(sid);
  // From one shared board straight to another; the first one is saved and copied before it is left.
  if(inWorkspace()){
   if(d.room===session.room)return 'here';
   if(!await leaveBoard('Перейти на іншу дошку?'))return false;
  }
  if(demo)await call('mode-set',{room:d.room,token:d.token,mode:'demo'});
  if(session?.role==='owner')rememberOwner(session);
  save({...d,endpoint:endpoint(),label,sid});rememberOwn(d.room,sid,label);
  if(!sessionStorage.getItem(key)?.includes(d.room))throw Error('Для входу дозвольте збереження даних цієї вкладки.');
  try{
   for(const [name,on] of [[videoNextKey,video],[welcomeKey,welcome]])if(on)sessionStorage.setItem(name,d.room);
   if(bring)sessionStorage.setItem(bringKey,JSON.stringify({room:d.room,key:bring}));else sessionStorage.removeItem(bringKey);
  }catch{if(bring)throw Error('Для входу дозвольте збереження даних цієї вкладки.')}
  window.mb309Cloud?.detach('Перехід до спільної дошки.');location.assign(boardURL(d));
 },
 async remove(sid){
  if(inWorkspace()&&(await openLasting(sid)).room===session.room)throw Error('Ця дошка зараз відкрита. Перейдіть на іншу дошку й видаліть її звідти.');
  await call('lasting-delete',{...teacherCredentials(),sid});if(!inWorkspace()&&session?.permanent&&session.role==='owner')save(null);
 }
});
function renderLessonCode(){
 const r=activeCode(),eligible=selectedLesson!=='all'&&selectedLesson!=='unassigned'&&scopedTasks().length>0;
 q('[data-lesson-code-panel]').hidden=!eligible;
 q('[data-lesson-code-create]').disabled=busy||!eligible||!!r;
 q('[data-lesson-code-revoke]').disabled=busy||!r;q('[data-lesson-code-copy]').disabled=busy||!r;q('[data-lesson-code-link]').disabled=busy||!r;q('[data-lesson-code-qr]').disabled=busy||!r;syncInviteQR(q('[data-lesson-qr]'),r);
 q('[data-lesson-code-value]').value=r?displayCode(r.code):'';q('[data-lesson-code-status]').textContent=r?'Чинний до '+new Date(r.expires).toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'})+' · '+r.rooms+' дошок. Якщо змінили склад дошок або запрошення, створіть новий код.':'Код ще не створено.';
}
function renderPendingRequests(tasks){
 const wrap=q('[data-lesson-pending]');wrap.replaceChildren();let n=0;
 for(const t of tasks){const state=roomOverview.get(t.room);if(!state||state.error)continue;for(const m of state.pending||[]){n++;const row=document.createElement('div'),label=document.createElement('span');label.textContent=t.label+' · '+m.label+(m.requested?' · хоче писати':' · чекає на вхід');row.append(label);const actions=document.createElement('div');actions.className='mb318-actions';
 for(const [txt,role] of (m.requested?[['Дозволити писати','editor'],['Лише перегляд','viewer']]:[['Дозволити роботу','editor'],['Лише перегляд','viewer'],['Відхилити','reject']])){const b=document.createElement('button');b.type='button';b.textContent=txt;b.disabled=busy;b.onclick=run(async()=>{await call(role==='reject'?'pending-reject':'role-set',{room:t.room,token:t.token,id:m.id,...(role==='reject'?{}:{role,writeNow:role==='editor'})});rememberOverview(t,await call('status',{room:t.room,token:t.token}));renderTasks();note('Запит опрацьовано.');});actions.append(b);}row.append(actions);wrap.append(row);}}
 q('[data-lesson-pending-count]').textContent=n+' запитів за останніми перевіреними статусами. Оновіть запити.';
}

function selectLesson(value){selectedLesson=value;try{sessionStorage.setItem(lessonSelectionKey,value)}catch{}}
function renderLessonPicker(tasks){
 const el=q('[data-lesson-scope]');if(!el)return;const entries=lessonOptions(tasks);
 if(selectedLesson!=='all'&&selectedLesson!=='unassigned'&&!entries.some(([id])=>id===selectedLesson))selectLesson('all');
 el.replaceChildren();for(const [id,name] of [['all','Усі заняття'],['unassigned','Окремі дошки'],...entries]){const o=document.createElement('option');o.value=id;o.textContent=name;el.append(o)}el.value=selectedLesson;el.disabled=busy;
 const scoped=lessonScope(tasks,selectedLesson),last=scoped.map(t=>roomOverview.get(t.room)).filter(m=>m&&!m.error),online=last.reduce((n,m)=>n+(m.onlineGuests||0),0);
 q('[data-lesson-summary]').textContent=scoped.length+' дошок · перевірені статуси: '+last.length+' · учасники онлайн за останніми статусами (без учителя): '+online;
 const title=q('[data-lesson-title]');if(title.dataset.lesson!==selectedLesson){title.dataset.lesson=selectedLesson;title.value=selectedLesson==='all'||selectedLesson==='unassigned'?'':entries.find(([id])=>id===selectedLesson)?.[1]||'';}
 q('[data-lesson-rename]').disabled=busy||selectedLesson==='all'||selectedLesson==='unassigned';q('[data-lesson-title]').disabled=busy||selectedLesson==='all'||selectedLesson==='unassigned';q('[data-lesson-demo]').disabled=busy||selectedLesson==='all'||!scoped.length;q('[data-lesson-edit]').disabled=busy||selectedLesson==='all'||!scoped.length;
 q('[data-task-archive-all]').textContent=selectedLesson==='all'?'Зберегти всі дошки на Drive':'Зберегти дошки заняття на Drive';renderLessonCode();renderPendingRequests(scoped);
}
function invalidateReview(){reviewRows.clear();reviewLoaded=false;reviewFilter='';reviewFetchedAt=null;renderReview()}
function renameLesson(){
 const name=q('[data-lesson-title]').value.trim();if(!name||name.length>80||selectedLesson==='all'||selectedLesson==='unassigned')throw Error('Оберіть заняття та введіть назву (до 80 символів).');
 const tasks=taskList();writeTasks(tasks.map(t=>t.lessonId===selectedLesson?{...t,lessonName:name}:t));if(session?.role==='owner'&&session.lessonId===selectedLesson){session.lessonName=name;try{sessionStorage.setItem(key,JSON.stringify(session))}catch{}}renderTasks();note('Назву заняття змінено.');
}
async function setLessonMode(mode){
 if(!['demo','edit'].includes(mode)||selectedLesson==='all')throw Error('Оберіть конкретне заняття.');
 const tasks=scopedTasks();if(!tasks.length)throw Error('Немає активних дошок.');
 let done=0,failed=0;for(const t of tasks){try{await call('mode-set',{room:t.room,token:t.token,mode});const d=await call('status',{room:t.room,token:t.token});rememberOverview(t,d);done++;}catch{failed++;roomOverview.set(t.room,{error:'Не вдалося підтвердити режим',at:Date.now()});}renderTasks();}
 if(session&&tasks.some(t=>t.room===session.room))await status();
 note('Режим підтверджено для '+done+' із '+tasks.length+' дошок'+(failed?'; не підтверджено: '+failed:'')+'.');
}
function chooseLesson(){if(busy)return;selectLesson(q('[data-lesson-scope]').value);reviewReference=null;reviewTemplate=null;q('[data-review-template-status]').textContent='';q('[data-review-triangle]').replaceChildren();q('[data-review-reference-preview]').replaceChildren();invalidateReview();renderTasks();}
function readReviewCache(){try{const data=JSON.parse(sessionStorage.getItem(lessonReviewKey)||'null');if(!data||data.endpoint!==endpoint()||!Array.isArray(data.records)||!Array.isArray(data.first))return null;return data}catch{return null}}
const reviewConfirmed=new Map();
function restoreReviewCache(){
 const data=readReviewCache();if(!data)return;
 const live=new Set(taskList().map(t=>t.room));const safe=entries=>entries.filter(e=>Array.isArray(e)&&typeof e[0]==='string'&&live.has(e[0].split(':')[1])&&e[1]&&Number.isSafeInteger(e[1].revision)&&Number.isFinite(e[1].submittedAt)&&Array.isArray(e[1].tags)&&e[1].tags.length<=30&&e[1].tags.every(t=>typeof t==='string'&&t.length<=80)).slice(-240);
 for(const [id,r] of safe(data.records))reviewConfirmed.set(id,r);for(const [id,r] of safe(data.first))reviewFirst.set(id,r);
 for(const tag of Array.isArray(data.categories)?data.categories:[])if(typeof tag==='string'&&tag.length<=80&&!reviewCategories.includes(tag)&&reviewCategories.length<30)reviewCategories.push(tag);
}
function persistReviewCache(){
 try{const live=new Set(taskList().map(t=>t.room));const pack=map=>[...map].filter(([id])=>live.has(id.split(':')[1])).slice(-240).map(([id,r])=>[id,{revision:r.revision,submittedAt:r.submittedAt,tags:[...r.tags]}]);
 sessionStorage.setItem(lessonReviewKey,JSON.stringify({endpoint:endpoint(),records:pack(reviewConfirmed),first:pack(reviewFirst),categories:reviewCategories}));
 return true;
 }catch{note('Не вдалося зберегти позначки у вкладці. Експортуйте звіт перед оновленням.');return false;}
}
function recordReview(id,row){const k=reviewKey(id);if(row.confirmed)reviewConfirmed.set(k,{revision:row.revision,submittedAt:row.submittedAt,tags:[...row.tags]});else reviewConfirmed.delete(k);persistReviewCache();}


// The teacher may forbid leaving the shown page during a demonstration. An older server says nothing about it.
let roamAllowed=true,roamKnown=false;
// Everybody on a shared board sees the same place: the teacher leads, a pupil who moved the board returns with the next step.
let sharedView=false,placedAt=null,followedTo='',ledAt=null,presenterBy='',handAt=-1e9;
const myTag=Math.random().toString(36).slice(2,14);
let followPresenter=true,presenterPage=0,taskProgressState=null;
let presenterView=null,liveView=null,viewFrame=0,viewTimer=0,viewAt=0,lastSentView=null;
async function archiveTasks(all){const tasks=all?scopedTasks():[selectedTask()];if(!tasks.length)throw Error('Немає активних дошок.');const drive=window.mb316Drive;if(!drive?.ready())throw Error('Спочатку підключіть Google Drive на особистій дошці, потім поверніться до цього меню.');const entries=[];for(const t of tasks){note('Читання: '+t.label);const d=await call('board-read',{room:t.room,token:t.token});if(d.role!=='owner'||!d.raw||!Number.isSafeInteger(d.revision)||d.revision<1)throw Error('Немає доступної опублікованої версії: '+t.label);entries.push({name:t.label,raw:checked(d.raw,maxWhole),revision:d.revision});}const result=await drive.archive(entries,note);note('Перевірено '+result.count+' файлів у новій папці «'+result.name+'». Дошки залишаються відкритими.');}
// v318: owner dashboard uses existing authenticated room actions; no background polling of all rooms.
const roomOverview=new Map();
// v319: read-only, deliberately limited preview. Never apply a remote lesson to the board.
const roomPreviews=new Map();
const previewPoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<=1e7&&Math.abs(p.y)<=1e7;
const previewPolys={tri:3,rtri:3,scal:3,eq:3,rect:4,sq:4,par:4,rhomb:4,trap:4,rtrap:4,kite:4,pent:5,hex:6,oct:8,ngon:7};
function previewVertices(o){
 const P=(x,y)=>({x,y}),x0=Math.min(o.a.x,o.b.x),x1=Math.max(o.a.x,o.b.x),y0=Math.min(o.a.y,o.b.y),y1=Math.max(o.a.y,o.b.y),w=x1-x0,h=y1-y0,cx=(x0+x1)/2,cy=(y0+y1)/2;let v;
 if(o.vertices?.length>=3){if(o.vertices.length>128||!o.vertices.every(previewPoint))return null;v=o.vertices;}
 else switch(o.type){
 case 'rect':v=[P(x0,y1),P(x1,y1),P(x1,y0),P(x0,y0)];break;
 case 'tri':v=[P(x0,y1),P(x1,y1),P(cx,y0)];break;
 case 'rtri':v=[P(x0,y1),P(x1,y1),P(x0,y0)];break;
 case 'scal':v=[P(x0,y1),P(x1,y1),P(x0+w*.3,y0)];break;
 case 'eq':{const s=Math.min(w,h/Math.sqrt(.75));v=[P(cx-s/2,y1),P(cx+s/2,y1),P(cx,y1-s*Math.sqrt(.75))];break;}
 case 'sq':{const s=Math.min(w,h);v=[P(x0,y1),P(x0+s,y1),P(x0+s,y1-s),P(x0,y1-s)];break;}
 case 'par':v=[P(x0,y1),P(x1-w*.25,y1),P(x1,y0),P(x0+w*.25,y0)];break;
 case 'rhomb':v=[P(x0,cy),P(cx,y1),P(x1,cy),P(cx,y0)];break;
 case 'trap':v=[P(x0,y1),P(x1,y1),P(x1-w*.2,y0),P(x0+w*.2,y0)];break;
 case 'rtrap':v=[P(x0,y1),P(x1,y1),P(x1-w*.3,y0),P(x0,y0)];break;
 case 'kite':v=[P(cx,y1),P(x1,y0+h*.35),P(cx,y0),P(x0,y0+h*.35)];break;
 default:{const n=o.type==='ngon'?(o.n||7):previewPolys[o.type];if(!Number.isInteger(n)||n<3||n>128)return null;const r=Math.min(w,h)/2;v=Array.from({length:n},(_,i)=>P(cx+r*Math.cos(-Math.PI/2+i*2*Math.PI/n),cy+r*Math.sin(-Math.PI/2+i*2*Math.PI/n)));}
 }
 const a=Number.isFinite(o.rot)?o.rot*Math.PI/180:0,c=Math.cos(a),s=Math.sin(a);return v.map(p=>P(cx+(p.x-cx)*c-(p.y-cy)*s,cy+(p.x-cx)*s+(p.y-cy)*c));
}
function makePreview(raw,pageNo,anonymous=false){
 const d=JSON.parse(checked(raw)),total=d.pages.length;if(pageNo>total)return {total,missing:true};const page=d.pages[pageNo-1],models=[];let skipped=0,hidden=0,points=0;const limit=6000;
 const P=(x,y)=>({x,y});const point=(p)=>previewPoint(p);const validBox=o=>point(o.a)&&point(o.b);
 for(const o of page){
  if(o.layerHidden||o.hidden||o.mb18v14Label||(anonymous&&['text','pen','marker','eraser','img'].includes(o.type))){hidden++;continue;}
  if(models.length>=300||o.face||o.mb306Metric){skipped++;continue;}
  const color=typeof o.color==='string'&&/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(o.color)?o.color:'#172033';let m={color,size:Number.isFinite(o.size)?Math.max(.5,Math.min(40,o.size)):2,dash:!!o.dash,fill:!!o.fill};
  if(Object.hasOwn(previewPolys,o.type)&&validBox(o)){const v=previewVertices(o);if(!v){skipped++;continue;}m={...m,kind:'path',pts:v,closed:true};}
  else if(['line','arrow'].includes(o.type)&&validBox(o)&&!o.infinite){m={...m,kind:'path',pts:[o.a,o.b],arrow:o.type==='arrow'};}
  else if(o.type==='angle'&&[o.p1,o.v,o.p2].every(point)){m={...m,kind:'path',pts:[o.p1,o.v,o.p2]};}
  else if(['pen','marker','eraser'].includes(o.type)&&Array.isArray(o.pts)&&o.pts.length&&o.pts.length<=limit-points&&o.pts.every(point)){m={...m,kind:'path',pts:o.pts,erase:o.type==='eraser',marker:o.type==='marker'};}
  else if(o.type==='circle'&&validBox(o)){const r=Math.hypot(o.b.x-o.a.x,o.b.y-o.a.y);m={...m,kind:'ellipse',c:o.a,rx:r,ry:r,rot:0,center:true};}
  else if(o.type==='ellipse'&&validBox(o)){m={...m,kind:'ellipse',c:P((o.a.x+o.b.x)/2,(o.a.y+o.b.y)/2),rx:Math.abs(o.a.x-o.b.x)/2,ry:Math.abs(o.a.y-o.b.y)/2,rot:Number.isFinite(o.rot)?o.rot*Math.PI/180:0};}
  else if(o.type==='arc'&&point(o.c)&&Number.isFinite(o.r)&&o.r>=0&&o.r<=1e7&&Number.isFinite(o.a0)&&Number.isFinite(o.a1)){m={...m,kind:'arc',c:o.c,rx:o.r,ry:o.r,start:o.a0,end:o.a1};}
  else if(o.type==='text'&&point(o.a)&&typeof o.text==='string'){const text=o.text.slice(0,240).split('\n').slice(0,5),fs=Number.isFinite(o.fs)?Math.max(10,Math.min(80,o.fs)):20;m={...m,kind:'text',a:o.a,text,fs};if(o.text.length>240||o.text.split('\n').length>5)skipped++;}
  else {skipped++;continue;}
  points+=m.pts?.length||0;if(points>limit){skipped++;continue;}models.push(m);
 }
 const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;canvas.className='mb319-preview';const c=canvas.getContext('2d');if(!c)throw Error('Перегляд недоступний');
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;const bound=(x,y)=>{minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);};
 for(const m of models){if(m.erase)continue;if(m.pts){for(const p of m.pts)bound(p.x,p.y);}else if(m.kind==='text'){bound(m.a.x,m.a.y);bound(m.a.x+Math.max(...m.text.map(t=>t.length),1)*m.fs*.65,m.a.y+m.text.length*m.fs*1.25);}else{const rx=m.kind==='ellipse'?Math.hypot(m.rx*Math.cos(m.rot),m.ry*Math.sin(m.rot)):m.rx,ry=m.kind==='ellipse'?Math.hypot(m.rx*Math.sin(m.rot),m.ry*Math.cos(m.rot)):m.ry;bound(m.c.x-rx,m.c.y-ry);bound(m.c.x+rx,m.c.y+ry);}}
 if(Number.isFinite(minX)){
 const z=Math.min(4,292/Math.max(1,maxX-minX),152/Math.max(1,maxY-minY));c.translate(160-z*(minX+maxX)/2,90-z*(minY+maxY)/2);c.scale(z,z);c.lineCap='round';c.lineJoin='round';
 for(const m of models){c.save();c.strokeStyle=c.fillStyle=m.color;c.lineWidth=Math.max(1/z,m.size);if(m.dash)c.setLineDash([5/z,4/z]);if(m.erase){c.globalCompositeOperation='destination-out';c.lineWidth=m.size;}if(m.marker){c.globalAlpha=.35;c.lineWidth=m.size*3+10;}
 if(m.kind==='text'){c.font=m.fs+'px sans-serif';c.textBaseline='top';m.text.forEach((t,i)=>c.fillText(t,m.a.x,m.a.y+i*m.fs*1.25));}
 else{c.beginPath();if(m.kind==='path'){const [a,...rest]=m.pts;c.moveTo(a.x,a.y);if(!rest.length)c.lineTo(a.x+.01,a.y);else rest.forEach(p=>c.lineTo(p.x,p.y));if(m.closed)c.closePath();if(m.arrow){const b=m.pts[1],an=Math.atan2(b.y-a.y,b.x-a.x),l=Math.min(10+2*m.size,Math.hypot(b.x-a.x,b.y-a.y)*.28);c.moveTo(b.x-l*Math.cos(an-.4),b.y-l*Math.sin(an-.4));c.lineTo(b.x,b.y);c.lineTo(b.x-l*Math.cos(an+.4),b.y-l*Math.sin(an+.4));}}
 else if(m.kind==='ellipse')c.ellipse(m.c.x,m.c.y,m.rx,m.ry,m.rot,0,Math.PI*2);else c.arc(m.c.x,m.c.y,m.rx,m.start,m.end,m.end<m.start);
 if(m.fill&&!m.erase&&(m.closed||m.kind==='ellipse')){c.save();c.globalAlpha=.18;c.fill();c.restore();}c.stroke();if(m.center){c.beginPath();c.arc(m.c.x,m.c.y,Math.max(1/z,m.size+1.5),0,Math.PI*2);c.fill();}}
 c.restore();}
 }
 return {total,canvas,visible:models.length,skipped,hidden,empty:page.length===0};
}
function reviewAltitude(page, ref) {
 const manual=(reason)=>({reason,tags:null});
 const pt=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
 const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
 const visible=o=>o&&!o.hidden&&!o.layerHidden&&!o.mb18v14Label;
 if(!ref||!Array.isArray(page)||!Array.isArray(ref.vertices)||ref.vertices.length!==3||!ref.vertices.every(pt)||![0,1,2].includes(ref.vertex)||!Array.isArray(ref.ids))return manual("Не задано еталон.");
 const tri=page.find(o=>o._id===ref.id);
 if(!visible(tri)||!Array.isArray(tri.vertices)||tri.vertices.length!==3||!tri.vertices.every(pt)||(tri.rot||0)!==0||tri.vertices.some((p,i)=>dist(p,ref.vertices[i])>1e-6))return manual("Початковий трикутник не збігається.");
 const c=ref.vertices[ref.vertex],a=ref.vertices[(ref.vertex+1)%3],b=ref.vertices[(ref.vertex+2)%3];
 const dx=b.x-a.x,dy=b.y-a.y,L=Math.hypot(dx,dy),tol=Math.max(.01,Math.min(2,L*.01));
 if(L<=tol||Math.abs(dx*(c.y-a.y)-dy*(c.x-a.x))/L<=tol)return manual("Вироджений трикутник.");
 const original=new Set(ref.ids);
 const lines=page.filter(o=>visible(o)&&o.type==="line"&&!o.infinite&&pt(o.a)&&pt(o.b)&&!original.has(o._id)&&dist(o.a,o.b)>tol&&(dist(o.a,c)<=tol||dist(o.b,c)<=tol));
 if(lines.length!==1)return manual("Не знайдено єдиного нового відрізка з вибраної вершини. Перевірте вручну.");
 const o=lines[0],h=dist(o.a,c)<=tol?o.b:o.a;
 const onBase=Math.abs(dx*(h.y-a.y)-dy*(h.x-a.x))/L<=tol;
 const length=dist(h,c);
 if(length<=tol)return manual("Надто короткий відрізок.");
 const perpendicular=Math.abs(dx*(h.x-c.x)+dy*(h.y-c.y))/(L*length)<=Math.sin(2*Math.PI/180);
 const tags=[];
 if(!onBase)tags.push("Основа висоти не належить прямій сторони");
 if(!perpendicular)tags.push("Висота не перпендикулярна до сторони");
 if(onBase&&!perpendicular&&dist(h,{x:(a.x+b.x)/2,y:(a.y+b.y)/2})<=tol)tags.push("Висоту переплутано з медіаною");
 return {tags,reason:tags.length?"Можливі помилки. Підтвердьте або змініть.":"Властивості висоти виконано. Підтвердьте перевірку."};
}

function compareReviewedWork(first,current) {
 if(!first||!current||current.state!=="ready"||!current.confirmed||!Number.isFinite(current.submittedAt)||current.submittedAt<=first.submittedAt)return null;
 const before=new Set(first.tags),after=new Set(current.tags);
 return {fixed:[...before].filter(t=>!after.has(t)),remaining:[...before].filter(t=>after.has(t)),newErrors:[...after].filter(t=>!before.has(t))};
}
 // Lesson review is local to the teacher's tab. It never writes to student rooms.
 const reviewRows=new Map(), reviewCategories=['Висота не перпендикулярна до сторони','Основа висоти не належить прямій сторони','Висоту переплутано з медіаною','Пропущено необхідну побудову','Помилка у позначеннях','Помилка в обчисленнях','Інша математична помилка'];
 let reviewReference=null,reviewTemplate=null,reviewFilter='',reviewLoaded=false,reviewPage=1,reviewFetchedAt=null;
 function reviewEl(tag,txt){const el=document.createElement(tag);if(txt!==undefined)el.textContent=txt;return el}
 function reviewButton(txt,fn){const b=reviewEl('button',txt);b.type='button';b.onclick=fn;return b}
 function reviewReadPage(){const n=Number(q('[data-review-page]').value);if(!Number.isInteger(n)||n<1||n>1000)throw Error('Вкажіть коректний номер сторінки.');return n;}
 function readReviewTemplate(){
  const pageNo=reviewReadPage(),data=JSON.parse(checked(window.mb78CloudBoard.snapshot())),page=data.pages[pageNo-1];
  if(!page)throw Error('На особистій дошці немає такої сторінки.');
  reviewTemplate={pageNo,page};const sel=q('[data-review-triangle]');sel.replaceChildren();
  for(const o of page.filter(o=>['tri','rtri','scal','eq','ngon'].includes(o.type)&&Number.isSafeInteger(o._id)&&Array.isArray(o.vertices)&&o.vertices.length===3&&o.vertices.every(previewPoint)&&!(o.rot||0)&&!o.hidden&&!o.layerHidden)){
   const opt=reviewEl('option','Трикутник #'+o._id);opt.value=String(o._id);sel.append(opt);
  }
  reviewReference=null;
  q('[data-review-template-status]').textContent=sel.options.length?'Оберіть трикутник і вершину за схемою A/B/C (порядок збережених вершин).':'Не знайдено трикутника з трьома явно збереженими вершинами. Ручний розбір доступний.';
  renderReviewReference();renderReview();
 }
 function renderReviewReference(){
  const panel=q('[data-review-reference-preview]');panel.replaceChildren();
  if(!reviewTemplate)return;
  const id=Number(q('[data-review-triangle]').value),o=reviewTemplate.page.find(o=>o._id===id);
  if(!o?.vertices||o.vertices.length!==3)return;
  const vertex=Number(q('[data-review-vertex]').value);
  const canvas=reviewEl('canvas');canvas.width=320;canvas.height=180;canvas.className='mb319-preview';canvas.setAttribute('aria-label','Схема вибору вершини A, B або C');
  const ctx=canvas.getContext('2d');if(!ctx)return;
  const vs=o.vertices, xs=vs.map(p=>p.x),ys=vs.map(p=>p.y),x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys),scale=Math.min(250/Math.max(1,x1-x0),120/Math.max(1,y1-y0));
  const ps=vs.map(p=>({x:160+(p.x-(x0+x1)/2)*scale,y:90+(p.y-(y0+y1)/2)*scale}));
  ctx.fillStyle='#fff';ctx.fillRect(0,0,320,180);ctx.strokeStyle='#345b90';ctx.lineWidth=2;ctx.beginPath();ps.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.stroke();
  ps.forEach((p,i)=>{ctx.fillStyle=i===vertex?'#176d50':'#345b90';ctx.beginPath();ctx.arc(p.x,p.y,5,0,Math.PI*2);ctx.fill();ctx.font='bold 14px sans-serif';ctx.fillText('ABC'[i],p.x+7,p.y-6)});panel.append(canvas);
 }
 function useReviewReference(){
  if(!reviewTemplate||reviewTemplate.pageNo!==reviewReadPage())throw Error('Зчитайте еталон із поточної сторінки.');
  const id=Number(q('[data-review-triangle]').value),o=reviewTemplate.page.find(o=>o._id===id),vertex=Number(q('[data-review-vertex]').value);
  if(!o?.vertices||o.vertices.length!==3||![0,1,2].includes(vertex))throw Error('Оберіть трикутник і вершину.');
  reviewReference={pageNo:reviewTemplate.pageNo,id,vertex,vertices:o.vertices.map(p=>({x:p.x,y:p.y})),ids:reviewTemplate.page.map(o=>o._id)};
  q('[data-review-template-status]').textContent='Еталон задано. Підказки перевіряють один новий відрізок з обраної вершини (допуск кута 2°).';
  renderReview();
 }
 async function loadReview(){
  const page=reviewReadPage();if(reviewPage!==page){reviewRows.clear();reviewFilter='';reviewPage=page;}
  const tasks=visibleTasks(scopedTasks(),q('[data-room-search]').value,q('[data-room-filter]').value).filter(t=>['group','individual'].includes(t.kind));
  if(!tasks.length)throw Error('Немає групових або індивідуальних дошок у поточному списку.');
  const next=new Map();
  for(const t of tasks){
   try{
    const d=await call('board-read',{room:t.room,token:t.token});
    if(d.role!=='owner'||!d.raw||!Number.isSafeInteger(d.revision)||d.revision<1)throw Error('Немає підтвердженої версії.');
    if(d.progress?.state!=='submitted'||d.progress?.submission?.revision!==d.revision){next.set(t.room,{label:t.label,state:d.progress?.state==='returned'?'returned':'not-submitted'});continue;}
    const raw=checked(d.raw,maxWhole),data=JSON.parse(raw);if(!data.pages[page-1]){next.set(t.room,{label:t.label,state:'missing'});continue;}
    const saved=reviewConfirmed.get(reviewKey(t.room)),matches=reviewRecordMatches(saved,d.revision,d.progress.submission.at);next.set(t.room,{label:t.label,state:'ready',revision:d.revision,submittedAt:d.progress.submission.at,raw,confirmed:matches,tags:matches?[...saved.tags]:[]});
   }catch(e){next.set(t.room,{label:t.label,state:'unavailable'});}
  }
  reviewRows.clear();for(const [id,row] of next)reviewRows.set(id,row);reviewLoaded=true;reviewFetchedAt=new Date().toISOString();renderReview();
  note('Завантажено подані серверні версії для розбору. Неподані або недоступні роботи не оцінено.');
 }
 function reviewPreview(row){
  const wrap=reviewEl('div');try{const p=makePreview(row.raw,reviewPage,true);if(p.canvas)wrap.append(p.canvas);wrap.append(reviewEl('small','Анонімна геометрична мініатюра: текст, рукопис та зображення приховано; складні об’єкти можуть бути пропущені.'));}catch{wrap.append(reviewEl('p','Мініатюра недоступна.'));}return wrap;
 }

 const reviewFirst=new Map();
 function reviewKey(id){return reviewPage+':'+id}
 function reviewComparison(id,row){return compareReviewedWork(reviewFirst.get(reviewKey(id)),row)}
 async function returnReviewedWork(id,row){
  if(!row.confirmed||!row.tags.length||row.state!=='ready')throw Error('Підтвердьте помилки перед поверненням.');
  const t=taskList().find(t=>t.room===id);if(!t)throw Error('Дошка більше недоступна.');
  const d=await call('board-read',{room:t.room,token:t.token});
  if(d.role!=='owner'||d.revision!==row.revision||d.progress?.state!=='submitted'||d.progress?.submission?.at!==row.submittedAt||checked(d.raw,maxWhole)!==row.raw)throw Error('Робота змінилася. Оновіть список перед поверненням.');
  await call('task-return',{room:t.room,token:t.token,base:row.revision});
  const k=reviewKey(id);if(!reviewFirst.has(k))reviewFirst.set(k,{revision:row.revision,submittedAt:row.submittedAt,tags:[...row.tags]});persistReviewCache();
  reviewRows.set(id,{label:row.label,state:'returned'});renderReview();note('Роботу повернуто. Після повторного подання оновіть список.');
 }
 function reviewComparisonText(c){return 'Виправлено: '+(c.fixed.join('; ')||'—')+'. Залишилися: '+(c.remaining.join('; ')||'—')+'. Нові помилки: '+(c.newErrors.join('; ')||'—')+'.';}
 function reviewPresentation(tag){
  const rows=[...reviewRows.values()].filter(r=>r.state==='ready'&&r.confirmed&&r.tags.includes(tag));if(!rows.length)return;
  const modal=reviewEl('dialog');modal.setAttribute('aria-label','Колективний розбір');modal.style.cssText='width:min(850px,94vw);max-height:90dvh;overflow:auto;box-sizing:border-box;background:var(--panel,#fff);color:var(--ink,#172033);border:1px solid var(--line,#ccc);border-radius:12px;padding:16px';
  const head=reviewEl('header');head.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:12px';head.append(reviewEl('h2','Розбір типової помилки'),reviewButton('× Закрити',()=>modal.close()));modal.append(head,reviewEl('h3',tag));
  const content=reviewEl('div'),nav=reviewEl('div');nav.style.cssText='display:flex;flex-wrap:wrap;gap:8px;align-items:center';let index=0;
  const counter=reviewEl('span'),prev=reviewButton('← Попередній',()=>{index--;draw()}),next=reviewButton('Наступний →',()=>{index++;draw()});
  function draw(){counter.textContent='Приклад '+(index+1)+' із '+rows.length;prev.disabled=index===0;next.disabled=index===rows.length-1;content.replaceChildren(reviewPreview(rows[index]));const cv=content.querySelector('canvas');if(cv)cv.style.cssText='width:100%;max-height:55vh;object-fit:contain;background:#fff';}
  nav.append(prev,counter,next);modal.append(content,nav);
  const altitudeTags=['Висота не перпендикулярна до сторони','Основа висоти не належить прямій сторони','Висоту переплутано з медіаною'];
  const ref=reviewReference?.pageNo===reviewPage?reviewReference:null;
  let animationTimer=null;
  if(ref&&altitudeTags.includes(tag)){
   const vs=ref.vertices,c=vs[ref.vertex],a=vs[(ref.vertex+1)%3],b=vs[(ref.vertex+2)%3],dx=b.x-a.x,dy=b.y-a.y,den=dx*dx+dy*dy;
   if(den>0){const t=((c.x-a.x)*dx+(c.y-a.y)*dy)/den,h={x:a.x+t*dx,y:a.y+t*dy};
    const demo=reviewEl('details');demo.append(reviewEl('summary','Правильна побудова висоти'));const canvas=reviewEl('canvas');canvas.width=640;canvas.height=360;canvas.style.cssText='width:100%;background:#fff;border:1px solid #ddd;border-radius:8px';const stepLabel=reviewEl('p');let step=0;const controls=reviewEl('div');controls.style.cssText='display:flex;flex-wrap:wrap;gap:8px';const back=reviewButton('← Крок',()=>{stop();step=Math.max(0,step-1);paint()}),forward=reviewButton('Крок →',()=>{stop();step=Math.min(3,step+1);paint()}),play=reviewButton('▶ Відтворити',()=>{stop();step=0;paint();animationTimer=setInterval(()=>{step++;paint();if(step>=3)stop()},1100)});
    function stop(){if(animationTimer!==null){clearInterval(animationTimer);animationTimer=null;}}
    function paint(){const ctx=canvas.getContext('2d');if(!ctx)return;const points=[...vs,h],xs=points.map(p=>p.x),ys=points.map(p=>p.y),loX=Math.min(...xs),hiX=Math.max(...xs),loY=Math.min(...ys),hiY=Math.max(...ys),z=Math.min(530/Math.max(1,hiX-loX),260/Math.max(1,hiY-loY));const p=v=>({x:320+(v.x-(loX+hiX)/2)*z,y:180+(v.y-(loY+hiY)/2)*z});const line=(u,v,col,width)=>{const U=p(u),V=p(v);ctx.strokeStyle=col;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(U.x,U.y);ctx.lineTo(V.x,V.y);ctx.stroke();};
     ctx.clearRect(0,0,640,360);for(let i=0;i<3;i++)line(vs[i],vs[(i+1)%3],'#365b95',3);ctx.font='18px sans-serif';ctx.fillStyle='#172033';vs.forEach((v,i)=>{const P=p(v);ctx.fillText('ABC'[i],P.x+7,P.y-7);});
     if(step>=1&&(t<0||t>1))line(t<0?a:b,h,'#a0a5ad',2);
     if(step>=2){line(c,h,'#168263',4);const H=p(h);ctx.fillStyle='#168263';ctx.beginPath();ctx.arc(H.x,H.y,4,0,Math.PI*2);ctx.fill();ctx.fillText('H',H.x+8,H.y+19);}
     if(step>=3){const H=p(h),C=p(c),B=p(t<.5?b:a),r=Math.hypot(B.x-H.x,B.y-H.y),q=Math.hypot(C.x-H.x,C.y-H.y);if(r>0&&q>0){const u={x:12*(B.x-H.x)/r,y:12*(B.y-H.y)/r},v={x:12*(C.x-H.x)/q,y:12*(C.y-H.y)/q};ctx.strokeStyle='#168263';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(H.x+u.x,H.y+u.y);ctx.lineTo(H.x+u.x+v.x,H.y+u.y+v.y);ctx.lineTo(H.x+v.x,H.y+v.y);ctx.stroke();}}
     stepLabel.textContent=['1. Визначте вершину та протилежну сторону.',t<0||t>1?'2. Продовжте протилежну сторону.':'2. Знайдіть місце основи висоти на стороні.','3. Проведіть висоту з вершини до основи H.','4. Позначте прямий кут: висота перпендикулярна до прямої сторони.'][step];back.disabled=step===0;forward.disabled=step===3;
    }
    controls.append(back,forward,play);demo.append(canvas,stepLabel,controls);modal.append(demo);demo.addEventListener('toggle',()=>{if(demo.open)paint();else stop()});}
  }
  modal.addEventListener('close',()=>{if(animationTimer!==null)clearInterval(animationTimer);modal.remove()},{once:true});document.body.append(modal);draw();modal.showModal();
 }

 function reviewStats(){const all=[...reviewRows.values()],ready=all.filter(r=>r.state==='ready'),confirmed=ready.filter(r=>r.confirmed),counts=reviewCategories.map(tag=>({tag,count:confirmed.filter(r=>r.tags.includes(tag)).length})).filter(r=>r.count>0).sort((a,b)=>b.count-a.count);
  return {total:all.length,submitted:ready.length,reviewed:confirmed.length,withoutErrors:confirmed.filter(r=>!r.tags.length).length,withErrors:confirmed.filter(r=>r.tags.length).length,notSubmitted:all.filter(r=>r.state==='not-submitted').length,returned:all.filter(r=>r.state==='returned').length,missing:all.filter(r=>r.state==='missing').length,unavailable:all.filter(r=>r.state==='unavailable').length,counts};
 }
 function renderReview(){
  if(!dialog||!q('[data-review]'))return;
  const list=q('[data-review-results]'),summary=q('[data-review-summary]'),groups=q('[data-review-groups]');list.replaceChildren();groups.replaceChildren();
  if(!reviewLoaded){summary.textContent='Завантажте подані роботи. Аналіз виконується лише у вкладці вчителя.';return;}
  const s=reviewStats();summary.textContent='Знімок станом на '+new Date(reviewFetchedAt).toLocaleString('uk-UA')+' · Робіт у списку: '+s.total+' · подано: '+s.submitted+' · перевірено: '+s.reviewed+' · без позначених помилок: '+s.withoutErrors+' · з помилками: '+s.withErrors+' · повернено: '+s.returned+' · не подано: '+s.notSubmitted+' · немає сторінки: '+s.missing+' · недоступно: '+s.unavailable+'.';
  if(reviewFilter&&!s.counts.some(x=>x.tag===reviewFilter))reviewFilter='';
  const comparisons=[...reviewRows].map(([id,r])=>reviewComparison(id,r)).filter(Boolean);if(comparisons.length)summary.textContent+=' Повторно перевірено: '+comparisons.length+' · виправлено всі попередні помилки без нових: '+comparisons.filter(c=>!c.remaining.length&&!c.newErrors.length).length+'.';
  groups.append(reviewButton('Усі роботи',()=>{reviewFilter='';renderReview()}));
  for(const {tag,count} of s.counts){const b=reviewButton(tag+' — '+count+' із '+s.reviewed+' перевірених',()=>{reviewFilter=tag;renderReview()});b.setAttribute('aria-pressed',String(reviewFilter===tag));groups.append(b);}
  if(reviewFilter)groups.append(reviewButton('Показати класу',()=>reviewPresentation(reviewFilter)));
  let example=0;
  for(const [id,row] of reviewRows){if(reviewFilter&&(!row.confirmed||!row.tags.includes(reviewFilter)))continue;
   const article=reviewEl('details');article.className='mb318-create';const title=reviewEl('summary',reviewFilter?'Анонімний приклад '+(++example):row.label+' · '+(row.state==='ready'?'версія '+row.revision+(row.confirmed?' · перевірено':' · очікує перевірки'):row.state==='not-submitted'?'не подано':row.state==='returned'?'повернено на доопрацювання':row.state==='missing'?'немає сторінки':'недоступно'));article.append(title);
   if(row.state!=='ready'){list.append(article);continue;}
   const comparison=reviewComparison(id,row);if(comparison&&!reviewFilter)article.append(reviewEl('p',reviewComparisonText(comparison)));
   article.addEventListener('toggle',()=>{if(article.open&&!article.querySelector('canvas')){const target=article.querySelector('[data-review-preview]');if(target&&!target.childNodes.length)target.append(reviewPreview(row));}});
   const preview=reviewEl('div');preview.setAttribute('data-review-preview','');article.append(preview);
   if(reviewFilter){article.open=true;list.append(article);continue;}
   const proposal=reviewReference?.pageNo===reviewPage?reviewAltitude(JSON.parse(row.raw).pages[reviewPage-1],reviewReference):null;
   const full=reviewButton('Перегляд повної мініатюри (лише для вчителя)',()=>{try{const p=makePreview(row.raw,reviewPage);preview.replaceChildren();if(p.canvas)preview.append(p.canvas);preview.append(reviewEl('small','Повна спрощена мініатюра може містити текст; не демонструйте її класу.'));}catch{preview.replaceChildren(reviewEl('p','Мініатюра недоступна.'));}});article.append(full,reviewButton('Відкрити дошку для детального розбору',run(async()=>{if(!taskList().some(t=>t.room===id))throw Error('Дошка більше недоступна.');q('[data-task-select]').value=id;await openTask();})));const fields=reviewEl('div');let picks=new Set(row.tags);
   if(proposal){article.append(reviewEl('p',proposal.reason));if(proposal.tags!==null)article.append(reviewButton('Застосувати автоматичну підказку',()=>{picks=new Set(proposal.tags);for(const input of fields.querySelectorAll('input'))input.checked=picks.has(input.value)}));}
   for(const tag of reviewCategories){const label=reviewEl('label'),input=reviewEl('input');input.type='checkbox';input.value=tag;input.checked=picks.has(tag);input.onchange=()=>input.checked?picks.add(tag):picks.delete(tag);label.append(input,document.createTextNode(' '+tag));fields.append(label);}
   article.append(fields,reviewButton('Підтвердити перевірку',()=>{row.tags=[...picks];row.confirmed=true;recordReview(id,row);renderReview()}),reviewButton('Скинути перевірку',()=>{row.tags=[];row.confirmed=false;recordReview(id,row);renderReview()}));if(row.confirmed&&row.tags.length)article.append(reviewButton('Повернути на доопрацювання',run(()=>returnReviewedWork(id,row))));list.append(article);
  }
 }
 function addReviewCategory(){const input=q('[data-review-custom]'),tag=input.value.trim();if(!tag||tag.length>80||reviewCategories.length>=30||reviewCategories.includes(tag))throw Error('Введіть нову назву помилки (до 80 символів, максимум 30 категорій).');reviewCategories.push(tag);input.value='';persistReviewCache();renderReview();}
 function exportReview(){
  if(!reviewLoaded)throw Error('Спочатку завантажте роботи.');
  const data={schema:'mathboard-error-review-v1',page:reviewPage,exportedAt:new Date().toISOString(),snapshotAt:reviewFetchedAt,summary:reviewStats(),works:[...reviewRows].filter(([,r])=>r.state==='ready'&&r.confirmed).map(([id,r],i)=>({example:i+1,revision:r.revision,errors:r.tags,comparison:reviewComparison(id,r)}))};
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=reviewEl('a');a.href=url;a.download='mathboard-error-review.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }

function previewPage(){const n=Number(q('[data-preview-page]').value);return Number.isInteger(n)&&n>=1&&n<=1000?n:0;}
function appendPreview(item,t){const r=roomPreviews.get(t.room),p=previewPage(),label=document.createElement('span');label.className='mb319-caption';if(!p||!r||r.page!==p){label.textContent='Мініатюра ще не завантажена';item.append(label);return;}if(r.canvas)item.append(r.canvas);if(r.error)label.textContent=r.error;else if(r.missing)label.textContent='Немає сторінки '+p+' (усього '+r.total+')';else label.textContent='Стор. '+p+'/'+r.total+' · версія '+r.revision+' · '+(r.empty?'Порожня сторінка':r.visible?'Спрощений перегляд':'Немає підтримуваних об’єктів')+(r.skipped?' · пропущено: '+r.skipped:'')+(r.hidden?' · приховано: '+r.hidden:'');label.textContent+=' · '+new Date(r.at).toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'});item.append(label);}
async function refreshPreviews(){const p=previewPage();if(!p)throw Error('Вкажіть цілий номер сторінки від 1 до 1000.');const tasks=visibleTasks(scopedTasks(),q('[data-room-search]').value,q('[data-room-filter]').value);let ok=0;for(const t of tasks){try{const d=await call('board-read',{room:t.room,token:t.token});if(d.role!=='owner')throw Object.assign(Error('Доступ відхилено'),{code:403});if(!d.raw||!Number.isSafeInteger(d.revision)||d.revision<1){roomPreviews.set(t.room,{page:p,error:'Урок ще не опубліковано',at:Date.now()});}else{const m=makePreview(d.raw,p);roomPreviews.set(t.room,{...m,page:p,revision:d.revision,at:Date.now()});ok++;}}catch(e){roomPreviews.set(t.room,{page:p,error:e.code===410?'Дошку завершено':e.code===403?'Доступ відхилено':'Не вдалося завантажити мініатюру',at:Date.now()});}renderTasks();}note('Завантажено '+ok+' із '+tasks.length+' мініатюр. Лише підтверджені сервером версії.');}

// v320: explicit submission status, no inferred grades or monitoring of time spent.
function progressLabel(p){return ({initial:'Початкова версія',edited:'Є зміни · не подано',submitted:'Подано',changed:'Змінено після подання',returned:'Повернено на доопрацювання'})[p?.state]||'Статус не підтверджено';}
function progressText(p){if(!p)return 'Статус не підтверджено';let text=progressLabel(p)+' · v'+p.revision;if(p.updatedAt)text+=' · останнє збереження '+new Date(p.updatedAt).toLocaleString('uk-UA');if(p.submission)text+=' · подано v'+p.submission.revision+' ('+new Date(p.submission.at).toLocaleString('uk-UA')+')';return text;}
function progressSummary(tasks){const counts={submitted:0,returned:0,changed:0,edited:0,initial:0,unknown:0};for(const t of tasks.filter(t=>['group','individual'].includes(t.kind))){const m=roomOverview.get(t.room),state=m&&!m.error?m.progress?.state:null;counts[Object.hasOwn(counts,state)?state:'unknown']++;}return 'Подано: '+counts.submitted+' · Доопрацювання: '+counts.returned+' · Змінено після подання: '+counts.changed+' · Не подано: '+(counts.edited+counts.initial)+' · Не перевірено: '+counts.unknown;}
function overviewState(d){const m=roomOverview.get(d.room);if(!m)return 'Не перевірено';if(m.error)return m.error;return `${m.online}/${m.total} онлайн · ${m.mode==='demo'?'Демонстрація':'Редагування'}`;}
function visibleTasks(tasks,query,kind){const term=query.trim().toLocaleLowerCase('uk-UA');return tasks.filter(t=>(kind==='all'||(t.kind||'standard')===kind)&&t.label.toLocaleLowerCase('uk-UA').includes(term));}
function rememberOverview(t,d){if(d.role!=='owner'||!Array.isArray(d.members))throw Error('Доступ учителя не підтверджено.');roomOverview.set(t.room,{online:d.members.filter(m=>m.online).length,onlineGuests:d.members.filter(m=>m.online&&!['owner','pending'].includes(m.role)).length,pending:d.members.filter(needsAttention).map(m=>({id:m.id,label:participantLabel(m),requested:m.requested})),total:d.members.length,mode:d.mode,progress:d.progress||null,at:Date.now()});}
async function refreshOverview(){const tasks=scopedTasks();let ok=0;for(const t of tasks){try{const d=await call('status',{room:t.room,token:t.token});rememberOverview(t,d);ok++;}catch(e){roomOverview.set(t.room,{error:e.code===410?'Дошку завершено':e.code===403?'Доступ відхилено':'Не вдалося перевірити',at:Date.now()});}renderTasks();}note('Перевірено '+ok+' із '+tasks.length+' дошок. Статуси — на момент запиту.');}
function renderTasks(){if(!dialog)return;const panel=q('[data-tasks]');if(!panel)return;const outside=!new URLSearchParams(location.search).has('mbOnlineRoom');panel.hidden=!endpoint()||!outside||!!invitation()||!!codeLink()||!!(session&&session.role!=='owner');if(panel.hidden)return;
 if(session?.role==='owner'&&!taskList().some(t=>t.room===session.room))rememberOwner(session);
 const allTasks=taskList();renderLessonPicker(allTasks);const tasks=lessonScope(allTasks,selectedLesson);for(const id of roomPreviews.keys())if(!allTasks.some(t=>t.room===id))roomPreviews.delete(id);const select=q('[data-task-select]'),old=select.value;select.replaceChildren();for(const d of tasks){const o=document.createElement('option');o.value=d.room;o.textContent=d.label+(session?.room===d.room?' · поточна':'');select.append(o)}if(tasks.some(t=>t.room===old))select.value=old;else if(session&&tasks.some(t=>t.room===session.room))select.value=session.room;
 const filtered=visibleTasks(tasks,q('[data-room-search]').value,q('[data-room-filter]').value);if(!filtered.some(t=>t.room===select.value))select.value=filtered[0]?.room||'';const current=tasks.find(t=>t.room===select.value);if(old!==select.value){q('[data-task-link]').value='';q('[data-task-link]').hidden=true;}q('[data-progress-summary]').textContent=progressSummary(tasks);q('[data-room-count]').textContent=tasks.length+' дошок · '+filtered.length+' у списку';q('[data-room-selected]').textContent=current?'Обрана: '+current.label:'Оберіть дошку';q('[data-room-refresh]').disabled=busy||!tasks.length;q('[data-preview-refresh]').disabled=busy||!filtered.length||!previewPage();q('[data-preview-page]').disabled=busy;
 const list=q('[data-room-cards]');list.replaceChildren();for(const t of filtered){const item=document.createElement('button');item.type='button';item.className='mb318-room-card';item.disabled=busy;item.setAttribute('aria-pressed',String(t.room===select.value));const name=document.createElement('strong');name.textContent=t.label+(session?.room===t.room?' · поточна':'');const meta=document.createElement('span');meta.textContent=(t.kind==='group'?'Групова':t.kind==='individual'?'Індивідуальна':'Звичайна')+' · до '+new Date(t.expires).toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'});const state=document.createElement('span');state.textContent=overviewState(t);const last=roomOverview.get(t.room);if(last){const time=new Date(last.at).toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'});state.textContent+=' · '+time;state.title='Перевірено о '+time;}item.append(name,meta,state);if(['group','individual'].includes(t.kind)){const progress=document.createElement('span');progress.className='mb320-progress';progress.textContent=progressText(last?.error?null:last?.progress);item.append(progress);}appendPreview(item,t);item.onclick=()=>{select.value=t.room;q('[data-task-link]').value='';q('[data-task-link]').hidden=true;renderTasks();const selected=[...list.children].find(b=>b.getAttribute('aria-pressed')==='true');selected?.focus()};list.append(item)}if(!filtered.length){const empty=document.createElement('p');empty.textContent=tasks.length?'За цим фільтром дошок немає.':'Створіть дошку або незалежні копії уроку.';list.append(empty)}
 for(const b of panel.querySelectorAll('button[data-task-existing]'))b.disabled=busy||(b.matches('[data-task-archive-all]')?!tasks.length:!current); q('[data-room-search]').disabled=busy;q('[data-room-filter]').disabled=busy;renderRoomMenu();
}
async function createTasks(){const teacher=teacherCredentials();const kind=q('[data-task-kind]').value,count=Number(q('[data-task-count]').value),name=q('[data-task-lesson]').value.trim(),append=q('[data-task-append]').checked;if(!['group','individual'].includes(kind)||!Number.isInteger(count)||count<1||count>32)throw Error('Вкажіть кількість від 1 до 32.');const existing=lessonOptions(taskList()).find(([id])=>id===selectedLesson);if(append&&!existing)throw Error('Оберіть наявне заняття або зніміть прапорець додавання.');if(!append&&(!name||name.length>80))throw Error('Вкажіть назву нового заняття (до 80 символів).');const lessonId=append?existing[0]:crypto.randomUUID(),lessonName=append?existing[1]:name;if(taskList().length+count+(session?.role==='owner'&&!taskList().some(x=>x.room===session.room)?1:0)>40)throw Error('До 40 дошок у цій вкладці. Закрийте непотрібні.');if(!bridge()?.idle())throw Error('Завершіть редагування уроку.');const raw=checked(window.mb78CloudBoard.snapshot());if(!await window.mbDialogs.confirm('Створити '+count+' незалежних копій поточного уроку на сервері? Усі запрошені зможуть читати свою копію. Не публікуйте персональні дані.'))return;writeTasks(taskList());if(session)rememberOwner(session);invalidateReview();if(!append){reviewReference=null;reviewTemplate=null;q('[data-review-template-status]').textContent='';q('[data-review-triangle]').replaceChildren();q('[data-review-reference-preview]').replaceChildren();}let done=0;for(let i=0;i<count;i++){try{const d=await call('create-task',{...teacher,kind,raw});const base=kind==='group'?'Група':'Індивідуальне завдання';const a=taskList();let n=1;while(a.some(x=>x.lessonId===lessonId&&x.label===base+' '+n))n++;rememberOwner({...d,endpoint:endpoint(),label:base+' '+n,lessonId,lessonName});selectLesson(lessonId);done++;note('Створено '+done+' із '+count);renderTasks()}catch(e){throw Error('Створено '+done+' із '+count+' дошок. '+e.message+' Якщо відповідь втрачено, можлива невідома дошка, яка завершиться автоматично.')}}roomScreen='tasks';taskScreen='rooms';note('Заняття «'+lessonName+'»: створено '+done+' дошок. Оберіть дошку зі списку.');}
function selectedTask(){const d=taskList().find(x=>x.room===q('[data-task-select]').value);if(!d)throw Error('Оберіть активну дошку.');return d}
async function openTask(){const d=selectedTask();if(session)rememberOwner(session);await call('status',{room:d.room,token:d.token});save(d);await goToBoard();}
async function copyTask(){await copyRoomInvite(selectedTask(),q('[data-task-link]'))}
async function closeTask(){const d=selectedTask();if(!await window.mbDialogs.confirm('Закрити '+d.label+'? Серверну копію та історію буде видалено. Спочатку збережіть потрібний JSON.'))return;try{await call('close',{room:d.room,token:d.token})}catch(e){if(e.code!==410)throw e}writeTasks(taskList().filter(x=>x.room!==d.room));if(session?.room===d.room)save(null);roomOverview.delete(d.room);roomPreviews.delete(d.room);invalidateReview();persistReviewCache();note('Дошку закрито.');}

function restore(){if(!endpoint())return;try{const d=JSON.parse(sessionStorage.getItem(key));if(d?.endpoint===endpoint()&&valid(d.room)&&valid(d.token)&&['owner','guest','editor','viewer','pending'].includes(d.role)&&d.expires>Date.now())session=d;else sessionStorage.removeItem(key)}catch{}}
function save(d){ownBoardClosed=!d&&(session?.role==='owner'||ownBoardClosed);if(session?.room!==d?.room){videoCall=null;videoAsks=[];poll=null;pollKnown=false;handed=null;workPhotos=[];photoData.clear();roomDock?.close();waitingCount=0;editCount=0;accessFallback=false;confirmedModeRoom='';lessonState=null;modeVersion++;statusSeq++;window.mbLivekitPanel?.close?.();document.getElementById('mb-livekit-open')?.remove();pendingMerged=null;resetFeedback();presenterPage=0;followPresenter=true;sharedView=false;placedAt=ledAt=ledFrame=null;presenterBy='';roamAllowed=true;roamKnown=false;resetPresentation();taskProgressState=null;}if(!d){window.mb314RoomLocks=new Set();lockedIds=[];drawLockMarkers();stopLive();stopped=true;clearTimeout(syncTimer);syncDue=0;paintSync('Дошка від’єднана. Локальна копія залишилася.');}session=d;if(!d)setTimeout(paintStopped,1200);try{if(d){sessionStorage.setItem(key,JSON.stringify(d));if(d.role==='owner')rememberOwner(d)}else sessionStorage.removeItem(key)}catch{}}
function invitation(){const m=location.hash.match(/^#mbroom=([a-f0-9]{64})\.([a-f0-9]{64})$/);return m?{room:m[1],token:m[2]}:null}
function clearInvite(){if(invitation()||codeLink())history.replaceState(null,'',location.pathname+location.search)}
// Only the server can approve a request. The URL carries the room ID, never the participant credential.
function openGrantedCanvas(target,d){
 if(session!==target||!target.openOnApproval||!dialog?.open||inWorkspace()||sharedCopyMode()||invitation()||codeLink())return false;
 if(d.room!==target.room||!['viewer','editor','guest'].includes(d.role)||d.role!==target.role)return false;
 const next={...target};delete next.openOnApproval;
 try{sessionStorage.setItem(key,JSON.stringify(next))}catch{throw Error('Для входу дозвольте збереження даних цієї вкладки.')}
 session=next;
 stopStatusTimer();note('Доступ надано. Відкриваємо спільну дошку…');
 location.replace(boardURL(next));return true;
}
async function joinPrivateLink(){
 const i=invitation();if(!i||session)throw Error('Запрошення вже недоступне.');
 const d=await call('join',i);
 if(d.room!==i.room||d.role!=='viewer'||!valid(d.token)||session)throw Error('Не вдалося підтвердити запрошення.');
 save({...d,endpoint:endpoint(),openOnApproval:true});clearInvite();render();stopStatusTimer();startStatusTimer();await status();
}
async function openRoomInvitation(){
 if(joiningLink||sharedCopyMode()||(!codeLink()&&!invitation()&&!session?.openOnApproval&&session?.role!=='pending'))return;
 if(inWorkspace())return;
 if(session&&(invitation()||codeLink())){
  const same=invitation()?.room===session.room||!!codeLink()&&codeLink()===session.joinCode;
  if(!same||session.role==='owner'){open();note('У цій вкладці вже є інша сесія. Відкрийте запрошення в новій вкладці.');return;}
  session.openOnApproval=true;clearInvite();
 }
 open();
 if(!endpoint()||session||busy)return;
 joiningLink=true;
 try{await run(codeLink()?joinLessonCode:joinPrivateLink)()}finally{joiningLink=false}
}


const teacherStorageKey='mb-teacher-session-v1';
let teacherLoginSession=null,teacherGsiLoad=null,teacherSigningIn=false,teacherGsiHost=null,teacherGsiError='',teacherAuthCloseTimer=null;
function cancelTeacherAuthClose(){clearTimeout(teacherAuthCloseTimer);teacherAuthCloseTimer=null;}
function scheduleTeacherAuthClose(){
 cancelTeacherAuthClose();
 if(!dialog?.open||roomScreen!=='auth')return;
 const signedInSession=teacherLoginSession;
 teacherAuthCloseTimer=setTimeout(()=>{
  teacherAuthCloseTimer=null;
  if(!dialog?.open||roomScreen!=='auth'||!teacherActive()||teacherLoginSession!==signedInSession)return;
  if(teacherReturnScreen==='create')showRoomScreen('create');else dialog.close();
 },2000);
}
try{const t=JSON.parse(sessionStorage.getItem(teacherStorageKey)||'null');if(t?.endpoint===endpoint()&&typeof t.teacherToken==='string'&&t.expires>Date.now())teacherLoginSession=t;}catch{}
function teacherActive(){return !!teacherLoginSession&&teacherLoginSession.endpoint===endpoint()&&teacherLoginSession.expires>Date.now()}
function clearTeacherLogin(){cancelTeacherAuthClose();teacherLoginSession=null;unifiedWorkspaceGrant=null;window.mbWorkspaceClassroom?.clear?.();window.mbUnifiedDrive?.clear?.();try{sessionStorage.removeItem(teacherStorageKey)}catch{}paintTeacherMenuButton()}
function teacherCredentials(){if(!teacherActive()){clearTeacherLogin();renderTeacherAuth();throw Error('Увійдіть через Google, щоб створити заняття.')}return {teacherToken:teacherLoginSession.teacherToken}}
async function teacherSignOut(){if(teacherDeleting)return;clearTeacherLogin();teacherGsiHost=null;teacherGsiError='';try{window.google?.accounts?.id?.disableAutoSelect()}catch{}renderTeacherAuth();note(roomScreen==='auth'?'':'Ви вийшли з Google-входу.')}
const failedTeacherGsiScripts=new WeakSet();
function loadTeacherGsi(){
 if(window.google?.accounts?.oauth2?.initCodeClient)return Promise.resolve();
 if(!teacherGsiLoad)teacherGsiLoad=new Promise((resolve,reject)=>{
  const existing=[...document.querySelectorAll('script[src="https://accounts.google.com/gsi/client"]')].find(el=>!failedTeacherGsiScripts.has(el)),el=existing||document.createElement('script');
  let timer=null,done=false;
  const finish=err=>{
   if(done)return;done=true;clearTimeout(timer);el.removeEventListener('load',loaded);el.removeEventListener('error',failed);
   if(err){failedTeacherGsiScripts.add(el);if(!existing)el.remove();reject(err)}else resolve();
  };
  const loaded=()=>window.google?.accounts?.oauth2?.initCodeClient?finish():finish(Error('Google не готовий. Повторіть вхід.'));
  const failed=()=>finish(Error('Не вдалося завантажити Google. Перевірте мережу.'));
  el.addEventListener('load',loaded);el.addEventListener('error',failed);timer=setTimeout(failed,15000);
  if(!existing){el.src='https://accounts.google.com/gsi/client';el.async=true;try{document.head.append(el)}catch(err){finish(err)}}
 }).finally(()=>{teacherGsiLoad=null});
 return teacherGsiLoad;
}
function cleanTeacherName(value){
 return typeof value==='string'?Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').trim().replace(/\s+/g,' ')).slice(0,60).join(''):'';
}
let unifiedRenewing=null,unifiedAttempt=0,teacherDeleting=false,unifiedReauthSession=null,unifiedWorkspaceGrant=null;
const workspaceScopes={classroom:['https://www.googleapis.com/auth/classroom.courses.readonly','https://www.googleapis.com/auth/classroom.coursework.students'],calendar:['https://www.googleapis.com/auth/calendar.events.owned']};
function acceptWorkspaceGrant(d){unifiedWorkspaceGrant=typeof d?.accessToken==='string'&&Number(d.expiresIn)>60?{accessToken:d.accessToken,expires:Date.now()+(Number(d.expiresIn)-60)*1000,scopes:Array.isArray(d.scopes)?d.scopes:[]}:null;window.dispatchEvent(new Event('mb-unified-workspace-change'));}
function workspaceGrant(kind){const g=unifiedWorkspaceGrant,full='https://www.googleapis.com/auth/classroom.courses';const required=kind==='classroomCreate'?[full]:kind==='classroomAnnouncement'?['https://www.googleapis.com/auth/classroom.announcements']:workspaceScopes[kind];return teacherActive()&&g&&Date.now()<g.expires&&required?.every(s=>g.scopes.includes(s)||(s==='https://www.googleapis.com/auth/classroom.courses.readonly'&&g.scopes.includes(full)))?{accessToken:g.accessToken,expires:g.expires}:null;}
async function renewUnifiedDrive(){
 if(!teacherActive())throw Error('Увійдіть у MathBoard повторно.');
 const login=teacherLoginSession;
 if(unifiedRenewing)return unifiedRenewing;
 const p=(async()=>{const d=await call('google-drive-access',{teacherToken:login.teacherToken});if(login!==teacherLoginSession||!teacherActive())throw Error('Акаунт змінився.');if(!window.mbUnifiedDrive?.accept({...d,subject:login.teacherToken.split('.')[0]}))throw Error('Не вдалося відновити Google Drive.');acceptWorkspaceGrant(d);return true;})();
 unifiedRenewing=p;try{return await p;}finally{if(unifiedRenewing===p)unifiedRenewing=null;}
}
window.mbUnifiedAccount={active:teacherActive,open:()=>open('auth'),renew:renewUnifiedDrive,workspaceGrant,upgrade:()=>beginUnifiedLogin(true),upgradeCourse:()=>beginUnifiedLogin('classroom-create'),upgradeAnnouncement:()=>beginUnifiedLogin('classroom-announcement'),signOut:()=>{if(teacherActive())teacherSignOut();}};
function beginUnifiedLogin(allServices=false){
 const courseCreation=allServices==='classroom-create',announcement=allServices==='classroom-announcement';
 allServices=allServices===true||courseCreation||announcement;
 if((courseCreation||announcement)&&(!teacherActive()||window.MMCO_GOOGLE_CONFIG?.classroomEnabled!==true))return;
 if(teacherSigningIn||teacherDeleting)return;
 const login=teacherActive()?teacherLoginSession:null;
 if(!allServices&&login&&window.mbUnifiedDrive?.ready?.())return;
 if(!allServices&&login&&unifiedReauthSession!==login){
  teacherSigningIn=true;teacherGsiError='';renderTeacherAuth();
  renewUnifiedDrive().then(()=>{if(teacherLoginSession===login){unifiedReauthSession=null;teacherGsiError='';scheduleTeacherAuthClose();}}).catch(e=>{if(teacherLoginSession!==login)return;if(e.code===401||e.code===409){unifiedReauthSession=login;}else{teacherGsiError='Не вдалося відновити доступ до Google Drive. Перевірте з’єднання та повторіть спробу.';}}).finally(()=>{teacherSigningIn=false;teacherGsiHost=null;renderTeacherAuth();});
  return;
 }
 const id=window.MMCO_GOOGLE_CONFIG?.clientId,oauth=window.google?.accounts?.oauth2;
 if(!id||!oauth?.initCodeClient){teacherGsiError='Google ще не готовий. Повторіть вхід.';teacherGsiHost=null;renderTeacherAuth();return;}
 const serial=++unifiedAttempt,previous=teacherActive()?teacherLoginSession:null;
 teacherSigningIn=true;teacherGsiError='';renderTeacherAuth();
 const finishError=e=>{if(serial!==unifiedAttempt)return;teacherSigningIn=false;teacherGsiError=e?.message||'Вхід скасовано або не завершено.';teacherGsiHost=null;render();};
 try{const client=oauth.initCodeClient({client_id:id,scope:['openid','profile','https://www.googleapis.com/auth/drive.file',...(allServices?Object.entries(workspaceScopes).filter(([kind])=>(!(courseCreation||announcement)||kind==='classroom')&&window.MMCO_GOOGLE_CONFIG?.[kind+'Enabled']===true).flatMap(([,scopes])=>scopes):[]),...(courseCreation?['https://www.googleapis.com/auth/classroom.courses']:[]),...(announcement?['https://www.googleapis.com/auth/classroom.announcements']:[])].join(' '),ux_mode:'popup',include_granted_scopes:true,select_account:!previous,callback:async result=>{
  try{
   if(serial!==unifiedAttempt||result.error||typeof result.code!=='string')throw Error('Дозвіл Google не надано.');
   const d=await call('google-login',{code:result.code,...(previous?{teacherToken:previous.teacherToken}:{})});
   if(serial!==unifiedAttempt||previous&&teacherLoginSession!==previous)throw Error('Акаунт змінився.');
   if(typeof d.teacherToken!=='string'||!Number.isFinite(d.expires)||d.expires<=Date.now())throw Error('Сервер не підтвердив вхід.');
   if(previous&&previous.teacherToken.split('.')[0]!==d.teacherToken.split('.')[0])throw Error('Оберіть той самий Google-акаунт або спочатку вийдіть.');
   if(!window.mbUnifiedDrive?.accept({...d,subject:d.teacherToken.split('.')[0]}))throw Error('Google Drive не підключено.');
   teacherLoginSession={teacherToken:d.teacherToken,expires:d.expires,endpoint:endpoint(),displayName:cleanTeacherName(d.displayName),unified:true};unifiedReauthSession=null;acceptWorkspaceGrant(d);
   try{sessionStorage.setItem(teacherStorageKey,JSON.stringify(teacherLoginSession))}catch{}
   teacherSigningIn=false;teacherGsiError='';teacherGsiHost=null;
   
   if(dialog?.open&&roomScreen==='auth'){note('');scheduleTeacherAuthClose();}
   render();afterSignIn();
  }catch(e){finishError(e);}
 },error_callback:()=>finishError(Error('Вхід скасовано або заблоковано браузером.'))});client.requestCode();}catch(e){finishError(e);}
}
// A tab cut off from a lasting board goes back to it as soon as the teacher has signed in right here.
function afterSignIn(){
 if(!teacherCutOff()||ownBoardClosed||!ownLasting()&&onceEnd())return;
 returnToOwn().catch(e=>{const say=stoppedBox?.querySelector('p');if(say)say.textContent=e.message||'Не вдалося. Перевірте інтернет і спробуйте ще раз.'});
}
async function deleteTeacherData(){
 if(!teacherActive()||teacherSigningIn||teacherDeleting)return;
 if(window.mb710Drive?.busy?.()){await window.mbDialogs.alert('Триває збереження дошки. Дочекайтеся підтвердження запису.');return;}
 if(!await window.mbDialogs.confirm('Видалити дані входу MathBoard і відкликати дозволи Google для цього проєкту? Ви вийдете з акаунта. Особисті дошки у браузері та Google Drive залишаться. Закрийте спільні дошки, якщо хочете видалити їхній вміст. Постійні дошки учнів і груп та домашні роботи буде видалено. Опубліковані копії дошок потрібно видалити окремо до цієї дії.'))return;
 const login=teacherLoginSession;teacherDeleting=true;cancelTeacherAuthClose();renderTeacherAuth();
 try{
  const result=await call('account-delete',{teacherToken:login.teacherToken,confirm:'DELETE_ACCOUNT_DATA'});
  if(result.deleted!==true)throw Error('Сервер не підтвердив видалення.');
  if(teacherLoginSession===login){clearTeacherLogin();teacherGsiHost=null;teacherGsiError='';}
  await window.mbDialogs.alert(result.googleRevoked?'Дані входу на сервері видалено. Дозвіл Google відкликано. Дошки залишилися у браузері та Google Drive.':'Серверного дозволу більше немає. За потреби перевірте дозволи MathBoard у налаштуваннях Google-акаунта.');
 }catch(e){await window.mbDialogs.alert(e.code===409?'Спочатку закрийте або видаліть власні постійні дошки. Якщо вони недоступні, напишіть у підтримку.':e.message||'Не вдалося підтвердити видалення. Повторіть спробу.',{support:e.code===409});}
 finally{teacherDeleting=false;renderTeacherAuth();}
}
// Permanent publications are separate, read-only server snapshots. The
// recipient opens an isolated local copy, never the owner's personal board.
const sharedCopyMode=()=>new URLSearchParams(location.search).has('mbSharedCopy');
const permanentAllowed=()=>teacherActive()&&!sharedCopyMode()&&!new URLSearchParams(location.search).has('mbWorkspace')&&!document.body.matches('.mb128-student-mode,.lesson-presenting,.mb939-classroom');
function permanentMeta(row){
 if(!row||!valid(row.id)||typeof row.locator!=='string'||!/^[a-f0-9]{184}$/.test(row.locator)||typeof row.name!=='string'||!row.name||row.name.length>80||typeof row.enabled!=='boolean'||!Number.isSafeInteger(row.revision)||row.revision<1)throw Error('Некоректні дані постійної дошки.');
 return {id:row.id,locator:row.locator,name:row.name,enabled:row.enabled,revision:row.revision,updatedAt:row.updatedAt};
}
function permanentURL(row){
 const m=permanentMeta(row),u=new URL('/board','https://mathboard.pp.ua');
 u.searchParams.set('mbWorkspace',m.id.slice(0,32));u.searchParams.set('mbSharedCopy','1');u.hash='mbshare='+m.id+'.'+m.locator;return u.href;
}
async function permanentRequest(action,fields={}){
 if(!permanentAllowed())throw Error('Увійдіть у свій акаунт на особистій дошці.');
 const login=teacherLoginSession,answer=await call(action,{...teacherCredentials(),...fields});
 if(login!==teacherLoginSession||!permanentAllowed())throw Error('Акаунт або режим дошки змінився.');return answer;
}
function localPublicationRows(){
 const api=window.mb710Boards;if(!api)return [];
 return api.list().map(row=>{
  let d;try{d=JSON.parse(row.raw);}catch{return null;}
  if(!Array.isArray(d.pages)||!d.pages.length)return null;
  const name=String(row.name||'Дошка').trim().slice(0,80)||'Дошка';
  return {id:row.id,name,pageCount:d.pages.length,active:row.id===api.active()};
 }).filter(Boolean);
}
function publicationSource(id){
 const api=window.mb710Boards,row=api?.list().find(r=>r.id===id);
 if(!row)throw Error('Обрана дошка більше не доступна.');
 const raw=id===api.active()?window.mb78CloudBoard.snapshot():row.raw;
 window.mb78CloudBoard.validate(raw);const src=JSON.parse(raw),imgs=Object.create(null);
 for(const o of src.pages.flat())if(o.type==='img'&&typeof o.iid==='string'&&Object.hasOwn(src.imgs||{},o.iid))imgs[o.iid]=src.imgs[o.iid];
 const appearance={};for(const k of ['theme','bg','cell','unit','sx','sy','gridX','gridY'])if(typeof src.boardAppearance?.[k]==='string'||Number.isFinite(src.boardAppearance?.[k]))appearance[k]=src.boardAppearance[k];
 const result=JSON.stringify({pi:0,pages:src.pages,imgs,boardAppearance:appearance});
 window.mb78CloudBoard.validate(result);if(new Blob([result]).size>512*1024)throw Error('Дошка перевищує 512 КіБ. Зменште розмір зображень або виберіть меншу дошку.');
 return {name:String(row.name||'Дошка').trim().slice(0,80)||'Дошка',raw:result};
}
async function permanentList(){const data=await permanentRequest('share-list');if(!Array.isArray(data?.boards))throw Error('Не вдалося отримати список дощок.');return data.boards.map(permanentMeta);}
async function permanentCreate(id){
 const source=publicationSource(id);return permanentMeta(await permanentRequest('share-create',source));
}
async function permanentUpdate(row,id){const m=permanentMeta(row),source=publicationSource(id);return permanentMeta(await permanentRequest('share-update',{id:m.id,revision:m.revision,...source}));}
async function permanentState(row,enabled){return permanentMeta(await permanentRequest('share-state',{id:permanentMeta(row).id,enabled:!!enabled}));}
async function permanentDelete(row){const id=permanentMeta(row).id,result=await permanentRequest('share-delete',{id,confirm:'DELETE_BOARD'});if(result?.deleted!==true||result.id!==id)throw Error('Видалення не підтверджено.');}
async function copyPermanentLink(row,input){input.value=permanentURL(row);input.hidden=false;try{await navigator.clipboard.writeText(input.value);return true;}catch{input.focus();input.select();return false;}}
let permanentDialog=null;
function openPermanentManager(){
 if(!permanentAllowed()||permanentDialog||document.querySelector('dialog[open]'))return;
 const d=document.createElement('dialog');d.id='mb-permanent-boards';d.innerHTML='<header class="mb324-dialog-head"><h2>Постійні дошки</h2><button type="button" data-close>×</button></header><p>Посилання не мають строку дії. Учні відкривають окрему копію дошки. Ви можете оновити вміст, призупинити доступ або видалити посилання.</p><label>Дошка<select data-local></select></label><button type="button" data-create>Створити посилання</button><p data-message role="status" aria-live="polite"></p><div data-items></div><style>#mb-permanent-boards{width:min(540px,calc(100vw - 24px));height:fit-content;min-height:0;max-height:85dvh;overflow:auto;padding:18px;background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:14px}#mb-permanent-boards label{display:grid;gap:5px;margin:8px 0}#mb-permanent-boards select,#mb-permanent-boards input{width:100%;min-width:0;box-sizing:border-box}#mb-permanent-boards section{display:grid;gap:6px;padding:9px;border:1px solid var(--line);border-radius:8px;margin:8px 0}#mb-permanent-boards section div{display:flex;gap:5px;flex-wrap:wrap}#mb-permanent-boards button{padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--ink)}#mb-permanent-boards [hidden]{display:none!important}</style>';
 const el=s=>d.querySelector(s),sel=el('[data-local]'),message=el('[data-message]'),items=el('[data-items]');
 let working=false;
 for(const row of localPublicationRows()){const o=document.createElement('option');o.value=row.id;o.textContent=row.name+(row.active?' · поточна':'');sel.append(o);if(row.active)sel.value=row.id;}
 const report=v=>{if(d.isConnected)message.textContent=v;};
 function run(fn){if(working||!d.open||!permanentAllowed())return;working=true;for(const b of d.querySelectorAll('button,select'))b.disabled=true;Promise.resolve().then(fn).catch(e=>{report(e.message||'Дію не підтверджено.');if(e.limit&&d.isConnected)window.mbSupport?.offer(message,e.message)}).finally(()=>{working=false;if(d.open){for(const b of d.querySelectorAll('button,select'))b.disabled=false;el('[data-create]').disabled=!sel.options.length;}});}
 async function renderList(){const rows=await permanentList();if(!d.open)return;items.replaceChildren();if(!rows.length){const p=document.createElement('p');p.textContent='Постійних дощок ще немає.';items.append(p);}
  for(const row of rows){const card=document.createElement('section'),title=document.createElement('strong'),state=document.createElement('small'),actions=document.createElement('div'),input=document.createElement('input');input.readOnly=true;input.hidden=true;input.setAttribute('aria-label','Посилання на '+row.name);title.textContent=row.name;state.textContent=row.enabled?'Доступ за посиланням · без обмеження строку':'Доступ призупинено';
   const button=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>run(fn);actions.append(b);};
   button('Копіювати',async()=>report(await copyPermanentLink(row,input)?'Посилання скопійовано.':'Скопіюйте виділене посилання.'));
   button(row.enabled?'Призупинити':'Відновити',async()=>{await permanentState(row,!row.enabled);await renderList();report(row.enabled?'Доступ призупинено.':'Доступ відновлено.');});
   if(sel.options.length)button('Оновити з вибраної дошки',async()=>{const id=sel.value,source=publicationSource(id);if(!await window.mbDialogs.confirm('Оновити «'+row.name+'» вмістом дошки «'+source.name+'»? Посилання залишиться тим самим. Перевірте всі об’єкти на дошці; вони стануть доступними за посиланням.'))return;await permanentUpdate(row,id);await renderList();report('Вміст оновлено, посилання не змінилося.');});
   button('Видалити',async()=>{if(!await window.mbDialogs.confirm('Видалити постійну дошку «'+row.name+'»? Посилання більше не працюватиме. Локальні оригінали й уже відкриті копії залишаться.'))return;await permanentDelete(row);await renderList();report('Посилання видалено.');});
   card.append(title,state,actions,input);items.append(card);
  }
 }
 el('[data-close]').onclick=()=>{if(!working)d.close();};d.addEventListener('cancel',e=>{if(working)e.preventDefault();});d.addEventListener('close',()=>{d.remove();if(permanentDialog===d)permanentDialog=null;});
 el('[data-create]').onclick=()=>run(async()=>{const id=sel.value,source=publicationSource(id);if(!await window.mbDialogs.confirm('Створити постійне посилання на «'+source.name+'»?\nКопія доступна всім, хто має посилання, разом із прихованими об’єктами й відповідями. Приватні нотатки не передаються.'))return;await permanentCreate(id);await renderList();report('Постійне посилання створено.');});
 permanentDialog=d;document.body.append(d);d.showModal();run(renderList);
}
window.mbPermanentBoards=Object.freeze({available:permanentAllowed,local:localPublicationRows,list:permanentList,create:permanentCreate,update:permanentUpdate,state:permanentState,remove:permanentDelete,url:permanentURL,open:openPermanentManager});
function sharedInvitation(){const m=location.hash.match(/^#mbshare=([a-f0-9]{64})\.([a-f0-9]{184})$/);return m?{id:m[1],locator:m[2]}:null;}
let sharedLoading=false;
async function openPermanentInvitation(){
 const link=sharedInvitation();if(!link||sharedLoading)return;
 const params=new URLSearchParams(location.search);
 if(params.get('mbWorkspace')!==link.id.slice(0,32)||params.get('mbSharedCopy')!=='1'){const u=new URL('/board',location.origin);u.searchParams.set('mbWorkspace',link.id.slice(0,32));u.searchParams.set('mbSharedCopy','1');u.hash=location.hash;location.replace(u.href);return;}
 sharedLoading=true;const d=document.createElement('dialog');d.id='mb-shared-invitation';d.innerHTML='<h2>Спільна дошка MathBoard</h2><p data-note role="status">Перевіряємо доступ…</p><button type="button" data-open disabled>Відкрити окрему копію</button> <button type="button" data-exit>Повернутися до особистої дошки</button><style>#mb-shared-invitation{width:min(440px,calc(100vw - 24px));height:fit-content;min-height:0;padding:18px;border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--ink)}#mb-shared-invitation button{padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--ink)}</style>';
 const note=d.querySelector('[data-note]'),open=d.querySelector('[data-open]'),exit=d.querySelector('[data-exit]');
 const back=()=>location.assign('/board');exit.onclick=back;d.addEventListener('cancel',e=>{e.preventDefault();back();});document.body.append(d);d.showModal();
 try{
  const data=await call('share-read',link);if(!d.open||sharedInvitation()?.locator!==link.locator)return;
  if(typeof data?.name!=='string'||typeof data.raw!=='string')throw Error('Дошка недоступна.');
  window.mb78CloudBoard.validate(data.raw);
  // Fresh, isolated workspaces can open immediately. Never overwrite a previous local copy silently.
  let fresh=false;
  try{fresh=!localStorage.getItem('mathboard-v1:workspace:'+link.id.slice(0,32))}catch{}
  if(fresh&&sharedCopyMode()&&params.get('mbWorkspace')===link.id.slice(0,32)){
   d.close();
   try{
    if(window.mb78CloudBoard.load(data.raw)){d.remove();history.replaceState(null,'',location.pathname+location.search);return;}
   }catch{}
   d.showModal();
  }
  note.textContent='«'+data.name+'» · на цьому пристрої вже може бути локальна копія. Її вміст буде замінено після підтвердження.';
  open.disabled=false;open.onclick=async()=>{
   open.disabled=true;
   try{
    // Recheck permission just before obtaining the copy.
    const current=await call('share-read',link);window.mb78CloudBoard.validate(current.raw);
    d.close();d.remove();
    if(!window.mb78CloudBoard.load(current.raw))throw Error('Відкриття скасовано.');
    history.replaceState(null,'',location.pathname+location.search);
   }catch(e){if(!d.isConnected){document.body.append(d);d.showModal();}note.textContent='Доступ до дошки не підтверджено. '+(e.message||'');open.disabled=true;}
  };
 }catch{note.textContent='Дошка недоступна: власник міг призупинити доступ або видалити її. Перевірте також підключення до інтернету.';}
}
function renderAccountServices(active,driveReady){
 const panel=q('[data-teacher-services]'),button=q('[data-account-classroom]');
 if(!panel||!button)return;
 panel.hidden=!active;
 if(!active)return;
 const workspace=window.mbWorkspaceClassroom;
 const available=!!workspace?.available?.();
 q('[data-account-drive-state]').textContent=driveReady?'Підключено':'Не підключено';
 q('[data-account-classroom-state]').textContent=available?(workspaceGrant('classroom')?'Підключено':'Відкрити'):'Недоступно';
 button.disabled=!available||teacherSigningIn||teacherDeleting;
 const publications=q('[data-account-publications]');if(publications)publications.disabled=!permanentAllowed()||teacherSigningIn||teacherDeleting;
 const calendar=q('[data-account-calendar]');if(calendar){const ok=!!workspace?.available?.('calendar');q('[data-account-calendar-state]').textContent=ok?(workspaceGrant('calendar')?'Підключено':'Відкрити'):'Недоступно';calendar.disabled=!ok||teacherSigningIn||teacherDeleting;}
 const meet=q('[data-account-meet]');if(meet){const ok=!!window.mbGoogleMeet?.available?.();q('[data-account-meet-state]').textContent=ok?'Відкрити':'Недоступно';meet.disabled=!ok||teacherSigningIn||teacherDeleting;}
}
function openAccountClassroom(kind='classroom'){
 if(!teacherActive()||teacherSigningIn||teacherDeleting||!window.mbWorkspaceClassroom?.available?.(kind))return;
 cancelTeacherAuthClose();
 if(dialog?.open)dialog.close();
 window.mbWorkspaceClassroom.open(kind);
}
function openAccountMeet(){
 if(!teacherActive()||teacherSigningIn||teacherDeleting||!window.mbGoogleMeet?.available?.())return;
 cancelTeacherAuthClose();
 if(dialog?.open)dialog.close();
 document.body.classList.remove('mb1708-open');
 window.mbGoogleMeet.open();
}
function renderTeacherAuth(){
 paintTeacherMenuButton();
 if(!dialog)return;
 const signedIn=teacherActive(),createStatus=q('[data-teacher-create-status]'),createLogin=q('[data-teacher-open]');
 if(createStatus)createStatus.textContent=signedIn?'Вхід через Google підтверджено.':'Для створення заняття потрібен Google-вхід.';
 if(createLogin)createLogin.hidden=signedIn;
 for(const b of [q('[data-create]'),q('[data-task-create]')])if(b)b.disabled=busy||!signedIn;
 if(roomScreen!=='auth')return;
 const host=q('[data-teacher-google]'),status=q('[data-teacher-status]'),logout=q('[data-teacher-logout]'),retry=q('[data-teacher-retry]'),remove=q('[data-teacher-delete]');
 if(!host||!status||!logout||!retry)return;
 const active=teacherActive();
 dialog.dataset.accountCompact=String(active);
 dialog.setAttribute('aria-label',active?'Меню акаунта MathBoard':'Вхід через Google');
 const driveReady=!!window.mbUnifiedDrive?.ready?.();host.hidden=(active&&driveReady)||teacherSigningIn||!!teacherGsiError;logout.hidden=!active;logout.disabled=teacherDeleting;retry.hidden=teacherSigningIn||teacherDeleting||!teacherGsiError;if(remove){remove.hidden=!active;remove.disabled=teacherDeleting||teacherSigningIn;remove.textContent=teacherDeleting?'Видалення…':'Видалити дані акаунта';}
 renderAccountServices(active,driveReady);
 const displayName=active?cleanTeacherName(teacherLoginSession.displayName):'';
 q('[data-auth-title]').textContent=active?(displayName||'Ваш акаунт MathBoard'):'Ваш акаунт MathBoard';
 status.hidden=active&&driveReady&&!teacherSigningIn&&!teacherDeleting&&!teacherGsiError;
 status.textContent=teacherDeleting?'Видаляємо дані входу…':teacherSigningIn?'Перевіряємо вхід…':teacherGsiError||(active?(driveReady?'Автозбереження працює.':(unifiedReauthSession===teacherLoginSession?'Google потребує повторного підтвердження доступу.':'Відновіть збережений доступ до Google Drive без повторної авторизації.')):'Увійдіть через Google. Google Drive підключиться разом з акаунтом для автозбереження дощок.');
 for(const b of [q('[data-create]'),q('[data-task-create]')])if(b)b.disabled=busy||!active;
 if(active&&driveReady)return;
 if(teacherSigningIn||teacherDeleting||teacherGsiHost===host||teacherGsiError)return;
 if(!endpoint()||!window.MMCO_GOOGLE_CONFIG?.clientId){
  host.hidden=true;
  status.textContent='Вхід через Google недоступний на цій сторінці. Відкрийте mathboard.pp.ua/board або повторіть спробу пізніше.';
  return;
 }
 teacherGsiHost=host;
 loadTeacherGsi().then(()=>{
  if(teacherGsiHost!==host||(teacherActive()&&window.mbUnifiedDrive?.ready?.()))return;
  const id=window.MMCO_GOOGLE_CONFIG?.clientId;if(!id)throw Error('Google-вхід не налаштовано.');
  host.replaceChildren();const b=document.createElement('button');b.type='button';b.className='mb-unified-google-login';b.textContent=teacherActive()?(unifiedReauthSession===teacherLoginSession?'Підтвердити доступ Google':'Відновити Google Drive'):'Увійти через Google';b.onclick=()=>beginUnifiedLogin(false);b.style.cssText='min-height:44px;width:100%;border:1px solid var(--line);border-radius:9px;background:var(--panel);color:var(--ink);font-weight:600';host.append(b);
 }).catch(e=>{teacherGsiHost=null;teacherGsiError=e.message;renderTeacherAuth()});
}

async function call(action,extra={}){const ep=endpoint();if(!ep)throw Error('Спільні дошки ще не налаштовано.');let r;const large=roomStore&&['board-write','image-put','work-photo-put'].includes(action),text=JSON.stringify({...extra,action});try{r=await fetch(ep+'/api/rooms'+(large?'/board/'+extra.room:''),{method:'POST',headers:{'Content-Type':large?'application/octet-stream':'application/json',...(['google-login','account-delete'].includes(action)?{'X-Requested-With':'MathBoard'}:{})},body:large?await squeeze(text):text,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(large||['image-read','work-photo-read','lasting-handed-photo'].includes(action)?60000:action==='account-delete'?30000:15000)})}catch(e){if(action!=='teacher-login')throw e;throw Error(navigator.onLine===false?'Немає інтернет-з’єднання.':e.name==='TimeoutError'||e.name==='AbortError'?'Сервер входу не відповів вчасно. Повторіть спробу.':'Не вдалося з’єднатися із сервером входу MathBoard. Перевірте мережу або налаштування сервера.')} let d;try{d=await r.json()}catch{if(r.ok)throw Error('Сервер спільних дошок повернув некоректну відповідь.');d={};}if(!d||typeof d!=='object'||Array.isArray(d)){if(r.ok)throw Error('Сервер спільних дошок повернув некоректну відповідь.');d={};}if(!r.ok){const loginReason=action==='google-login'?({invalid_grant:'Google відхилив код входу. Повторіть вхід.',invalid_client:'Google не підтвердив налаштування OAuth-клієнта.',redirect_uri_mismatch:'Google відхилив адресу повернення до MathBoard.',unauthorized_client:'Google не дозволив цьому застосунку авторизацію.',invalid_scope:'Google відхилив запит дозволів.',access_denied:'Google не надав доступ.',invalid_request:'Google відхилив запит входу.',drive_scope_missing:'Не надано дозвіл Google Drive. Повторіть вхід і підтвердьте доступ.',identity_missing:'Google не повернув підтвердження особи.',identity_invalid:'Сервер не зміг перевірити особу Google.',identity_unavailable:'Перевірка особи Google тимчасово недоступна.',google_timeout:'Google не відповів вчасно.',google_network:'Не вдалося з’єднатися з Google.',google_redirect:'Google повернув неочікуване перенаправлення.',token_missing_access:'Google не повернув дозвіл доступу.',authorization_failed:'Сервер не завершив авторизацію.'})[d.reason]:null;const e=Error(loginReason?(loginReason+' ('+d.reason+')'):(({401:'Потрібно підтвердити Google-вхід. Увійдіть ще раз.',403:'Доступ відхилено. Перевірте запрошення.',410:'Дошку закрито або термін минув.',409:'Конфлікт ревізій або дія недоступна.',423:d.error==='Locked object'?'Об’єкт або його залежність заблоковано вчителем.':'Редагування заборонено вчителем.',413:d.error==='Image storage full'?'На дошці забагато фото. Видаліть непотрібні, щоб зберегти нові.':'Дошка заповнена. Видаліть непотрібні сторінки, щоб зберегти нові записи.',429:d.error==='LiveKit limit reached'?'Досягнуто ліміту групових відеодзвінків. Скористайтеся Google Meet.':d.error==='Teacher creation limit'?'Досягнуто погодинного ліміту створення дошок.':'Забагато запитів. Синхронізація повториться з паузою.',503:d.error==='Teacher sign-in not configured'?'Google-вхід викладача ще не налаштовано на сервері.':d.error==='Google verification unavailable'?'Google тимчасово недоступний. Повторіть вхід.':'Сервер тимчасово недоступний. Перевірте розгортання Worker.'})[r.status]||'Не вдалося виконати дію.'));e.code=r.status;e.error=d.error;if(r.status===413||/ limit( reached)?$/.test(d.error||''))e.limit=true;if(Array.isArray(d.missing))e.missing=d.missing;if(r.status===402){e.plan=d.plan;e.message=d.plan?window.mbLimits?.text(d.plan)||'Досягнуто ліміту вашого плану.':'Зараз це недоступно. Скажіть учителю.';if(d.plan)window.mbLimits?.refused(d.plan);}if(valid(d.room))e.room=d.room;if(r.status===401&&['create','create-task'].includes(action)){clearTeacherLogin();teacherGsiHost=null;renderTeacherAuth()}throw e}return d}
const auth=()=>({room:session.room,token:session.token});
// Video receives only room-scoped results; the board access token remains in this closure.
async function confirmRoomExit(message){
 confirmingReturn=true;
 try{return await window.mbDialogs.confirm(message)}
 finally{confirmingReturn=false}
}
// Room locks are server policy, independent from ordinary, reversible local pins.
let changingObjectLock=false;
function classroomLockState(id){
 if(!inWorkspace()||stopped||session?.role!=='owner'||!Number.isSafeInteger(id)||id<1)return null;
 return lockedIds.includes(id)||!!bridge()?.studentLocked?.(id);
}
async function changeObjectLock(selection,locked,progress){
 if(changingObjectLock)throw Error('Попередня зміна захисту ще зберігається.');
 const current=session,ids=[...new Set(Array.isArray(selection)?selection:[selection])];
 if(!ids.length||ids.some(id=>classroomLockState(id)===null)||typeof locked!=='boolean')throw Error('Захист доступний лише вчителю на спільній дошці.');
 // A lock that came with the lesson file is a mark on the object itself.
 if(!locked&&bridge()?.dropStudentLock?.(ids))requestSync();
 if(ids.every(id=>lockedIds.includes(id)===locked))return;
 let confirmed=0,total=0;
 changingObjectLock=true;
 try{
  // A newly drawn object may still be waiting for the next board write.
  const until=performance.now()+5000;
  const ensure=()=>{
   if(session!==current||classroomLockState(ids[0])===null||conflicted||navigator.onLine===false)throw Error('Перевірте з’єднання та стан спільної дошки.');
  };
  ensure();
  if(!baseline||canonical(boardNow())!==baseline)requestSync();
  while(syncBusy||!baseline||canonical(boardNow())!==baseline){
   if(performance.now()>until)throw Error('Дочекайтеся напису «Збережено» та спробуйте ще раз.');
   await new Promise(resolve=>setTimeout(resolve,90));ensure();
  }
  const pending=ids.filter(id=>lockedIds.includes(id)!==locked);
  total=pending.length;
  if(!total)return;
  if(locked&&lockedIds.length+total>100)throw Error('На дошці можна заблокувати до 100 об’єктів. Вільних місць — '+(100-lockedIds.length)+'. Зменште виділення або зніміть захист з інших об’єктів.');
  const present=new Set(JSON.parse(baseline).pages.flat().map(o=>o._id));
  if(ids.some(id=>!present.has(id)))throw Error('Виділення змінилося. Виберіть об’єкти повторно.');
  // Each reply contains the full lock list. Keep the same board revision throughout.
  const base=revision;
  const send=id=>{
   ensure();
   if(revision!==base)throw Error('Дошка змінилася. Перевірте виділення та повторіть дію.');
   return call('lock-set',{...auth(),id,locked,base});
  };
  // Leave room for policy refreshes and board reads in the member's request budget.
  let nextWrite=0;
  for(const id of pending){
   const wait=nextWrite-performance.now();
   if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));
   if(confirmed>=10)nextWrite=performance.now()+160;
   let result;
   try{result=await send(id)}
   catch(e){
    if(e.code!==429)throw e;
    await new Promise(resolve=>setTimeout(resolve,800));
    result=await send(id);
   }
   ensure();statusSeq++;modeVersion++;
   if(!Array.isArray(result.locks)||result.locks.includes(id)!==locked)throw Error('Не вдалося підтвердити захист. Оновіть стан дошки.');
   updatePolicy(result);
   confirmed++;
   if(confirmed<total)progress?.(confirmed,total);
  }
  if(ids.some(id=>lockedIds.includes(id)!==locked))throw Error('Захист змінився під час збереження. Перевірте виділення.');
  requestSync();
 }catch(e){
  if(current===session&&inWorkspace())requestSync();
  const reason=e.code===409?'Дошка змінилася або досягнуто ліміту у 100 об’єктів. Перевірте захист і повторіть спробу.':
   e instanceof TypeError||e instanceof DOMException?'Не вдалося отримати відповідь. Перевірте з’єднання та стан захисту.':e.message;
  throw Error((confirmed&&confirmed<total?'Сервер підтвердив '+confirmed+' із '+total+' змін. ':'')+reason);
 }finally{changingObjectLock=false}
}
window.mbRoomObjectAccess=Object.freeze({
 state:classroomLockState,set:changeObjectLock,
 lockedIds:()=>inWorkspace()&&!stopped&&session?.role==='owner'?[...lockedIds]:null,
 get presenting(){return inWorkspace()&&session?.role==='owner'&&roomMode==='demo'}
});
async function changeWriting(id,write){
 const target=session;
 if(!inWorkspace()||stopped||target?.role!=='owner'||!valid(id)||typeof write!=='boolean')throw Error('Змінювати доступ може лише вчитель.');
 const policy=await call('role-set',{...auth(),id,role:write?'editor':'viewer',writeNow:write});
 if(target!==session||!inWorkspace())return;
 statusSeq++;modeVersion++;
 updatePolicy(policy);requestSync();
 if(accessVisible())refreshAccessSoon();
}
// On the board of a group the room learns which pupil from «Учні» each person is, by the same name, so that the bot returns
// to everybody their own mistakes. Checked when the board opens, when somebody comes and when a name or the group changes.
let matched='';
async function matchPupils(waiting){
 const target=session,sid=target?.role==='owner'&&target.permanent&&inWorkspace()&&ownLasting()?.sid;if(!sid)return;
 const list=window.mbStudents?.pupils?.()||[],group=list.find(s=>s.id===sid);if(!group)return;
 const members=list.filter(s=>group.members.includes(s.id)),stamp=JSON.stringify([target.room,waiting,members.map(s=>[s.id,s.name])]);
 if(stamp===matched)return;matched=stamp;
 const same=v=>v.trim().replace(/\s+/g,' ').toLocaleLowerCase('uk');
 try{
  const {people=[]}=await call('status',auth());if(target!==session)return;
  const pairs=people.map(p=>{const named=members.filter(s=>same(s.name)===same(p.name));return [p,named.length===1?named[0].id:'']}).filter(([p,to])=>to!==(p.sid||'')).map(([p,to])=>[p.id,to]);
  if(pairs.length)await call('person-match',{...auth(),pairs});
 }catch(e){console.warn('MathBoard pupils of the group:',e?.message)}
}
// The teacher gives a pupil another name. Answers undefined when nothing has changed.
const NAME=/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’ʼ'–-]{0,23}$/u;
async function renamePupil(id,old){
 const target=session;if(target?.role!=='owner'||!valid(id))return;
 const typed=await window.mbDialogs.prompt('Ім’я учня',old);
 if(typed===null||target!==session)return;
 const alias=typed.trim().replace(/ +/g,' ');if(alias===old)return;
 if(alias?!NAME.test(alias):target.permanent)throw Error(alias?'Ім’я: до 24 символів, лише літери, цифри, пробіл, крапка, апостроф чи дефіс.':'На постійній дошці ім’я не може бути порожнім.');
 await call('alias-set',{...auth(),id,alias});
 if(target!==session)return;
 matched='';
 roomDock?.refresh();if(accessVisible())refreshAccessSoon();
 return alias;
}
// A pupil names themselves on the way into a video lesson.
async function introduceMyself(name){
 const target=session;if(!target||target.role==='owner')return;
 if(name?!NAME.test(name):target.permanent)throw Object.assign(Error(name?'Ім’я: до 24 символів, лише літери, цифри, пробіл, крапка, апостроф чи дефіс.':'Вкажіть ім’я, щоб учитель вас упізнав.'),{wrongName:true});
 statusSeq++;const data=await call('alias-set',{...auth(),alias:name});if(session!==target)return;
 statusSeq++;modeVersion++;applyMyStatus(data);
}
window.mbRoomVideo=Object.freeze({me:()=>session&&session.role!=='owner'?{alias:session.myAlias||'',label:session.myLabel||''}:null,introduce:introduceMyself,setWriting:changeWriting,rename:renamePupil,tell:writeFeedback,confirmExit:confirmRoomExit,available:()=>inWorkspace()&&!stopped&&session?.role!=='pending',async request(action,fields={}){
 // Only these fields of each action leave the page.
 const list={'video-state':['attempt','received'],'video-start':['provider','direct','admit'],'video-ask':['generation'],'video-direct':['op','to','id','sdp','why'],'video-stop':['generation'],'video-token':['generation'],'video-admit':['generation','id','allowed'],
  'video-connect':[],'video-publish':['fresh','description','tracks'],'video-ready':['ids'],'video-mic':['on'],'video-unpublish':['id','description'],
  'video-subscribe':['fresh','ids'],'video-answer':['description'],'video-leave':['received']}[action];
 const leaving=action==='video-leave'||fields.op==='leave';
 if(!list||!leaving&&!this.available())throw Error('Відкрийте активну спільну дошку.');
 const old=session,sent=['video-state','video-start'].includes(action)?list:[...new Set(['generation','attempt',...list])];
 const data=await call(action,{...auth(),...Object.fromEntries(sent.filter(k=>fields[k]!==undefined).map(k=>[k,fields[k]]))});
 if(session!==old||!this.available())throw Error('Сеанс дошки змінився.');if(action==='video-start'||action==='video-stop')requestSync();return data;}});
let videoPanelLoad=null;
function loadVideoPanel(){
 if(window.mbLivekitPanel)return Promise.resolve(window.mbLivekitPanel);
 if(!videoPanelLoad)videoPanelLoad=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  const fail=()=>{clearTimeout(timer);script.remove();reject(Error('Не вдалося завантажити відеопанель.'))};
  const timer=setTimeout(fail,10000);
  script.src='./livekit-video.js';
  script.onload=()=>{clearTimeout(timer);window.mbLivekitPanel?.open?resolve(window.mbLivekitPanel):fail()};
  script.onerror=fail;document.head.append(script);
 }).catch(e=>{videoPanelLoad=null;throw e});
 return videoPanelLoad;
}
let videoCheckId=0;
function resetVideoCheck(){
 videoCheckId++;
 q('[data-video-results]').hidden=true;
 q('[data-video-calls-row]').hidden=true;
 const button=q('[data-video-check]');
 button.disabled=false;button.textContent='Перевірити готовність';button.setAttribute('aria-expanded','false');
}
async function checkVideoSetup(){
 const button=q('[data-video-check]');
 if(button.disabled||!dialog.open||roomScreen!=='video')return;
 const id=++videoCheckId;
 const browser=q('[data-video-browser]'),client=q('[data-video-client]'),server=q('[data-video-server]');
 function show(el,text,ok){
  if(id!==videoCheckId)return;
  el.textContent=text;el.dataset.result=ok===true?'ok':ok===false?'issue':'pending';
 }
 button.disabled=true;button.textContent='Перевіряємо…';button.setAttribute('aria-expanded','true');
 const calls=q('[data-video-calls]');
 q('[data-video-calls-row]').hidden=true;
 const supported=window.isSecureContext&&typeof window.RTCPeerConnection==='function'&&!!navigator.mediaDevices?.getUserMedia;
 show(browser,supported?'Підтримує відео':'Відео недоступне',supported);
 show(client,'Перевірка…');show(server,'Перевірка…');
 q('[data-video-results]').hidden=false;
 const local=async()=>{
  try{
   const panel=await loadVideoPanel();
   if(id!==videoCheckId)return;
   if(!await panel.checkClient())throw Error();
   show(client,'Завантажено',true);
  }catch{show(client,'Не завантажено',false)}
 };
 const remote=async()=>{
  if(!endpoint()){show(server,'Немає підключення до сервера',false);return;}
  // Never send diagnostics from a branch preview to the main room service.
  if(endpoint()==='https://mathboard-rooms.tanyushka-solod.workers.dev'&&location.origin!=='https://mathboard.pp.ua'){
   show(server,'Потрібен тестовий сервер',false);return;
  }
  try{
   const result=await call('video-availability',location.origin==='https://mathboard.pp.ua'?{verify:true}:{});
   if(id!==videoCheckId)return;
   if(typeof result.configured!=='boolean')throw Error();
   if(result.previewReady===true){
    show(server,'Тестовий сервер доступний',true);
    q('[data-video-calls-row]').hidden=false;
    show(calls,result.configured?'Налаштовано':'Вимкнено',result.configured);
    return;
   }
   if(result.verified===null){show(server,'Перевірка триває. Повторіть за кілька секунд');return;}
   if(typeof result.verified==='boolean'){
    show(server,result.verified?'Доступ до LiveKit підтверджено':'Не вдалося підтвердити доступ до LiveKit',result.verified);
    return;
   }
   show(server,result.configured?'Налаштовано':'Відео вимкнено',result.configured);
  }catch{show(server,'Не вдалося перевірити',false)}
 };
 await Promise.all([local(),remote()]);
 if(id===videoCheckId){button.disabled=false;button.textContent='Перевірити ще раз';}
}
// Returning to a personal board keeps the room in this tab for re-entry.
// A saved participant role belongs to that room, not the personal toolbar.
let ownBoardClosed=false;
function personalToolbar(){
 const params=new URLSearchParams(location.search);
 // A shared board that was closed stays on the screen as a copy, and the teacher can start a new lesson from it.
 const closed=!session&&!joiningLasting&&(ownBoardClosed||teacherActive()||teacherCutOff());
 return !sharedCopyMode()&&!invitation()&&!codeLink()&&(!params.has('mbOnlineRoom')||closed)&&
  (!session||session.role==='owner'||(session.role!=='pending'&&!params.has('mbWorkspace')));
}
function installRoomVideo(){
 const id='mb-livekit-open',existing=document.getElementById(id);
 const available=window.mbRoomVideo.available(),personal=personalToolbar();
 if(!available&&!personal){
  if(existing){window.mbLivekitPanel?.close?.();existing.remove();}
  return;
 }
 const syncAria=button=>{
  button.setAttribute('aria-controls',available?'mb-livekit-panel':'mb310-rooms');
  if(available){button.removeAttribute('aria-haspopup');if(!button.hasAttribute('aria-expanded'))button.setAttribute('aria-expanded','false');}
  else{window.mbLivekitPanel?.close?.();button.removeAttribute('aria-expanded');button.setAttribute('aria-haspopup','dialog');}
 };
 const top=document.querySelector('.bar > .top');if(!top)return;
 // Google Meet is now inside the account menu; keep LiveKit directly before Account.
 const anchor=top.querySelector('#mb-teacher-menu-login');
 if(existing){syncAria(existing);if(existing.parentElement!==top||existing.nextElementSibling!==anchor)top.insertBefore(existing,anchor||null);return;}
 const b=document.createElement('button');b.id=id;b.type='button';
 b.setAttribute('aria-label','Відеозв’язок MathBoard');
 syncAria(b);
 // Preserve the service accent against generic board/theme button rules.
 b.style.setProperty('background','var(--mb-lk-button-fill,#654db5d1)','important');b.style.setProperty('color','#fff','important');
 b.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3"/></svg>';
 if(!document.getElementById('mb-livekit-toolbar-style')){
  const style=document.createElement('style');style.id='mb-livekit-toolbar-style';style.textContent=
   'html body .bar>.top>#mb-livekit-open{order:8!important;display:inline-flex!important;align-items:center;justify-content:center;gap:0;flex:0 0 34px;width:34px;height:34px;min-width:34px;min-height:34px;padding:0;margin:0 0 0 auto!important;border:1px solid #7362cd!important;border-radius:8px;background:#654db5d1!important;color:#fff!important;white-space:nowrap;font:700 13px system-ui;cursor:pointer}'+
   'html body .bar>.top>#mb-livekit-open:is(:hover,[aria-expanded="true"]){--mb-lk-button-fill:#4e3b99}html body .bar>.top>#mb-livekit-open:focus-visible{outline:2px solid #8b7ad7;outline-offset:2px}#mb-livekit-open svg{flex:none;pointer-events:none}html body .bar>.top>#mb-livekit-open[hidden]{display:none!important}'+
   'html body .bar>.top>#mb-livekit-open:not([hidden])+#mb-teacher-menu-login{margin-left:0!important}'+
   'html body.mb1708-mobile .bar>.top>#mb-livekit-open{height:36px;min-height:36px;margin-left:0!important}';
  document.head.append(style);
 }
 b.onclick=async()=>{
  if(b.disabled)return;
  roomDock?.close();
  if(!window.mbRoomVideo.available()){
   if(!personalToolbar())return;
   // Personal video has a dedicated entry screen; no media or room is started here.
   document.body.classList.remove('mb1708-open');
   if(teacherCutOff()&&!teacherActive())return open('auth');
   open('video');
   // A signed-in teacher only has to choose what pupils will see. With an empty board there is nothing to choose.
   if(teacherActive()&&!session&&!busy&&!q('[data-video-create]').hidden){
    showRoomScreen('create');
    if(window.mb78CloudBoard?.blank()&&(createFor().id||createFor().once))q('[data-create]').click();
   }
   return;
  }
  if(!window.mbLivekitPanel){
   b.disabled=true;b.setAttribute('aria-busy','true');
   try{await loadVideoPanel()}catch{const message='Не вдалося завантажити відеопанель. Спробуйте ще раз.';b.setAttribute('aria-label',message);window.mbDialogs?.alert?.(message);return}
   finally{b.disabled=false;b.removeAttribute('aria-busy')}
  }
  if(!b.isConnected||!window.mbRoomVideo.available())return;
  b.setAttribute('aria-label','Відеозв’язок MathBoard');
  document.body.classList.remove('mb1708-open');
  window.mbLivekitPanel?.open?.();
 };
 top.insertBefore(b,anchor||null);
}
function q(s){return dialog.querySelector(s)}
function note(s){q('[data-status]').textContent=s}
// v321: room-visible, revision-anchored feedback; no changes to the lesson JSON.
let feedback=[],feedbackRevision=0,feedbackRoom=null,feedbackSerial=0,feedbackRenderKey='',feedbackObjectsKey='',feedbackObjectsSource=null,feedbackObjectsCache=[],feedbackOverlay=null,feedbackFrame=0,feedbackTimer=null;
function resetFeedback(){feedback=[];feedbackRevision=0;feedbackRoom=null;feedbackSerial++;feedbackRenderKey='';feedbackObjectsKey='';feedbackObjectsSource=null;feedbackObjectsCache=[];clearTimeout(feedbackTimer);if(feedbackOverlay)feedbackOverlay.hidden=true;if(dialog){q('[data-feedback-text]').value='';q('[data-feedback-reply-text]').value='';q('[data-feedback-status]').textContent='';}}
function setFeedback(d,room){if(session?.room!==room||!Array.isArray(d.threads)||!Number.isSafeInteger(d.revision))return;feedback=d.threads;feedbackRevision=d.revision;feedbackRoom=room;renderFeedback();drawFeedbackMarkers();}
async function loadFeedback(){if(!session)return;const room=session.room,serial=++feedbackSerial;const d=await call('feedback-list',auth());if(serial===feedbackSerial)setFeedback(d,room);}
function queueFeedback(){if(!session||!inWorkspace())return;clearTimeout(feedbackTimer);feedbackTimer=setTimeout(()=>{feedbackTimer=null;loadFeedback().catch(()=>{});},180);}
function feedbackObjects(raw){if(raw===feedbackObjectsSource)return feedbackObjectsCache;feedbackObjectsSource=raw;feedbackObjectsCache=raw?JSON.parse(raw).pages.flatMap((page,i)=>page.map(o=>({id:o._id,page:i,type:o.type,label:typeof o.name==='string'?o.name.slice(0,60):''}))):[];return feedbackObjectsCache;}
function feedbackAnchor(t,rev=feedbackRevision){return '№'+t.objectId+' · стор. '+(t.page+1)+' · v'+t.revision+(t.revision!==rev?' · попередня версія':'');}
function renderFeedback(){if(!dialog)return;const panel=q('[data-feedback]');panel.hidden=!session||session.role==='pending';if(!session||session.role==='pending')return;const owner=session.role==='owner',edit=owner||canEdit,local=inWorkspace()&&!!baseline&&!conflicted;const objects=owner&&local?feedbackObjects(baseline):[];
 const key=local&&owner?String(revision)+':'+session.room:'';if(key!==feedbackObjectsKey){feedbackObjectsKey=key;const sel=q('[data-feedback-object]');sel.replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Оберіть об’єкт';sel.append(placeholder);for(const o of objects){const el=document.createElement('option');el.value=o.id;el.textContent='Стор. '+(o.page+1)+' · №'+o.id+' · '+({poly:'Многокутник',line:'Лінія / відрізок',circle:'Коло',text:'Текст',point:'Точка',angle:'Кут',rect:'Прямокутник',img:'Зображення'}[o.type]||o.type)+(o.label?' · '+o.label:'');sel.append(el)}sel.value='';}
 q('[data-feedback-create]').hidden=!owner||!local;q('[data-feedback-add]').disabled=busy||!objects.length||!local||syncBusy;
 const renderKey=JSON.stringify([feedbackRoom,feedbackRevision,feedback]);if(renderKey!==feedbackRenderKey){feedbackRenderKey=renderKey;const list=q('[data-feedback-list]'),select=q('[data-feedback-thread]'),old=select.value;list.replaceChildren();select.replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Оберіть коментар';select.append(placeholder);feedback.forEach((t,i)=>{const card=document.createElement('article');card.className='mb321-feedback-card';const header=document.createElement('strong');header.textContent=(i+1)+'. '+feedbackAnchor(t)+(t.resolved?' · Вирішено':' · Відкрито');card.append(header);for(const m of [t,...t.replies]){const line=document.createElement('p');const who=document.createElement('small');who.textContent=m.by+' · '+new Date(m.at).toLocaleString('uk-UA');const body=document.createElement('span');body.textContent=m.text;line.append(who,body);card.append(line)}list.append(card);const opt=document.createElement('option');opt.value=t.id;opt.textContent=(i+1)+'. '+feedbackAnchor(t)+(t.resolved?' · Вирішено':'');select.append(opt)});select.value=feedback.some(t=>t.id===old)?old:'';}
 const t=feedback.find(t=>t.id===q('[data-feedback-thread]').value);q('[data-feedback-reply-box]').hidden=!edit;q('[data-feedback-reply]').disabled=busy||!t||t.resolved||t.replies.length>=8;q('[data-feedback-resolve]').hidden=!owner;q('[data-feedback-delete]').hidden=!owner;q('[data-feedback-resolve]').disabled=busy||!t;q('[data-feedback-delete]').disabled=busy||!t;q('[data-feedback-resolve]').textContent=t?.resolved?'Відкрити знову':'Позначити вирішеним';q('[data-feedback-jump]').disabled=busy||!local||!t||t.revision!==revision;q('[data-feedback-count]').textContent=feedbackRoom===session.room?feedback.filter(t=>!t.resolved).length+' відкритих із '+feedback.length+' · серверна версія '+feedbackRevision:'Оновіть коментарі.';
}
async function addFeedback(){if(session?.role!=='owner'||!inWorkspace()||!baseline||conflicted||syncBusy||canonical(boardNow())!==baseline)throw Error('Спочатку дочекайтеся збереження дошки та оберіть об’єкт.');const id=Number(q('[data-feedback-object]').value),text=q('[data-feedback-text]').value.trim();if(!text||text.length>400||feedbackObjectsKey!==String(revision)+':'+session.room||!feedbackObjects(baseline).some(o=>o.id===id))throw Error('Оберіть об’єкт і введіть до 400 символів.');const room=session.room;const d=await call('feedback-add',{...auth(),base:revision,id,text});if(session?.room!==room)return;q('[data-feedback-text]').value='';feedbackSerial++;setFeedback(d,room);note('Коментар додано без зміни рисунка.');}
async function changeFeedback(action){const t=feedback.find(t=>t.id===q('[data-feedback-thread]').value);if(!t||!session)throw Error('Оберіть коментар.');let data={thread:t.id};if(action==='feedback-reply'){const text=q('[data-feedback-reply-text]').value.trim();if(!text||text.length>400)throw Error('Введіть відповідь до 400 символів.');data.text=text;}else if(action==='feedback-resolve')data.resolved=!t.resolved;else if(action==='feedback-delete'&&!await window.mbDialogs.confirm('Видалити коментар і всі відповіді для цієї дошки?'))return;const room=session.room;const d=await call(action,{...auth(),...data});if(session?.room!==room)return;if(action==='feedback-reply')q('[data-feedback-reply-text]').value='';feedbackSerial++;setFeedback(d,room);note('Зворотний зв’язок оновлено.');}
function drawFeedbackMarkers(){if(feedbackFrame)return;const draw=()=>{feedbackFrame=0;if(!inWorkspace()||feedbackRoom!==session.room||conflicted||!baseline||feedbackRevision!==revision||!feedback.some(t=>!t.resolved&&t.revision===revision)){if(feedbackOverlay)feedbackOverlay.hidden=true;return;}const view=bridge()?.cursorView(),anchors=feedback.map((t,i)=>({...t,number:i+1})).filter(t=>!t.resolved&&t.revision===revision&&t.page===view?.page);if(view){if(!feedbackOverlay){feedbackOverlay=document.createElement('div');feedbackOverlay.id='mb321-feedback-overlay';feedbackOverlay.setAttribute('aria-hidden','true');document.body.append(feedbackOverlay)}Object.assign(feedbackOverlay.style,{left:view.left+'px',top:view.top+'px',width:view.width+'px',height:view.height+'px'});feedbackOverlay.hidden=false;const positions=bridge()?.lockPositions([...new Set(anchors.map(t=>t.objectId))])||[];const grouped=positions.map(p=>({...p,numbers:anchors.filter(t=>t.objectId===p.id).map(t=>t.number).join(',')})).filter(p=>p.numbers);while(feedbackOverlay.children.length>grouped.length)feedbackOverlay.removeChild(feedbackOverlay.lastChild);grouped.forEach((p,i)=>{let el=feedbackOverlay.children[i];if(!el){el=document.createElement('span');feedbackOverlay.append(el)}el.textContent=p.numbers;el.style.transform=`translate(${Math.max(0,p.x-30)}px,${Math.max(0,p.y-25)}px)`;});}feedbackFrame=requestAnimationFrame(draw);};feedbackFrame=requestAnimationFrame(draw);}
function renderSubmission(){if(!dialog)return;const task=!!session&&session.role!=='pending'&&['group','individual'].includes(session.kind);q('[data-task-progress]').hidden=!task;if(!task)return;q('[data-task-progress-text]').textContent=progressText(taskProgressState);q('[data-submit]').hidden=!inWorkspace()||session.role==='owner';q('[data-submit]').disabled=busy||!canEdit||!taskProgressState||taskProgressState.state==='submitted';q('[data-return]').hidden=session.role!=='owner';q('[data-return]').disabled=busy||!taskProgressState?.submission||taskProgressState.state==='returned';}
async function submitTask(){if(!inWorkspace()||!canEdit||session.role==='owner'||!baseline||conflicted||syncBusy||!bridge()?.idle()||canonical(boardNow())!==baseline)throw Error('Спочатку дочекайтеся підтвердження всіх локальних змін.');const old=session,base=revision;const d=await call('task-submit',{...auth(),base});if(old!==session)return;taskProgressState=d.progress;renderSubmission();note('Подання версії '+base+' підтверджено сервером.');requestSync();}
async function returnTask(){if(session?.role!=='owner'||!taskProgressState?.submission)throw Error('Немає поданої роботи.');const old=session;const d=await call('task-return',{...auth(),base:taskProgressState.revision});if(old!==session)return;taskProgressState=d.progress;await status();note('Роботу повернено на доопрацювання.');}
// One tap picks who writes. The state always comes from the server's member list.
let confirmedModeRoom='',modeVersion=0;
let lessonState=null;
const lessonMarkup=`<div data-mode-choices role="group" aria-label="Хто пише на дошці">
  <button type="button" data-set-mode="explain" aria-pressed="false" disabled><span>Пишу лише я</span><small hidden>✓ Увімкнено</small></button>
  <button type="button" data-set-mode="practice" aria-pressed="false" disabled><span>Пишемо разом</span><small hidden>✓ Увімкнено</small></button>
 </div>
 <button type="button" role="switch" data-allow-roam aria-checked="true" hidden><span>Учні гортають самі</span><small></small></button>
 <p data-mode-hint role="status" aria-live="polite"></p>`;
function rememberLesson(d){
 if(session?.role!=='owner'||!Array.isArray(d.members))return;
 rememberRoam(d);
 lessonState={room:session.room,mode:d.mode,guests:d.members.filter(m=>m.role!=='owner'&&m.role!=='pending'&&valid(m.id))};
 if(dialog)renderRoomMode();
}
function rememberRoam(d){
 if(typeof d.roam==='boolean'){roamKnown=true;roamAllowed=d.roam}
 if(Object.hasOwn(d,'poll'))pollKnown=true;
 if(typeof d.replay==='boolean')hasReplay=d.replay?session.room:'';
}
function lessonGuests(){return lessonState&&lessonState.room===session?.room?lessonState.guests:null}
function lessonMode(){return lessonGuests()?(lessonState.mode==='demo'?'explain':'practice'):''}
// One pupil may hold several seats of a lasting board: a reload or a second device takes a new one.
const seatOwner=m=>m.person||m.id;
const countPeople=list=>new Set(list.map(seatOwner)).size;
function lessonHint(mode){
 if(!mode)return 'Перевіряємо, хто може писати…';
 const guests=lessonGuests(),writers=countPeople(guests.filter(m=>m.canEdit===true)),all=countPeople(guests);
 if(mode==='explain')return writers?'Крім вас, можуть писати учні: '+writers+'. Натисніть «Пишу лише я» ще раз, щоб писали лише ви.':'Пишете лише ви. Учні бачать вашу дошку.';
 return writers===all?'Пишете ви й усі учні.':
  'Можуть писати '+writers+' з '+all+' учнів. Натисніть «Пишемо разом» ще раз, щоб дозволити всім.';
}
function paintLesson(root,act,disabled){
 const mode=lessonMode(),hint=root.querySelector('[data-mode-hint]');
 for(const button of root.querySelectorAll('[data-set-mode]')){
  const active=button.dataset.setMode===mode;
  button.setAttribute('aria-pressed',String(active));
  button.querySelector('small').hidden=!active;
  button.disabled=disabled||!mode;
  button.onclick=()=>act(button.dataset.setMode);
 }
 const roam=root.querySelector('[data-allow-roam]')||dialog.querySelector('[data-allow-roam]'),roamText=roamAllowed?'✓ Дозволено':'Заборонено';
 roam.hidden=mode!=='explain'||!roamKnown;
 roam.disabled=disabled;
 roam.setAttribute('aria-checked',String(roamAllowed));
 roam.title=roamAllowed?'Натисніть, щоб усі бачили лише вашу сторінку':'Натисніть, щоб дозволити учням гортати самостійно';
 if(roam.lastElementChild.textContent!==roamText)roam.lastElementChild.textContent=roamText;
 roam.onclick=()=>act(roamAllowed?'roam-off':'roam-on');
 const text=lessonHint(mode);
 if(hint.textContent!==text)hint.textContent=text;
 // The pressed button already says this much; only exceptions need words.
 hint.toggleAttribute('data-plain',/^Пишете /.test(text));
}
function renderRoomMode(){
 const box=q('[data-mode]'),lesson=q('[data-mode] [data-lesson]'),guestHint=q('[data-guest-mode-hint]');
 const confirmed=!!session&&confirmedModeRoom===session.room,owner=session?.role==='owner';
 box.hidden=!session||session.role==='pending';
 lesson.hidden=!owner;guestHint.hidden=owner;
 q('[data-more]').hidden=!owner||!inWorkspace();q('[data-cursor-options]').hidden=!owner||!inWorkspace();
 if(owner){paintLesson(lesson,mode=>run(async()=>{try{await chooseLessonMode(mode)}finally{await status()}})(),busy);return}
 const description=!confirmed?'Перевіряємо, хто може писати…':
  roomMode==='demo'?(canEdit?'Ви можете писати на дошці.':'Ви бачите дошку вчителя. Щоб писати, надішліть запит.'):
   canEdit?'Пишемо разом. Ви бачите те саме, що вчитель.':'Ви бачите те саме, що вчитель, але поки не пишете.';
 if(guestHint.textContent!==description)guestHint.textContent=description;
}
async function chooseLessonMode(mode){
 const target=session;
 if(target?.role==='owner'&&['roam-on','roam-off'].includes(mode)){
  const policy=await call('roam-set',{...auth(),allowed:mode==='roam-on'});
  if(target===session){statusSeq++;modeVersion++;updatePolicy(policy)}
  return;
 }
 if(target?.role!=='owner'||!['explain','practice'].includes(mode))return;
 const current=()=>{if(target!==session)throw Error('Сеанс дошки змінився.')};
 statusSeq++;
 const fresh=await call('status',auth());current();
 rememberLesson(fresh);
 const guests=lessonGuests();
 if(!guests)throw Error('Не вдалося отримати список учнів.');
 let policy=null;
 const send=async(action,fields)=>{
  current();
  try{policy=await call(action,{...auth(),...fields})}
  catch(e){
   if(e.code!==429)throw e;
   await new Promise(resolve=>setTimeout(resolve,1000));current();
   policy=await call(action,{...auth(),...fields});
  }
  current();
 };
 const write=m=>send('role-set',{id:m.id,role:'editor',writeNow:true});
 const board=mode==='practice'?'edit':'demo';
 try{
  // Switching the server mode also withdraws every temporary writing permission.
  // «Пишу лише я» once more does the same, also for pupils who are away and will come back.
  if(fresh.mode!==board||mode==='explain'){
   await send('mode-set',{mode:board});
   if(policy.mode!==board)throw Error('Сервер не підтвердив зміну режиму. Спробуйте ще раз.');
  }
  if(mode==='practice'){
   for(const m of guests)if(m.role!=='editor')await write(m);
  }
 }finally{
  if(target===session){
   statusSeq++;modeVersion++;
   if(policy)updatePolicy(policy);
   if(inWorkspace()){paintSync(syncMessage);requestSync()}
   window.mbLivekitPanel?.refreshAccess?.();
  }
 }
}
function participantLabel(m){return m.alias?m.alias+' · '+m.label:m.label}
function needsAttention(m){return m.role==='pending'||m.requested===true}
function memberPermission(m,demo){
 if(m.role==='owner')return 'Учитель';
 if(m.role==='pending')return 'очікує на вхід'+(m.identity?' · '+m.identity:'');
 if(m.requested)return 'просить дозволу писати';
 if(m.canEdit===true||m.canEdit===undefined&&!demo&&m.role==='editor')return 'може писати';
 return m.role==='editor'?'письмо призупинено':'лише перегляд';
}
let writeFeedbackTimer,changingRequest=null;
function writeFeedback(message){
 const out=document.getElementById('mb-room-write-feedback');
 if(!out)return;
 clearTimeout(writeFeedbackTimer);
 out.textContent=message;
 writeFeedbackTimer=setTimeout(()=>{out.textContent=''},5500);
}
function applyMyStatus(data){
 if(!session||session.role==='owner')return;
 for(const k of ['myLabel','myAlias','requested','hand'])if(Object.hasOwn(data,k))session[k]=data[k];
 paintParticipant();
}
// On a phone the name, the request to write, own paging and the state of the board would cover the task,
// so only the hand stays there and «⋯» shows the rest. The way back to the teacher and any trouble stay in sight.
function openMine(on){
 const controls=document.getElementById('mb-room-participant');if(!controls)return;
 controls.toggleAttribute('data-open',on);controls.querySelector('[data-more-mine]').setAttribute('aria-expanded',String(on));
}
// A finger that moves the board keeps its pointer events to itself, so its release is watched too.
for(const type of ['pointerdown','touchend'])window.addEventListener(type,e=>{if(!e.target?.closest?.('#mb-room-participant,#mb311-sync-badge'))openMine(false)},{capture:true,passive:true});
function paintParticipant(){
 const guest=!!session&&session.role!=='owner',active=guest&&session.role!=='pending'&&inWorkspace()&&!stopped;
 let controls=document.getElementById('mb-room-participant');
 if(!active)controls?.remove();
 else{
  if(!controls){
   controls=document.createElement('div');controls.id='mb-room-participant';
   controls.innerHTML='<button type="button" data-my-name aria-haspopup="dialog"></button><button type="button" data-ask-write aria-haspopup="dialog"></button><button type="button" data-hand title="Покликати вчителя">✋ Рука</button><button type="button" data-roam hidden></button><button type="button" data-more-mine aria-expanded="false" aria-label="Ім’я, запит на письмо, гортання і стан дошки" title="Ще">⋯</button>';
   controls.querySelector('[data-more-mine]').onclick=()=>openMine(!controls.hasAttribute('data-open'));
   controls.querySelector('[data-hand]').onclick=toggleHand;
   controls.querySelector('[data-roam]').onclick=()=>{openMine(false);setFollow(!followPresenter)};
   for(const b of controls.querySelectorAll('[aria-haspopup]'))b.onclick=()=>{
    openMine(false);open();
    const input=q('[data-alias]');
    if(b.hasAttribute('data-my-name')||!input.value)input.focus();
    else q('[data-request-write]').focus();
   };
   const feedback=document.createElement('div');feedback.id='mb-room-write-feedback';
   feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
   controls.append(feedback);
   document.body.append(controls);
  }
  const name=controls.firstElementChild,ask=controls.querySelector('[data-ask-write]');
  const label=(session.myAlias||session.myLabel||'Моє ім’я')+' ✎';
  if(name.textContent!==label)name.textContent=label;
  name.setAttribute('aria-label','Ім’я для вчителя. '+(session.myAlias||session.myLabel||'Представитися'));
  ask.hidden=canEdit;
  const text=session.requested?'Запит надіслано':'Попросити писати';
  if(ask.textContent!==text)ask.textContent=text;
  const hand=controls.querySelector('[data-hand]');
  hand.setAttribute('aria-pressed',String(!!session.hand));
  const roam=controls.querySelector('[data-roam]'),roamText=followPresenter?'Гортати самому':'↩ До вчителя · стор. '+(presenterPage+1);
  roam.hidden=confirmedModeRoom!==session.room||(roomMode==='demo'?!roamAllowed:!sharedView||followPresenter);
  if(roam.textContent!==roamText)roam.textContent=roamText;
  roam.toggleAttribute('data-back',!followPresenter);
  roam.title=followPresenter?'Самостійно гортати сторінки й рухати дошку':'Повернутися туди, що показує вчитель';
 }
 if(!dialog)return;
 const box=q('[data-self]'),input=q('[data-alias]'),ask=q('[data-request-write]');
 box.hidden=!guest;
 if(!guest){input.value='';delete input.dataset.room;return}
 if(input.dataset.room!==session.room||input.value===input.dataset.saved){
  input.value=session.myAlias||'';input.dataset.room=session.room;input.dataset.saved=input.value;
 }
 q('[data-my-number]').textContent=session.myLabel||'Учасник';
 ask.hidden=!active||canEdit;
 ask.textContent=session.requested?'Скасувати запит':'Надіслати запит на редагування';
}
// The pupil leaves the teacher's view to look around, and returns with the same button.
function setFollow(on){
 if(!on&&heldByTeacher())return;
 followPresenter=on;placedAt=null;render();
 writeFeedback(on?'Ви знову бачите те, що показує вчитель.':'Гортайте сторінки й рухайте дошку самі.');
 if(on)requestSync();
}
// A video lesson calls every pupil on the board. The teacher sees here who asks to come in.
let videoCall=null,videoAsks=[],callHidden='',callShown='';
function receiveCall(d){
 if(Object.hasOwn(d,'call'))videoCall=d.call&&typeof d.call.id==='string'?d.call:null;
 if(Array.isArray(d.callAsks))videoAsks=d.callAsks;
 paintCall();
}
function paintCall(){
 const owner=session?.role==='owner',open=!!document.getElementById('mb-livekit-panel');
 const usable=window.mbRoomVideo.available();
 const asks=usable&&owner?videoAsks:[],invited=usable&&!owner&&videoCall&&!open&&callHidden!==videoCall.id;
 if(!owner&&videoCall&&open)callShown=videoCall.id;
 let box=document.getElementById('mb-room-call');
 if(!asks.length&&!invited){box?.remove();return}
 // The pupil sees the whole-screen door once for each lesson, and afterwards only a small reminder.
 if(!owner&&callShown!==videoCall.id){
  const id=callShown=videoCall.id;box?.remove();
  loadVideoPanel().then(panel=>{if(videoCall?.id===id&&session?.role!=='owner'&&window.mbRoomVideo.available())panel.invite();paintCall()},paintCall);
  return;
 }
 if(!owner&&!window.mbLivekitPanel&&videoPanelLoad)return;
 const mark=JSON.stringify(owner?asks:videoCall);if(box?.dataset.mark===mark)return;
 installParticipantStyle();
 if(!box){box=document.createElement('div');box.id='mb-room-call';box.setAttribute('role','status');document.body.append(box)}
 box.dataset.mark=mark;box.replaceChildren();
 const row=(text,...buttons)=>{
  const line=document.createElement('div'),title=document.createElement('strong');title.textContent=text;line.append(title);
  for(const [label,kind,action] of buttons){
   const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset[kind]='';b.onclick=()=>action(b);line.append(b);
  }
  box.append(line);
 };
 if(!owner){
  row('Триває відеоурок',['Увійти у відеоурок','callEnter',b=>enterCall(b)],['×','callHide',()=>{callHidden=videoCall?.id||'';paintCall()}]);
  box.querySelector('[data-call-hide]').setAttribute('aria-label','Приховати запрошення');
  return;
 }
 for(const m of asks){
  const answer=allowed=>async b=>{
   const target=session;b.disabled=true;
   try{await window.mbRoomVideo.request('video-admit',{generation:m.generation,id:m.id,allowed})}catch{if(session===target)b.disabled=false}
  };
  row((m.alias||m.label)+' просить увійти у відеоурок',['Впустити','callEnter',answer(true)],['Ні','callHide',answer(false)]);
 }
}
async function enterCall(button){
 button.disabled=true;
 try{const panel=await loadVideoPanel();if(window.mbRoomVideo.available())panel.enter()}
 catch{button.disabled=false;writeFeedback('Не вдалося відкрити відео. Спробуйте ще раз.')}
}
window.addEventListener('mb-call-panel',paintCall);
async function toggleHand(){
 const target=session;if(!target||target.role==='owner')return;
 try{
  const d=await call('hand-set',{...auth(),raised:!target.hand});if(session!==target)return;
  statusSeq++;modeVersion++;applyMyStatus(d);writeFeedback(d.hand?'Учитель бачить вашу руку.':'Ви опустили руку.');
 }catch(e){if(session===target)writeFeedback(e.message||'Немає зв’язку. Спробуйте ще раз.')}
}
// The teacher sees who asks for help; one click answers and lowers the hand.
function paintHands(hands){
 let box=document.getElementById('mb-room-hands');
 if(session?.role!=='owner'||!hands?.length){box?.remove();return}
 const mark=JSON.stringify(hands);if(box?.dataset.mark===mark)return;
 installParticipantStyle();
 if(!box){box=document.createElement('div');box.id='mb-room-hands';box.setAttribute('role','status');document.body.append(box)}
 box.dataset.mark=mark;
 box.replaceChildren(...hands.map(h=>{
  const b=document.createElement('button'),name=h.alias||h.label;b.type='button';b.textContent='✋ '+name;b.title='Опустити руку';
  b.setAttribute('aria-label','Підняв руку: '+name+'. Опустити');
  b.onclick=async()=>{const target=session;b.disabled=true;
   try{const d=await call('hand-set',{...auth(),id:h.id,raised:false});if(session===target)paintHands(d.hands)}catch{b.disabled=false}};
  return b;
 }));
}
// Homework handed in on a lasting board. The room counts; this page only shows it.
let handed=null,handedKeys=new Set(),toGrade=[],workPhotos=[];const photoData=new Map();
function receiveHanded(d){
 if(!Array.isArray(d.handed))return;
 const next=d.workPhotos||[],same=JSON.stringify([handed,workPhotos])===JSON.stringify([d.handed,next]);handed=d.handed;workPhotos=next;handedKeys=new Set(d.handedKeys||[]);
 if(same)return;
 paintHanded();queueMicrotask(()=>{window.dispatchEvent(new Event('mb-pages'));if(session?.role==='owner')window.dispatchEvent(new Event('mb-handed'))});
}
// One tap leads to the homework and takes the note away; then the teacher may write down the result.
function paintHanded(){
 let box=document.getElementById('mb-room-handed');
 if(session?.role!=='owner'||!handed?.length&&!toGrade.length){box?.remove();return}
 const mark=JSON.stringify([handed,toGrade,workPhotos]);if(box?.dataset.mark===mark)return;
 installParticipantStyle();
 if(!box){box=document.createElement('div');box.id='mb-room-handed';box.setAttribute('role','status')}
 if(!box.isConnected)document.getElementById('wrap').append(box);
 box.dataset.mark=mark;
 const graded=h=>{toGrade=toGrade.filter(x=>x!==h);paintHanded()};
 box.replaceChildren(...(handed||[]).slice(-6).map(h=>{
  const b=document.createElement('button');b.type='button';b.textContent='✓ '+h.name+': домашнє здано'+(h.again?' ще раз':'')+(workPhotos.some(w=>w.key===h.key&&w.name===h.name)?' 📷':'');
  b.title='Перейти до домашнього: '+[h.work,h.title].filter(Boolean).join(' · ');
  b.onclick=async()=>{const target=session;b.disabled=true;
   if(!window.mbShowWork?.(h.key))writeOwnerNote('Цього домашнього на дошці вже немає. Можливо, урок у «Пройдених уроках».');
   try{const d=await call('work-seen',{...auth(),id:h.id});if(session===target){if(window.mbHomework?.grade)toGrade=[...toGrade.filter(x=>x.name!==h.name),{id:h.id,name:h.name,sid:h.sid}].slice(-3);statusSeq++;modeVersion++;receiveHanded(d);paintHanded()}}
   catch(e){if(e.code===404&&session===target)requestSync();b.disabled=false}};
  return b;
 }),...toGrade.map(h=>{
  const row=document.createElement('div'),b=document.createElement('button'),x=document.createElement('button');row.dataset.grade='';
  b.type=x.type='button';b.textContent='Оцінити домашнє: '+h.name;b.title='Записати, скільки задач правильно, для прогресу й розминки';b.onclick=()=>{graded(h);window.mbHomework.grade(h)};
  x.textContent='×';x.setAttribute('aria-label','Не оцінювати: '+h.name);x.onclick=()=>graded(h);row.append(b,x);return row;
 }));
}
const writeOwnerNote=text=>window.mbBoardPages?.say(text);
window.mbRoomWork=Object.freeze({
 available:()=>handed!==null&&!!session&&!['owner','pending'].includes(session.role)&&inWorkspace()&&!stopped&&!conflicted,
 mine:key=>handed?.find(h=>h.key===key)||null,
 // For the teacher: has anybody handed this in?
 known:key=>handedKeys.has(key),
 say:writeFeedback,
 // What is on the screen goes to the room first, so the teacher finds the last line there.
 async submit(key){
  const target=session,until=Date.now()+15000;
  while(canEdit&&(baseline===null||canonical(boardNow())!==baseline)){
   if(conflicted||stopped||session!==target)throw Error('Спочатку відновіть зв’язок із дошкою вчителя.');
   if(Date.now()>until)throw Error('Останні записи ще не збереглися. Перевірте інтернет і спробуйте ще раз.');
   requestSync();await new Promise(r=>setTimeout(r,200));
  }
  const d=await call('work-submit',{...auth(),key});if(session!==target)return;
  statusSeq++;modeVersion++;receiveHanded(d);
 }
});
// Photos of the notebook: a pupil has their own by homework, the teacher those of every pupil who handed it in.
window.mbRoomPhotos=Object.freeze({
 mine:key=>workPhotos.filter(p=>p.key===key).map(p=>p.id),
 of:keys=>workPhotos.filter(w=>w.ids&&keys.includes(w.key)).flatMap(w=>w.ids.map(id=>({name:w.name,load:()=>readWorkPhoto(id)}))),
 async ask(action,key,data){
  if(action==='photo-read')return {data:await readWorkPhoto(data.photo)};
  const target=session,d=await call('work-'+action,{...auth(),key,...data});if(session===target){statusSeq++;modeVersion++;receiveHanded(d)}
  return d;
 }
});
function readWorkPhoto(id){
 if(!photoData.has(id))photoData.set(id,call('work-photo-read',{...auth(),photo:id}).then(d=>d.data).catch(e=>{photoData.delete(id);throw e}));
 return photoData.get(id);
}
// A quick vote: the teacher sees who chose what, a pupil answers with one tap and may change the answer until the end.
let poll=null,pollKnown=false,pollClosed=0,pollWanted='',pollSending=false,pollNote='';
const pollLetters='АБВГД',pollSizeKey='mb-poll-size';
const pollSize=()=>{try{return localStorage.getItem(pollSizeKey)==='5'?5:4}catch{return 4}};
function receivePoll(value){
 pollKnown=true;
 if(value?.id!==poll?.id){pollWanted='';pollNote=''}
 poll=value&&Number.isSafeInteger(value.id)&&[4,5].includes(value.size)?value:null;paintPoll();
}
async function changePoll(action,fields={}){
 const target=session;
 try{
  const d=await call(action,{...auth(),...fields});if(session!==target)return;
  modeVersion++;receivePoll(d.poll);
 }catch(e){if(session===target){pollNote=e.code===409?'Це голосування вже завершено.':e.message||'Немає зв’язку. Спробуйте ще раз.';requestSync();paintPoll()}}
}
function startPoll(size=pollSize()){
 try{localStorage.setItem(pollSizeKey,String(size))}catch{}
 return changePoll('poll-start',{size});
}
// The last tap wins, however fast the taps follow each other.
async function votePoll(letter){
 pollWanted=letter;pollNote='';paintPoll();if(pollSending)return;
 pollSending=true;
 try{while(pollWanted&&poll?.open&&poll.my!==pollWanted&&!pollNote)await changePoll('poll-vote',{id:poll.id,answer:pollWanted})}
 finally{pollSending=false;pollWanted='';paintPoll()}
}
function pollElement(tag,text,props={}){
 const el=document.createElement(tag);el.textContent=text;
 for(const [k,v] of Object.entries(props))if(k==='onclick')el.onclick=v;else if(v!==false)el.setAttribute(k,v===true?'':v);
 if(tag==='button')el.type='button';
 return el;
}
function teacherPoll(){
 const out=[],answers=poll.people.filter(p=>p.v),waiting=poll.people.filter(p=>!p.v),name=p=>p.alias||p.label;
 const most=Math.max(1,...poll.votes);
 out.push(pollElement('p',poll.open?'Відповіли '+answers.length+' з '+poll.people.length:'Завершено. Відповіли: '+answers.length,{role:'status','data-count':true}));
 const list=pollElement('div','',{'data-letters':true});
 poll.votes.forEach((n,i)=>{
  const letter=pollLetters[i],right=poll.right===letter;
  const b=pollElement('button','',{'data-letter':letter,'aria-pressed':String(right),title:'Позначити правильну відповідь',
   'aria-label':letter+': '+n+(right?', правильна відповідь':'. Позначити правильною'),onclick:()=>changePoll('poll-finish',{id:poll.id,right:letter})});
  const bar=pollElement('i','');bar.style.setProperty('--part',n/most*100+'%');
  b.append(pollElement('b',(right?'✓ ':'')+letter),bar,pollElement('span',String(n),{'data-tally':true}));list.append(b);
  const who=answers.filter(p=>p.v===letter).map(name).join(', ');
  if(who)list.append(pollElement('small',who,{'data-names':true}));
 });
 out.push(list);
 if(poll.open&&waiting.length)out.push(pollElement('small','Ще думають: '+waiting.map(name).join(', '),{'data-names':true}));
 if(poll.open)out.push(pollElement('p','Натисніть правильну відповідь, щоб завершити й показати її учням.'));
 const row=pollElement('div','',{'data-actions':true}),other=poll.size===4?5:4;
 if(poll.open)row.append(pollElement('button','Завершити',{'data-finish':true,onclick:()=>changePoll('poll-finish',{id:poll.id})}),
  pollElement('button',other===5?'Додати Д':'Без Д',{'data-size':true,onclick:()=>{try{localStorage.setItem(pollSizeKey,String(other))}catch{}changePoll('poll-size',{id:poll.id,size:other})}}));
 else row.append(pollElement('button','Нове голосування',{'data-again':true,onclick:()=>startPoll(poll.size)}));
 out.push(row);return out;
}
function pupilPoll(){
 const my=poll.open&&pollWanted||poll.my,out=[],list=pollElement('div','',{'data-letters':true});
 out.push(pollElement('p',poll.open?(my?'Вашу відповідь надіслано. Її можна змінити.':'Оберіть відповідь'):
  !poll.right?'Голосування завершено.'+(my?' Ваша відповідь: '+my+'.':''):
  my===poll.right?'✓ Правильно! Відповідь: '+my:'Правильна відповідь: '+poll.right+(my?'. Ваша: '+my:''),{role:'status'}));
 for(let i=0;i<poll.size;i++){
  const letter=pollLetters[i],b=pollElement('button',letter,{'data-letter':letter,'aria-pressed':String(my===letter),'aria-label':'Відповідь '+letter,
   'data-right':!poll.open&&poll.right===letter,onclick:()=>votePoll(letter)});
  b.disabled=!poll.open;
  if(!poll.open)b.append(pollElement('small',String(poll.votes?.[i]||0)));
  list.append(b);
 }
 out.push(list);return out;
}
function paintPoll(){
 let box=document.getElementById('mb-room-poll');
 const shown=poll&&inWorkspace()&&!stopped&&session.role!=='pending'&&(poll.open||pollClosed!==poll.id),owner=session?.role==='owner';
 if(!shown||owner!==Array.isArray(poll.people)){box?.remove();return}
 installParticipantStyle();
 const mark=JSON.stringify([owner,poll,pollWanted,pollNote]);
 if(box?.dataset.mark!==mark){
  if(!box){box=document.createElement('section');box.id='mb-room-poll';box.setAttribute('aria-label','Голосування');document.body.append(box)}
  const focused=box.contains(document.activeElement)&&document.activeElement.dataset.letter;
  box.dataset.mark=mark;box.dataset.role=owner?'owner':'pupil';box.toggleAttribute('data-open',poll.open);
  const head=pollElement('header','');head.append(pollElement('strong','Голосування'));
  if(owner||!poll.open)head.append(pollElement('button','×',{'aria-label':'Закрити голосування',title:'Закрити',onclick:()=>{if(owner)changePoll('poll-clear');else{pollClosed=poll.id;paintPoll()}}}));
  box.replaceChildren(head,...(owner?teacherPoll():pupilPoll()));
  if(pollNote)box.append(pollElement('p',pollNote,{role:'alert'}));
  if(focused)box.querySelector('[data-letter="'+focused+'"]')?.focus();
 }
 placePoll();
}
function placePoll(){
 const box=document.getElementById('mb-room-poll');if(!box)return;
 const area=document.getElementById('wrap')?.getBoundingClientRect(),controls=document.getElementById('mb-room-participant')?.getBoundingClientRect();
 if(!area)return;
 box.style.setProperty('--poll-left',Math.max(8,area.left+8)+'px');
 if(box.dataset.role==='owner')box.style.top=Math.max(8,area.top+8)+'px';
 else box.style.bottom=Math.max(8,innerHeight-(controls?.height?controls.top:area.bottom)+7)+'px';
}
window.addEventListener('resize',placePoll);
async function saveParticipant(ask){
 const target=session,input=q('[data-alias]'),alias=input.value.trim().replace(/ +/g,' ');
 if(!target||target.role==='owner')return;
 if(alias&&!NAME.test(alias)){
  q('[data-alias-feedback]').textContent='До 24 символів. Використайте літери, цифри, пробіл, крапку, апостроф чи дефіс.';input.focus();return;
 }
 if(target.permanent&&!alias){q('[data-alias-feedback]').textContent='Вкажіть ім’я, щоб учитель вас упізнав.';input.focus();return}
 const requested=!target.requested;
 statusSeq++;
 if(ask)changingRequest=target;
 let data;
 try{data=await call(ask?'edit-request':'alias-set',{...auth(),alias,...(ask?{requested}:{})})}
 finally{if(ask&&changingRequest===target)changingRequest=null}
 if(session!==target)return;
 // Drop older reads that could otherwise undo a just-sent request or cancellation.
 statusSeq++;modeVersion++;
 input.value=data.myAlias||'';input.dataset.saved=input.value;
 applyMyStatus(data);
 q('[data-alias-feedback]').textContent=alias?'Вчитель бачить вас як «'+alias+'».':'Учитель бачить ваш номер.';
 if(ask){
  dialog.close();
  if(!canEdit)writeFeedback(data.requested?'Запит надіслано вчителю.':'Ви скасували запит.');
  requestSync();
 }
 else if(target.openOnApproval)await status();
}
function render(){paintTeacherMenuButton();if(session?.role!=='owner')paintHands();paintHanded();installRoomVideo();installAccessButton();paintParticipant();paintPoll();paintCall();if(!dialog)return;for(const b of dialog.querySelectorAll('[data-members] button,[data-people] button'))b.disabled=busy;const invite=invitation(),configured=!!endpoint(),pending=session?.role==='pending';q('[data-unconfigured]').hidden=configured;q('[data-idle]').hidden=!configured||!!session||new URLSearchParams(location.search).has('mbOnlineRoom');q('[data-join]').hidden=!configured||!!session||!invite||new URLSearchParams(location.search).has('mbOnlineRoom');const ws=new URLSearchParams(location.search).has('mbOnlineRoom');q('[data-active]').hidden=!session&&!ws;q('[data-board-enter]').hidden=!session||ws||pending;q('[data-pending-wait]').hidden=!pending;q('[data-code-join]').hidden=!configured||!!session||!!invite||ws;q('[data-sync-tools]').hidden=!ws;q('[data-board-reload]').disabled=!session;q('[data-board-reload]').textContent=session?.role==='owner'?'Відкрити збережену дошку':'Відкрити дошку вчителя';q('[data-history-tools]').hidden=!ws||session?.role!=='owner';q('[data-owner]').hidden=session?.role!=='owner';q('[data-close]').hidden=!!session?.permanent;q('[data-refresh]').hidden=!session;q('[data-leave]').hidden=!session||session.role==='owner';q('[data-role]').textContent=roleLabel(session?.role)+(session?.label?' · '+session.label:session?.kind==='individual'?' · Індивідуальне завдання':session?.kind==='group'?' · Групова дошка':'');renderRoomMode();q('[data-lock-tools]').hidden=!inWorkspace();q('[data-view-tools]').hidden=!inWorkspace()||canEdit||heldByTeacher();q('[data-follow-tools]').hidden=!inWorkspace()||!sharedView;q('[data-follow-label]').hidden=q('[data-view-hint]').hidden=session?.role==='owner'||heldByTeacher();q('[data-presenter-page]').textContent='Сторінка вчителя: '+(presenterPage+1);q('[data-follow]').checked=followPresenter;q('[data-expiry]').textContent=session?.permanent?'Постійна дошка. Усе написане зберігається до наступного уроку.':session?'Діє до '+new Date(session.expires).toLocaleString('uk-UA'):'';renderRoomInvite();if(!session){q('[data-members]').replaceChildren();q('[data-members]').accessStamp=null;}for(const b of dialog.querySelectorAll('button[data-action]'))b.disabled=busy||(!session&&b.matches('[data-board-reload]'));renderTasks();renderSubmission();renderFeedback();renderRoomMenu();renderTeacherAuth();autoRoomInvite(); }
// The collaboration dock follows the room roster, independent of video admission.
let roomDock=null;
function toggleRoomDock(){
 document.body.classList.remove('mb1708-open');
 if(roomDock){roomDock.close();return}
 installParticipantStyle();
 if(!endpoint()||invitation()||codeLink()||session?.role==='pending'||(session&&stopped)){open();return}
 document.querySelector('#mb-livekit-panel:not(.mb-lk-collapsed) [data-collapse]')?.click();
 const target=session,owner=target?.role==='owner',panel=document.createElement('aside');
 const launcher=document.querySelector('#mb669-menu .mb670-service');
 panel.id='mb-room-panel';panel.setAttribute('aria-label','Спільна робота');
 panel.innerHTML=`
  <header><strong>Спільна робота</strong>
   <button type="button" data-collapse aria-expanded="true" aria-controls="mb-room-list" aria-label="Згорнути панель">‹</button>
   <button type="button" data-close aria-label="Закрити панель">×</button>
  </header>
  <div id="mb-room-list">
   <div data-lesson hidden>${lessonMarkup}</div>
   <div data-tools></div>
   <div data-count></div>
   <div data-message role="status"></div>
   <ul aria-label="Учасники"></ul>
  </div>
  <button type="button" data-manage>Налаштування</button>`;
 const el=selector=>panel.querySelector(selector),list=el('ul'),message=el('[data-message]'),toggle=el('[data-collapse]');
 let collapsed=false,loading=false,saving=false,stamp='',timer,observer,version=0;
 const current=()=>panel.isConnected&&session===target;
 function position(){
  const bounds=document.getElementById('wrap')?.getBoundingClientRect();if(!bounds||!current())return;
  const top=Math.max(0,Math.ceil(bounds.top)),bottom=Math.min(innerHeight,Math.floor(bounds.bottom));
  panel.style.top=top+'px';panel.style.height=Math.max(0,bottom-top)+'px';
  const body=document.body;
  body.classList.toggle('mb-rm-tight',bounds.width<360);
  body.classList.toggle('mb-rm-small',bounds.width<174);
  const quickBar=document.querySelector('#wrap #mb19-quick-dock')?.getBoundingClientRect();
  const strip=document.getElementById('page-strip')?.offsetHeight||0,floor=innerHeight-strip;
  const raised=quickBar?.width&&quickBar.right>innerWidth-224&&quickBar.top>floor-165&&quickBar.top<floor-75;
  body.style.setProperty('--rm-bottom',(bounds.width<360?strip+110:raised?Math.ceil(innerHeight-quickBar.top+6):strip+74)+'px');
  if(badge)body.style.setProperty('--rm-sync',Math.ceil(badge.getBoundingClientRect().height)+'px');
 }
 function close(){
  clearInterval(timer);observer?.disconnect();window.removeEventListener('resize',position);
  document.body.classList.remove('mb-rm-docked','mb-rm-mini','mb-rm-tight','mb-rm-small');
  document.body.style.removeProperty('--rm-sync');document.body.style.removeProperty('--rm-bottom');
  launcher?.setAttribute('aria-expanded','false');panel.remove();roomDock=null;
 }
 function route(screen){
  if(!current()||busy)return;
  close();open(screen==='access'?'access':undefined);
  if(screen&&screen!=='access')showRoomScreen(screen);
 }
 function button(container,label,fn){
  const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;container.append(b);return b;
 }
 async function grant(m,role){
  if(saving||!current()||!owner||session.role!=='owner'||!valid(m.id))return;
  saving=true;version++;list.inert=true;
  try{
   if(!current()||stopped||session.role!=='owner')return;
   message.textContent='Оновлюємо доступ…';
   if(role!=='reject'&&inWorkspace())await changeWriting(m.id,role==='editor');
   else await call(role==='reject'?'pending-reject':'role-set',{...auth(),id:m.id,...(role==='reject'?{}:{role,writeNow:role==='editor'})});
   if(!current())return;
   window.mbLivekitPanel?.refreshAccess?.();
   message.textContent='';
  }catch(e){message.textContent=e.message||'Не вдалося змінити доступ.'}
  finally{saving=false;list.inert=false;refresh()}
 }
 function paintMode(){
  const box=el('[data-lesson]');box.hidden=!owner;
  if(owner)paintLesson(box,setMode,false);
 }
 async function setMode(mode){
  if(saving||busy||!current()||!owner)return;
  saving=true;version++;list.inert=true;
  message.textContent='Змінюємо режим…';
  try{await chooseLessonMode(mode);if(current())message.textContent=''}
  catch(e){message.textContent=e.message||'Не вдалося змінити режим.'}
  finally{saving=false;list.inert=false;if(current()){paintMode();refresh()}}
 }
 function renderMembers(data){
  rememberLesson(data);paintMode();
  if(voteButton)voteButton.hidden=!pollKnown;
  const members=data.members.filter(m=>!m.me).sort((a,b)=>Number(needsAttention(b))-Number(needsAttention(a))||Number(b.online)-Number(a.online));
  const key=JSON.stringify([members,data.mode,data.role]);
  if(stamp===key)return;
  stamp=key;list.replaceChildren();
  el('[data-count]').textContent=members.length?'У мережі '+members.filter(m=>m.online).length+' з '+members.length:'Інших учасників поки немає';
  for(const m of members){
   const row=document.createElement('li'),name=document.createElement('strong'),permission=document.createElement('span');
   row.dataset.member='';row.toggleAttribute('data-online',!!m.online);
   row.toggleAttribute('data-waiting',needsAttention(m));
   if(owner&&m.alias){
    const alias=document.createElement('bdi');alias.dataset.privateName='';alias.textContent=m.alias;name.append(alias);
   }
   const number=document.createElement('bdi');number.dataset.number='';number.textContent=m.role==='owner'?'Учитель':m.label;name.append(number);
   // The server only discloses the current writing privilege to the owner.
   const access=owner||m.role==='owner'?memberPermission(m,data.mode==='demo'):roleLabel(m.role);
   permission.textContent=(m.online?'':'Поза мережею · ')+access;
   row.append(name,permission);list.append(row);
   if(owner&&valid(m.id)&&m.role!=='pending'&&m.role!=='owner'){
    const pen=button(name,'✎',async()=>{try{await renamePupil(m.id,m.alias||'')}catch(e){message.textContent=e.message}});
    pen.dataset.rename='';pen.title='Перейменувати';pen.setAttribute('aria-label','Перейменувати · '+(m.alias||m.label));
   }
   if(owner&&valid(m.id)&&m.role!=='pending'){
    const where=document.createElement('span');where.dataset.where='';row.append(where);
    button(row,'',()=>{if(innerWidth<=840)close();visitPlace(m.id)}).dataset.visit=m.id;
   }
   if(!owner||data.role!=='owner'||m.role==='owner'||!valid(m.id))continue;
   const action=(label,role)=>{button(row,label,()=>grant(m,role)).dataset.grant=role};
   const writing=m.canEdit??(data.mode!=='demo'&&m.role==='editor');
   if(!writing)action('Дозволити писати','editor');
   if(writing||needsAttention(m)||m.role==='editor')action('Лише перегляд','viewer');
   if(m.role==='pending')action('Відхилити','reject');
  }
  updatePlaces();
 }
 function updatePlaces(){
  for(const b of list.querySelectorAll('[data-visit]')){
   const known=places.has(b.dataset.visit),away=known&&placeAway(b.dataset.visit),where=known&&!away?'На вашій сторінці':'';
   const text=away?'Перейти · '+placeName(away,bridge().cursorView().page):'';
   b.hidden=!away;if(b.textContent!==text)b.textContent=text;
   b.previousElementSibling.hidden=!where;if(b.previousElementSibling.textContent!==where)b.previousElementSibling.textContent=where;
  }
 }
 async function refresh(){
  if(!target||!current()||collapsed||document.hidden||dialog?.open||busy||saving||loading)return;
  const seq=version;loading=true;
  try{
   const data=await call('status',auth());
   if(!current()||seq!==version)return;
   if(!Array.isArray(data.members)||owner!==(data.role==='owner'))throw Error('Перевірте доступ до дошки.');
   if(message.dataset.retry){message.textContent='';delete message.dataset.retry}
   renderMembers(data);
  }catch(e){
   if(!current()||seq!==version)return;
   stamp='';list.replaceChildren();el('[data-count]').textContent='';
   message.dataset.retry='';message.textContent=e.message||'Не вдалося оновити учасників.';
  }finally{loading=false;if(current()&&seq!==version)refresh()}
 }
 toggle.onclick=()=>{
  collapsed=!collapsed;document.body.classList.toggle('mb-rm-mini',collapsed);
  toggle.setAttribute('aria-expanded',String(!collapsed));toggle.textContent=collapsed?'›':'‹';
  toggle.setAttribute('aria-label',collapsed?'Розгорнути панель':'Згорнути панель');
  position();if(!collapsed)refresh();
 };
 el('[data-close]').onclick=close;
 el('[data-manage]').onclick=()=>route();
 panel.addEventListener('keydown',e=>{if(e.key==='Escape'){close();launcher?.focus()}});
 const tool=(label,screen)=>button(el('[data-tools]'),label,()=>route(screen));
 let protectedLayers,voteButton;
 function updateLocks(){
  if(!protectedLayers)return;
  const count=window.mbRoomObjectAccess.lockedIds()?.length||0;
  protectedLayers.hidden=!count;
  protectedLayers.textContent='Заблоковано ('+count+')';
 }
 if(!target){
  tool('Створити заняття','create');tool('Приєднатися за кодом','join');tool('Мої заняття','tasks');
  el('[data-manage]').remove();
  const extra=document.createElement('details');extra.dataset.extra='';extra.innerHTML='<summary>Додатково</summary>';
  button(extra,'Локальний обмін копіями',()=>{close();legacy()});panel.append(extra);
 }else{
  if(owner)tool('Запросити','access');
  if(owner&&inWorkspace()){
   voteButton=button(el('[data-tools]'),'Голосування',()=>{
    if(innerWidth<=840)close();
    if(poll?.open)paintPoll();else startPoll();
   });
   voteButton.dataset.poll='';voteButton.title='Учні обирають А, Б, В або Г зі свого пристрою';voteButton.hidden=!pollKnown;
   protectedLayers=button(el('[data-tools]'),'Заблоковано',()=>{
    if(!current()||session.role!=='owner'||!inWorkspace())return;
    close();window.mb142?.open('room');
   });
   protectedLayers.dataset.protectedLayers='';updateLocks();
  }
  if(!inWorkspace())button(el('[data-tools]'),'Повернутися на спільну дошку',()=>{route('active');run(()=>goToBoard())()});
  el('[data-count]').textContent='Завантажуємо учасників…';
  paintMode();
 }
 document.body.append(panel);document.body.classList.add('mb-rm-docked');
 launcher?.setAttribute('aria-controls',panel.id);launcher?.setAttribute('aria-expanded','true');
 roomDock={close,refresh,updateLocks,updatePlaces};
 position();window.addEventListener('resize',position);
 if(typeof ResizeObserver!=='undefined'){
  observer=new ResizeObserver(position);
  for(const node of document.querySelectorAll('#wrap,.bar,#mb1708-toolbar,#page-strip,#mb311-sync-badge,#mb19-quick-dock'))observer.observe(node);
 }
 if(target){refresh();timer=setInterval(refresh,3000)}
}
function accessVisible(){return !!(dialog?.open&&dialog.hasAttribute('data-quick-access')&&session?.role==='owner')}
function positionWaiting(){
 const el=document.getElementById('mb-room-waiting');
 if(!el)return;
 const canvas=document.getElementById('c')?.getBoundingClientRect();
 el.style.top=Math.max(8,Math.min(innerHeight-62,(canvas?.top||65)+8))+'px';
}
function paintWaiting(){
 let notice=document.getElementById('mb-room-waiting');
 const active=waitingCount>0&&session?.role==='owner'&&!!document.getElementById('mb-room-access');
 const text=(editCount===waitingCount?'Чекають на редагування':'Очікують дозволу')+' ('+waitingCount+')';
 if(!active)notice?.remove();
 else{
  if(!notice){
   notice=document.createElement('button');notice.id='mb-room-waiting';notice.type='button';
   notice.setAttribute('aria-haspopup','dialog');notice.setAttribute('aria-live','polite');
   notice.onclick=()=>{if(!busy&&session?.role==='owner')open('access')};
   document.body.append(notice);positionWaiting();
  }
  if(notice.textContent!==text+' →')notice.textContent=text+' →';
 }
 if(dialog){
  const heading=q('[data-waiting-title]');
  heading.hidden=!active;
  if(active&&heading.textContent!==text)heading.textContent=text;
 }
}
function updateWaiting(n,editing=0){
 if(!Number.isInteger(n)||n<0||n>100)return;
 const changed=waitingCount!==n||editCount!==editing;waitingCount=n;editCount=editing;
 paintWaiting();
 const button=document.getElementById('mb-room-access');
 if(button){
  const counter=button.querySelector('b');counter.hidden=!n;
  const label=n?'Доступ учасників. Очікують дозволу '+n:'Доступ учасників';
  if(button.getAttribute('aria-label')!==label)button.setAttribute('aria-label',label);
  if(counter.textContent!==String(n))counter.textContent=String(n);
 }
 if(changed&&accessVisible()&&!busy)refreshAccessSoon();
 if(changed)roomDock?.refresh();
 if(changed)window.mbLivekitPanel?.refreshAccess?.();
}
let accessRefresh=0;
function refreshAccessSoon(){
 clearTimeout(accessRefresh);accessRefresh=setTimeout(()=>{if(accessVisible()&&!busy&&!pollingStatus)status()},180);
}
const narrowAccess=window.matchMedia?.('(max-width:700px), (pointer:coarse) and (max-height:600px) and (max-width:1100px)');
function placeAccessButton(){
 const button=document.getElementById('mb-room-access'),video=document.getElementById('mb-livekit-open');
 if(!button||!video)return;
 if(narrowAccess?.matches){
  if(button.parentNode!==document.body)document.body.append(button);
 }else if(button.nextElementSibling!==video)video.before(button);
}
narrowAccess?.addEventListener?.('change',()=>{placeAccessButton();positionAccess()});
function installAccessButton(){
 let button=document.getElementById('mb-room-access');
 const video=document.getElementById('mb-livekit-open');
 if(!video||session?.role!=='owner'||sharedCopyMode()||invitation()||codeLink()){
  button?.remove();paintWaiting();clearInterval(accessPoll);accessPoll=null;return;
 }
 if(!button){
  button=document.createElement('button');button.id='mb-room-access';button.type='button';
  button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','mb310-rooms');
  button.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="9" cy="7" r="3.4"/><path d="M2 20v-1a7 6 0 0 1 14 0v1M19 7v7m-3.5-3.5h7"/></svg><span>Доступ</span><b hidden aria-live="polite"></b>';
  button.onclick=()=>{if(!busy&&session?.role==='owner')open('access')};
  video.before(button);
 }
 placeAccessButton();
 if(!document.getElementById('mb-access-style')){
  const style=document.createElement('style');style.id='mb-access-style';
  style.textContent=`
  html body .bar>.top>#mb-room-access{display:inline-flex!important;align-items:center;justify-content:center;gap:5px;order:8!important;position:relative;margin-left:auto!important;flex:0 0 auto!important;min-width:34px!important;width:auto!important;max-width:110px!important;height:34px!important;min-height:34px!important;padding:0 9px!important;border-radius:9px;overflow:visible!important;background:#ffdf70!important;color:#262014!important;border:1px solid #dbb746!important;font-size:13px;font-weight:700;cursor:pointer}
  html body .bar>.top>#mb-room-access+#mb-livekit-open{margin-left:0!important}
  html body>#mb-room-access{position:fixed;right:12px;bottom:calc(65px + var(--mb-lift,0px));z-index:1001;display:grid;place-items:center;width:44px;height:44px;padding:0;overflow:visible;background:#ffdf70;color:#262014;border:1px solid #dbb746;border-radius:9px;box-shadow:0 2px 8px #070a1c30}
  html body>#mb-room-access span{display:none}
  /* The save badge stands where short messages are, so on a shared board they go to the other side. */
  body:not(.mb1708-mobile):has(>#mb311-sync-badge) #wrap>#msg{right:auto;left:12px;bottom:64px!important}
  html body:has(>#mb-room-access) #mb311-sync-badge{right:64px;max-width:calc(100vw - 76px);min-height:44px}
  html body .bar>.top>#mb-room-access:hover{background:#ffedac!important}
  #mb-room-access b:not([hidden]){position:absolute;right:-4px;top:-5px;min-width:18px;padding:0 3px;box-sizing:border-box;line-height:18px;font-size:11px;color:white;background:#b51a40;border-radius:12px;box-shadow:0 0 0 2px var(--panel,#101528);z-index:1}
  @media(max-width:1150px){html body .bar>.top>#mb-room-access{width:34px!important;padding:0!important}#mb-room-access span{display:none!important}}
  html body #mb310-rooms[data-quick-access][data-room-screen="active"][open]{position:fixed!important;inset:var(--access-y,55px) auto auto var(--access-x,10px)!important;margin:0!important;transform:none!important;width:min(410px,calc(100vw - 20px))!important;max-width:calc(100vw - 20px)!important;max-height:calc(100dvh - var(--access-y,55px) - 12px)!important;overflow:auto!important;overscroll-behavior:contain;padding:14px!important}
  html body:has(>#mb-room-access) #mb310-rooms[data-quick-access][data-room-screen="active"][open]{inset:auto 10px calc(117px + var(--mb-lift,0px)) auto!important;max-height:calc(100dvh - 127px - var(--mb-lift,0px))!important}
  #mb310-rooms[data-quick-access] [data-active]:not([hidden]){display:flex!important;flex-direction:column;gap:6px}
  #mb310-rooms[data-quick-access] [data-active]>:not([data-owner],[data-members],[data-people],[data-waiting-title],[data-more],[data-board-enter],[data-mode],[data-room-title-label]),#mb310-rooms[data-quick-access] [data-owner]>:not([data-room-invite]),#mb310-rooms[data-quick-access] [data-room-back]{display:none!important}
  html body>#mb-room-waiting{display:block;position:fixed;left:50%;transform:translateX(-50%);z-index:1120;max-width:calc(100vw - 24px);width:max-content;padding:9px 15px;min-height:42px;font:700 14px system-ui;color:#211b0e!important;border:1px solid #d6ae27!important;border-radius:12px;background:#ffe27a!important;box-shadow:0 3px 12px #080d2040;cursor:pointer}
  body:has(#mb310-rooms[open])>#mb-room-waiting{display:none!important}
  #mb310-rooms [data-waiting-title]{display:block;margin-top:6px;font-size:14px}
  #mb310-rooms[data-quick-access] [data-waiting-title]{order:-1}
  #mb310-rooms [data-members] li[data-waiting]{padding-left:9px!important;border-left:3px solid #dbb746}
  #mb310-rooms[data-quick-access] [data-members]{order:-1;margin:2px 0!important}
  #mb310-rooms[data-quick-access] [data-room-title-label]{order:-3;margin:6px 0 0;font-size:14px}
  #mb310-rooms[data-quick-access] [data-mode]{order:-2}
  #mb310-rooms[data-quick-access] [data-owner] [data-invite-label] input{font-size:clamp(11px,3.1vw,13px);padding:9px 7px}
  #mb310-rooms[data-quick-access] [data-people]{order:-1}
  #mb310-rooms[data-quick-access] [data-mode-hint][data-plain],#mb310-rooms[data-quick-access] [data-room-invite]:not([data-show-link]) [data-invite-label]{display:none!important}
  #mb310-rooms [data-more] summary{padding:8px 0;cursor:pointer;font-size:13px}
  #mb310-rooms [data-more] [data-allow-roam]:not([hidden]){display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;margin:0 0 8px;min-height:40px;font-size:13px}
  #mb310-rooms[data-quick-access] [data-members] li{padding:10px 0!important;border-bottom:1px solid var(--line,#858b9c55);font-size:13px}
  #mb310-rooms [data-members]{max-height:none!important;overflow:visible!important}
  #mb310-rooms [data-members] li{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
  #mb310-rooms [data-members] li>[data-who]{flex:1 1 130px;min-width:0;overflow-wrap:anywhere}
  #mb310-rooms [data-members] li strong{display:block;font-weight:700}
  #mb310-rooms [data-members] li small{display:block;font-size:12px;opacity:.8}
  #mb310-rooms [data-members] li[data-away] strong{opacity:.7}
  #mb310-rooms [data-members] li[data-waiting]>[data-who]{flex-basis:100%}
  #mb310-rooms [data-members] [data-row-more]{min-width:38px;font-weight:700}
  #mb310-rooms [data-members] [data-row-tools]:not([hidden]){flex:1 0 100%;display:flex;flex-wrap:wrap;gap:6px}
  #mb310-rooms [data-people] ul{margin:4px 0;padding:0;list-style:none}
  #mb310-rooms [data-people] li{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;font-size:13px}
  #mb310-rooms [data-people] summary{padding:8px 0;cursor:pointer;font-size:13px}
  #mb310-rooms [data-members] li button{margin:0;min-height:34px;white-space:normal;cursor:pointer}
  #mb310-rooms [data-members] button[data-grant="editor"]{background:#ffdf70!important;color:#211b0e!important}
  #mb310-rooms [data-members] button[data-video-grant]{background:#654db5d1!important;color:white!important}
  #mb310-rooms[data-quick-access] [data-status]{margin:4px 0;line-height:1.35}
  #mb310-rooms[data-quick-access] [data-owner]{margin:2px 0!important}
  #mb310-rooms[data-quick-access] [data-invite-label]{margin:0;display:block}
  #mb310-rooms[data-quick-access] [data-room-invite]:not([data-expanded]) [data-room-manual]{display:none!important}
  #mb310-rooms[data-quick-access] [data-invite-label] input{display:block;width:100%;box-sizing:border-box}
  #mb310-rooms[data-quick-access] [data-board-enter]:not([hidden]){background:#ffdf70!important;color:#211b0e!important}
  `;
  document.head.append(style);
  window.addEventListener('resize',positionAccess);window.addEventListener('resize',positionWaiting);
 }
 button.setAttribute('aria-expanded',String(accessVisible()));
 updateWaiting(waitingCount,editCount);
 // The live board already receives this count via the existing sync channel.
 if(inWorkspace()&&!accessFallback){clearInterval(accessPoll);accessPoll=null;}
 else if(!accessPoll)accessPoll=setInterval(async()=>{
  const old=session;if(old?.role!=='owner'||document.hidden||busy||dialog?.open||inWorkspace()&&!accessFallback)return;
  try{const d=await call('status',auth());if(session===old)updateWaiting(d.pendingCount??d.members?.filter(needsAttention).length,d.editRequestCount)}catch{}
 },5000);
}
function positionAccess(){
 const b=document.getElementById('mb-room-access');if(!b||!accessVisible())return;
 const r=b.getBoundingClientRect(),w=Math.min(410,innerWidth-20);
 dialog.style.setProperty('--access-x',Math.round(Math.max(10,Math.min(innerWidth-w-10,r.right-w)))+'px');
 dialog.style.setProperty('--access-y',Math.max(8,Math.min(innerHeight-165,Math.round(r.bottom)+8))+'px');
}
// One row per person. The seat that asks for something speaks for the person, then the newest one that is present.
function accessRows(members){
 const rows=new Map(),weight=m=>needsAttention(m)?2:m.online?1:0;
 for(const m of members){
  const row=rows.get(seatOwner(m));
  if(!row)rows.set(seatOwner(m),{key:seatOwner(m),m,seats:[m]});
  else{row.seats.push(m);if(weight(m)>=weight(row.m))row.m=m}
 }
 return [...rows.values()].sort((x,y)=>weight(y.m)-weight(x.m));
}
function renderAccessMembers(d,video){
 const current=session,ul=q('[data-members]'),quick=accessVisible();
 const members=(d.members||[]).filter(m=>!quick||!m.me);
 const people=current.role==='owner'&&Array.isArray(d.people)?d.people:[];
 const stamp=JSON.stringify([current.room,current.role,quick,roomMode,members,people,video?.generation,video?.members]);
 if(ul.accessStamp===stamp)return;
 ul.accessStamp=stamp;ul.replaceChildren();
 const rows=accessRows(members),names=rows.map(r=>r.m.alias);
 if(!rows.length&&quick){const li=document.createElement('li');li.textContent='На дошці поки нікого. Надішліть учням посилання.';ul.append(li);}
 for(const {key,m,seats} of rows){
  const li=document.createElement('li'),who=document.createElement('div'),title=document.createElement('strong'),state=document.createElement('small');
  // The number helps only when there is no name, or two pupils have the same one.
  const name=m.role==='owner'?'Учитель':m.alias&&names.filter(n=>n===m.alias).length<2?m.alias:participantLabel(m);
  who.dataset.who='';title.textContent=(m.online?'● ':'○ ')+name+(m.me?' (ви)':'');
  state.textContent=[m.online?'':'не на дошці',m.role==='owner'?'':memberPermission(m,roomMode==='demo')].filter(Boolean).join(' · ');
  if(needsAttention(m))li.dataset.waiting='';
  li.toggleAttribute('data-away',!m.online);
  who.append(title,state);li.append(who);ul.append(li);
  if(current.role!=='owner'||m.role==='owner')continue;
  const action=(text,handler,to=li)=>{
   const b=document.createElement('button');b.type='button';b.textContent=text;
   // run() ignores a click while another request is on its way, so the button must not look ready.
   b.disabled=busy;
   b.onclick=run(async()=>{if(current!==session||!b.isConnected)return;await handler();if(current===session)await status()});
   to.append(b);return b;
  };
  const grant=(text,role)=>{const b=action(text,async()=>{
   if(current!==session)return;
   await call(role==='reject'?'pending-reject':'role-set',{...auth(),id:m.id,...(role==='reject'?{}:{role,writeNow:role==='editor'})});
   window.mbLivekitPanel?.refreshAccess?.();
  });b.dataset.grant=role;};
  if(m.role==='pending'){
   grant('Дозволити писати','editor');grant('Лише перегляд','viewer');grant('Відхилити','reject');continue;
  }
  const writing=m.canEdit??(roomMode!=='demo'&&m.role==='editor');
  if(!writing)grant('Дозволити писати','editor');
  if(writing||m.requested)grant('Лише перегляд','viewer');
  // What is seldom needed waits behind «⋯», which stays open while the list is refreshed.
  const more=document.createElement('button'),tools=document.createElement('div');
  const show=on=>{tools.hidden=!on;more.setAttribute('aria-expanded',String(on))};
  more.type='button';more.textContent='⋯';more.dataset.rowMore='';more.title='Ще дії';more.setAttribute('aria-label','Ще дії: '+name);more.disabled=busy;
  tools.dataset.rowTools='';show(ul.openRow===key);
  more.onclick=()=>{ul.openRow=tools.hidden?key:null;show(tools.hidden)};
  action('Перейменувати',()=>renamePupil(m.id,m.alias||''),tools).dataset.rename='';
  const inVideo=video?.active&&video.owner?[m,...seats.filter(x=>x!==m)].map(x=>video.members?.find(v=>v.id===x.id)).filter(Boolean):[];
  const row=inVideo.find(v=>v.id===m.id)||inVideo[0];
  if(row){
   const b=action(row.allowed?'Від’єднати від відео':'Допустити до відео',async()=>{
    if(row.allowed&&!video.cloud&&!await window.mbDialogs.confirm('Прибрати учасника з відео? Цей дзвінок завершиться для всіх, дошка залишиться відкритою.'))return;
    if(current===session)await window.mbRoomVideo.request('video-admit',{generation:video.generation,id:row.id,allowed:!row.allowed});
   },row.allowed?tools:li);
   b.dataset.videoGrant=String(!row.allowed);
  }
  const person=people.find(p=>p.id===m.person);
  if(person)tools.append(removeAccessButton(person));
  li.append(more,tools);
 }
}
function removeAccessButton(p){
 const current=session,b=document.createElement('button');
 b.type='button';b.textContent='Забрати доступ';b.disabled=busy;b.setAttribute('aria-label','Забрати доступ: '+p.name);
 b.onclick=run(async()=>{
  if(!await window.mbDialogs.confirm('Забрати в «'+p.name+'» доступ до дошки? Для нового входу знову буде потрібен ваш дозвіл.')||current!==session)return;
  await call('person-remove',{...auth(),id:p.id});if(current===session)await status();
 });
 return b;
}
// Those the teacher has let in to a lasting board who have no row above.
function renderPeople(d){
 const current=session,box=q('[data-people]'),seated=new Set((d.members||[]).map(m=>m.person));
 const people=current?.role==='owner'&&Array.isArray(d.people)?d.people.filter(p=>!seated.has(p.id)):[];
 box.hidden=!people.length;
 const stamp=JSON.stringify(people);if(box.stamp===stamp)return;box.stamp=stamp;
 box.querySelector('summary').textContent='Мають доступ, але не на дошці: '+people.length;
 box.querySelector('ul').replaceChildren(...people.map(p=>{
  const li=document.createElement('li'),name=document.createElement('span');
  name.textContent=p.name;
  li.append(name,removeAccessButton(p));return li;
 }));
}
async function status(){
 if(!session||(dialog?.open&&personalToolbar()&&(roomScreen==='auth'||roomScreen==='video')))return;
 if(session.openOnApproval&&navigator.onLine===false){note('Немає зв’язку. Коли мережа з’явиться, перевіримо дозвіл автоматично.');return;}
 const old=session,id=++statusSeq;
 try{
  const d=await call('status',auth());if(old!==session||!dialog||id!==statusSeq)return;
  taskProgressState=d.progress||null;updatePolicy(d);rememberLesson(d);
  if(openGrantedCanvas(old,d))return;
  if(session.role==='owner'){
   if(!Number.isInteger(d.pendingCount))updateWaiting(d.members?.filter(needsAttention).length,d.editRequestCount);
   rememberOverview(session,d);renderTasks();
  }
  let video;
  if(accessVisible()&&d.meetingActive!==false&&window.mbRoomVideo.available()){
   try{video=await window.mbRoomVideo.request('video-state')}catch{}
   if(old!==session||id!==statusSeq)return;
  }
  renderAccessMembers(d,video);renderPeople(d);
  if(session.role!=='pending'&&q('[data-feedback]').open&&feedbackRoom!==session.room)loadFeedback().catch(e=>{if(old===session)q('[data-feedback-status]').textContent=e.message;});
  if(accessVisible()){
   note(d.meetingActive&&!video?'Не вдалося оновити допуск до відео.':'');
  }else note(session.role==='pending'?'Очікуємо на дозвіл учителя…':'Дошку підключено. '+(inWorkspace()?syncMessage:''));
 }catch(e){
  if(old!==session||id!==statusSeq)return;
  const again=e.code===403&&await rejoinLasting(old);if(old!==session)return;
  if(again===true)return status();
  if(again!==null&&(e.code===410||e.code===403)){save(null);dialog.removeAttribute('data-quick-access');render()}
  note(e.message||'Не вдалося перевірити з’єднання.');
 }
}
function run(fn){return async()=>{if(busy)return;busy=true;render();try{await fn()}catch(e){note(e.message||'Помилка з’єднання.');if(e.limit)window.mbSupport?.offer(q('[data-status]'),e.message)}finally{busy=false;render()}}}
function roomMenuRoute(request,{workspace=false,role='',invited=false,code=false,configured=true,personal=false}={}){
 if(personal&&!workspace&&!invited&&!code&&role!=='pending'&&(request==='video'||request==='auth'))return request;
 // Also in a tab of the teacher that has lost the board: signing in there leads back to it.
 if(workspace&&(role==='owner'||!role&&personal)&&request==='auth'&&configured&&!invited&&!code)return 'auth';
 if(workspace||role&&role!=='owner')return 'active';
 if(invited||code)return role?'active':'join';
 if(!configured)return 'home';
 return ['home','video','create','join','tasks','active','auth'].includes(request)&&!(request==='active'&&!role)&&!(request==='join'&&role)?request:'home';
}

let roomScreen='home',roomEntry='home',taskScreen='rooms',teacherReturnScreen='home',savedCreateKind=null;
const roomIconPaths={create:'<path d="M12 5v14M5 12h14"/><circle cx="12" cy="12" r="10"/>',join:'<path d="M10 17l5-5-5-5M15 12H3M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/>',tasks:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'};
function roomMenuCard(screen,title,description){return '<button type="button" data-room-nav="'+screen+'"><span class="mb-room-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+roomIconPaths[screen]+'</svg></span><span><strong>'+title+'</strong><small>'+description+'</small></span><span class="mb-room-chevron" aria-hidden="true">›</span></button>'}
function showRoomScreen(screen){if(busy)return;cancelTeacherAuthClose();roomScreen=screen;taskScreen='rooms';q('[data-status]').textContent='';render();dialog.scrollTop=0;}
function roomMenuState(){return {personal:personalToolbar(),workspace:new URLSearchParams(location.search).has('mbOnlineRoom'),role:session?.role||'',invited:!!invitation(),code:!!codeLink(),configured:!!endpoint()}}
function renderRoomMenu(){
 if(!dialog||!q('[data-room-home]'))return;
 const st=roomMenuState();roomScreen=roomMenuRoute(roomScreen,st);
 q('[data-video-entry-hint]').hidden=roomScreen!=='video'||!st.configured;
 q('[data-video-unavailable]').hidden=st.configured;
 if(roomScreen!=='video'&&!q('[data-video-results]').hidden)resetVideoCheck();
 const participant=!!st.role&&st.role!=='owner';
 q('[data-video-create]').hidden=!st.configured||participant;
 q('[data-video-existing]').hidden=!st.configured||!st.role||st.role==='pending';
 q('[data-video-join]').hidden=!!st.role||!st.configured;
 for(const b of dialog.querySelectorAll('[data-video-create],[data-video-existing],[data-video-join]'))b.disabled=busy;
 q('[data-room-video]').hidden=!window.mbRoomVideo.available();
 q('[data-room-video]').disabled=busy;
 dialog.dataset.roomScreen=roomScreen;
 const titles={home:'Спільна робота',video:'Відеозустріч MathBoard',create:roomEntry==='video'?'Підготувати відеозустріч':'Створити заняття',join:roomEntry==='video'?'Приєднатися до дошки':'Приєднатися до заняття',tasks:'Мої заняття',auth:'Вхід через Google',active:st.role==='pending'?'Очікування дозволу':'Спільна дошка'};
 q('[data-room-heading]').textContent=dialog.hasAttribute('data-quick-access')?'Доступ учасників':titles[roomScreen];
 q('[data-room-back]').hidden=['home','video'].includes(roomScreen)||(roomScreen==='auth'&&teacherReturnScreen==='home')||st.workspace||!!(st.role&&st.role!=='owner')||st.invited||st.code;
 q('[data-room-back]').disabled=busy;
 for(const screen of ['home','video','create','join','tasks','active','auth'])q('[data-room-screen="'+screen+'"]').hidden=roomScreen!==screen;
 q('[data-room-nav="create"]').hidden=!st.configured;
 q('[data-room-nav="join"]').hidden=!st.configured||!!st.role;
 q('[data-room-nav="tasks"]').hidden=!st.configured;
 q('[data-room-current]').hidden=!session||session.role!=='owner';
 q('[data-room-current]').disabled=busy;
 for(const b of dialog.querySelectorAll('[data-room-nav],[data-room-tab]'))b.disabled=busy;
 // The video flow must never change the last choice in the collaboration menu.
 const format=q('[data-create-kind]');
 if(roomEntry==='video'&&roomScreen==='create'){
  savedCreateKind??=format.value;
  format.value='demo';
 }else if(savedCreateKind!==null){format.value=savedCreateKind;savedCreateKind=null;}
 format.closest('label').hidden=roomEntry==='video';
 const empty=window.mb78CloudBoard?.blank?.()===true;
 fillCreateFor();const target=createFor(),kept=target.board;
 q('[data-create]').textContent=empty?(kept?'Відкрити дошку':'Створити й відкрити дошку'):kept?'Відкрити й додати поточну дошку':'Створити з поточною дошкою';
 q('[data-create-blank]').textContent=kept?'Відкрити дошку':'Створити з чистою дошкою';
 // Opening a pupil's board as it is comes first; adding pages to it is the second choice.
 q('[data-create]')[kept?'before':'after'](q('[data-create-blank]'));q('[data-idle]').toggleAttribute('data-kept',!!kept&&!empty);
 q('[data-create-note]').textContent=kept?'Сторінки поточної дошки можна додати після тих, що вже є на дошці учня або групи.':'Учні побачать те, що ви оберете. Ваша особиста дошка залишиться без змін.';
 q('[data-create-blank]').hidden=q('[data-create-note]').hidden=empty;
 const currentKind=q('[data-create-kind]').value;
 q('[data-idle]').hidden=!(roomScreen==='create'&&st.configured&&(!st.role||st.role==='owner')&&['standard','demo'].includes(currentKind));
 q('[data-batch-create]').hidden=!(roomScreen==='create'&&['group','individual'].includes(currentKind));
 q('[data-task-kind]').value=currentKind==='individual'?'individual':'group';
 const batch=['group','individual'].includes(currentKind);q('[data-task-name-label]').hidden=!batch||q('[data-task-append]').checked;
 q('[data-create-for-label]').hidden=q('[data-create-for-hint]').hidden=batch;q('[data-create-new-label]').hidden=batch||!target.fresh;
 q('[data-create-for]').disabled=q('[data-create-new]').disabled=busy;
 q('[data-video-demo-note]').hidden=roomEntry!=='video'||!target.once;
 q('[data-create-for-hint]').textContent=target.once?'Разова дошка зникне через 4 години. На вашому Google Диску, у папці MathBoard, лишиться її копія.':kept?'Відкриється дошка, на якій ви вже працювали.':'Дошка збережеться під цим ім’ям. Наступного разу відкрийте її тут або в «Учні».';
 const named=selectedLesson!=='all'&&selectedLesson!=='unassigned'&&lessonOptions(taskList()).some(([id])=>id===selectedLesson);
 q('[data-task-append-label]').hidden=!named;
 if(!named||!batch){q('[data-task-append]').checked=false;q('[data-task-name-label]').hidden=!batch;}
 q('[data-task-append]').disabled=busy;
 q('[data-create-kind]').disabled=busy;q('[data-task-count]').disabled=busy;q('[data-task-lesson]').disabled=busy;q('[data-review-page]').disabled=busy;q('[data-empty-create]').disabled=busy;q('[data-task-add-room]').disabled=busy;
 q('[data-room-join-hint]').hidden=!st.invited;
 q('[data-join]').hidden=!st.invited||!!session||!st.configured;
 q('[data-code-join]').hidden=st.invited||!!session||!st.configured;
 q('[data-room-local]').hidden=roomScreen!=='home';
 const hasRooms=taskList().length>0,scoped=scopedTasks().length>0;
 q('[data-task-empty]').hidden=hasRooms;
 q('[data-task-content]').hidden=!hasRooms;
 if(!scoped&&taskScreen!=='rooms')taskScreen='rooms';
 for(const b of dialog.querySelectorAll('[data-room-tab]')){b.setAttribute('aria-selected',String(b.dataset.roomTab===taskScreen));b.disabled=busy||(!scoped&&b.dataset.roomTab!=='rooms');}
 for(const p of dialog.querySelectorAll('[data-room-tab-panel]'))p.hidden=p.dataset.roomTabPanel!==taskScreen;
 q('[data-room-selected-actions]').hidden=!q('[data-task-select]').value;
 q('[data-lesson-settings]').hidden=!named;q('[data-lesson-demo]').hidden=selectedLesson==='all'||!scoped;q('[data-lesson-edit]').hidden=selectedLesson==='all'||!scoped;
 q('[data-task-preview-options]').hidden=!scoped;
 q('[data-task-filter-options]').hidden=!scoped;
 q('[data-room-title-label]').textContent=session?.label&&dialog.hasAttribute('data-quick-access')?'Дошка «'+session.label+'»':session?.label||'';q('[data-room-title-label]').hidden=!session?.label;
}
// Whose board it will be: somebody from the teacher's private list, a new name for it, or nobody.
let createForList='';
function fillCreateFor(){
 const select=q('[data-create-for]'),list=window.mbStudents?.boardChoices?.()||[],mark=JSON.stringify(list);
 if(select.options.length&&mark===createForList)return;
 const first=!select.options.length,old=select.value;createForList=mark;select.replaceChildren();
 const add=(value,text)=>{const o=document.createElement('option');o.value=value;o.textContent=text;select.append(o)};
 if(list.length)add('','Оберіть зі списку');
 for(const s of list)add('id:'+s.id,s.name);
 if(window.mbStudents?.boardChoices)add('new','Новий учень або група…');
 add('once','Без імені, лише на цей раз');
 // The lesson that is on now by the schedule needs no choice.
 const now=window.mbStudents?.lessonNow?.();
 select.value=!first&&[...select.options].some(o=>o.value===old)?old:now?'id:'+now:list.length?'':roomEntry==='video'||select.options.length===1?'once':'new';
}
function createFor(){
 fillCreateFor();const v=q('[data-create-for]').value;
 if(v==='once')return {once:true};
 if(v==='new')return {fresh:true,name:q('[data-create-new]').value.replace(/\s+/g,' ').trim()};
 const s=v&&window.mbStudents.boardChoices().find(x=>'id:'+x.id===v);
 return s||{};
}
async function openFor(target,source){
 if(!target.id&&!target.fresh)throw Error('Оберіть учня або групу.');
 if(target.fresh&&!target.name)throw Error('Вкажіть ім’я учня або назву групи.');
 let bring='';
 if(source==='current'&&!window.mb78CloudBoard.blank()){
  const mine=window.mb710Boards,id=mine?.active();
  if(!id||!mine.flush(id))throw Error('Не вдалося зберегти поточну дошку. Спробуйте ще раз.');
  bring=mine.key(id);
 }
 const video=roomEntry==='video';
 await window.mbStudents.openBoard(target,{bring,video,demo:!video&&q('[data-create-kind]').value==='demo'});
}
function initRoomMenu(){
 const css=document.createElement('style');css.id='mb-room-menu-style';css.textContent=
 '#mb310-rooms[data-room-screen]:not([data-room-screen="tasks"]){width:min(480px,calc(100vw - 24px));max-height:88dvh;padding:16px;overflow-x:hidden}'+
 '#mb310-rooms[data-room-screen="home"]{box-sizing:border-box!important;width:min(460px,calc(100vw - 24px))!important;max-width:min(460px,calc(100vw - 24px))!important;min-width:0!important}'+
 '#mb310-rooms[data-room-screen="video"]{box-sizing:border-box!important;width:min(360px,calc(100vw - 24px))!important;max-width:min(360px,calc(100vw - 24px))!important;min-width:0!important}#mb310-rooms .mb-video-entry-actions{display:grid;gap:8px;margin:12px 0 0}#mb310-rooms .mb-video-entry-actions button{width:100%;min-height:44px;margin:0;border-radius:9px;font-weight:650}#mb310-rooms .mb-video-entry-actions :is([data-video-create],[data-video-existing]){background:#654db5d1;color:#fff;border-color:#7362cd}'+
 '#mb310-rooms[data-room-screen="auth"]{box-sizing:border-box!important;width:min(392px,calc(100vw - 24px))!important;max-width:min(392px,calc(100vw - 24px))!important;min-width:0!important;padding:16px!important;border-radius:18px!important}'+
 '#mb310-rooms[data-room-screen="auth"] .mb-room-head{position:static;gap:8px;padding:0 0 12px;align-items:center}'+
 '#mb310-rooms[data-room-screen="auth"] .mb-room-head h2{font-size:17px;line-height:1.3}'+
 '#mb310-rooms[data-room-screen="auth"] [data-teacher-auth]{display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px;padding:20px 4px 12px;min-width:0}'+
 '#mb310-rooms .mb-auth-emblem{display:grid;place-items:center;width:60px;height:60px;border-radius:17px;background:var(--accent-soft,#1d2146);color:var(--accent,#a5b4fc);border:1px solid var(--accent,#a5b4fc)}'+
 '#mb310-rooms [data-auth-title]{margin:1px 0 0;font-size:18px;font-weight:750;line-height:1.3;overflow-wrap:anywhere}'+
 '#mb310-rooms [data-teacher-status]{margin:0;max-width:290px;font-size:13px;line-height:1.5;color:var(--muted,var(--ink));overflow-wrap:anywhere}'+
 '#mb310-rooms [data-teacher-google]{box-sizing:border-box;width:min(100%,320px);min-width:0;display:grid;justify-items:center;margin:4px 0 0;padding:4px;border:1px solid var(--accent,#a5b4fc);border-radius:10px;background:var(--accent-soft,#1d2146);color-scheme:light!important}'+
 '#mb310-rooms [data-teacher-google] iframe{color-scheme:light!important;background-color:transparent!important}'+
 '#mb310-rooms [data-teacher-auth] :is([data-teacher-retry],[data-teacher-logout],[data-teacher-delete]){width:min(100%,290px);margin:4px 0 0;min-height:42px;border-radius:10px;font-weight:650}'+
 '#mb310-rooms [data-teacher-auth] [data-teacher-retry]{background:var(--accent-soft,#1d2146);color:var(--accent,#a5b4fc);border-color:var(--accent,#a5b4fc)}'+
 '#mb310-rooms[data-room-screen="auth"] [data-status]{text-align:center;overflow-wrap:anywhere}'+
 '#mb310-rooms[data-room-screen="tasks"]:has([data-tasks]){width:min(850px,calc(100vw - 24px));max-height:88dvh;overflow-x:hidden}'+
 '#mb310-rooms[data-room-screen="active"][open]{box-sizing:border-box!important;width:min(480px,calc(100vw - 24px - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px)))!important;max-width:min(480px,calc(100vw - 24px - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px)))!important;min-width:0!important}'+
 '#mb310-rooms [data-self]{padding:10px;border:1px solid var(--line,#aab1c0);border-radius:10px;margin:8px 0}'+
 '#mb310-rooms [data-self] small{display:block;line-height:1.4;font-size:12px;margin-bottom:4px}'+
 '#mb310-rooms [data-request-write]{font-weight:650;background:#ffe27a;color:#211b0e}'+
 '#mb310-rooms [data-mode]{margin:5px 0;min-width:0}'+
 '#mb310-rooms [data-cursor-options]:not([hidden]){display:flex;align-items:center;gap:6px;margin:5px 0 0;font-size:13px;cursor:pointer}'+
 '#mb310-rooms [data-cursor-options] input{width:16px;height:16px;min-height:0;margin:0;accent-color:#e0b716}'+
 '#mb310-rooms [data-mode-choices]{display:grid;grid-template-columns:repeat(2,1fr);gap:6px}'+
 // Keep the mode colour and its check mark in sync, even on the first frame after switching.
 '#mb310-rooms [data-mode-choices] button{transition:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-width:0;width:100%;min-height:62px;line-height:1.2;margin:0;padding:7px 3px;font-size:13px;font-weight:600;overflow-wrap:normal;white-space:normal;border-radius:10px;cursor:pointer}'+
 '#mb310-rooms [data-mode-choices] button[aria-pressed="true"]{background:#ffe27a!important;color:#201d11!important;border:2px solid #efc336!important;cursor:default;box-shadow:none}'+
 '#mb310-rooms [data-mode-choices] button[aria-pressed="false"]{background:var(--panel,#fff);color:var(--ink,#151525)}'+
 '#mb310-rooms [data-mode-choices] button[aria-pressed="false"]:hover{border-color:#d8b545}'+
 '#mb310-rooms [data-mode-choices] small{font-size:12px;font-weight:750;line-height:1.2;color:inherit}'+
 '#mb310-rooms [data-mode] :is([data-mode-hint],[data-guest-mode-hint]){margin:7px 0 0;font-size:13px;line-height:1.4}'+
 '@media(max-width:365px){#mb310-rooms [data-mode-choices] button{font-size:12px}}'+
 '#mb310-rooms[data-room-screen="active"] [data-active]{min-width:0;overflow-wrap:anywhere}#mb310-rooms[data-room-screen="active"] [data-active]>p{margin:5px 0}'+
 '#mb310-rooms[data-room-screen="active"] [data-owner] input{min-width:0;max-width:100%;text-overflow:ellipsis}#mb310-rooms[data-room-screen="active"] [data-owner]>button{margin:3px 3px 3px 0}'+
 '#mb310-rooms[data-room-screen="active"] [data-members]{list-style:none;padding:0;margin:10px 0;max-width:100%}#mb310-rooms[data-room-screen="active"] [data-members] li{padding:4px 0;margin:0;overflow-wrap:anywhere}'+
 '#mb310-rooms [data-room-invite]{min-width:0;margin:5px 0 9px}'+
 '#mb310-rooms [data-room-invite] [data-link]{margin-bottom:3px}'+
 '#mb310-rooms [data-room-invite] [data-room-invite-status]{font-size:12px;font-variant-numeric:tabular-nums;margin:2px 0 7px}'+
 '#mb310-rooms [data-room-invite-status][data-ending]{font-weight:700;text-decoration:underline;text-decoration-color:#dbb746;text-underline-offset:3px}'+
 '#mb310-rooms [data-room-invite-notice]:empty{display:none}'+
 '#mb310-rooms [data-invite-actions],#mb310-rooms [data-room-manual]{display:grid;grid-template-columns:minmax(0,1fr) minmax(92px,auto);align-items:stretch;gap:6px}'+
 '#mb310-rooms [data-room-invite] button{margin:0;padding:6px 9px;line-height:1.2;font-weight:650}'+
 '#mb310-rooms [data-room-invite] [data-room-show-qr][aria-expanded="true"]{border-color:#d8b545}'+
 '#mb310-rooms [data-room-qr] strong{display:none}'+
 '#mb310-rooms [data-room-manual]{margin-top:6px}#mb310-rooms [data-room-manual]:has(input[hidden]){display:none}'+
 '#mb310-rooms [data-room-manual] input{margin:0;font:600 clamp(12px,3.5vw,15px) monospace;text-align:center;padding:5px;user-select:all}'+
 '#mb310-rooms [data-room-invite] [data-room-qr]{scroll-margin:66px 0 54px;margin:8px 0;padding:8px}'+
 '#mb310-rooms .mb-invite-qr{display:grid;justify-items:center;gap:6px;padding:10px;margin:8px 0;border:1px solid var(--line,#dce5f0);border-radius:10px}#mb310-rooms .mb-invite-qr svg{width:min(100%,245px);height:auto;background:#fff}'+
 '#mb310-rooms .mb-room-head{display:flex;align-items:center;gap:8px;position:sticky;top:-16px;padding:8px 0;background:var(--panel,#fff);z-index:6;border-bottom:1px solid var(--line,#dce5f0)}'+
 '#mb310-rooms .mb-room-head h2{flex:1;min-width:0;margin:0;font-size:18px}'+
 '#mb310-rooms .mb-room-head button{flex:none;min-width:38px;min-height:38px;margin:0;padding:5px;font-size:22px;line-height:1}'+
 '#mb310-rooms [data-room-home]{display:grid;gap:9px;margin:12px 0}'+
 '#mb310-rooms [data-room-home] button[data-room-nav]{display:grid;grid-template-columns:42px minmax(0,1fr) 16px;align-items:center;gap:10px;text-align:left;width:100%;margin:0;padding:13px;min-height:70px;border-radius:12px}'+
 '#mb310-rooms [data-room-home] button[data-room-nav="create"]{border-color:#d4b849}'+
 '#mb310-rooms .mb-room-icon{display:grid;place-items:center;width:42px;height:42px;border-radius:10px;background:#FFE27A;color:#151525}'+
 '#mb310-rooms .mb-room-chevron{font-size:24px;opacity:.65}#mb310-rooms [data-room-home] strong{display:block;font-size:15px}#mb310-rooms [data-room-home] small{display:block;font-size:12px;line-height:1.35;opacity:.78;margin-top:3px}'+
 '#mb310-rooms [data-room-screen="create"] select{display:block;width:100%;padding:10px;margin:5px 0 12px;border:1px solid var(--line,#dce5f0);border-radius:8px;background:var(--panel,#fff);color:inherit;font:inherit}'+
 '#mb310-rooms [data-room-screen="create"] :is([data-task-create],[data-create]),#mb310-rooms [data-code-enter],#mb310-rooms [data-board-enter]{background:#FFE27A;color:#151525;border-color:#d4b849;font-weight:700;width:100%;margin:8px 0}'+
 '#mb310-rooms [data-create-blank]{width:100%;margin:0 0 8px;font-weight:650}'+
 '#mb310-rooms [data-tasks]{border:0;padding:0;margin:12px 0}#mb310-rooms [data-tasks] h3{margin:0}'+
 '#mb310-rooms .mb-room-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 12px}#mb310-rooms .mb-room-tabs button{flex:1 1 90px;min-width:0;margin:0}#mb310-rooms .mb-room-tabs button[aria-selected="true"]{background:#FFE27A;color:#151525;border-color:#d4b849;font-weight:700}'+
 '#mb310-rooms [data-status]:empty{display:none}#mb310-rooms [data-status]{min-height:0;margin:10px 0;padding:8px;border-left:3px solid #d4b849;overflow-wrap:anywhere}'+
 '#mb310-rooms [data-room-local] summary{padding:8px 0;cursor:pointer;font-size:13px}'+
 '#mb310-rooms [data-room-video]:not([hidden]){display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:44px;margin:8px 0 12px;background:#654db5d1;color:white;border:1px solid #7362cd;border-radius:8px;font-weight:700}#mb310-rooms [data-video-entry-hint]{font-size:12px;color:var(--muted,var(--ink));line-height:1.4;margin:12px 0 0}'+
 '#mb310-rooms [data-video-check]{display:block;margin:6px auto 0;min-height:40px;border:0;background:transparent;color:var(--ink,inherit);font-size:13px;text-decoration:underline;text-underline-offset:3px}'+
 '#mb310-rooms [data-video-results]:not([hidden]){display:grid;gap:7px;padding:10px 12px;border:1px solid var(--line,#a1afbf);border-radius:10px;font-size:13px;line-height:1.35}'+
 '#mb310-rooms [data-video-results]>div:not([hidden]){display:flex;gap:10px;justify-content:space-between;align-items:baseline}#mb310-rooms [data-video-results] strong{max-width:65%;overflow-wrap:anywhere;text-align:right;font-weight:600}'+
 '#mb310-rooms [data-video-results] [data-result="ok"]::before{content:"✓ ";color:#19a884}#mb310-rooms [data-video-results] [data-result="issue"]::before{content:"! ";color:#d49219}#mb310-rooms [data-video-results] small{font-size:12px;color:var(--muted,var(--ink))}'+
 '#mb310-rooms [data-room-screen="active"] [data-owner]{margin:10px 0}#mb310-rooms [data-room-screen="active"] [data-members]:empty{display:none}'+
 '@media(max-width:480px){#mb310-rooms[data-room-screen]{padding:12px;max-height:90dvh}#mb310-rooms .mb-room-head{top:-12px}#mb310-rooms .mb-room-tabs button{flex-basis:42%}#mb310-rooms [data-room-home] button[data-room-nav]{padding:10px;grid-template-columns:36px minmax(0,1fr) 14px}#mb310-rooms .mb-room-icon{width:36px;height:36px}}';
 css.textContent+='#mb310-rooms [data-kept] [data-create]{background:transparent;color:inherit;border-color:var(--line,#dce5f0)}#mb310-rooms [data-kept] [data-create-blank]{background:#FFE27A;color:#151525;border-color:#e2c653;font-weight:700}';
 document.head.append(css);
 q('[data-room-home]').innerHTML=roomMenuCard('create','Створити заняття','Спільна дошка, демонстрація, групи або індивідуальна робота')+roomMenuCard('join','Приєднатися до заняття','За кодом або приватним запрошенням')+roomMenuCard('tasks','Мої заняття','Керування, результати та розбір помилок')+'<button type="button" data-room-current hidden>Повернутися на спільну дошку →</button>';
 for(const b of dialog.querySelectorAll('[data-room-nav]'))b.onclick=()=>showRoomScreen(b.dataset.roomNav);
 q('[data-room-current]').onclick=run(()=>goToBoard());
 q('[data-video-create]').onclick=()=>showRoomScreen('create');
 q('[data-video-existing]').onclick=run(()=>goToBoard());
 q('[data-video-join]').onclick=()=>showRoomScreen('join');
 q('[data-video-check]').onclick=checkVideoSetup;
 dialog.addEventListener('close',resetVideoCheck);
 dialog.addEventListener('close',()=>{if(!dialog.open){dialog.removeAttribute('data-quick-access');document.getElementById('mb-room-access')?.setAttribute('aria-expanded','false');}});
 dialog.addEventListener('click',e=>{
  if(!accessVisible()||e.target!==dialog||busy)return;
  const r=dialog.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
 });
 q('[data-room-video]').onclick=()=>{if(!window.mbRoomVideo.available())return;installRoomVideo();const shortcut=document.getElementById('mb-livekit-open');if(!shortcut)return;dialog.close();shortcut.click();};
 q('[data-room-back]').onclick=()=>showRoomScreen(roomScreen==='auth'?teacherReturnScreen:roomEntry==='video'?'video':roomScreen==='active'&&session?.role==='owner'?'tasks':'home');
 q('[data-teacher-open]').onclick=()=>{teacherReturnScreen='create';showRoomScreen('auth')};
 for(const b of dialog.querySelectorAll('[data-room-tab]'))b.onclick=()=>{if(busy)return;taskScreen=b.dataset.roomTab;renderRoomMenu()};
 q('[data-create-kind]').onchange=q('[data-create-for]').onchange=renderRoomMenu;q('[data-task-append]').onchange=renderRoomMenu;
 q('[data-task-add-room]').onclick=()=>{if(busy)return;const named=selectedLesson!=='all'&&selectedLesson!=='unassigned';q('[data-task-append]').checked=named;q('[data-create-kind]').value='group';showRoomScreen('create')};
 q('[data-empty-create]').onclick=()=>showRoomScreen('create');
 q('[data-room-heading]').tabIndex=-1;
 q('[data-more] summary').after(dialog.querySelector('[data-allow-roam]'));
}

function positionTeacherMenu(){
 if(!dialog?.open||!dialog.classList.contains('mb-teacher-dropdown'))return;
 const b=document.getElementById('mb-teacher-menu-login');if(!b||!b.getClientRects().length){dialog.close();return;}
 const rect=b.getBoundingClientRect(),vw=document.documentElement.clientWidth,vh=window.innerHeight,edge=8,top=Math.max(edge,rect.bottom+6),width=Math.max(0,Math.min(260,vw-2*edge));
 dialog.style.setProperty('--mb-teacher-menu-width',width+'px');dialog.style.setProperty('--mb-teacher-menu-left',Math.max(edge,Math.min(rect.right-width,vw-width-edge))+'px');dialog.style.setProperty('--mb-teacher-menu-top',top+'px');dialog.style.setProperty('--mb-teacher-menu-height',Math.max(0,vh-top-edge)+'px');
}
function open(requestedScreen){cancelTeacherAuthClose();const dropdown=requestedScreen==='auth';if(dialog?.open&&dialog.classList.contains('mb-teacher-dropdown')){dialog.close();if(dropdown)return;}if(!dialog){dialog=document.createElement('dialog');dialog.id='mb310-rooms';dialog.innerHTML=`<header class="mb-room-head"><button type="button" data-room-back aria-label="Назад" title="Назад" hidden>‹</button><h2 data-room-heading>Спільна робота</h2><button type="button" data-dismiss aria-label="Закрити" title="Закрити">×</button></header><section data-room-screen="home"><div data-room-home></div><p data-unconfigured hidden>Онлайн-сервер не налаштовано. Доступний локальний обмін копіями.</p></section><section data-room-screen="video" hidden><p data-video-unavailable hidden>На цій сторінці немає підключення до сервера спільних дошок. Відкрийте mathboard.pp.ua/board або повторіть спробу пізніше.</p><p data-video-entry-hint>Відеозустріч працює на спільній дошці. Демонстрація дошки вмикається одразу. Камера й мікрофон не вмикаються автоматично.</p><div class="mb-video-entry-actions"><button type="button" data-video-existing hidden>Повернутися на спільну дошку</button><button type="button" data-video-create>Створити спільну дошку</button><button type="button" data-video-join>Приєднатися за кодом</button></div>
<button type="button" data-video-check aria-expanded="false" aria-controls="mb-video-check-results">Перевірити готовність</button>
<div data-video-results id="mb-video-check-results" role="status" aria-live="polite" hidden>
 <div>Браузер <strong data-video-browser></strong></div>
 <div>Модуль LiveKit <strong data-video-client></strong></div>
 <div>Сервер <strong data-video-server></strong></div>
 <div data-video-calls-row hidden>Дзвінки LiveKit <strong data-video-calls></strong></div>
 <small>Перевірка проходить без створення дошки та без доступу до камери й мікрофона.</small>
</div></section><section data-room-screen="create" hidden><p data-video-demo-note hidden>Демонстрація дошки ввімкнена. Учасники бачитимуть ту частину дошки, яку ви показуєте, навіть коли ви змінюєте масштаб.</p><label>Формат заняття <select data-create-kind><option value="standard">Спільна дошка</option><option value="demo">Демонстрація</option><option value="group">Групова робота</option><option value="individual">Індивідуальна робота</option></select></label><label data-create-for-label>Учень або група <select data-create-for></select></label><label data-create-new-label hidden>Ім’я учня або назва групи <input data-create-new maxlength="80" autocomplete="off"></label><small data-create-for-hint></small><label data-task-name-label>Назва заняття <input data-task-lesson maxlength="80" placeholder="8-А · Геометрія"></label><p data-teacher-create-status aria-live="polite"></p><button type="button" data-teacher-open>Увійти через Google</button><div data-idle hidden><p data-create-note>Учні побачать те, що ви оберете. Ваша особиста дошка залишиться без змін.</p><button data-action data-create>Створити з поточною дошкою</button><button data-action data-create-blank>Створити з чистою дошкою</button></div><div data-batch-create hidden><div><p>Створіть незалежні копії поточного особистого уроку. Вхід за окремими приватними посиланнями; нові учасники — спостерігачі до дозволу вчителя.</p><label data-task-append-label><input type="checkbox" data-task-append> Додати дошки до обраного заняття</label><label hidden>Тип <select data-task-kind><option value="group">Групи</option><option value="individual">Індивідуальні завдання</option></select></label><label>Кількість (1–32) <input data-task-count type="number" min="1" max="32" value="2"></label><button data-action data-task-create>Створити заняття</button><p>Керування дошками зберігається лише в цій вкладці до закриття або завершення строку. Не закривайте вкладку до експорту результатів.</p></div></div><p>Імена зі списку «Учні» бачите лише ви. Не пишіть на дошці персональних даних учнів.</p></section><section data-room-screen="auth" hidden><div data-teacher-auth><div class="mb-auth-emblem" aria-hidden="true"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.4"/><path d="M5 20v-2a7 7 0 0 1 14 0v2"/></svg></div><h3 data-auth-title>Ваш акаунт MathBoard</h3><p data-teacher-status aria-live="polite"></p><div data-teacher-services hidden><div class="mb-account-service"><span>Google Drive</span><small data-account-drive-state></small></div><button type="button" data-account-classroom><span>Google Classroom</span><small data-account-classroom-state></small></button><button type="button" data-account-calendar><span>Google Calendar</span><small data-account-calendar-state></small></button><button type="button" data-account-meet><span>Google Meet</span><small data-account-meet-state>Відкрити</small></button><button type="button" data-account-plan><span>Мій план</span><small>Ліміти</small></button><button type="button" data-account-publications><span>Постійні дошки</span><small>Посилання</small></button></div><div data-teacher-google></div><button type="button" data-teacher-retry hidden>Повторити вхід</button><button type="button" data-teacher-logout hidden>Вийти з акаунта</button><button type="button" data-teacher-delete hidden>Видалити дані акаунта</button></div></section><section data-room-screen="join" hidden><p data-room-join-hint hidden>Відкрито приватне запрошення.</p><div data-join hidden><p>Отримано приватне запрошення. Входьте лише до дошок, яким довіряєте.</p><button data-action data-enter>Приєднатися до заняття</button></div><div data-code-join hidden><label>Код заняття <input data-join-code maxlength="20" autocomplete="off" autocapitalize="characters" placeholder="XXXX-XXXX-XXXX"></label><button data-action data-code-enter>Приєднатися до заняття</button></div></section><section data-room-screen="tasks" hidden><section data-tasks hidden><div data-task-empty><p>Активних занять ще немає.</p><button type="button" data-empty-create>Створити заняття</button></div><div data-task-content><div class="mb318-tools"><label>Заняття <select data-lesson-scope></select></label></div><p data-lesson-summary aria-live="polite"></p><div class="mb-room-tabs" role="tablist" aria-label="Керування заняттям"><button type="button" role="tab" data-room-tab="rooms">Дошки</button><button type="button" role="tab" data-room-tab="requests">Запити</button><button type="button" role="tab" data-room-tab="review">Результати</button><button type="button" role="tab" data-room-tab="settings">Налаштування</button></div><div data-room-tab-panel="settings" hidden><div data-lesson-settings><details data-lesson-code-panel class="mb318-create"><summary>Код і посилання заняття</summary><p>Єдиний код для всіх дошок заняття, діє до 20 хвилин. Учасники розподіляються по черзі між доступними дошками та очікують дозволу.</p><input data-lesson-code-value readonly aria-label="Код заняття"><p data-lesson-code-status></p><div class="mb318-actions"><button data-action data-lesson-code-create>Створити код</button><button data-action data-lesson-code-copy>Копіювати код</button><button data-action data-lesson-code-link>Копіювати посилання</button><button data-action data-lesson-code-qr>Показати QR-код</button><button data-action data-lesson-code-revoke>Вимкнути код</button></div><div data-lesson-qr class="mb-invite-qr" hidden></div></details><details class="mb318-create"><summary>Перейменувати заняття</summary><label>Назва <input data-lesson-title maxlength="80" placeholder="Без імен учнів"></label><button data-action data-lesson-rename>Зберегти назву</button></details></div><div class="mb318-actions"><button data-action data-lesson-demo>Призупинити редагування</button><button data-action data-lesson-edit>Продовжити роботу</button></div><button data-action data-task-existing data-task-archive-all>Зберегти дошки заняття на Drive</button><p>Для експорту підключіть Google Drive. Зберігаються тільки підтверджені сервером версії.</p></div><div data-room-tab-panel="requests" hidden><details class="mb318-create" open><summary>Запити на приєднання</summary><p data-lesson-pending-count></p><button data-action data-lesson-pending-refresh>Оновити запити</button><div data-lesson-pending></div></details></div><div data-room-tab-panel="rooms"><button type="button" data-task-add-room>+ Додати дошки</button><div class="mb318-tools" data-task-filter-options><label>Пошук <input data-room-search type="search" placeholder="Назва дошки"></label><label>Тип дошки <select data-room-filter><option value="all">Усі</option><option value="standard">Звичайні</option><option value="group">Групові</option><option value="individual">Індивідуальні</option></select></label></div><div class="mb318-overview"><strong data-room-count></strong><button data-action data-room-refresh>Перевірити статуси</button></div><p data-progress-summary class="mb320-summary" aria-live="polite"></p><details class="mb318-create" data-task-preview-options><summary>Мініатюри робіт</summary><div class="mb319-tools"><label>Сторінка <input data-preview-page type="number" min="1" max="1000" step="1" value="1"></label><button data-action data-preview-refresh>Оновити мініатюри</button></div><p class="mb319-caption">Спрощені мініатюри підтверджених версій; складні побудови, графіки, формули й зображення можуть бути пропущені. Оновлюються вручну лише для дошок у списку.</p></details><div data-room-cards class="mb318-cards" aria-label="Мої дошки"></div><select data-task-select hidden aria-label="Обрана дошка"></select><div data-room-selected-actions hidden><h4 data-room-selected></h4><div class="mb318-actions"><button data-action data-task-existing data-task-open>Відкрити спільну дошку</button><button data-action data-task-existing data-task-copy>Копіювати посилання</button><input data-task-link readonly hidden aria-label="Приватне запрошення"><button data-action data-task-existing data-task-archive>Зберегти обрану дошку на Drive</button><button data-action data-task-existing data-task-close>Закрити обрану дошку</button></div></div></div><div data-room-tab-panel="review" hidden><details data-review class="mb318-create" open><summary>Аналіз і розбір робіт</summary><p>Перевіряються лише поточні подані версії дошок із вибраного списку. Позначайте помилки вручну або підтверджуйте автоматичні підказки. Звіт не передається учасникам. Підтверджені позначки та початкова перевірка зберігаються у цій вкладці між перезавантаженнями. Креслення повторно завантажуються з сервера. Експортуйте звіт перед закриттям вкладки.</p><label>Сторінка завдання <input data-review-page type="number" min="1" max="1000" value="1"></label><details><summary>Автоматична підказка: висота трикутника</summary><p>На особистій дошці відкрийте початкове завдання (без розв'язання), зчитайте еталон і оберіть вершину. Підтримуються трикутники з явно збереженими вершинами.</p><button data-action data-review-template>Зчитати еталон з особистої дошки</button><label>Трикутник <select data-review-triangle></select></label><label>Вершина <select data-review-vertex><option value="0">A</option><option value="1">B</option><option value="2">C</option></select></label><div data-review-reference-preview></div><button data-action data-review-use>Застосувати еталон</button><button data-action data-review-clear>Ручна перевірка</button><p data-review-template-status></p></details><button data-action data-review-load>Завантажити подані роботи</button><p data-review-summary role="status"></p><label>Власна категорія помилки <input data-review-custom maxlength="80" placeholder="Без імен учасників"></label><button data-action data-review-add>Додати категорію</button><div data-review-groups class="mb318-actions"></div><div data-review-results></div><button data-action data-review-export>Завантажити анонімний звіт JSON</button></details></div></div></section></section><section data-room-screen="active" hidden><div data-active hidden><strong data-room-title-label></strong><p data-role></p><p data-pending-wait hidden>Запит надіслано. Після дозволу вчителя дошка відкриється автоматично.</p><section data-self hidden>
 <label><strong data-my-number></strong> · Ім’я або псевдонім для вчителя
 <input data-alias type="text" maxlength="24" placeholder="Наприклад, Сокіл" autocomplete="off"></label>
 <small>Видно лише вам і вчителю. Не вказуйте прізвище чи контакти.</small>
 <div><button data-action data-save-alias>Зберегти ім’я</button><button data-action data-request-write hidden>Надіслати запит на редагування</button></div>
 <small data-alias-feedback role="status"></small>
</section><p data-expiry></p><section data-mode hidden>
 <div data-lesson hidden>${lessonMarkup}</div>
 <p data-guest-mode-hint role="status" aria-live="polite"></p>
</section><button type="button" data-room-video hidden><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3"/></svg> Відеозустріч</button><details data-feedback hidden class="mb321-feedback"><summary>Коментарі до побудов</summary><p>Коментарі видимі учасникам цієї дошки. Нове зауваження вчитель додає на спільній дошці. Не вказуйте персональні дані.</p><p data-feedback-count></p><button data-action data-feedback-refresh>Оновити коментарі</button><div data-feedback-create hidden><label>Об’єкт на спільній дошці<select data-feedback-object aria-label="Об’єкт коментаря"></select></label><label>Зауваження<textarea data-feedback-text maxlength="400" rows="3" placeholder="Наприклад: перевірте прямий кут"></textarea></label><button data-action data-feedback-add>Додати коментар</button></div><div data-feedback-list class="mb321-feedback-list"></div><label>Обрати коментар<select data-feedback-thread></select></label><button data-action data-feedback-jump>Перейти на сторінку</button><div data-feedback-reply-box><label>Відповідь<textarea data-feedback-reply-text maxlength="400" rows="2"></textarea></label><button data-action data-feedback-reply>Відповісти</button></div><button data-action data-feedback-resolve>Позначити вирішеним</button><button data-action data-feedback-delete>Видалити коментар</button><p data-feedback-status role="status"></p></details><section data-task-progress hidden><h3>Стан завдання</h3><p data-task-progress-text></p><p>Подання фіксує номер версії, а не окрему резервну копію. Після змін подайте роботу повторно. Для збереження результату використовуйте JSON або Drive.</p><button data-action data-submit>Подати роботу</button><button data-action data-return>Повернути на доопрацювання</button></section><div data-owner hidden><div data-lock-tools hidden><p>Захист об’єктів на сервері. Спочатку синхронізуйте рисунок, потім оберіть об’єкт із опублікованої версії.</p><label>Об’єкт <select data-lock-object></select></label><button data-action data-lock>Заблокувати / розблокувати</button><p data-lock-count></p></div><div data-room-invite>
 <label data-invite-label>Коротке посилання<input data-link readonly placeholder="Коротке посилання"></label>
 <p data-room-invite-status role="timer" hidden></p><p data-room-entry-hint></p>
 <div data-invite-actions><button type="button" data-action data-copy>Копіювати посилання</button><button type="button" data-action data-room-show-qr aria-controls="mb-room-invite-qr" aria-expanded="false">QR-код</button></div>
 <p data-room-invite-notice role="status"></p>
 <div data-room-qr id="mb-room-invite-qr" class="mb-invite-qr" hidden></div>
 <div data-room-manual><input data-room-code-value readonly hidden aria-label="Код для ручного приєднання"><button type="button" data-action data-room-copy-code>Копіювати код</button></div>
</div><button data-action data-rotate>Оновити запрошення</button><button data-action data-close>Закрити спільну дошку</button></div><button data-action data-leave hidden>Вийти зі спільної дошки</button><button data-action data-board-enter>Відкрити спільну дошку</button><div data-sync-tools hidden><p data-board-status role="status"></p><p data-drive-copy hidden></p><div data-view-tools hidden><p>Лише перегляд. Зміни до спільного уроку заборонені.</p><button data-view-prev>Попередня сторінка</button><button data-view-next>Наступна сторінка</button></div><section data-follow-tools hidden><p data-presenter-page></p><label data-follow-label><input type="checkbox" data-follow checked> Бачити те саме, що вчитель</label><small data-view-hint>Сторінка й видима частина дошки змінюються за вчителем. Зніміть позначку, щоб вибрати власний масштаб.</small></section><p data-live-status role="status"></p><label><input type="checkbox" data-cursor-share checked> Показувати мій курсор учасникам</label><p>Курсори видимі лише на спільній дошці; їхні координати не зберігаються в уроках.</p><button data-action data-board-export>Зберегти копію у файл</button><button data-action data-board-reload>Відкрити дошку вчителя</button><section data-history-tools hidden><h3>Історія дошки</h3><p>До 10 попередніх версій у межах 600 КіБ. Історія зникає після закриття дошки.</p><button data-action data-history-list>Оновити історію</button><label>Версія <select data-history-version></select></label><button data-action data-history-restore>Відновити версію</button></section><button data-action data-personal>Повернутися до особистої дошки</button></div><strong data-waiting-title hidden></strong><ul data-members aria-label="Учасники"></ul><details data-people hidden><summary></summary><ul></ul></details><button data-action data-refresh>Оновити список</button><details data-more hidden><summary>Додатково</summary><label data-cursor-options hidden><input type="checkbox" data-cursor-names checked> Показувати підписи біля курсорів</label></details></div></section><p data-status role="status" aria-live="polite"></p><details data-room-local><summary>Додатково</summary><button data-action data-legacy>Локальний обмін копіями</button></details>`;document.body.append(dialog);initRoomMenu();
 q('[data-feedback]').addEventListener('toggle',()=>{if(q('[data-feedback]').open&&session)loadFeedback().catch(e=>{q('[data-feedback-status]').textContent=e.message;});});q('[data-feedback-refresh]').onclick=run(async()=>{await loadFeedback();q('[data-feedback-status]').textContent='Коментарі оновлено.'});q('[data-feedback-add]').onclick=run(addFeedback);q('[data-feedback-thread]').onchange=renderFeedback;q('[data-feedback-reply]').onclick=run(()=>changeFeedback('feedback-reply'));q('[data-feedback-resolve]').onclick=run(()=>changeFeedback('feedback-resolve'));q('[data-feedback-delete]').onclick=run(()=>changeFeedback('feedback-delete'));q('[data-feedback-jump]').onclick=run(async()=>{const t=feedback.find(t=>t.id===q('[data-feedback-thread]').value);if(!t||t.revision!==revision||!inWorkspace()||!baseline||canonical(boardNow())!==baseline)throw Error('Потрібна поточна підтверджена версія.');dialog.close();bridge().goPage(t.page);});q('[data-submit]').onclick=run(submitTask);q('[data-return]').onclick=run(returnTask);q('[data-preview-page]').oninput=renderTasks;q('[data-preview-refresh]').onclick=run(refreshPreviews);q('[data-room-search]').oninput=()=>{invalidateReview();renderTasks()};q('[data-room-filter]').onchange=()=>{invalidateReview();renderTasks()};q('[data-room-refresh]').onclick=run(refreshOverview);q('[data-task-archive]').onclick=run(()=>archiveTasks(false));q('[data-task-archive-all]').onclick=run(()=>archiveTasks(true));q('[data-follow]').onchange=e=>{e.target.blur();setFollow(e.target.checked)};q('[data-task-create]').onclick=run(createTasks);q('[data-task-open]').onclick=run(openTask);q('[data-task-copy]').onclick=run(copyTask);q('[data-task-close]').onclick=run(closeTask);q('[data-task-select]').onchange=()=>{q('[data-task-link]').value='';q('[data-task-link]').hidden=true;};
 q('[data-save-alias]').onclick=run(()=>saveParticipant(false));
 q('[data-request-write]').onclick=run(()=>saveParticipant(true));
 q('[data-alias]').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();q('[data-save-alias]').click()}});
 q('[data-alias]').addEventListener('input',()=>{q('[data-alias-feedback]').textContent=''});
 q('[data-code-enter]').onclick=run(joinLessonCode);q('[data-lesson-code-create]').onclick=run(createLessonCode);q('[data-lesson-code-revoke]').onclick=run(revokeLessonCode);q('[data-lesson-code-copy]').onclick=run(()=>copyLessonCode(false));q('[data-lesson-code-link]').onclick=run(()=>copyLessonCode(true));q('[data-lesson-code-qr]').onclick=run(async()=>showInviteQR(q('[data-lesson-qr]'),activeCode()));q('[data-lesson-pending-refresh]').onclick=run(refreshOverview);q('[data-lesson-scope]').onchange=chooseLesson;q('[data-lesson-rename]').onclick=run(async()=>renameLesson());q('[data-lesson-demo]').onclick=run(()=>setLessonMode('demo'));q('[data-lesson-edit]').onclick=run(()=>setLessonMode('edit'));q('[data-review-page]').onchange=()=>{if(!busy)invalidateReview()};q('[data-review-load]').onclick=run(loadReview);q('[data-review-template]').onclick=run(async()=>readReviewTemplate());q('[data-review-use]').onclick=run(async()=>useReviewReference());q('[data-review-clear]').onclick=run(async()=>{reviewReference=null;q('[data-review-template-status]').textContent='Ручна перевірка.';renderReview()});q('[data-review-triangle]').onchange=renderReviewReference;q('[data-review-vertex]').onchange=renderReviewReference;q('[data-review-add]').onclick=run(async()=>addReviewCategory());q('[data-review-export]').onclick=run(async()=>exportReview());renderReview();
 q('[data-account-classroom]').onclick=()=>openAccountClassroom();q('[data-account-calendar]').onclick=()=>openAccountClassroom('calendar');q('[data-account-meet]').onclick=openAccountMeet;q('[data-account-plan]').onclick=()=>{cancelTeacherAuthClose();dialog.close();window.mbLimits.open();};q('[data-account-publications]').onclick=()=>{if(!permanentAllowed())return;cancelTeacherAuthClose();dialog.close();setTimeout(openPermanentManager,0);};q('[data-teacher-logout]').onclick=teacherSignOut;q('[data-teacher-delete]').onclick=deleteTeacherData;q('[data-teacher-retry]').onclick=()=>{teacherGsiError='';teacherGsiHost=null;renderTeacherAuth()};const createShared=source=>run(async()=>{if(!bridge()?.idle())throw Error('Завершіть редагування уроку.');const teacher=teacherCredentials(),target=createFor();
 if(!target.once){await openFor(target,source);return}
 const name=(roomEntry==='video'?'Відеоурок ':'Разова дошка ')+new Date().toLocaleString('uk-UA',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});if(taskList().length>=40)throw Error('До 40 дошок у цій вкладці.');if(session?.role==='owner')rememberOwner(session);const demo=roomEntry==='video'||q('[data-create-kind]').value==='demo',lessonId=crypto.randomUUID();
 const d=await call('create',demo?{...teacher,mode:'demo'}:teacher);save({...d,endpoint:endpoint(),label:name,lessonId,lessonName:name});selectLesson(lessonId);invalidateReview();roomScreen='active';clearInvite();if(demo&&d.mode!=='demo')await call('mode-set',{room:d.room,token:d.token,mode:'demo'});await goToBoard(source)});
 q('[data-create]').onclick=createShared('current');q('[data-create-blank]').onclick=createShared('blank');
 q('[data-enter]').onclick=run(joinPrivateLink);
 q('[data-copy]').onclick=run(()=>copyRoomInvite(session,q('[data-link]')));q('[data-room-copy-code]').onclick=run(()=>copyRoomInvite(session,q('[data-room-code-value]'),true));q('[data-room-show-qr]').onclick=run(toggleRoomQR);
 q('[data-rotate]').onclick=run(async()=>{if(!await window.mbDialogs.confirm('Старе посилання більше не дозволятиме нові входи. Продовжити?'))return;const d=await call('rotate',auth());save({...session,invite:d.invite,...(d.code?{code:d.code}:{})});note('Запрошення оновлено.')});
 q('[data-close]').onclick=run(async()=>{if(!await window.mbDialogs.confirm('Закрити спільну дошку для всіх? Записи на ній буде видалено, посилання перестане працювати.'))return;await copyBeforeLeaving();await call('close',auth());writeTasks(taskList().filter(x=>x.room!==session.room));save(null);note('Дошку закрито.')});
 q('[data-leave]').onclick=run(async()=>{
  const target=session;
  if(!target||!await confirmRoomExit('Вийти зі спільної дошки? Щоб повернутися, знову потрібне посилання вчителя.')||session!==target)return;
  await call('leave',auth());
  if(target.permanent)rememberLastingKey(target.room,null);
  if(session===target){save(null);note('Ви вийшли зі спільної дошки.')}
 });
 q('[data-cursor-share]').checked=shareCursor;q('[data-cursor-share]').onchange=e=>{shareCursor=e.target.checked;if(!shareCursor)hideCursor()};q('[data-board-enter]').onclick=run(enterBoard);q('[data-board-export]').onclick=run(async()=>downloadLocal());q('[data-board-reload]').onclick=run(reloadServer);q('[data-history-list]').onclick=run(loadHistory);q('[data-history-restore]').onclick=run(restoreHistory);q('[data-personal]').onclick=run(async()=>{
  if(!await leaveBoard('Повернутися до особистої дошки?'))return;
  const u=new URL(location.href);u.searchParams.delete('mbWorkspace');u.searchParams.delete('mbOnlineRoom');u.hash='';location.assign(u.href)});
 q('[data-lock]').onclick=run(async()=>{if(!baseline||conflicted||syncBusy||canonical(boardNow())!==baseline)throw Error('Спочатку синхронізуйте зміни.');const id=Number(q('[data-lock-object]').value);if(!Number.isSafeInteger(id)||id<1)throw Error('Оберіть об’єкт.');await changeObjectLock(id,!lockedIds.includes(id));await status()});q('[data-view-prev]').onclick=()=>turnPage(-1);q('[data-view-next]').onclick=()=>turnPage(1);q('[data-refresh]').onclick=run(status);q('[data-dismiss]').onclick=()=>dialog.close();q('[data-legacy]').onclick=()=>{dialog.close();legacy()};dialog.addEventListener('close',()=>{if(dialog.open)return;stopStatusTimer();dialog.classList.remove('mb-teacher-dropdown');document.getElementById('mb-teacher-menu-login')?.setAttribute('aria-expanded','false');resetAutoRoomInvite();cancelTeacherAuthClose();q('[data-task-link]').value='';q('[data-task-link]').hidden=true;});
 }
 const quick=requestedScreen==='access'&&session?.role==='owner';
 dialog.toggleAttribute('data-quick-access',!!quick);
 if(!dialog.open){roomEntry=requestedScreen==='video'?'video':'home';q('[data-create-for]').replaceChildren();q('[data-create-new]').value='';roomScreen=session&& (session.role!=='owner'||new URLSearchParams(location.search).has('mbOnlineRoom'))?'active':invitation()||codeLink()?'join':roomEntry;taskScreen='rooms';}if(quick){roomScreen='active';q('[data-status]').textContent='Перевіряємо запити…';}if(requestedScreen==='video'&&personalToolbar()){roomEntry='video';roomScreen='video';}if(requestedScreen==='auth'){roomEntry='home';teacherReturnScreen='home';roomScreen='auth';}if(codeLink()&&!session)q('[data-join-code]').value=displayCode(codeLink());render();renderLocks();paintCopy();if(session&&session.role!=='pending'&&q('[data-feedback]').open)loadFeedback().catch(e=>{q('[data-feedback-status]').textContent=e.message;});paintSync(syncMessage);paintLive();if(!dialog.open){const anchored=dropdown&&roomScreen==='auth';dialog.classList.toggle('mb-teacher-dropdown',anchored);if(anchored){dialog.show();positionTeacherMenu();document.getElementById('mb-teacher-menu-login')?.setAttribute('aria-expanded','true');}else{document.getElementById('mb-teacher-menu-login')?.setAttribute('aria-expanded','false');dialog.showModal();}}if(quick){positionAccess();dialog.scrollTop=0;document.getElementById('mb-room-access')?.setAttribute('aria-expanded','true');}
 autoRoomInvite();startStatusTimer();if(session)status();}
// v311: compare-and-swap snapshot synchronisation, no automatic conflict overwrite.
// Copies that travel whole (tasks, publications) keep 512 KB. A shared board follows the server's own limit.
const maxBoard=512*1024, maxWhole=64*1024*1024, delay=2500;
let roomStore=null;const uploadedPhotos=new Set(),photos=()=>window.mbRoomImages;
function noteStore(d){
 if(d?.store&&Number.isSafeInteger(d.store.board)&&Number.isSafeInteger(d.store.image)&&photos()){roomStore=d.store;photos().connect(readPhoto,Math.floor(roomStore.image*.8));}
 if(roomStore&&typeof d?.raw==='string')for(const ref of photos().refs(d.raw))uploadedPhotos.add(ref);
 return d;
}
async function readPhoto(ref){if(!session||session.role==='pending')throw Error('Немає доступу до дошки.');return (await call('image-read',{...auth(),ref})).data}
photos()?.connect(readPhoto,0);
// The room must have every photo before the board that shows it.
async function sendPhotos(raw,current){
 for(const ref of photos()?.refs(raw)||[]){
  if(uploadedPhotos.has(ref))continue;
  paintSync('Передавання фото…');
  let data;try{data=await photos().load(ref)}catch{throw Error('Одне з фото не збереглося. Видаліть його з дошки та додайте ще раз.')}
  await call('image-put',{...auth(),data});
  if(current!==session||!inWorkspace())return false;
  uploadedPhotos.add(ref);
 }
 return true;
}
// Pages the pupil has not opened yet: their photos come one by one, after the visible ones.
let loadingPhotos=false;
async function preloadPhotos(){
 if(loadingPhotos||!baseline||!photos())return;
 loadingPhotos=true;
 try{for(const ref of photos().refs(baseline))if(!photos().peek(ref)){if(stopped||!inWorkspace())return;await photos().load(ref).catch(()=>{})}}finally{loadingPhotos=false}
}
async function squeeze(text){
 if(typeof CompressionStream!=='function')return new Blob([text]);
 return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
}
function syncDelay(live,urgent,retry,blocked=false){return retry>0?retry:urgent?60:blocked?180:live?2500:1000}
function canWriteFirst({baseline,canEdit,mode,conflicted,lastSent,local}){return baseline!==null&&canEdit&&mode==='edit'&&!conflicted&&lastSent===null&&local!==baseline}
let syncDue=0,roomPointers=new Set(),roomQuietUntil=0,pendingMerged=null;
let hasReplay='';
let canEdit=false,roomMode='edit',lockedIds=[],lockRenderKey='';
// Other panels only read the confirmed right to write; the server checks every change.
// Homework uses the same signed teacher session and never sees the token itself.
window.mbTeacher={active:teacherActive,ask:action=>call(action),call:(action,data)=>call(action,{...data,...teacherCredentials()}),signIn(){
 // The sign-in card hangs under its button, which a phone keeps in the closed drawer.
 if(!document.getElementById('mb-teacher-menu-login')?.getClientRects().length)document.querySelector('#mb1708-toolbar [data-menu][aria-expanded=false]')?.click();
 open('auth');
}};
// The key of this pupil's own card progress, or null where the board is not a lasting one.
let cardsKey={room:'',key:''};
window.mbRoomCards=()=>{
 if(!inWorkspace()||!session?.permanent||session.role==='owner')return null;
 const room=session.room;if(cardsKey.room===room)return Promise.resolve(cardsKey.key);
 return call('cards-mine',auth()).then(d=>{cardsKey={room,key:d.key};return d.key});
};
window.mbRoomAccess=()=>({cutOff:teacherCutOff(),role:session?.role||'',canEdit:session?.role==='owner'||canEdit,live:!stopped&&!conflicted});
function roleLabel(r){return r==='pending'?'Очікує дозволу':r==='owner'?'Учитель':r==='editor'||r==='guest'?'Редактор':'Спостерігач'}
function updatePolicy(d){if(!session||!d)return;if(session.role==='owner'){
  const needsFallback=!Number.isInteger(d.pendingCount);
  if(inWorkspace()&&Number.isInteger(d.revision)&&accessFallback!==needsFallback){
   accessFallback=needsFallback;installAccessButton();
  }
  updateWaiting(d.pendingCount,d.editRequestCount);matchPupils(d.pendingCount);
  if(Array.isArray(d.hands))paintHands(d.hands);
 }
 receiveHanded(d);
 const previousIds=lockedIds;
 const before=JSON.stringify([session.role,roomMode,roamAllowed,canEdit,presenterPage,lockedIds,taskProgressState,confirmedModeRoom]);
 const wasRoaming=session.role!=='owner'&&!followPresenter&&roomMode==='demo',couldRoam=roamAllowed;
 rememberRoam(d);
 const known=confirmedModeRoom===session.room,wasEditing=canEdit,hadRequest=session.requested;
 if(d.mode==='demo'&&roomMode!=='demo')followPresenter=true;// a new explanation starts with everyone at the teacher's page
 if(d.mode==='demo'||d.mode==='edit'){confirmedModeRoom=session.room;roomMode=d.mode;sharedView=d.mode==='demo'||d.together===true}
 if(Object.hasOwn(d,'poll'))receivePoll(d.poll);
 receiveCall(d);
 if(Object.hasOwn(d,'progress'))taskProgressState=d.progress;if(['owner','guest','editor','viewer','pending'].includes(d.role))session.role=d.role;if(canEdit!==(d.canEdit===true)){canEdit=!canEdit;queueMicrotask(()=>window.dispatchEvent(new Event('mb-pages')))}applyMyStatus(d);
 if(known&&session.role!=='owner'&&typeof d.canEdit==='boolean'){
  if(wasEditing!==canEdit)writeFeedback(canEdit?'Тепер ви можете писати на дошці.':'Редагування завершено. Ви можете переглядати дошку.');
  else if(!canEdit&&hadRequest&&d.requested===false&&changingRequest!==session)writeFeedback('Учитель залишив лише перегляд.');
 }
 if(heldByTeacher())followPresenter=true;
 if(wasRoaming&&couldRoam&&heldByTeacher())writeFeedback('Учитель повернув вас на свою сторінку.');
 if(!sharedView)resetPresentation();
 else{
  if(presenterPage!==d.presenterPage||d.presenterView&&!sameBoardView(d.presenterView,presenterView)){liveView=null;comeBack()}
  presenterView=d.presenterView;presenterBy=typeof d.presenterBy==='string'?d.presenterBy:'';
 }
 if(Number.isInteger(d.presenterPage)&&d.presenterPage>=0&&d.presenterPage<100)presenterPage=d.presenterPage;lockedIds=Array.isArray(d.locks)?d.locks.filter(Number.isSafeInteger):[];
 const previousLocks=window.mb314RoomLocks;
 const nextLocks=new Set(inWorkspace()&&session.role!=='owner'?lockedIds:[]);
 window.mb314RoomLocks=nextLocks;markPupil();
 if(nextLocks.size!==(previousLocks?.size||0)||[...nextLocks].some(id=>!previousLocks.has(id)))bridge()?.locksChanged?.();
 const changed=before!==JSON.stringify([session.role,roomMode,roamAllowed,canEdit,presenterPage,lockedIds,taskProgressState,confirmedModeRoom]);if(changed){
  if(previousIds.length!==lockedIds.length||previousIds.some((id,i)=>id!==lockedIds[i])){
   roomDock?.updateLocks();window.mb142?.refresh();
  }
  drawLockMarkers();try{sessionStorage.setItem(key,JSON.stringify(session))}catch{}render();renderLocks();
 }
}
// The board itself needs to know whether its marks for pupils concern this person.
let knownFor=null,knownIds=new Set(),arriving=null;
const idsOf=raw=>new Set(JSON.parse(raw).pages.flat().map(o=>o._id));
// While the room's version is being put on the board, its objects are known too, or a pupil's browser would take
// what the teacher has just added for the pupil's own work.
function putFromRoom(board,room,done){
 noticeLeaving();arriving=idsOf(room);
 // The version may add or remove pages, which is not a pupil's own step.
 try{if(!bridge().apply(board))return false;if(placedAt)placedAt={...boardPlace(),to:placedAt.to};done();return true}finally{arriving=null}
}
function markPupil(){
 const pupil=inWorkspace()&&session.role!=='owner';
 if(!!window.mbPupil===pupil)return;
 window.mbPupil=pupil;bridge()?.locksChanged?.();window.dispatchEvent(new Event('mb-pages'));
}
window.mbPupilKnown=id=>{
 if(baseline===null)return true;
 if(knownFor!==baseline){knownFor=baseline;knownIds=idsOf(baseline)}
 return knownIds.has(id)||!!arriving?.has(id);
};
function renderLocks(){if(!dialog||!baseline)return;const sig=revision+'|'+lockedIds.join(',')+'|'+session?.room;if(lockRenderKey===sig)return;lockRenderKey=sig;const select=q('[data-lock-object]');const old=select.value;select.replaceChildren();const data=JSON.parse(baseline);data.pages.forEach((page,i)=>page.forEach(o=>{const opt=document.createElement('option');opt.value=o._id;opt.textContent=(lockedIds.includes(o._id)?'🔒 ':'')+'Стор. '+(i+1)+' · '+(o.label||o.name||o.type)+' #'+o._id;select.append(opt)}));if([...select.options].some(o=>o.value===old))select.value=old;q('[data-lock-count]').textContent='Заблоковано об’єктів: '+lockedIds.length;}
// A viewer who does not follow the teacher may turn pages, zoom and drag the view, never edit.
function roaming(){return inWorkspace()&&!canEdit&&confirmedModeRoom===session.room&&(roomMode!=='demo'||!followPresenter)}
window.mbRoomRoam=roaming;
// Lessons kept by a lasting board. The board's access token stays in this closure.
window.mbRoomReplay=Object.freeze({
 available:()=>hasReplay===session?.room&&session.role!=='pending'&&inWorkspace()&&!stopped,
 owner:()=>session?.role==='owner',
 viewOnly:()=>!canEdit,
 lessons:()=>call('replay-list',auth()),
 read:(id,part)=>call('replay-read',{...auth(),id,part}),
 remove:id=>call('replay-delete',{...auth(),id})
});
// Past lessons of a lasting board: put away to the room's archive and brought back, each in one step with the board.
const archiveWords={'Linked pages':'Ця сторінка пов’язана з об’єктами іншої сторінки, тому прибрати її окремо не можна.','Lesson on board':'Цей урок уже є на дошці.','Lesson too large':'На дошці замало місця для цього уроку. Спершу приберіть інший.','Archive full':'Архів заповнено. Збережіть старі уроки у файл і видаліть їх з архіву.','Lesson unavailable':'Цього уроку в архіві вже немає.','Invalid room request':'Архів ще не працює на сервері. Спробуйте за кілька хвилин.'};
async function archiveCall(action,extra={}){try{return noteStore(await call(action,{...auth(),...extra}))}catch(e){if(archiveWords[e.error])e.message=archiveWords[e.error];throw e}}
// A lesson was held when its stages took time, the pupil wrote there or handed its homework in. An opened page alone says nothing.
const heldLesson=(page,meta,title)=>page.some(o=>o.studentWork===true)||Array.isArray(meta.taught)&&meta.taught.some(r=>Object.values(r?.t||{}).reduce((n,v)=>n+(Number(v)||0),0)>=180)
 ||[...handedKeys].some(k=>k.startsWith('n:'+title+'|')||k.startsWith('s:')&&meta.blocks?.some(b=>b?.stage&&k==='s:'+b.stage));
const archivePages=raw=>{const d=JSON.parse(raw);return d.pages.map((page,i)=>({key:page[0]?._id||0,page,meta:d.lessonV4?.pages?.[i]||{}}))};
async function archiveMove(action,extra){
 const old=session,until=Date.now()+20000;let wait=0;
 for(;;){
  if(session!==old||!inWorkspace()||stopped||conflicted)throw Error('Спочатку відновіть зв’язок зі спільною дошкою.');
  if(Date.now()>until)throw Error('Останні записи ще не збереглися. Завершіть редагування й спробуйте ще раз.');
  // A full board cannot save the newest lines until a lesson leaves it, so there they wait on this device.
  if(syncBusy||!roomIdle()||baseline===null||revision<=wait||canonical(boardNow())!==baseline&&!boardFull){requestSync();await new Promise(r=>setTimeout(r,150));continue}
  const known=baseline;syncBusy=true;
  try{
   const d=await archiveCall(action,{base:revision,packed:true,...extra(known)});if(session!==old)return null;
   statusSeq++;modeVersion++;updatePolicy(d);
   for(let i=0;!roomIdle()&&i<30;i++)await new Promise(r=>setTimeout(r,100));
   if(session===old&&roomIdle())finishMerged(known,d.raw,d.revision);
   return d;
  }catch(e){if(e.error!=='Revision conflict')throw e;wait=revision}
  finally{syncBusy=false;scheduleSync(100)}
 }
}
window.mbRoomArchive=Object.freeze({
 available:()=>session?.role==='owner'&&!!session.permanent&&inWorkspace()&&!stopped,
 board(){
  if(baseline===null)return null;const bytes=v=>new Blob([typeof v==='string'?v:JSON.stringify(v)]).size;
  return {used:bytes(canonical(boardNow())),limit:roomStore?.board||2*1024*1024,pages:archivePages(baseline).map(({key,page,meta},i)=>{
   const title=meta.title||'Сторінка '+(i+1);return {key,title,size:bytes(page)+bytes(meta),closed:meta.access==='closed',waiting:!!handed?.some(h=>h.title===title||h.work===title),held:heldLesson(page,meta,title)}})};
 },
 list:async()=>(await archiveCall('archive-list')).lessons,
 read:id=>archiveCall('archive-read',{id}),
 remove:id=>archiveCall('archive-delete',{id}),
 put:keys=>archiveMove('archive-put',known=>{
  const saved=archivePages(known),here=archivePages(canonical(boardNow())),pages=keys.map(key=>saved.findIndex(p=>p.key===key));
  if(pages.includes(-1))throw Error('Сторінки на дошці змінилися. Оберіть урок ще раз.');
  if(pages.some(i=>JSON.stringify(saved[i].page)!==JSON.stringify(here.find(p=>p.key===saved[i].key)?.page)))throw Error('На цій сторінці є записи, які ще не збереглися, бо дошка заповнена. Спершу приберіть інший урок.');
  return {pages};
 }),
 async restore(id){const d=await archiveMove('archive-restore',()=>({id}));if(d&&revision===d.revision)bridge().goPage(d.page)}
});
// «Перевірка перед уроком» (board-check.js): what is true right now. The server is asked anew, so an old «Збережено» cannot mislead.
async function readyFacts(){
 const facts={signedUntil:teacherActive()?teacherLoginSession.expires:0,drive:!!window.mbSharedDrive?.ready?.(),board:'',saved:false,pupils:[]},old=session;
 if(!inWorkspace()||stopped){
  facts.board=!new URLSearchParams(location.search).has('mbOnlineRoom')?'personal':'lost';
  facts.back=facts.board==='lost'&&(!!ownLasting()||!onceEnd());return facts;
 }
 Object.assign(facts,{name:session.label||'',lasting:!!session.permanent,until:session.permanent?0:session.expires});
 if(conflicted)return {...facts,board:'differs'};
 const left=()=>session!==old||!inWorkspace()||stopped;
 let d;
 try{
  if(navigator.onLine===false)throw Error('offline');
  d=await call('status',auth());
  // Saved means that the server holds the version on this screen.
  for(const until=Date.now()+6000;!left()&&!conflicted;){
   if(baseline!==null&&canonical(boardNow())===baseline){
    const known=revision,seen=await call('board-read',{...auth(),known,packed:true});
    if(seen.revision===known&&baseline!==null&&canonical(boardNow())===baseline){facts.saved=true;break}
   }
   if(boardFull||Date.now()>until)break;
   requestSync();await new Promise(r=>setTimeout(r,300));
  }
 }catch(e){
  if(left())return readyFacts();
  // A board that is gone is noticed by the usual exchange, which then says so.
  requestSync();return {...facts,board:e.code===403||e.code===410?'refused':'offline'};
 }
 if(left())return readyFacts();
 if(conflicted)return {...facts,board:'differs'};
 const people=new Map(),demo=d.mode==='demo';
 for(const m of d.members||[])if(m.role!=='owner'){
  const id=seatOwner(m),p=people.get(id)||{name:m.alias||m.label,online:false,write:false,waiting:false};
  p.online||=m.online;p.write||=m.canEdit===true;p.waiting||=m.role==='pending';people.set(id,p);
 }
 for(const p of d.people||[])if(!people.has(p.id))people.set(p.id,{name:p.name,online:false,write:p.canEdit??!demo,waiting:false});
 return {...facts,board:'on',full:boardFull,demo,pupils:[...people.values()]};
}
window.mbRoomReady=Object.freeze({
 available:()=>!sharedCopyMode()&&(inWorkspace()?session.role==='owner':!new URLSearchParams(location.search).has('mbOnlineRoom')?!session||session.role==='owner':teacherCutOff()),
 facts:readyFacts,back:returnToOwn,update:reloadServer,write:()=>chooseLessonMode('practice'),access:()=>open('access')
});
function heldByTeacher(){return roomMode==='demo'&&!roamAllowed}
function boardPlace(){return {page:bridge().cursorView().page,view:currentBoardView(),size:bridge().screenSize?.()}}
// A pupil who may write turns pages and zooms freely; that is noticed by the place and not by every possible gesture.
// Another size of the window or of a panel beside the board is not such a step.
function noticeLeaving(){
 if(session?.role==='owner'||roomMode==='demo'||!sharedView||!followPresenter||!placedAt||!bridge())return;
 const now=boardPlace();
 if(now.page===placedAt.page&&(now.size!==placedAt.size||!now.view||sameBoardView(now.view,placedAt.view)))return;
 followPresenter=false;render();
}
// The teacher's next step brings back a pupil who only moved the same page. Whoever went to another page is working there.
function comeBack(){
 if(session?.role==='owner'||roomMode==='demo'||!sharedView||baseline===null||!bridge())return;
 noticeLeaving();
 if(followPresenter||bridge().cursorView().page!==presenterPage||performance.now()-handAt<4000)return;
 followPresenter=true;placedAt=null;render();
}
// Choosing a tool may add a row to the toolbar. Nobody's board has to jump because of that.
function slightResize(a,b){
 return a.page===b.page&&a.size!==b.size&&!!a.view&&!!b.view&&Math.abs(a.view.w-b.view.w)<=.15*a.view.w&&Math.abs(a.view.h-b.view.h)<=.15*a.view.h;
}
function followTeacher(view){
 noticeLeaving();if(!followPresenter)return;
 const target=JSON.stringify([presenterPage,view]),place=boardPlace();
 if(placedAt?.to===target&&slightResize(placedAt,place)){placedAt={...place,to:target};return}
 if(bridge().cursorView().page!==presenterPage)bridge().goPage(presenterPage);
 // On a phone the teacher's view comes in parts that can be read; the pupil turns them without leaving the teacher.
 if(bridge().cursorView().page===presenterPage&&window.mbBoardPages?.followParts(view)){placedAt={...boardPlace(),to:target};followedTo=target;return}
 const part=bridge().writtenPart?.(view)||view,seen=place.view;
 // What was added is already on this screen: the board stays where it is.
 const enough=part!==view&&followedTo===target&&place.page===presenterPage&&seen&&Math.abs(part.x-seen.x)*2+part.w<=seen.w+1&&Math.abs(part.y-seen.y)*2+part.h<=seen.h+1;
 if(part&&!enough)bridge().followView?.(presenterPage,part);
 const now=boardPlace();placedAt=now.page===presenterPage?{...now,to:target}:null;followedTo=target;
}
// Another part of the same view on a phone is not a step away from the teacher.
window.mbRoomSamePlace=()=>{if(session?.role!=='owner'&&sharedView&&followPresenter&&placedAt)placedAt={...boardPlace(),to:placedAt.to}};
const ledTo=()=>JSON.stringify([presenterPage,presenterView]);
// A screen of another shape shows a little more than was asked for. Without the original frame
// two devices of one teacher would zoom the board out a little further at every turn.
let ledFrame=null;
function frameOf(v){
 // Sizes are rounded to hundredths, so the same zoom may differ in the last digit.
 const same=(a,b)=>Math.abs(a-b)<=.02+b*1e-4;
 if(!v||!ledFrame||!same(v.w,ledFrame.shown.w)||!same(v.h,ledFrame.shown.h))return v;
 const {shown,to}=ledFrame,round=n=>Math.round(n*100)/100;
 return {x:round(v.x-shown.x+to.x),y:round(v.y-shown.y+to.y),w:to.w,h:to.h};
}
function keepFrame(now){
 ledFrame=presenterView&&now.view?{shown:now.view,to:presenterView}:null;ledAt={...now,to:ledTo()};
}
function goWhereShown(){
 bridge().goPage(presenterPage);if(presenterView&&!window.mbBoardPages?.followParts(presenterView))bridge().followView?.(presenterPage,presenterView);
 keepFrame(boardPlace());
}
function sameFrame(){
 if(!ledAt||ledAt.to!==ledTo())return;
 const now=boardPlace();if(slightResize(ledAt,now))keepFrame(now);
}
// The teacher's place goes to the room; a step made on the teacher's other device is repeated here.
async function leadPupils(old){
 // The teacher may look at a page that is still closed; pupils stay where they are.
 if(viewTimer||bridge().pageClosed?.())return;
 sameFrame();
 const now=boardPlace(),view=frameOf(now.view);
 const resized=!!ledAt&&now.page===ledAt.page&&now.size!==ledAt.size;
 const moved=!ledAt||!resized&&(now.page!==ledAt.page||!sameBoardView(now.view,ledAt.view));
 if(!moved&&!resized&&ledAt.to===ledTo())return;
 if(!moved&&presenterBy&&presenterBy!==myTag){goWhereShown();return}
 if(now.page!==presenterPage||view&&presenterView!==undefined&&!sameBoardView(view,presenterView)){
  try{const p=await call('page-set',{...auth(),base:revision,page:now.page,view:view||undefined,by:myTag});if(old!==session)return;updatePolicy(p)}
  catch(e){if(e.code!==409)throw e;pushPending=true;return}
 }
 ledAt={...now,to:ledTo()};
}
for(const type of ['pointerdown','pointermove','pointerup','wheel','keydown'])window.addEventListener(type,e=>{if(type!=='pointermove'||e.buttons)handAt=performance.now()},{capture:true,passive:true});
// Going to a block of the page is the pupil's own step: it leaves the teacher only where that is allowed.
window.mbRoomOwnStep=()=>{
 if(!inWorkspace()||session.role==='owner')return true;
 if(heldByTeacher())return false;
 if(sharedView&&followPresenter){followPresenter=false;render()}
 return true;
};
window.mbRoomTouch=()=>{if(inWorkspace()){queueBoardView({type:'click'});requestSync()}};
function turnPage(delta){if(heldByTeacher())return;followPresenter=false;render();bridge()?.viewPage(delta)}
// Viewer guard is convenience only. The server authorizes every write.
for(const type of ['pointerdown','mousedown','touchstart','click','dblclick','contextmenu','keydown','beforeinput','paste','drop'])window.addEventListener(type,e=>{if(!joiningLasting&&(!inWorkspace()||canEdit&&!writingStopped()))return;
 if(writingStopped()&&e.target?.closest?.('#mb-room-stopped,#mb-action-dialog'))return;
 if(confirmingReturn&&e.target?.closest?.('#mb-action-dialog'))return;
 if(roaming()){
  if(e.target?.closest?.('#view-controls > button'))return;
  const turn=e.target?.closest?.('[data-mb18-prev],[data-mb18-next],#mb709-board-tabs [role=tab]');
  // Blocking the first touch would also cancel the click that follows it.
  if(turn&&type!=='click')return;
  if(turn&&!turn.disabled)turnPage(turn.dataset.page?turn.dataset.page-bridge().cursorView().page:turn.matches('[data-mb18-prev]')?-1:1);
 }
 // The board menu of a pupil holds only the replay and the PDF, so it is safe for one who only watches.
 if(window.mbPupil&&e.target?.closest?.('#mb18-board-btn,#mb18-board-pop,#mb935-export'))return;
 // The board takes the pointer for moving the view, so only the click tells that somebody tapped beside the menu.
 if(type==='click'&&document.getElementById('mb18-board-pop')?.hidden===false)document.getElementById('mb18-board-btn')?.click();
 if(e.target?.closest?.('#mb-lasting-entry,#mb310-rooms,#mb311-sync-badge,#mb-room-participant,#mb-room-waiting,#mb-room-hands,#mb-room-call,#mb-room-poll,#mb-room-handed,#mb-page-menu,#mb-page-blocks,[data-step],#mb-homework-go,#mb-homework-done,#mb-homework-photo,.mbn-viewer,.mbn-edit,#mb-room-panel,#mb-livekit-panel,#mb-livekit-open,#mb138-room-button,.mb670-service,#mb-task-bars,#mb-video-layer,#mb1708-toolbar [data-menu],#mb1708-shade'))return;if(type==='keydown'&&['Tab','Escape'].includes(e.key))return;e.preventDefault();e.stopImmediatePropagation()},{capture:true,passive:false});
const bridge=()=>window.mb311RoomBoard;
async function leaveBoard(question){
 // Everything saved and no call: leaving is one click, so nothing to ask.
 const saved=baseline!==null&&!conflicted&&canonical(boardNow())===baseline;
 if((!saved||document.body.classList.contains('mb-lk-docked'))&&!await confirmRoomExit(question+(saved?' Відеозустріч для вас завершиться.':' Останні зміни ще не збереглися на сервері. Вони залишаться лише на цьому пристрої.')))return false;
 if(dialog)note('Завершуємо збереження…');await copyBeforeLeaving();
 stopped=true;return true;
}
function inWorkspace(){const p=new URLSearchParams(location.search);return !!session&&p.get('mbOnlineRoom')===session.room&&p.get('mbWorkspace')===session.room.slice(0,32)}
function canonical(raw){const d=JSON.parse(raw);d.pi=0;return JSON.stringify(d)}
// Before photos were stored apart, the local copy and its fingerprint had another form. An untouched one is still safe to replace.
const pagesOf=raw=>JSON.stringify(JSON.parse(raw).pages);
const startCopy=window.mbRoomStartCopy;let startPages=null;
try{if(startCopy&&bridge())startPages=pagesOf(bridge().read())}catch{}
async function matchesStart(stamp){
 try{return !!startPages&&startPages===pagesOf(bridge().read())&&stamp===await snapshotFingerprint(canonical(startCopy))}catch{return false}
}
function checked(raw,limit=roomStore&&inWorkspace()?roomStore.board:maxBoard){window.mb78CloudBoard.validate(raw);const out=canonical(raw);if(new Blob([out]).size>limit)throw limit===maxBoard?Error('Урок перевищує 512 КіБ. Збережіть JSON локально.'):Object.assign(Error('Дошка заповнена. Видаліть непотрібні сторінки, щоб зберегти нові записи.'),{code:413});return out}
// A pupil whose board differs from the room's would write into nothing, so the board stops them and says why.
// The permanent boards this browser has opened as a teacher: the address alone does not tell which pupil a board belongs to.
const ownKey='mb-own-lasting-v1';
function ownBoards(){try{const d=JSON.parse(localStorage.getItem(ownKey));return Array.isArray(d)?d:[]}catch{return []}}
function rememberOwn(room,sid,label){try{localStorage.setItem(ownKey,JSON.stringify([{room,sid,label},...ownBoards().filter(b=>b?.room!==room)].slice(0,60)))}catch{}}
function ownLasting(){const room=new URLSearchParams(location.search).get('mbOnlineRoom');return ownBoards().find(b=>b?.room===room&&b.sid)||null}
// A temporary board lives on the server for a few hours. Its end is remembered without any key to the board,
// so that the copy left in this browser can say what has happened.
const onceKey='mb-once-boards-v1',onceWarning=15*60000;
function onceBoards(){try{const d=JSON.parse(localStorage.getItem(onceKey));return Array.isArray(d)?d:[]}catch{return []}}
function rememberOnce(d){
 if(d?.role!=='owner'||d.permanent||!Number.isFinite(d.expires))return;
 try{localStorage.setItem(onceKey,JSON.stringify([{room:d.room,expires:d.expires},...onceBoards().filter(b=>b?.room!==d.room)].slice(0,40)))}catch{}
}
function onceEnd(){const room=new URLSearchParams(location.search).get('mbOnlineRoom');return onceBoards().find(b=>b?.room===room)?.expires||0}
function onceEnding(){return !stopped&&inWorkspace()&&session.role==='owner'&&!session.permanent&&session.expires-Date.now()<onceWarning}
// The note about a board can be missing: the tab is older than the notes, or the browser had no room for one.
// Then the boards of the teacher's own pupils are asked, one by one, which of them lives at this address.
const ownPupils=()=>(window.mbStudents?.pupils?.()||[]).filter(p=>p.board);
// A tab of the teacher that has lost its shared board. Only the teacher's copy holds answers that pupils never receive.
let teacherCopy=null;
function teacherCutOff(){
 if(!stopped||session||joiningLasting||!new URLSearchParams(location.search).has('mbOnlineRoom'))return false;
 if(ownLasting()||onceEnd()||ownPupils().length)return true;
 if(teacherCopy===null&&bridge())try{
  // While the page starts, the board is still empty and says nothing.
  const all=JSON.parse(bridge().read()).pages.flat();if(all.length)teacherCopy=all.some(o=>o.teacherOnly);
 }catch{}
 return !!teacherCopy;
}
async function findOwn(){
 const room=new URLSearchParams(location.search).get('mbOnlineRoom');
 // After a sign-in the list of pupils may still be on its way from Drive.
 if(!ownPupils().length)void window.mbStudents?.refresh?.();
 for(let i=0;!ownPupils().length&&i<60;i++)await new Promise(r=>setTimeout(r,250));
 for(const p of ownPupils())if((await openLasting(p.id)).room===room){rememberOwn(room,p.id,p.name);return {room,sid:p.id,label:p.name}}
 return null;
}
let leavingCopy=false,returning=null,returnedFull=false;
function returnToOwn(){return returning||=reopenOwn().finally(()=>{returning=null})}
async function reopenOwn(){
 let own=ownLasting();
 if(!teacherActive()){window.mbTeacher.signIn();throw Error('Увійдіть через Google, і дошка відкриється сама.')}
 own||=await findOwn();
 if(!own)throw Error('Серед дошок ваших учнів цієї немає. Збережіть копію у файл, а потрібну дошку відкрийте через «Учні».');
 const d=await openLasting(own.sid);if(d.room!==own.room)throw Error('Ця дошка вже має іншу адресу. Відкрийте її через «Учні».');
 // The lines drawn meanwhile stay in this browser, and the board then asks which version to keep.
 window.mb97SaveBeforeReload?.();
 if(!returnedFull&&bridge()?.kept?.()===false&&!window.mb78CloudBoard.blank()){returnedFull=true;throw Error('У браузері бракує місця для цієї копії. Якщо ви тут щось змінили, збережіть її у файл, а потім ще раз натисніть «Повернутися на дошку».')}
 leavingCopy=true;save({...d,endpoint:endpoint(),label:own.label,sid:own.sid});location.assign(boardURL(d));
}
function writingStopped(){return conflicted&&session?.role!=='owner'}
// What the server said when the board had no room for new writing; empty again after the next successful save.
let stoppedBox=null,stoppedHidden='',boardFull='';
// A lasting board says ahead of time that its room is running out. At the first level it speaks when the board opens or gets new pages,
// not in the middle of writing. A hidden message stays away until the next level, or until the board has had room again.
const spaceKey='mb-board-space-v1',spaceLevels=[.8,.95];
let spaceOf=null;
const hiddenSpace=()=>{try{const v=JSON.parse(localStorage.getItem(spaceKey));return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}};
function hideSpace(level){try{const v=hiddenSpace();delete v[session.room];if(level)v[session.room]=level;localStorage.setItem(spaceKey,JSON.stringify(Object.fromEntries(Object.entries(v).slice(-200))))}catch{/* It will be said once more. */}}
function spaceEnding(){
 if(baseline===null||session?.role!=='owner'||!session.permanent||stopped||conflicted||!inWorkspace()||!window.mbLessonArchive?.available())return 0;
 const room=session.room,was=spaceOf?.room===room?spaceOf:null;
 if(was?.raw!==baseline){
  const part=new Blob([baseline]).size/(roomStore?.board||2*1024*1024),level=spaceLevels.filter(x=>part>=x).length;
  // A lesson adds more than a hundredth of the board at once, a line never does.
  spaceOf={room,raw:baseline,part,due:!was||level!==1||part-was.part>.01?level:Math.min(was.due,level)};
  if((hiddenSpace()[room]||0)>level)hideSpace(level);
 }
 return spaceOf.due>(hiddenSpace()[room]||0)?spaceOf.due:0;
}
// Pages that would not fit are refused at once: added, they would stay on this device only.
window.mbRoomSpace=Object.freeze({check(before,after){
 if(!inWorkspace()||!roomStore)return;
 // A photo is kept beside the board, which holds only its short name.
 const size=v=>new Blob([v.replace(/"data:image\/[^"]*"/g,'"'+'x'.repeat(70)+'"')]).size,was=size(before),now=size(after),limit=roomStore.board;
 if(now<=limit||now<=was)return;
 const mb=n=>(n/1048576).toLocaleString('uk-UA',{maximumFractionDigits:2})+' МБ';
 throw Object.assign(Error('На дошці вільно '+mb(Math.max(0,limit-was))+', а нові сторінки займають '+mb(now-was)+'. '+(window.mbLessonArchive?.available()?'Спершу приберіть пройдені уроки.':'Додайте менше сторінок.')),{space:true});
}});
function paintStopped(){
 // Without a session this tab is only a local copy, though it looks like the shared board.
 const lost=stopped&&!session&&!joiningLasting,kind=lost?'lost':conflicted&&!stopped&&inWorkspace()?'differs':boardFull&&!stopped&&inWorkspace()?'full':onceEnding()?'ending':spaceEnding()?'space':'';
 if(stoppedHidden!==kind)stoppedHidden='';
 if(stoppedBox?.dataset.kind!==kind){stoppedBox?.remove();stoppedBox=null}
 if(kind==='space'&&stoppedBox&&stoppedBox.mbRaw!==baseline){stoppedBox.mbRaw=baseline;stoppedBox.firstChild.textContent=window.mbLessonArchive.ending()}
 if(!kind||stoppedBox||stoppedHidden)return;
 const mine=lost?ownLasting():null,owner=session?.role==='owner',make=(tag,text)=>{const el=document.createElement(tag);if(text)el.textContent=text;return el};
 stoppedBox=make('section');stoppedBox.id='mb-room-stopped';stoppedBox.dataset.kind=kind;stoppedBox.setAttribute('role','alert');
 const say=make('p',lost?'Цю вкладку від’єднано від спільної дошки. Те, що ви тут змінюєте, бачите лише ви.':owner?'На цьому пристрої дошка відрізняється від спільної. Нові записи не зберігаються, і учні їх не бачать.':'На цьому пристрої дошка відрізняється від дошки вчителя, тому писати поки не можна.');
 const end=lost&&!mine?onceEnd():0;
 if(end)say.textContent=(end-Date.now()<60000?'Час цієї тимчасової дошки минув: вона діє 4 години. Учні її вже не бачать, а ваша копія лишилася тут.':'Цю вкладку від’єднано від тимчасової дошки. Те, що ви тут змінюєте, бачите лише ви.')+' Щоб продовжити, збережіть копію у файл. На постійній дошці учня додайте її через «Відкрити» → «Додати в кінець».';
 if(kind==='ending')say.textContent='Ця дошка тимчасова й зникне о '+new Date(session.expires).toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'})+'. Щоб записи лишилися у вас, збережіть копію у файл.';
 if(kind==='full'){
  say.textContent=owner?boardFull:'Дошка заповнена, тому нові записи не зберігаються. Скажіть про це вчителю.';
  stoppedBox.append(say);if(owner&&window.mbLessonArchive?.available()){const tidy=make('button','Прибрати пройдені уроки');tidy.type='button';tidy.onclick=()=>window.mbLessonArchive.open({past:true});stoppedBox.append(tidy)}if(owner)window.mbSupport?.offer(stoppedBox,boardFull);
  document.getElementById('wrap').append(stoppedBox);return;
 }
 if(kind==='space'){
  const row=make('div'),tidy=make('button','Прибрати пройдені уроки'),hide=make('button','Сховати');
  stoppedBox.setAttribute('role','status');stoppedBox.mbRaw=baseline;say.textContent=window.mbLessonArchive.ending();tidy.type=hide.type='button';tidy.dataset.update='';hide.dataset.hide='';
  tidy.onclick=()=>window.mbLessonArchive.open({past:true});hide.onclick=()=>{hideSpace(spaceOf.due);paintStopped()};
  row.append(tidy,hide);stoppedBox.append(say,row);document.getElementById('wrap').append(stoppedBox);return;
 }
 const update=make('button',lost?'Повернутися на дошку':owner?'Відкрити спільну дошку':'Відкрити дошку вчителя'),keep=make('button','Зберегти мою копію у файл');
 update.type=keep.type='button';update.dataset.update='';
 const act=fn=>async()=>{
  update.disabled=keep.disabled=true;
  try{await fn()}catch(e){say.textContent=e.message||'Не вдалося. Перевірте інтернет і спробуйте ще раз.'}
  finally{update.disabled=keep.disabled=false}
 };
 update.onclick=act(async()=>{for(let i=0;syncBusy&&i<50;i++)await new Promise(r=>setTimeout(r,100));await reloadServer()});
 if(lost){
  // The list of pupils may load later than this message.
  const offer=(tries=0)=>{update.hidden=!mine&&(!!end||!teacherCutOff());if(teacherCutOff()){paintTeacherMenuButton();installRoomVideo();window.dispatchEvent(new Event('mb-cut-off'))}if(update.hidden&&!end&&update.isConnected&&tries<40)setTimeout(offer,250,tries+1)};
  setTimeout(offer);update.hidden=!mine;update.onclick=act(returnToOwn);
 }
 if(kind==='ending')update.hidden=true;
 keep.onclick=act(downloadLocal);
 const row=make('div');row.append(update,keep);
 // The tasks under the message must stay within reach; the badge below still tells the state.
 if(lost||kind==='ending'){const hide=make('button','Сховати');hide.type='button';hide.dataset.hide='';hide.onclick=()=>{stoppedHidden=kind;stoppedBox?.remove();stoppedBox=null};row.append(hide)}
stoppedBox.append(say,row);document.getElementById('wrap').append(stoppedBox);
}
function paintSync(message){paintStopped();syncMessage=message||'';if(dialog&&session&&q('[data-feedback]').open)renderFeedback();drawFeedbackMarkers();if(dialog?.querySelector('[data-board-status]'))q('[data-board-status]').textContent=syncMessage;if(badge){const modeLabel=conflicted||stopped&&session?'Письмо зупинено':!session||confirmedModeRoom!==session.room?'Дошка':roomMode==='demo'?(session.role==='owner'?(session.permanent?session.label+' · ':'')+'Пише вчитель':canEdit?'Пише вчитель · Можна писати':'Пише вчитель · Перегляд'):canEdit?(session.permanent&&session.role==='owner'&&session.label||'Пишемо разом'):'Перегляд';
 badge.textContent=modeLabel+' · '+(conflicted?'Оновіть дошку':stopped?session?'Зупинено':'Від’єднано':baseline===null?(message.startsWith('Очікуємо')?'Очікуємо на дошку вчителя':'Підключення'):message.startsWith('Синхронізовано')||message.startsWith('Серверна версія')||message.startsWith('Прийнято')?'Збережено':message.startsWith('Передавання')?'Передавання…':message.startsWith('Очікують')?'Є зміни':message.startsWith('Немає мережі')?'Офлайн':'Перевірте стан');badge.toggleAttribute('data-calm',badge.textContent.endsWith('· Збережено'));badge.toggleAttribute('data-busy',/· (Передавання…|Є зміни)$/.test(badge.textContent));badge.title=syncMessage;badge.setAttribute('aria-label',badge.textContent+'. '+syncMessage)}window.mbSharedDrive?.changed?.()}
function scheduleSync(ms=delay){if(stopped||!inWorkspace()){clearTimeout(syncTimer);syncDue=0;return;}const now=Date.now(),due=now+Math.max(0,ms,(tick.retryAt||0)-now);if(syncDue>0&&syncDue<=due)return;clearTimeout(syncTimer);syncDue=due;syncTimer=setTimeout(()=>{syncDue=0;syncTimer=null;tick()},Math.max(0,due-Date.now()));}
async function downloadLocal(){let raw=bridge().read();if(photos())raw=await photos().whole(raw).catch(()=>photos().fill(raw));const a=document.createElement('a'),u=URL.createObjectURL(new Blob([raw],{type:'application/json'}));a.href=u;a.download=(window.mbLasting.name().replace(/[\\/:*?"<>|]+/g,' ').trim()+' MathBoard-room-local.json').trim();a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
// The server's answer decides whether the board is still there; a closed one is forgotten by status().
const videoNextKey='mb-room-video-next';
function forgetVideoNext(){try{sessionStorage.removeItem(videoNextKey)}catch{}}
async function openVideoNext(){
 let room='';try{room=sessionStorage.getItem(videoNextKey)}catch{}
 forgetVideoNext();
 if(!room||room!==session?.room||session.role!=='owner'||!window.mbRoomVideo.available())return;
 const target=session;
 try{const panel=await loadVideoPanel();if(session===target&&window.mbRoomVideo.available())panel.open()}catch{}
}
async function goToBoard(source){
 // Whoever came for a video lesson finds the call panel open on the shared board.
 if(roomEntry==='video'&&session?.role==='owner')try{sessionStorage.setItem(videoNextKey,session.room)}catch{}
 try{if(await enterBoard(source))return;forgetVideoNext();roomScreen='active';await status()}
 catch(e){forgetVideoNext();roomScreen='active';await status();if(session)throw e}
}
// The teacher chose to take the personal board along: its pages join the board of the pupil or group.
const bringKey='mb-room-bring';
async function bringPages(){
 let d=null;try{d=JSON.parse(sessionStorage.getItem(bringKey))}catch{}
 if(!d||d.room!==session?.room||session.role!=='owner')return;
 for(let i=0;baseline===null||busy||syncBusy||!roomIdle()||document.querySelector('dialog[open]');i++){
  if(i>240||d.room!==session?.room)return;
  await new Promise(r=>setTimeout(r,250));
 }
 try{sessionStorage.removeItem(bringKey)}catch{}
 try{window.mb336Packages.appendLesson(localStorage.getItem(d.key),true)}
 catch(e){await window.mbDialogs.alert('Не вдалося додати сторінки особистої дошки. '+(e.message||''))}
}
// The teacher has just made the board: show the link for pupils at once.
const welcomeKey='mb-room-welcome';
function welcomeTeacher(tries=0){
 let room='';try{room=sessionStorage.getItem(welcomeKey)}catch{}
 if(!room||room!==session?.room||session.role!=='owner'||tries>60)return;
 if(baseline===null||busy||!document.getElementById('mb-room-access')||document.querySelector('dialog[open]')){setTimeout(welcomeTeacher,250,tries+1);return}
 try{sessionStorage.removeItem(welcomeKey)}catch{}
 open('access');
}
// source: 'current' and 'blank' come from the teacher's own choice of what pupils will see.
async function enterBoard(source){if(!session||session.role==='pending'||!bridge())throw Error('Дошка недоступна.');const old=session;let state=noteStore(await call('board-read',{...auth(),packed:true}));if(old!==session)return;if(state.revision===0){if(session.role!=='owner')throw Error('Учитель ще не відкрив дошку.');if(!source&&!window.mb78CloudBoard.blank()&&!await window.mbDialogs.confirm('Показати учням вашу поточну дошку? Усі її сторінки побачать ті, кого ви запросите.'))return;let raw=checked(withBackground(source==='blank'?blankBoard():window.mb78CloudBoard.snapshot()),roomStore?maxWhole:maxBoard);
 if(roomStore){
  const d=JSON.parse(raw);for(const id of Object.keys(d.imgs||{}))d.imgs[id]=await photos().keep(d.imgs[id]);
  raw=JSON.stringify(d);for(const ref of photos().refs(raw))await call('image-put',{...auth(),data:await photos().load(ref)});
 }
 const opening=state.mode==='demo'||state.together===true?{presenterPage:bridge().cursorView().page,view:currentBoardView()||undefined}:{};
 await call('board-write',{...auth(),base:0,raw,...opening});try{sessionStorage.setItem(welcomeKey,session.room)}catch{}}
 window.mb309Cloud?.detach('Перехід до спільної дошки.');const u=new URL(location.href);u.searchParams.set('mbWorkspace',session.room.slice(0,32));u.searchParams.set('mbOnlineRoom',session.room);u.hash='';location.assign(u.href);return true;
}
// A shared board keeps its background in the lesson plan (mbShowBackground in the core).
function withBackground(raw){const d=JSON.parse(raw),bg=d.boardAppearance?.bg;return bg?JSON.stringify({...d,lessonV4:{title:'Мій урок математики',grade:'5–9 клас',goal:'',pages:[],...d.lessonV4,background:bg}}):raw}
// The look of the board stays, its pages and lesson plan do not.
function blankBoard(){const {imgs,lessonV4,...d}=JSON.parse(window.mb78CloudBoard.snapshot());return JSON.stringify({...d,pi:0,pages:[[]]})}
// Remember only the last confirmed snapshot fingerprint in this tab, never a second lesson.
let recordedRevision=null;
// The local copy of a lasting board outlives the tab, so its fingerprint must too.
const snapshotStore=()=>session?.permanent?localStorage:sessionStorage;
async function snapshotFingerprint(raw){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
 return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
async function rememberSyncedSnapshot(){
 if(!inWorkspace()||!baseline||conflicted||recordedRevision===revision)return;
 const current=session,rev=revision,raw=baseline,storageKey='mb311-opened:'+current.room,store=snapshotStore();
 try{
  // Without a local copy there is nothing to compare: the next visit starts from the server.
  if(bridge().kept?.()===false){store.removeItem(storageKey);return;}
  if(!store.getItem(storageKey))store.setItem(storageKey,'1');
  const stamp=await snapshotFingerprint(raw);
  if(current!==session||baseline!==raw||revision!==rev||conflicted)return;
  store.setItem(storageKey,rev+'-'+stamp);
  recordedRevision=rev;
 }catch{} // Missing storage or fingerprint support keeps the existing conflict check.
}
async function mayRestoreSnapshot(room,local,remoteRevision){
 try{
  const saved=snapshotStore().getItem('mb311-opened:'+room);
  if(!saved)return !JSON.parse(local).pages.some(page=>page.length);
  const match=saved.match(/^(\d+)-([a-f0-9]{64})$/);
  return !!match&&Number(match[1])<=remoteRevision&&(match[2]===await snapshotFingerprint(local)||await matchesStart(match[2]));
 }catch{return false}
}
function roomIdle(){return roomPointers.size===0&&performance.now()>=roomQuietUntil&&bridge()?.idle()===true;}
function accept(raw,rev){if(!roomIdle())return false;const checkedRaw=checked(raw);if(!putFromRoom(checkedRaw,checkedRaw,()=>{baseline=canonical(boardNow())}))return false;revision=rev;settleInk();lastSent=null;conflicted=false;paintSync('Серверна версія '+rev+' · синхронізовано');return true}
async function reloadServer(){if(!inWorkspace()||syncBusy)throw Error('Синхронізація зайнята або дошка недоступна.');if(!await window.mbDialogs.confirm((session.role==='owner'?'Відкрити спільну дошку?':'Відкрити дошку вчителя?')+' Записи, які є лише на цьому пристрої, зникнуть. Якщо вони потрібні, спочатку збережіть копію у файл.'))return;const old=session,local=canonical(boardNow());syncBusy=true;try{const d=noteStore(await call('board-read',{...auth(),packed:true}));if(old!==session||!inWorkspace())return;updatePolicy(d);for(let i=0;!roomIdle()&&i<30;i++)await new Promise(r=>setTimeout(r,100));if(old!==session||!inWorkspace())return;if(!bridge().idle()||canonical(boardNow())!==local)throw Error('Під час завантаження виникли нові локальні зміни. Їх не замінено.');if(!d.raw||!accept(d.raw,d.revision))throw Error('Завершіть редагування та повторіть.');pendingMerged=null;stopped=false;paintSync('Синхронізовано · версія '+revision);}finally{syncBusy=false;scheduleSync()}}
let historyRevision=null,lockOverlay=null,lockFrame=0;
async function loadHistory(){if(!inWorkspace()||session.role!=='owner')throw Error('Історія доступна лише вчителю.');const d=await call('history-list',auth());historyRevision=d.revision;const select=q('[data-history-version]');select.replaceChildren();for(const entry of d.entries){const o=document.createElement('option');o.value=entry.revision;o.disabled=entry.revision===d.revision;o.textContent='v'+entry.revision+' · '+entry.by+(entry.at?' · '+new Date(entry.at).toLocaleTimeString('uk-UA'):'')+(entry.kind==='restore'?' · відновлення':entry.kind==='merge'?' · злиття':'')+(o.disabled?' · поточна':'');select.append(o)}const first=[...select.options].find(o=>!o.disabled);if(first)select.value=first.value;note(first?'Оберіть попередню версію.':'Попередніх версій ще немає.');}
async function restoreHistory(){if(!inWorkspace()||session.role!=='owner'||syncBusy||conflicted||!baseline||canonical(boardNow())!==baseline)throw Error('Спочатку синхронізуйте всі локальні зміни.');const target=Number(q('[data-history-version]').value);if(!Number.isSafeInteger(target)||target<1||target>=historyRevision||historyRevision!==revision)throw Error('Оновіть історію та оберіть попередню версію.');if(!await window.mbDialogs.confirm('Відновити версію '+target+' для всіх учасників? Поточну версію буде додано до історії в межах ліміту.'))return;const local=baseline,old=session;syncBusy=true;try{const d=await call('history-restore',{...auth(),base:revision,revision:target,packed:true}).then(noteStore);if(old!==session||!inWorkspace())return;updatePolicy(d);if(!bridge().idle()||canonical(boardNow())!==local||!accept(d.raw,d.revision)){conflict('Версію відновлено на сервері, але локальні зміни не замінено.');return;}await loadHistory();paintSync('Синхронізовано · відновлена версія '+revision);}finally{syncBusy=false;scheduleSync(100)}}
function drawLockMarkers(){if(lockFrame)return;if(!inWorkspace()||!lockedIds.length){if(lockOverlay)lockOverlay.hidden=true;return;}lockFrame=requestAnimationFrame(function draw(){lockFrame=0;if(!inWorkspace()||!lockedIds.length){if(lockOverlay)lockOverlay.hidden=true;return;}const view=bridge()?.cursorView(),positions=bridge()?.lockPositions(lockedIds)||[];if(view){if(!lockOverlay){lockOverlay=document.createElement('div');lockOverlay.id='mb314-lock-overlay';lockOverlay.setAttribute('aria-hidden','true');document.body.append(lockOverlay)}lockOverlay.hidden=false;Object.assign(lockOverlay.style,{left:view.left+'px',top:view.top+'px',width:view.width+'px',height:view.height+'px'});while(lockOverlay.children.length>positions.length)lockOverlay.lastChild.remove();positions.forEach((p,i)=>{let marker=lockOverlay.children[i];if(!marker){marker=document.createElement('span');marker.textContent='🔒';lockOverlay.append(marker)}marker.style.transform=`translate(${p.x}px,${p.y}px)`;});}lockFrame=requestAnimationFrame(draw);});}
function conflict(message){conflicted=true;paintSync(message+' Відкрийте спільну дошку, а свою копію за потреби збережіть у файл.');}
function roomRebase(base,local,remote){
 const MAX_BOARD=2*1024*1024;
function validateBoard(raw){
 const d=JSON.parse(raw);
 if(!d||!Array.isArray(d.pages)||d.pages.length<1||d.pages.length>100||!d.pages.every(Array.isArray)||!Number.isInteger(d.pi)||d.pi<0||d.pi>=d.pages.length)throw Error('Invalid pages');
 const ids=new Set();let count=0;
 for(const page of d.pages)for(const ob of page){if(!ob||typeof ob.type!=='string'||!Number.isSafeInteger(ob._id)||ob._id<1||ids.has(ob._id)||++count>10000)throw Error('Invalid object');ids.add(ob._id)}
 const stack=[[d,0]];
 while(stack.length){const [v,depth]=stack.pop();if(depth>80)throw Error('Too deep');if(typeof v==='number'&&!Number.isFinite(v))throw Error('Non-finite number');if(!v||typeof v!=='object')continue;for(const k of Object.keys(v)){if(['__proto__','constructor','prototype'].includes(k))throw Error('Unsafe key');if(k==='$id'&&!ids.has(v[k]))throw Error('Invalid reference');stack.push([v[k],depth+1])}}
}

function objectMap(raw){const map=new Map();if(raw)JSON.parse(raw).pages.forEach((page,i)=>page.forEach(o=>map.set(o._id,{page:i,o})));return map}
function stable(v){if(Array.isArray(v))return '['+v.map(stable).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';return JSON.stringify(v)}
const size=v=>new TextEncoder().encode(v).length;
const same=(a,b)=>stable(a)===stable(b);
function changes(base,side){const a=objectMap(base),b=objectMap(side),out=new Set();for(const id of new Set([...a.keys(),...b.keys()]))if(!same(a.get(id),b.get(id)))out.add(id);return out}
function related(raw,ids){const map=objectMap(raw),out=new Set(ids),groups=new Set(),todo=[...ids];while(todo.length){const o=map.get(todo.pop())?.o;if(!o)continue;if(o.boardGroup)groups.add(o.boardGroup);const stack=[o];while(stack.length){const v=stack.pop();if(!v||typeof v!=='object')continue;for(const [k,val] of Object.entries(v)){if((k==='$id'||k==='graphId'||k==='mb86PlaneId')&&map.has(val)&&!out.has(val)){out.add(val);todo.push(val)}if(val&&typeof val==='object')stack.push(val)}}}return {ids:out,groups}}
// Pages added at the end by one side only are a change of that side. Any other difference in pages is a conflict.
function alignPages(b,l,r){
 const n=b.pages.length,longer=l.pages.length>n?l:r,other=longer===l?r:l;
 if(l.pages.length===n&&r.pages.length===n)return true;
 if(longer.pages.length<n||other.pages.length!==n)return false;
 const home=new Map();longer.pages.forEach((page,i)=>page.forEach(o=>home.set(o._id,i)));
 if(b.pages.some((page,i)=>page.some(o=>home.has(o._id)&&home.get(o._id)!==i)))return false;
 while(b.pages.length<longer.pages.length){b.pages.push([]);other.pages.push([])}
 return true;
}
// The teacher may put a past lesson away or bring it back while somebody writes on another page. The same step is taken in
// the base and in this side's copy, so it is no conflict. A page that this side has changed as well is never dropped: that is a conflict, null.
function followPages(b,l,r){
 const at=(page,d)=>{const ids=new Set(page.map(o=>o._id));return d.pages.findIndex(p=>p.some(o=>ids.has(o._id)))},plan=d=>d.lessonV4?.pages;
 const kept=()=>b.pages.every((page,i)=>!page.length||at(page,r)===i);
 if(b.pages.length<=r.pages.length&&b.pages.every((page,i)=>!page.length||[i,-1].includes(at(page,r))))return false;
 if([b,l,r].some(d=>!Array.isArray(plan(d))||plan(d).length!==d.pages.length)||b.pages.length!==l.pages.length||!b.pages.every((page,i)=>!page.length||at(page,l)===i))return false;
 for(let i=b.pages.length-1;i>=0;i--)if(b.pages[i].length&&at(b.pages[i],r)<0){
  if(!same(b.pages[i],l.pages[i]))return null;
  for(const d of [b,l]){d.pages.splice(i,1);plan(d).splice(i,1)}
 }
 r.pages.forEach((page,i)=>{if(page.length&&i<=b.pages.length&&at(page,b)<0&&b.pages.length<r.pages.length&&at(page,l)<0)for(const d of [b,l]){d.pages.splice(i,0,structuredClone(page));plan(d).splice(i,0,structuredClone(plan(r)[i]))}});
 return b.pages.length===r.pages.length&&kept()||null;
}
function mergeBoards(base,local,remote){
 const b=JSON.parse(base),l=JSON.parse(local),r=JSON.parse(remote);
 const followed=followPages(b,l,r);if(followed===null)return null;
 if(followed){base=JSON.stringify(b);local=JSON.stringify(l)}
 if(!alignPages(b,l,r))return null;
 const meta=d=>Object.fromEntries(Object.entries(d).filter(([k])=>k!=='pages'&&k!=='pi'&&k!=='imgs'));
 // The lesson plan may change on one side, or in the same way on both.
 if(!same(meta(l),meta(r))&&!same(meta(b),meta(l))&&!same(meta(b),meta(r)))return null;
 const plan=same(meta(b),meta(r))?meta(l):meta(r);
 const photos={...r.imgs};for(const [id,v] of Object.entries(l.imgs||{})){if(photos[id]!==undefined&&photos[id]!==v)return null;photos[id]=v}
 const bm=objectMap(base),lm=objectMap(local),rm=objectMap(remote),lc=changes(base,local),rc=changes(base,remote);
 // A move, insertion between existing objects or layer reorder is not an independent edit.
 for(const side of [l,r])for(let i=0;i<b.pages.length;i++){const ids=side.pages[i].map(o=>o._id),old=b.pages[i].map(o=>o._id),idSet=new Set(ids);if(!same(ids.filter(id=>bm.has(id)),old.filter(id=>idSet.has(id))))return null;let added=false;for(const id of ids){if(!bm.has(id))added=true;else if(added)return null}}
 for(const id of lc)if(rc.has(id)&&!same(lm.get(id),rm.get(id)))return null;
 const onlyL=new Set([...lc].filter(id=>!rc.has(id))),onlyR=new Set([...rc].filter(id=>!lc.has(id)));
 // Explicit references and known numeric links, plus grouped objects, are conservative conflict boundaries.
 for(const left of [base,local])for(const right of [base,remote]){const a=related(left,onlyL),z=related(right,onlyR);if([...onlyL].some(id=>z.ids.has(id))||[...onlyR].some(id=>a.ids.has(id))||[...a.groups].some(g=>z.groups.has(g)))return null}
 for(let i=0;i<r.pages.length;i++){r.pages[i]=r.pages[i].filter(o=>!onlyL.has(o._id)||lm.has(o._id)).map(o=>onlyL.has(o._id)?lm.get(o._id).o:o);for(const o of l.pages[i])if(onlyL.has(o._id)&&!rm.has(o._id))r.pages[i].push(o)}
 if(b.imgs||l.imgs||r.imgs){r.imgs={};for(const o of r.pages.flat())if(o.type==='img'&&photos[o.iid]!==undefined)r.imgs[o.iid]=photos[o.iid]}
 const raw=JSON.stringify({pi:r.pi,pages:r.pages,...plan,...(r.imgs?{imgs:r.imgs}:{})});try{validateBoard(raw)}catch{return null}return size(raw)<=MAX_BOARD?raw:null;
}

 try{validateBoard(base);validateBoard(local);validateBoard(remote);return mergeBoards(base,local,remote)}catch{return null}
}
// The board as the server keeps it. A server without photo storage receives the former, whole form.
function boardNow(){return roomStore&&bridge().shared?bridge().shared():bridge().read()}
function finishMerged(raw,remote,rev){
 const current=canonical(boardNow()),server=checked(remote);
 if(current===raw||current===server)return accept(server,rev);
 const merged=roomRebase(raw,current,server);
 if(!merged)return false;
 // Lines that do not fit yet stay here; the next writing tells whether there is room.
 if(!putFromRoom(checked(merged,Infinity),server,()=>{baseline=server}))return false;
 revision=rev;settleInk();lastSent=null;conflicted=false;pushPending=true;
 paintSync('Очікують збереження локальні зміни.');return true;
}
async function writeLocal(local,old){const raw=checked(local);
 if(roomStore&&photos().refs(raw).some(ref=>!uploadedPhotos.has(ref))){
  if(!await sendPhotos(raw,old))return false;
  // Writing went on during the upload: take the board again, with its newest lines.
  if(!roomIdle()||canonical(boardNow())!==raw){pushPending=true;return false;}
 }
 pumpText();if(bridge().liveStroke?.()==null)finishInk();const written=inkDone;lastSent=raw;paintSync('Передавання змін…');let sent;try{sent=noteStore(await call('board-write',{...auth(),base:revision,raw,merge:true,packed:!!roomStore}))}catch(e){
  if(e.code!==424||!Array.isArray(e.missing)||old!==session)throw e;
  // The room has removed a photo that nobody showed any more. Send it again before the next attempt.
  for(const ref of e.missing)uploadedPhotos.delete(ref);lastSent=null;
  e.code=undefined;e.message='Передавання фото повториться';throw e;
 }
 if(old!==session||!inWorkspace())return false;if(!Number.isSafeInteger(sent.revision)||sent.revision<revision||(sent.merged===true&&typeof sent.raw!=='string'))throw Error('Сервер не підтвердив ревізію.');announceInk(written,sent.revision);if(sent.merged){if(!roomIdle()){pendingMerged={raw,remote:sent.raw,revision:sent.revision,room:session.room};pushPending=true;return false;}if(!finishMerged(raw,sent.raw,sent.revision)){conflict('Незалежні зміни об’єднано на сервері, але локальний стан змінився.');return false;}if(canonical(boardNow())===baseline)paintSync('Синхронізовано · незалежні зміни об’єднано · версія '+revision);renderLocks();return false;}revision=sent.revision;baseline=raw;lastSent=null;return true;}
async function tick(){if(syncBusy||stopped||!inWorkspace())return;syncBusy=true;const old=session;let retry=false,blocked=false,rejoined;try{
 if(navigator.onLine===false){paintSync('Немає мережі · локальні зміни залишаються на дошці.');return;}
 if(document.visibilityState==='hidden'||!bridge())return;
 const idle=roomIdle();if(pendingMerged){if(!idle){blocked=true;return;}const m=pendingMerged;pendingMerged=null;if(m.room!==session.room)return;if(!finishMerged(m.raw,m.remote,m.revision)){conflict('Незалежні зміни об’єднано на сервері, але локальний стан змінився.');return;}if(canonical(boardNow())===baseline)paintSync('Синхронізовано · незалежні зміни об’єднано · версія '+revision);renderLocks();}if(!idle&&canEdit&&baseline!==null){blocked=true;return;}
 if(idle&&canEdit&&baseline!==null&&roomStore&&bridge().hasInlineImages?.()){
  await bridge().storeImages();if(old!==session||!inWorkspace())return;
  if(!roomIdle()){blocked=true;return;}
 }
 const initialLocal=baseline===null&&idle?canonical(bridge().read()):null;
 if(idle&&baseline!==null){const current=canonical(boardNow());pumpText();if(current===baseline&&!ink&&!typed&&!turn)announceInk(inkDone,revision);if(!boardFull&&canWriteFirst({baseline,canEdit,mode:roomMode,conflicted,lastSent,local:current})){if(!await writeLocal(current,old))return;if(!roomIdle()||canonical(boardNow())!==baseline){pushPending=true;paintSync('Очікують збереження локальні зміни.');}else{paintSync('Синхронізовано · версія '+revision);if(sharedView)pushPending=true}renderLocks();return;}}
 const readModeVersion=modeVersion;
 const d=noteStore(await call('board-read',{...auth(),known:baseline===null?undefined:revision,packed:true}));if(old!==session||!inWorkspace())return;
 if(modeVersion!==readModeVersion){pushPending=true;return;}updatePolicy(d);if(!roomIdle()||(baseline===null&&initialLocal===null)){blocked=canEdit;return;}
 if(baseline===null){
  if(!d.raw){paintSync('Очікуємо на дошку вчителя.');return;}
  const local=canonical(boardNow()),remote=checked(d.raw);
  if(local===remote){baseline=local;revision=d.revision;conflicted=false;}
  else if(!conflicted){
   const safe=canonical(bridge().read())===initialLocal&&await mayRestoreSnapshot(old.room,local,d.revision);
   if(old!==session||!inWorkspace()||!roomIdle()||modeVersion!==readModeVersion){blocked=true;return;}
   if(!safe||canonical(boardNow())!==local){conflict('Є локальна копія дошки, яка відрізняється від серверної.');return;}
   if(!accept(d.raw,d.revision))return;
  }
  if(!conflicted&&sharedView&&session.role==='owner'){
   if(presenterView)goWhereShown();
   else if(presenterPage>0)bridge().goPage(presenterPage);
  }
 }
 if(conflicted)return;
 let local=canonical(boardNow());
 if(d.revision!==revision){if(!d.raw)throw Error('Не отримано дошку вчителя. Спробуйте ще раз.');const remote=checked(d.raw);if(local===remote){revision=d.revision;baseline=local;lastSent=null;}else if(lastSent&&remote===lastSent){revision=d.revision;baseline=lastSent;lastSent=null;}else if(local!==baseline){/* keep original base; server may merge independent changes */if(boardFull&&finishMerged(baseline,remote,d.revision))local=canonical(boardNow())}else{if(!accept(remote,d.revision))return;local=baseline;}}
 if(local!==baseline&&!canEdit){conflict('Редагування вимкнено. Локальні зміни збережено.');return;}
 if(local!==baseline&&!await writeLocal(local,old))return;
 if(sharedView&&baseline!==null&&!conflicted&&bridge().idle()){
  if(session.role==='owner')await leadPupils(old);
  else{
   const moving=liveView&&liveView.page===presenterPage&&liveView.revision===revision&&performance.now()<liveView.until;
   followTeacher(moving?liveView.view:presenterView);
  }
  if(old!==session)return;
 }
 if(!bridge().idle()||canonical(boardNow())!==baseline){paintSync('Очікують збереження локальні зміни.');pushPending=true;}else{boardFull='';paintSync('Синхронізовано · версія '+revision+(canEdit?'':' · лише перегляд'))}renderLocks();
 }catch(e){if(old!==session)return;if(e.code===423)conflict(e.message);else if(e.code===409)conflict('Неможливо безпечно об’єднати зміни: спільний об’єкт, залежність або недоступна базова версія.');else if(e.code===403&&(rejoined=await rejoinLasting(old))!==false){if(rejoined)pushPending=true;else{retry=true;paintSync('Зв’язок втрачено · локальні зміни не видалено.');}}else if(e.code===403||e.code===410){stopped=true;save(null);render();paintSync('Доступ до дошки завершено. Локальна копія залишилася.');if(old.permanent&&e.code===403)void window.mbDialogs.alert('Доступ до цієї дошки завершено. Щоб увійти знову, відкрийте посилання від учителя.');}else {retry=!e.code||e.code===429||e.code>=500;if(e.code===413)boardFull=e.message;paintSync((e.message||'Зв’язок втрачено')+' · локальні зміни не видалено.');}}finally{if(old===session&&!stopped&&!retry){void rememberSyncedSnapshot();void preloadPhotos();}settleInk();syncBusy=false;tick.backoff=retry?Math.min(30000,Math.max(5000,(tick.backoff||0)*2)):0;tick.retryAt=retry?Date.now()+tick.backoff:0;const next=syncDelay(liveReady,pushPending,tick.backoff,blocked);pushPending=false;scheduleSync(next)}}
window.addEventListener('offline',()=>{if(!inWorkspace()||stopped)return;stopLive();if(!conflicted)paintSync('Немає мережі · локальні зміни залишаються на дошці.');});
window.addEventListener('online',()=>{if(!inWorkspace()||stopped)return;tick.backoff=0;tick.retryAt=0;requestSync();startLive();});
function installParticipantStyle(){
 if(document.getElementById('mb-participant-style'))return;
 const css=document.createElement('style');css.id='mb-participant-style';
 css.textContent=`
 body.mb-rm-docked{
  --rm-width:clamp(220px,21vw,312px);--rm-gap:6px;--rm-left:calc(var(--lk-offset,0px) + var(--rm-width) + 2 * var(--rm-gap));
  --rm-space:calc(100vw - var(--rm-left) - 22px)
 }
 @media(max-width:840px){body.mb-rm-docked{--rm-width:clamp(172px,25vw,210px);--rm-gap:4px}}
 @media(max-width:580px){body.mb-rm-docked{--rm-width:clamp(126px,36vw,168px);--rm-gap:3px}}
 body.mb-rm-docked.mb-rm-mini{--rm-width:50px}
 html body.mb-rm-docked #wrap#wrap#wrap{margin-left:var(--rm-left)!important;width:auto!important;min-width:0!important;align-self:stretch!important}
 html body.mb-rm-docked.mb-rm-docked #mb311-sync-badge,html body.mb-rm-docked.mb-rm-docked #mb-room-participant,html body.mb-rm-docked.mb-rm-docked #mb-room-write-feedback{
  max-width:var(--rm-space)!important;min-width:0;box-sizing:border-box;white-space:normal;overflow-wrap:anywhere
 }
 html body.mb-rm-docked #mb311-sync-badge,html body.mb-rm-docked>#mb-room-access{bottom:var(--rm-bottom)}
 html body.mb-rm-docked.mb-rm-docked:has(>#mb-room-access) #mb311-sync-badge{max-width:calc(var(--rm-space) - 52px)!important}
 html body.mb-rm-docked.mb-rm-small:has(>#mb-room-access) #mb311-sync-badge{max-width:var(--rm-space)!important;right:12px;bottom:calc(var(--rm-bottom) + 49px)}
 html body.mb-rm-docked.mb-rm-docked :is(#mb-room-participant,#mb-room-places){bottom:calc(var(--rm-bottom) + var(--rm-sync,40px) + 7px)}
 html body.mb-rm-docked.mb-rm-tight #wrap#wrap :is(#mb18-page-pill,#view-controls){
  width:calc(100% - 10px)!important;left:5px!important;right:auto!important;gap:2px!important;box-sizing:border-box!important
 }
 html body.mb-rm-docked.mb-rm-tight #wrap#wrap #view-controls{bottom:54px!important}
 html body.mb-rm-docked.mb-rm-tight #wrap#wrap :is(#mb18-page-pill,#view-controls)>button{
  flex:1 1 0!important;min-width:0!important;overflow:hidden
 }
 html body.mb-rm-docked.mb-rm-tight #wrap#wrap #view-controls [data-view-zoom]{flex:1.6 1 0!important}
 html body.mb-rm-docked.mb-rm-tight #wrap#wrap #mb18-page-count{display:block!important;flex:1.4 1 0!important;overflow:hidden}
 html body.mb-rm-docked.mb-rm-small #wrap#wrap #view-controls [data-view-zoom],
 html body.mb-rm-docked.mb-rm-small #wrap#wrap #mb18-page-count{display:none!important}
 html body.mb-rm-docked.mb-rm-small #mb-room-participant{flex-direction:column}
 html body.mb-rm-docked.mb-rm-small #mb-room-participant button{max-width:100%!important}
 html body.mb-rm-docked:not(.mb-rm-mini)>#mb-room-waiting{display:none}
 html body.mb-rm-mini>#mb-room-waiting{left:calc((100vw + var(--rm-left))/2);max-width:var(--rm-space);white-space:normal;box-sizing:border-box}
 #mb-room-panel{
  position:fixed;left:calc(var(--lk-offset,0px) + var(--rm-gap));z-index:4;box-sizing:border-box;width:var(--rm-width);
  display:flex;flex-direction:column;gap:8px;padding:8px;overflow:auto;scrollbar-width:thin;
  font:500 14px/1.35 system-ui,sans-serif;background:#15181f;color:#f5f6fb;border:1px solid #343943;border-radius:12px;overflow-wrap:anywhere
 }
 #mb-room-panel header{display:flex;align-items:center;gap:4px;flex:none}
 #mb-room-panel header strong{flex:1;font-size:15px}
 #mb-room-panel button{
  display:block;margin:0;padding:7px 6px;box-sizing:border-box;width:100%;height:auto;min-width:0;min-height:34px;
  background:#292e38;color:#f5f6fb;border:1px solid #444c59;border-radius:8px;font:650 13px/1.25 system-ui;white-space:normal;cursor:pointer
 }
 #mb-room-panel header button{flex:0 0 32px;width:32px;padding:0;font-size:22px}
 #mb-room-panel :is([data-grant="editor"],[data-tools]>button:first-child){color:#211c0e;background:#ffe27a;border-color:#ffe27a}
 #mb-room-panel [data-grant="reject"]{color:#ffbcbf}
 #mb-room-panel :is([data-protected-layers],[data-poll])[hidden]{display:none}
 #mb-room-panel button:hover{filter:brightness(1.13)}
 #mb-room-panel button:focus-visible{outline:2px solid var(--mm-focus,#a5b4fc);outline-offset:-2px}
 #mb-room-panel #mb-room-list{flex:1 1 auto;min-height:64px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
 #mb-room-panel ul,#mb-room-panel [data-tools]{display:grid;gap:6px;padding:0;margin:0;list-style:none}
 #mb-room-panel [data-mode-choices]{display:grid;gap:4px}
 #mb-room-panel [data-set-mode]{display:flex;align-items:center;justify-content:space-between;gap:6px;text-align:left}
 #mb-room-panel [data-set-mode][aria-pressed="true"]{color:#211c0e;background:#ffe27a;border-color:#ffe27a}
 #mb-room-panel [data-set-mode] small{font-size:12px;white-space:nowrap}
 #mb-room-panel [data-allow-roam]{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 6px;width:100%;margin-top:6px;text-align:left}
 #mb-room-panel [data-allow-roam][hidden]{display:none}
 #mb-room-panel [data-allow-roam] small{font-size:12px}
 #mb-room-panel [data-allow-roam][aria-checked="false"] small{color:#ffe27a}
 #mb-room-panel [data-mode-hint]{margin:7px 0 10px;font-size:13px;color:#cbd1dc}
 #mb-room-panel li{display:grid;gap:5px;padding:9px;background:#222731;border:1px solid #383f4b;border-radius:10px;min-width:0}
 #mb-room-panel li strong:before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:#9099a7;margin-right:6px}
 body:not(:has(#mb310-rooms [data-cursor-names]:not(:checked),#mb-livekit-panel[data-starting-share],#mb-livekit-panel [data-share][aria-pressed="true"])) #mb-room-panel [data-private-name]~[data-number]{display:none}
 #mb-room-panel li strong [data-rename]{display:inline-block;min-height:28px;width:28px;padding:0;margin-left:6px;background:none;border:0}
 #mb-room-panel li[data-online] strong:before{background:#60e3ad}
 #mb-room-panel li[data-waiting]{border-color:#ffe27a}
 #mb-room-panel li span,#mb-room-panel [data-count]{font-size:13px;color:#cbd1dc}
 #mb-room-panel [data-waiting] span,#mb-room-panel [data-message]{color:#ffe27a}
 #mb-room-panel :is([data-count],[data-message]):not(:empty){margin:8px 0}
 body:has(#mb310-rooms [data-cursor-names]:not(:checked),#mb-livekit-panel[data-starting-share],#mb-livekit-panel [data-share][aria-pressed="true"]) #mb-room-panel [data-private-name]{display:none}
 body:has(#mb310-rooms [data-cursor-names]:not(:checked),#mb-livekit-panel[data-starting-share],#mb-livekit-panel [data-share][aria-pressed="true"]) #mb-room-places [data-private-name]{display:none}
 body:has(#mb310-rooms [data-cursor-names]:not(:checked),#mb-livekit-panel[data-starting-share],#mb-livekit-panel [data-share][aria-pressed="true"]) #mb-room-places [data-public-name]{display:inline}
 body.mb-rm-mini #mb-room-panel header{flex-direction:column}
 body.mb-rm-mini #mb-room-panel :is(header strong,#mb-room-list,[data-manage]){display:none}
 @media(max-width:840px){
  #mb-room-panel{padding:5px;gap:5px;font-size:13px}
  #mb-room-panel header{flex-wrap:wrap;justify-content:space-between}
  #mb-room-panel header strong{font-size:13px}
  #mb-room-panel li{padding:6px}
  #mb-room-panel button,#mb-room-panel li span,#mb-room-panel [data-count]{font-size:12px}
 }
 @media(max-width:580px){
  #mb-room-panel [data-set-mode] small{display:none}
  #mb-room-panel header strong{flex-basis:100%;text-align:center}
  html body.mb-rm-docked #mb311-sync-badge,html body.mb-rm-docked #mb-room-participant button,html body.mb-rm-mini>#mb-room-waiting{font-size:12px;line-height:1.25;padding:6px}
  html body.mb-rm-docked #mb-room-participant [data-ask-write]{max-width:60%;white-space:normal}
  html body.mb-rm-docked #wrap :is(#mb18-page-pill,#view-controls){overflow-x:auto;overflow-y:hidden;scrollbar-width:none;justify-content:flex-start}
  html body.mb-rm-docked #wrap #view-controls [data-view-fit]::after{content:"⛶";font:600 18px system-ui}
 }
 #mb-room-participant{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:5px;position:fixed;right:12px;bottom:calc(113px + var(--mb-lift,0px));max-width:calc(100vw - 24px);z-index:1001}
 #mb-room-participant button{margin:0;padding:7px 10px;min-height:40px;min-width:0;font:650 13px system-ui;background:var(--panel,#fff);color:var(--ink,#151525);border:1px solid var(--line,#8f98a4);border-radius:9px;box-shadow:0 2px 8px #070a1c26;cursor:pointer}
 #mb-room-participant [data-my-name]{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46vw}
 #mb-room-participant [data-ask-write]{flex-shrink:0;background:#ffe27a;color:#211b0e;border-color:#dec150}
 #mb-room-participant :is([data-hand],[data-roam]){flex-shrink:0}
 #mb-room-participant [data-hand][aria-pressed=true]{background:#ffe27a;color:#211b0e;border-color:#dec150}
 #mb-room-participant [data-more-mine]{display:none;min-width:44px;font-size:20px;line-height:1}
 body.mb1708-mobile #mb-room-participant [data-more-mine]{display:block}
 body.mb1708-mobile #mb-room-participant:not([data-open])>:is([data-my-name],[data-ask-write],[data-roam]:not([data-back])){display:none}
 body.mb1708-mobile:has(#mb-room-participant:not([data-open])) #mb311-sync-badge:is([data-calm],[data-busy]){display:none}
 body.mb1708-mobile:not(.mb-rm-docked,.mb-lk-docked):has(#mb311-sync-badge:is([data-calm],[data-busy])) #mb-room-participant:not([data-open]){bottom:calc(65px + var(--mb-lift,0px))}
 #mb-room-hands{position:fixed;left:12px;bottom:calc(113px + var(--mb-lift,0px));z-index:1001;display:flex;flex-direction:column;align-items:flex-start;gap:5px;max-height:40vh;overflow:auto}
 #mb-room-handed{position:absolute;left:12px;top:12px;z-index:18;display:flex;flex-direction:column;align-items:flex-start;gap:5px;max-width:calc(100% - 24px)}
 #mb-room-handed [data-grade]{display:flex;gap:4px;max-width:100%}#mb-room-handed [data-grade] button{background:#24304d;border-color:#5a6b95}
 #mb-room-handed button{margin:0;padding:7px 12px;min-height:40px;max-width:min(340px,100%);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:700 14px system-ui;background:#1f7a52;color:#fff;border:1px solid #37a876;border-radius:9px;box-shadow:0 2px 8px #070a1c26;cursor:pointer}
 #mb-room-hands button{margin:0;padding:7px 12px;min-height:40px;max-width:46vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:700 14px system-ui;background:#ffe27a;color:#211b0e;border:1px solid #dec150;border-radius:9px;box-shadow:0 2px 8px #070a1c26;cursor:pointer}
 #mb-room-participant [hidden]{display:none!important}
 #mb-room-places{position:fixed;right:12px;bottom:calc(113px + var(--mb-lift,0px));z-index:1001;display:flex;flex-direction:column;align-items:flex-end;gap:5px;max-width:calc(100vw - 24px)}
 #mb-room-places button{display:flex;align-items:center;gap:6px;margin:0;padding:7px 12px;min-height:40px;max-width:min(280px,60vw);box-sizing:border-box;font:700 14px system-ui;white-space:nowrap;background:linear-gradient(var(--mm-fill,#654db5),var(--mm-fill,#654db5)),var(--panel,#fff);color:#fff;border:1px solid #ffffff40;border-radius:9px;box-shadow:0 2px 8px #070a1c26;cursor:pointer}
 #mb-room-places [data-place=back]{background:var(--panel,#fff);color:var(--ink,#151525);border-color:var(--line,#8f98a4)}
 #mb-room-places button:focus-visible{outline:2px solid var(--mm-focus,#a5b4fc);outline-offset:2px}
 #mb-room-places bdi{overflow:hidden;text-overflow:ellipsis}
 #mb-room-places span{flex:none;font-weight:500}
 #mb-room-places p{margin:0;padding:8px 11px;font:600 13px/1.35 system-ui;background:var(--panel,#fff);color:var(--ink,#151525);border:1px solid var(--line,#8f98a4);border-radius:9px}
 #mb-room-places [data-public-name]{display:none}
 #mb-room-panel :is([data-visit],[data-where])[hidden]{display:none}
 #mb-room-call{position:fixed;z-index:1003;top:max(76px,18dvh);left:50%;transform:translateX(-50%);display:grid;gap:8px;width:max-content;max-width:calc(100vw - 24px);box-sizing:border-box}
@media(max-width:700px){#mb-room-call{top:max(170px,24dvh)}}
 #mb-room-call>div{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;padding:12px 14px;background:var(--panel,#fff);color:var(--ink,#151525);border:2px solid #1f8a5b;border-radius:14px;box-shadow:0 6px 26px #070a1c59;font:600 16px/1.3 system-ui,sans-serif}
 #mb-room-call button{margin:0;min-height:46px;padding:8px 18px;border:1px solid var(--line,#8f98a4);border-radius:10px;background:transparent;color:inherit;font:700 16px system-ui;cursor:pointer}
 #mb-room-call [data-call-enter]{background:#1f8a5b;border-color:#1f8a5b;color:#fff}
 #mb-room-call button:focus-visible{outline:3px solid var(--accent,#a5b4fc);outline-offset:2px}
 #mb-room-call button:disabled{opacity:.6}
 #mb-room-poll{position:fixed;z-index:1002;right:12px;box-sizing:border-box;padding:10px 12px;overflow:auto;background:var(--panel,#fff);color:var(--ink,#151525);border:1px solid var(--line,#8f98a4);border-radius:12px;box-shadow:0 4px 18px #070a1c40;font:500 14px/1.35 system-ui,sans-serif}
 #mb-room-poll[data-role=owner]{width:min(270px,calc(100vw - var(--poll-left,8px) - 12px));max-height:min(480px,62dvh)}
 #mb-room-poll[data-role=pupil]{left:var(--poll-left,8px);width:auto;max-width:440px;margin-left:auto}
 #mb-room-poll header{display:flex;align-items:center;justify-content:space-between;min-height:30px}
 #mb-room-poll :is(p,small){margin:4px 0 6px;overflow-wrap:anywhere}
 #mb-room-poll small{display:block;font-size:13px}
 #mb-room-poll button{margin:0;box-sizing:border-box;min-height:40px;padding:6px 10px;border:1px solid var(--line,#8f98a4);border-radius:9px;background:transparent;color:inherit;font:650 14px/1.2 system-ui;cursor:pointer}
 #mb-room-poll button:focus-visible{outline:2px solid var(--accent,#a5b4fc);outline-offset:2px}
 #mb-room-poll header button{width:36px;min-height:34px;padding:0;border:0;font-size:22px}
 #mb-room-poll[data-role=owner] [data-letters]{display:grid;gap:5px}
 #mb-room-poll[data-role=owner] [data-letters] small{margin:-1px 0 5px 11px}
 #mb-room-poll[data-role=owner] [data-letter]{display:flex;align-items:center;gap:9px;width:100%;text-align:left}
 #mb-room-poll[data-role=owner] [data-letter] b{min-width:20px;font-size:16px;white-space:nowrap}
 #mb-room-poll i{flex:1;height:10px;border-radius:5px;background:linear-gradient(var(--mm-fill,#654db5),var(--mm-fill,#654db5)) 0/var(--part,0%) 100% no-repeat,#8f98a433}
 #mb-room-poll [aria-pressed=true]{background:#ffe27a;color:#211b0e;border-color:#dec150}
 #mb-room-poll [data-actions]{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
 #mb-room-poll [data-again]{flex:1;background:#ffe27a;color:#211b0e;border-color:#dec150}
 #mb-room-poll[data-role=pupil] [data-letters]{display:flex;gap:7px}
 #mb-room-poll[data-role=pupil] [data-letter]{flex:1 1 0;min-width:0;min-height:54px;font-size:21px;font-weight:750}
 #mb-room-poll[data-role=pupil] [data-letter]:disabled{opacity:1;cursor:default}
 #mb-room-poll[data-role=pupil] [data-letter] small{margin:2px 0 0;font-size:12px}
 #mb-room-poll[data-role=pupil] [data-right]{background:#1f8a5b;color:#fff;border-color:#1f8a5b}
 #mb-room-poll [role=alert]{font-weight:700}
 body:has(#mb310-rooms [data-cursor-names]:not(:checked),#mb-livekit-panel[data-starting-share],#mb-livekit-panel [data-share][aria-pressed="true"]) #mb-room-poll [data-names]{display:none}
 /* While the teacher shows the screen, the course of an open vote stays hidden from the pupils. */
 body:has(#mb-livekit-panel[data-starting-share],#mb-livekit-panel [data-share][aria-pressed="true"]) #mb-room-poll[data-open] :is(i,[data-tally]){visibility:hidden}
 #mb-room-stopped{position:absolute;z-index:60;top:10px;left:50%;transform:translateX(-50%);width:max-content;max-width:min(560px,calc(100% - 20px));box-sizing:border-box;padding:12px 14px;background:var(--panel,#fff);color:var(--ink,#151525);border:1px solid var(--line,#8f98a4);border-left:4px solid #efc336;border-radius:11px;box-shadow:0 6px 22px #070a1c55;font:600 15px/1.4 system-ui}
 body:is(.lesson-presenting,.mb939-classroom,.mb128-student-mode) #mb-room-stopped[data-kind=space],body:has(#mb-livekit-panel[data-starting-share],#mb-livekit-panel [data-share][aria-pressed="true"]) #mb-room-stopped[data-kind=space]{display:none}
 #mb-room-stopped p{margin:0 0 10px}#mb-room-stopped div{display:flex;flex-wrap:wrap;gap:8px}
 #mb-room-stopped button{min-height:42px;padding:8px 13px;border:1px solid var(--line,#8f98a4);border-radius:9px;background:transparent;color:inherit;font:inherit;cursor:pointer}
 #mb-room-stopped [data-update]{background:var(--mm-fill,#654db5);border-color:var(--mm-fill,#654db5);color:#fff}#mb-room-stopped button:disabled{opacity:.6}#mb-room-stopped [hidden]{display:none}
 #mb-room-write-feedback{position:absolute;right:0;bottom:calc(100% + 7px);width:max-content;max-width:min(330px,calc(100vw - 24px));box-sizing:border-box;pointer-events:none;font:600 14px/1.4 system-ui}
 #mb-room-write-feedback:not(:empty){background:var(--panel,#fff);color:var(--ink,#151525);padding:9px 12px;border:1px solid var(--line,#8f98a4);border-left:4px solid #efc336;border-radius:9px;box-shadow:0 2px 8px #070a1c26}
 #mb312-cursors .mb312-cursor span{display:flex;align-items:center;max-width:min(230px,65vw)}
 #mb312-cursors [data-cursor-alias]{display:none;overflow:hidden;text-overflow:ellipsis;margin-right:5px;font-weight:800}
 body:not(:has(#mb310-rooms [data-cursor-names]:not(:checked),#mb-livekit-panel[data-starting-share],#mb-livekit-panel [data-share][aria-pressed="true"])) #mb312-cursors [data-cursor-alias]:not(:empty){display:block}
 #mb312-cursors [data-cursor-label]{flex:none}
 #mb311-sync-badge{overflow-wrap:anywhere}
 #mb311-sync-badge[data-calm]{background:var(--panel)!important;color:var(--ink)!important;border-color:var(--line)!important;font-weight:500!important}
 `;
 document.head.append(css);
}
// The teacher's own Drive gets a copy of the shared board under the name of the pupil or group, about once a minute.
let copied=null,copyAt=0,copying=null,copyText='',copyError='',copiedAt=0,copyFile='';
const copyAllowed=()=>inWorkspace()&&session?.role==='owner'&&(session.kind||'standard')==='standard'&&!!session.label;
function paintCopy(){const el=dialog?.querySelector('[data-drive-copy]');if(el){el.textContent=copyText;el.hidden=!copyText}window.mbSharedDrive?.changed?.()}
// asked: the teacher pressed the button, so an unchanged or empty board is saved as well.
function copyToDrive(now=false,asked=false){
 if(copying)return copying;
 const current=session,raw=baseline,drive=window.mbSharedDrive;
 if(!copyAllowed()||raw===null||conflicted||!asked&&(raw===copied||!now&&Date.now()-copyAt<60000))return Promise.resolve();
 if(!asked&&!JSON.parse(raw).pages.some(p=>p.length))return Promise.resolve();
 if(!drive?.ready()){copyText='Копія на Google Диску: немає доступу до Диска.';paintCopy();return Promise.resolve();}
 copyAt=Date.now();
 copying=(async()=>{
  const whole=photos()?await photos().whole(raw):raw;
  copyFile=await drive.save({key:(await snapshotFingerprint(current.room)).slice(0,32),name:current.label,raw:whole,once:!current.permanent});
  copied=raw;copyError='';copiedAt=Date.now();copyText='Копія на Google Диску, папка MathBoard: '+new Date().toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'});
 })().catch(e=>{copyError=e.message||'Немає зв’язку з Google Диском.';copyText='Копію на Google Диску не оновлено. '+copyError}).finally(()=>{copying=null;paintCopy()});
 paintCopy();
 return copying;
}
window.mbRoomCopy=Object.freeze({
 available:copyAllowed,
 state:()=>({saving:!!copying,error:copyError,at:copiedAt,pending:baseline!==null&&baseline!==copied&&JSON.parse(baseline).pages.some(p=>p.length)}),
 // Saves what is on the screen: the last lines first go to the server, as the copy is made from the confirmed board.
 async save(){
  await copying;
  const until=Date.now()+15000;
  while(baseline===null||canonical(boardNow())!==baseline){
   if(conflicted||stopped)throw Error('Спочатку відновіть зв’язок зі спільною дошкою.');
   if(Date.now()>until)throw Error('Спільна дошка ще не передала останні зміни на сервер. Перевірте інтернет.');
   requestSync();await new Promise(r=>setTimeout(r,250));
  }
  await copying;await copyToDrive(true,true);
  if(copyError)throw Error(copyError);
  return copyFile;
 }
});
// Before the board is left or erased its last lines get a few seconds to reach the Drive.
const lastCopy=async()=>{await copying;await copyToDrive(true)};
const copyBeforeLeaving=()=>Promise.race([lastCopy(),new Promise(r=>setTimeout(r,6000))]);
function startRoomBoard(){if(session?.role==='owner')setInterval(()=>void copyToDrive(),10000);if(session?.role==='owner'&&session.permanent&&session.sid&&!ownLasting())rememberOwn(session.room,session.sid,session.label);if(session?.role==='owner'&&!session.permanent){rememberOnce(session);setTimeout(paintStopped,Math.max(0,session.expires-onceWarning-Date.now())+500)}paintSync('Підключення до спільної дошки…');scheduleSync(100);startLive();installRoomVideo();void bringPages().then(()=>{void openVideoNext();welcomeTeacher()})}
// The save badge and the buttons above it stay clear of the page buttons, also when the strip of pages is open below them.
function liftFloats(){
 const box=selector=>document.querySelector(selector)?.getBoundingClientRect();
 const pill=box('#mb18-page-pill'),wrap=box('#wrap');if(!wrap)return;
 const taken=pill?.height?innerHeight-pill.top+7-65:innerHeight-wrap.bottom-12;
 document.body.style.setProperty('--mb-lift',Math.max(0,Math.ceil(taken))+'px');placePoll();
}
function watchFloats(){
 window.addEventListener('resize',liftFloats);liftFloats();
 if(typeof ResizeObserver==='undefined')return;
 const observer=new ResizeObserver(liftFloats),seen=new Set();
 const observe=()=>{for(const id of ['wrap','page-strip','mb18-page-pill']){const node=document.getElementById(id);if(node&&!seen.has(id)){seen.add(id);observer.observe(node)}}return seen.size===3};
 let tries=0;if(!observe()){const timer=setInterval(()=>{if(observe()||++tries>100)clearInterval(timer)},100)}
}
function bootSync(){if(!new URLSearchParams(location.search).has('mbOnlineRoom'))return;window.mb309Cloud?.detach('Спільна дошка не записується у Drive.');badge=document.createElement('button');badge.id='mb311-sync-badge';badge.type='button';badge.onclick=open;document.body.append(badge);installParticipantStyle();watchFloats();if(inWorkspace())startRoomBoard();else if(lastingCode()&&endpoint())joinLasting();else{stopped=true;paintSync('Цю вкладку від’єднано від спільної дошки.');if(ownLasting()&&teacherActive())void returnToOwn().catch(()=>{})}}
// v312: WebSocket carries revision hints and transient cursor positions. HTTP CAS is authoritative.
let socket=null,liveTimer=null,heartbeat=null,connectTimeout=null,connecting=false,liveEpoch=0,liveReady=false,pushPending=false,shareCursor=true,cursorShown=false,lastCursor=0,overlay=null,frame=0,lastPong=0;
const cursors=new Map(),colors=['#FFE27A','#8CC8FF','#8EE6C5','#C5B8FF','#FFBF8A','#A8DEFF','#C5E792','#E2D2A0'];
function paintLive(){const el=dialog?.querySelector('[data-live-status]');if(el){el.hidden=liveReady;el.textContent=liveReady?'':'Зв’язок повільніший: зміни з’являються із затримкою.'}}
function sendLive(data){if(liveReady&&socket?.readyState===1&&socket.bufferedAmount<4096){try{socket.send(JSON.stringify(data));return true}catch{}}return false}
function hideCursor(){if(cursorShown){sendLive({type:'cursor',hide:true});cursorShown=false}}
function clearCursors(){for(const c of cursors.values())c.el.remove();cursors.clear();if(frame)cancelAnimationFrame(frame);frame=0;if(overlay)overlay.hidden=true}
function stopLive(){liveEpoch++;clearTimeout(liveTimer);clearTimeout(connectTimeout);clearInterval(heartbeat);connecting=false;liveReady=false;cursorShown=false;resetPlaces();const ws=socket;socket=null;if(ws)try{ws.close()}catch{}clearCursors();resetInk();paintLive()}
function retryLive(){stopLive();if(inWorkspace()&&!stopped&&document.visibilityState!=='hidden')liveTimer=setTimeout(startLive,5000)}
function requestSync(){if(syncBusy)pushPending=true;else scheduleSync(60)}
// The presenter rectangle is room state. Sending it never creates a board revision.
function currentBoardView(){
 const v=bridge()?.presentationView?.();
 return v&&[v.x,v.y,v.w,v.h].every(Number.isFinite)&&Math.abs(v.x)<=1e7&&Math.abs(v.y)<=1e7&&v.w>=1&&v.h>=1&&v.w<=1e6&&v.h<=1e6?v:null;
}
function sameBoardView(a,b){return !!a&&!!b&&a.x===b.x&&a.y===b.y&&a.w===b.w&&a.h===b.h}
function resetPresentation(){
 if(viewTimer)clearTimeout(viewTimer);if(viewFrame)cancelAnimationFrame(viewFrame);
 viewTimer=viewFrame=viewAt=0;presenterView=liveView=lastSentView=null;
}
function presentingBoard(){
 return sharedView&&session?.role==='owner'&&baseline!==null&&!stopped&&!conflicted&&inWorkspace()&&!document.hidden;
}
function queueBoardView(e){
 if(!sharedView||stopped||!inWorkspace())return;
 if(e.type==='resize'&&session?.role!=='owner'){if(followPresenter)requestSync();return;}
 if(!presentingBoard()||viewFrame||e.type==='pointermove'&&!roomPointers.size)return;
 viewFrame=requestAnimationFrame(()=>{
  viewFrame=0;if(!presentingBoard())return;
  sameFrame();
  const view=frameOf(currentBoardView());if(!view||sameBoardView(view,lastSentView||presenterView))return;
  lastSentView=view;
  clearTimeout(viewTimer);
  viewTimer=setTimeout(()=>{viewTimer=0;if(presentingBoard())requestSync()},200);
  const now=performance.now();
  if(now-viewAt>=140&&bridge().cursorView().page===presenterPage&&sendLive({type:'presenter-view',page:presenterPage,revision,view}))viewAt=now;
 });
}
function receiveBoardView(d){
 if(!sharedView||session?.role==='owner'||stopped||conflicted||baseline===null||d.page!==presenterPage||d.revision!==revision||!d.view)return;
 liveView={page:d.page,revision,view:d.view,until:performance.now()+1200};
 comeBack();if(followPresenter&&roomIdle())followTeacher(d.view);
}
for(const event of ['wheel','pointermove','pointerup','keyup','resize'])window.addEventListener(event,queueBoardView,{capture:true,passive:true});
// Every pupil's page tells the teacher where that pupil is looking. The teacher sees who is elsewhere and goes there in one tap.
const places=new Map(),PLACE_STEP=1000,PLACE_SHOWN=4;
let placeAllowed=false,placeTimer=null,placeSent='',placeBack=null,placeNote='';
function startPlaces(allowed){placeAllowed=allowed;placeSent='';clearInterval(placeTimer);placeTimer=allowed?setInterval(stepPlace,PLACE_STEP):null}
function resetPlaces(){startPlaces(false);places.clear();paintPlaces()}
function stepPlace(){
 if(!inWorkspace()||stopped)return;
 if(session.role==='owner'){paintPlaces();return}
 if(!placeAllowed||baseline===null||conflicted)return;
 noticeLeaving();
 const follow=sharedView&&followPresenter,view=follow?null:currentBoardView();
 if(!follow&&!view)return;
 const message={type:'place',...(follow?{follow}:{page:bridge().cursorView().page,view})},mark=JSON.stringify(message);
 if(mark!==placeSent&&sendLive(message))placeSent=mark;
}
// The teacher's own page turn is noticed at once, not at the next step of the timer.
for(const type of ['pointerup','keyup'])window.addEventListener(type,()=>{if(placeTimer!==null&&session?.role==='owner')setTimeout(stepPlace,80)},{capture:true,passive:true});
function receivePlace(d){
 if(session?.role!=='owner'||!valid(d.id))return;
 if(d.gone===true)places.delete(d.id);
 else{
  const v=d.view,rect=v&&[v.x,v.y,v.w,v.h].every(Number.isFinite)&&v.w>=1&&v.h>=1;
  if(typeof d.label!=='string'||d.follow!==true&&(!rect||!Number.isInteger(d.page)||d.page<0||d.page>=100))return;
  places.set(d.id,{id:d.id,label:d.label.slice(0,40),alias:typeof d.alias==='string'?d.alias.slice(0,24):'',follow:d.follow===true,page:d.page,view:v});
 }
 paintPlaces();
}
// Near means that a good part of the smaller of the two views is visible in the other one.
function nearPlace(p,page,view){
 if(p.follow)return true;
 if(p.page!==page||!view)return p.page===page;
 const shared=(a,b,c,size)=>Math.max(0,Math.min(a[c]+a[size]/2,b[c]+b[size]/2)-Math.max(a[c]-a[size]/2,b[c]-b[size]/2));
 const x=shared(p.view,view,'x','w'),y=shared(p.view,view,'y','h');
 return x*y>=.25*Math.min(p.view.w*p.view.h,view.w*view.h);
}
// Is any pupil on this board now? The record of time begins with them (lesson-time.js).
window.mbRoomPupils=()=>inWorkspace()&&session.role==='owner'?places.size:0;
function placeAway(id){
 const p=places.get(id);
 return p&&!nearPlace(p,bridge().cursorView().page,currentBoardView())?p:null;
}
function placeName(p,page){return p.page===page?'інше місце':'стор. '+(p.page+1)}
function visitPlace(id){
 const p=places.get(id);if(!p||p.follow||session?.role!=='owner'||!inWorkspace())return;
 const from={page:bridge().cursorView().page,view:currentBoardView()};
 if(!bridge().visit?.(p.page,p.view)){placeNote='Завершіть дію на дошці й натисніть ще раз.';paintPlaces();return}
 // Going from one pupil to another keeps the way back to the teacher's own place.
 placeBack={...(placeBack||from),at:p.page};placeNote='';requestSync();paintPlaces();
}
function leavePlace(){
 const back=placeBack;if(!back)return;
 if(!bridge().visit?.(back.page,back.view,true)&&bridge().idle()===false){placeNote='Завершіть дію на дошці й натисніть ще раз.';paintPlaces();return}
 placeBack=null;placeNote='';requestSync();paintPlaces();
}
function paintPlaces(){
 let box=document.getElementById('mb-room-places');
 const owner=session?.role==='owner'&&inWorkspace()&&!stopped&&baseline!==null;
 if(!owner){box?.remove();placeBack=null;return}
 const page=bridge().cursorView().page,view=currentBoardView();
 // The way back is dropped once the teacher has turned the page or returned without it.
 if(placeBack&&(page!==placeBack.at||page===placeBack.page&&nearPlace(placeBack,page,view)))placeBack=null;
 const away=[...places.values()].filter(p=>!nearPlace(p,page,view));
 if(!away.length)placeNote='';
 roomDock?.updatePlaces();
 if(!away.length&&!placeBack){box?.remove();return}
 const mark=JSON.stringify([away.map(p=>[p.id,p.alias,p.label,placeName(p,page)]),placeBack&&[placeBack.page,page],placeNote,sharedView]);
 if(box?.dataset.mark===mark)return;
 installParticipantStyle();
 if(!box){box=document.createElement('div');box.id='mb-room-places';box.setAttribute('role','group');box.setAttribute('aria-label','Де працюють учні');document.body.append(box)}
 const focused=box.contains(document.activeElement)?document.activeElement.dataset.place:'';
 box.dataset.mark=mark;box.replaceChildren();
 const add=(key,title,onclick)=>{const b=document.createElement('button');b.type='button';b.dataset.place=key;b.title=title;b.onclick=onclick;box.append(b);return b};
 if(placeNote){const p=document.createElement('p');p.setAttribute('role','alert');p.textContent=placeNote;box.append(p)}
 for(const p of away.slice(0,PLACE_SHOWN)){
  const b=add(p.id,'Перейти туди, куди дивиться учень'+(sharedView?'. Решта учнів перейде разом з вами':''),()=>visitPlace(p.id));
  const name=document.createElement('bdi'),where=document.createElement('span');
  if(p.alias){
   const number=document.createElement('bdi');name.dataset.privateName='';number.dataset.publicName='';number.textContent=p.label;b.append(number);
  }
  name.textContent=p.alias||p.label;where.textContent=placeName(p,page)+' →';b.append(name,where);
 }
 if(away.length>PLACE_SHOWN)add('more','Показати всіх учнів',()=>{if(!roomDock)toggleRoomDock()}).textContent='Ще '+(away.length-PLACE_SHOWN);
 if(placeBack)add('back','Повернутися туди, де ви були',leavePlace).textContent='↩ Назад'+(placeBack.page===page?'':' · стор. '+(placeBack.page+1));
 if(focused)[...box.children].find(b=>b.dataset.place===focused)?.focus({preventScroll:true});
}
// Lines are shown to the others while they are being written. Points travel eight times a second
// through the socket that carries cursors; the board itself is still saved over HTTP.
const INK_UNIT=20,INK_STEP=125,INK_BATCH=150;
let inkAllowed=false,textAllowed=false,turnAllowed=false,turn=null,typed=null,textTimer=null,inkSeq=0,inkTimer=null,ink=null,inkDone=0,inkAnnounced=0,inkFrame=0,inkDrawn=0;
const strokes=new Map();
function mayInk(){return !(session?.role==='owner'&&bridge()?.pageClosed?.())&&inkAllowed&&liveReady&&baseline!==null&&!conflicted&&!stopped&&inWorkspace()&&(session.role==='owner'||canEdit)}
function sendInk(end){
 if(!ink)return true;
 const s=ink.stroke,free=!!s.pts,all=free?s.pts:[s.a,s.b],p=[];
 let i=free?ink.next:0,last=ink.last;
 const near=.7/Math.max(.05,s.zoom);
 for(;i<all.length&&p.length<INK_BATCH*2;i++){
  const q=all[i];if(!q||!Number.isFinite(q.x)||!Number.isFinite(q.y))continue;
  if(free&&last&&Math.hypot(q.x-last.x,q.y-last.y)<near&&!(end&&i===all.length-1))continue;
  p.push(Math.round(q.x*INK_UNIT),Math.round(q.y*INK_UNIT));last=q;
 }
 const more=i<all.length,tip=p.join();
 if(!end&&(!p.length||!free&&tip===ink.tip)){if(free)ink.next=i;return true}
 // The first point is absolute, the rest are steps from the one before.
 const steps=p.map((v,k)=>k<2?v:v-p[k-2]);
 const message={type:'ink',n:ink.n,page:s.page,t:s.type,color:s.color,size:s.size,from:free?ink.sent:0,p:steps,
  ...(s.dash?{dash:true}:{}),...(s.infinite?{infinite:true}:{}),...(end&&!more?{end:true}:{}),...(shareCursor?{cursor:true}:{})};
 if(!sendLive(message))return false;
 if(shareCursor){lastCursor=performance.now();cursorShown=true}
 ink.next=i;ink.last=last;ink.sent+=p.length/2;ink.tip=tip;ink.told=true;
 return more?sendInk(end):true;
}
function finishInk(cancel=false){
 if(!ink)return;
 const n=ink.n;
 if(cancel){if(ink.told)sendLive({type:'ink-cancel',n})}
 else{sendInk(true);if(ink.told)inkDone=Math.max(inkDone,n)}
 ink=null;
}
// The point of a trigonometric circle under this person's hand. Its angle is saved when it is let go.
function pumpTurn(){
 const t=turnAllowed&&mayInk()?bridge()?.liveTurn?.():null;
 if(turn&&turn.ref!==t?.ref){
  if(turn.told){sendTurn(turn.ref.trigDeg);inkDone=Math.max(inkDone,turn.n)}
  turn=null;
 }
 if(!t)return;
 if(!turn)turn={ref:t.ref,item:t.item,page:t.page,n:++inkSeq,deg:null,at:0,told:false};
 sendTurn(t.deg);
}
function sendTurn(deg){
 const now=performance.now();if(deg===turn.deg&&now-turn.at<TEXT_ALIVE)return;
 if(sendLive({type:'ink-turn',n:turn.n,page:turn.page,item:turn.item,deg}))Object.assign(turn,{deg,at:now,told:true});
}
function receiveTurn(d){
 if(!Number.isSafeInteger(d.item)||!Number.isInteger(d.deg)||d.deg<0||d.deg>=360)return;
 if(!d.owner&&(lockedIds.includes(d.item)||bridge()?.studentLocked?.(d.item)))return;
 const key=d.id+':'+d.n,now=performance.now();let s=strokes.get(key);
 if(!s){
  if(strokes.size>=200)return;
  const from=bridge()?.turnOf?.(d.item);if(!Number.isFinite(from))return;
  s={id:d.id,n:d.n,shown:0,points:[],item:{type:'turn',page:d.page,item:d.item,deg:from}};strokes.set(key,s);
 }
 // The short way round, over the time until the next message.
 s.from=s.item.deg;s.by=((d.deg-s.from)%360+540)%360-180;s.start=now;s.seen=now;paintInk();
}
function pumpInk(send=true){
 pumpText();pumpTurn();
 const s=mayInk()?bridge()?.liveStroke?.():null;
 if(ink&&s?.ref!==ink.stroke.ref)finishInk(!s);// Escape or a second finger drops the line; a new array continues it
 if(!s)return;
 if(!ink)ink={n:++inkSeq,sent:0,next:0,last:null,tip:'',told:false};
 ink.stroke=s;if(send)sendInk(false);
}
function stopInkTimer(){clearInterval(inkTimer);inkTimer=null}
// Text goes whole every time it changes, at most four times a second, because any part of it may be edited.
const TEXT_STEP=250,TEXT_ALIVE=15000,LOOK=['color','fs','ff','b','i','u','s'];
function textLook(o){return o?Object.fromEntries(LOOK.filter(k=>o[k]).map(k=>[k,o[k]])):null}
function sendText(t,end){
 const runs=[];
 if(t.styles.some(Boolean))for(let i=0;i<t.text.length;i++){
  const look=textLook(t.styles[i]),last=runs.at(-1);
  if(last&&JSON.stringify(last[1])===JSON.stringify(look))last[0]++;else runs.push([1,look]);
 }
 const message={type:'ink-text',n:typed.n,page:t.page,x:t.x,y:t.y,text:t.text,look:textLook(t),...(Number.isFinite(t.width)?{width:t.width}:{}),
  ...(Number.isSafeInteger(t.edits)?{edits:t.edits}:{}),...(runs.length&&runs.length<=60?{runs}:{}),...(end?{end:true}:{})};
 if(JSON.stringify(message).length>4000)delete message.runs;
 // A very long text is shown again once it is finished and saved.
 const key=JSON.stringify(message),now=performance.now();
 if(key.length>4000||key===typed.key&&now-typed.at<TEXT_ALIVE)return;
 if(sendLive(message))Object.assign(typed,{key,at:now,told:true});
}
function pumpText(){
 const allowed=textAllowed&&mayInk(),t=allowed?bridge()?.liveText?.():null;
 if(typed&&typed.ref!==t?.ref){
  const done=bridge()?.textDone?.();
  if(typed.told){
   if(allowed&&done?.ref===typed.ref&&done.kept){if(typeof done.text==='string')sendText(done,true);inkDone=Math.max(inkDone,typed.n)}
   else sendLive({type:'ink-cancel',n:typed.n});
  }
  typed=null;
 }
 if(!t){clearInterval(textTimer);textTimer=null;return}
 if(!typed){if(!t.text.trim())return;typed={ref:t.ref,n:++inkSeq,key:'',at:0,told:false}}
 sendText(t,false);
}
for(const type of ['focusin','input'])window.addEventListener(type,()=>{if(textTimer===null&&textAllowed&&mayInk()&&bridge()?.liveText?.())textTimer=setInterval(pumpText,TEXT_STEP)},true);
function receiveText(d){
 const look=d.look;
 if(typeof d.text!=='string'||d.text.length>4096||!Number.isFinite(d.x)||!Number.isFinite(d.y)||!look||!/^#[0-9a-f]{6}$/i.test(look.color)||!(look.fs>0))return;
 const key=d.id+':'+d.n;let s=strokes.get(key);
 if(!s){if(strokes.size>=200)return;s={id:d.id,n:d.n,shown:0,points:[]};strokes.set(key,s)}
 const styles=[];for(const [length,part] of d.runs||[])for(let i=0;i<length&&styles.length<d.text.length;i++)styles.push(part);
 s.item={type:'text',page:d.page,a:{x:d.x,y:d.y},text:d.text,size:3,...look,...(styles.length?{mb698Styles:styles}:{}),...(Number.isFinite(d.width)?{mb698Width:d.width}:{}),...(Number.isSafeInteger(d.edits)?{edits:d.edits}:{})};
 s.seen=performance.now();s.end=d.end===true;paintInk();
}
function resetInk(){stopInkTimer();clearInterval(textTimer);textTimer=typed=null;ink=turn=null;inkAllowed=textAllowed=turnAllowed=false;inkDone=inkAnnounced=0;strokes.clear();if(inkFrame)cancelAnimationFrame(inkFrame);inkFrame=0;bridge()?.showLive?.([])}
// Everyone else keeps the finished line on screen until this revision reaches their board.
function announceInk(n,rev){if(n>inkAnnounced&&sendLive({type:'ink-saved',n,revision:rev}))inkAnnounced=n}
window.addEventListener('pointerdown',()=>{if(inkTimer===null&&mayInk())inkTimer=setInterval(pumpInk,INK_STEP)},true);
for(const type of ['pointerup','pointercancel'])window.addEventListener(type,e=>{
 if(inkTimer===null)return;
 // The board has not handled this event yet, so take the line now and its last point just after.
 pumpInk(false);const own=ink;
 setTimeout(()=>{if(ink===own)finishInk(type==='pointercancel');pumpTurn();if(!roomPointers.size)stopInkTimer()});
},true);
function receiveInk(d){
 if(!valid(d.id)||!Number.isSafeInteger(d.n)||!inWorkspace())return;
 if(d.type==='ink-cancel'){
  // Zero means that the writer has gone: finished lines may already be on their way.
  for(const [k,s] of strokes)if(s.id===d.id&&(d.n?s.n===d.n:!s.end))strokes.delete(k);
  paintInk();return;
 }
 if(d.type==='ink-saved'){
  if(Number.isSafeInteger(d.revision))for(const s of strokes.values())if(s.id===d.id&&s.n<=d.n)s.saved=d.revision;
  settleInk();return;
 }
 if(baseline===null||conflicted||stopped||!Number.isInteger(d.page))return;
 if(d.type==='ink-text'){receiveText(d);return}
 if(d.type==='ink-turn'){receiveTurn(d);return}
 if(!Array.isArray(d.p)||d.p.length>400||d.p.length%2||!d.p.every(Number.isFinite)||!Number.isInteger(d.page))return;
 if(!['pen','marker','eraser','line','arrow'].includes(d.t)||typeof d.color!=='string'||!/^#[0-9a-f]{6}$/i.test(d.color)||!(d.size>0&&d.size<=400))return;
 const free=!['line','arrow'].includes(d.t),key=d.id+':'+d.n,now=performance.now();let s=strokes.get(key);
 if(!s){
  if(!d.p.length||strokes.size>=200)return;
  s={id:d.id,n:d.n,shown:0,points:[],item:{type:d.t,color:d.color,size:d.size,dash:d.dash===true,page:d.page,nl:true,...(d.infinite===true?{infinite:true}:{}),...(d.t==='eraser'&&!d.owner?{keepInkIds:[...lockedIds,...(bridge()?.lockedInk?.(d.page)||[])]}:{})}};
  strokes.set(key,s);
 }
 const p=[];let x=0,y=0;for(let i=0;i<d.p.length;i+=2){x+=d.p[i];y+=d.p[i+1];p.push({x:x/INK_UNIT,y:y/INK_UNIT})}
 if(free){if(s.points.length+p.length<=2e4)s.points.push(...p)}
 else if(p.length===2){s.points=p;s.shown=2}
 s.seen=now;s.end=d.end===true;s.rate=(s.points.length-s.shown)/INK_STEP;
 if(typeof d.label==='string'&&p.length)receiveCursor({id:d.id,label:d.label,alias:d.alias,page:d.page,revision,...p.at(-1)});
 paintInk();
}
// Points arrive in batches; draw them out over the time they took to write.
function paintInk(){if(!inkFrame)inkFrame=requestAnimationFrame(inkStep)}
function inkStep(now){
 inkFrame=0;const pass=inkDrawn?Math.min(100,now-inkDrawn):16;inkDrawn=now;let moving=false;const list=[];
 for(const [key,s] of strokes){
  // A line that was never confirmed, or whose writer fell silent, does not stay for ever.
  if(performance.now()-s.seen>30000&&roomIdle()){strokes.delete(key);continue}
  if(s.item.type==='text'){list.push(s.item);continue}
  if(s.item.type==='turn'){
   const part=Math.max(0,Math.min(1,(performance.now()-s.start)/INK_STEP));s.item.deg=s.from+s.by*part;if(part<1)moving=true;
   list.push(s.item);continue;
  }
  if(s.shown<s.points.length){s.shown=Math.min(s.points.length,s.shown+Math.max(.5,s.rate*pass));if(s.shown<s.points.length)moving=true}
  const n=Math.max(1,Math.floor(s.shown));
  if(s.item.type==='line'||s.item.type==='arrow'){[s.item.a,s.item.b]=s.points;if(!s.item.b)continue}
  else s.item.pts=n<s.points.length?s.points.slice(0,n):s.points;
  list.push(s.item);
 }
 bridge()?.showLive?.(list);
 if(moving)paintInk();else inkDrawn=0;
 clearTimeout(inkStep.expiry);if(strokes.size&&!moving)inkStep.expiry=setTimeout(paintInk,5000);
}
// The saved line has reached this board, so its live copy is no longer needed.
function settleInk(){
 let gone=false;
 for(const [key,s] of strokes)if(s.saved!==undefined&&s.saved<=revision){strokes.delete(key);gone=true}
 if(gone)bridge()?.showLive?.([...strokes.values()].map(s=>s.item).filter(o=>o.type==='text'||o.type==='turn'||o.pts||o.b));
}
// A YouTube video goes on together for everyone while the teacher plays it (board-video.js).
window.mbRoomPlayback=Object.freeze({leads:()=>inWorkspace()&&!stopped&&session.role==='owner',send:d=>sendLive({type:'video',...d})});
function cursorColor(id){let n=0;for(const c of id)n=(n*31+c.charCodeAt(0))>>>0;return colors[n%colors.length]}
function drawCursors(){frame=0;const view=bridge()?.cursorView();if(!view||!overlay)return;Object.assign(overlay.style,{left:view.left+'px',top:view.top+'px',width:view.width+'px',height:view.height+'px'});overlay.hidden=false;const now=performance.now();for(const [id,c] of cursors){if(now-c.seen>2500){c.el.remove();cursors.delete(id);continue}const p=c.page===view.page&&c.revision===revision&&!conflicted?bridge().cursorProject(c):null;const visible=p&&p.x>=0&&p.y>=0&&p.x<view.width&&p.y<view.height;c.el.hidden=!visible;c.el.style.display=visible?'flex':'none';if(visible)c.el.style.transform=`translate(${p.x}px,${p.y}px)`}if(cursors.size)frame=requestAnimationFrame(drawCursors)}
function receiveCursor(d){if(!valid(d.id)||typeof d.label!=='string'||!Number.isInteger(d.page)||d.page<0||d.page>=100||!Number.isSafeInteger(d.revision)||!Number.isFinite(d.x)||!Number.isFinite(d.y))return;let c=cursors.get(d.id);if(!c){if(cursors.size>=32)return;if(!overlay){overlay=document.createElement('div');overlay.id='mb312-cursors';overlay.setAttribute('aria-hidden','true');document.body.append(overlay)}const el=document.createElement('div');el.className='mb312-cursor';el.innerHTML='<svg viewBox="0 0 17 21" aria-hidden="true"><path d="M1 1 L15 11 L8 12 L5 19 Z" stroke="#151525" stroke-width="1.2" stroke-linejoin="round"/></svg><span><bdi data-cursor-alias></bdi><bdi data-cursor-label></bdi></span>';const color=cursorColor(d.id);el.querySelector('path').setAttribute('fill',color);el.querySelector('span').style.background=color;
 el.querySelector('[data-cursor-label]').textContent=d.label.slice(0,40);
 overlay.append(el);c={el,alias:el.querySelector('[data-cursor-alias]')};cursors.set(d.id,c);
 }
 const alias=session?.role==='owner'&&typeof d.alias==='string'?d.alias.slice(0,24):'';
 if(c.alias.textContent!==alias)c.alias.textContent=alias;
 Object.assign(c,{x:d.x,y:d.y,page:d.page,revision:d.revision,seen:performance.now()});
 if(!frame)frame=requestAnimationFrame(drawCursors);
}
async function startLive(){if(connecting||socket||!inWorkspace()||stopped||navigator.onLine===false||document.visibilityState==='hidden'||!window.WebSocket)return;connecting=true;const epoch=++liveEpoch;try{const {ticket}=await call('socket-ticket',auth());if(epoch!==liveEpoch)return;if(!valid(ticket)||!inWorkspace())throw Error('Invalid ticket');const u=new URL(endpoint());u.protocol='wss:';u.pathname='/api/rooms/ws/'+session.room;const ws=new WebSocket(u.href,['mb-room-v1','ticket.'+ticket]);socket=ws;connectTimeout=setTimeout(()=>{if(socket===ws&&!liveReady)retryLive()},12000);ws.onmessage=e=>{if(socket!==ws||typeof e.data!=='string'||e.data.length>8192)return;let d;try{d=JSON.parse(e.data)}catch{return}if(d?.type==='ready'){liveReady=true;inkAllowed=d.ink===true;textAllowed=d.inkText===true;turnAllowed=d.inkTurn===true;startPlaces(d.place===true);queueFeedback();lastPong=Date.now();clearTimeout(connectTimeout);paintLive();requestSync();clearInterval(heartbeat);heartbeat=setInterval(()=>{if(Date.now()-lastPong>45000){retryLive();return}sendLive({type:'ping'})},15000)}else if(!liveReady)return;else if(d?.type==='pong')lastPong=Date.now();else if(d?.type==='policy'){requestSync();window.mbLivekitPanel?.refreshAccess?.()}else if(d?.type==='call')window.mbLivekitPanel?.refreshCall?.();else if(d?.type==='feedback')queueFeedback();else if(d?.type==='revision'&&Number.isSafeInteger(d.revision)&&d.revision>revision){requestSync();queueFeedback();}else if(d?.type==='presenter-view')receiveBoardView(d);else if(d?.type==='place')receivePlace(d);else if(d?.type==='poll'){modeVersion++;receivePoll(d.poll)}else if(d?.type==='video')window.mbBoardVideo?.receive(d);else if(d?.type==='cursor')receiveCursor(d);else if(['ink','ink-text','ink-turn','ink-cancel','ink-saved'].includes(d?.type))receiveInk(d);else if(d?.type==='cursor-hide'){const c=cursors.get(d.id);if(c)c.el.remove();cursors.delete(d.id)}};ws.onclose=()=>{if(socket===ws)retryLive()};ws.onerror=()=>{if(socket===ws)retryLive()};}catch{if(epoch===liveEpoch)retryLive()}finally{if(epoch===liveEpoch)connecting=false}}
function onPointer(e){if(!shareCursor||!liveReady||baseline===null||conflicted||!inWorkspace()||!e.isPrimary)return;const p=bridge()?.cursorAt(e);if(!p){hideCursor();return}if(ink?.told)return;const now=performance.now();if(now-lastCursor<125)return;lastCursor=now;cursorShown=sendLive({type:'cursor',...p,revision})||cursorShown}
window.addEventListener('pointermove',onPointer,true);window.addEventListener('pointerdown',onPointer,true);window.addEventListener('pointerdown',e=>{if(inWorkspace())roomPointers.add(e.pointerId)},true);function finishRoomPointer(e){roomPointers.delete(e.pointerId);if(e.pointerType!=='mouse')hideCursor();if(inWorkspace()&&!stopped){if(!bridge()?.cursorAt(e))roomQuietUntil=performance.now()+120;requestSync();}}window.addEventListener('pointerup',finishRoomPointer,true);window.addEventListener('pointercancel',finishRoomPointer,true);window.addEventListener('blur',()=>{roomPointers.clear();roomQuietUntil=0;hideCursor()});window.addEventListener('mb-room-board-change',()=>{if(inWorkspace()&&!stopped&&canEdit)requestSync()});window.addEventListener('pagehide',stopLive);window.addEventListener('pageshow',()=>{if(inWorkspace()&&!stopped)startLive()});document.addEventListener('visibilitychange',()=>{if(document.hidden){hideCursor();stopLive()}else if(inWorkspace()&&!stopped){startLive();requestSync()}});
function paintTeacherMenuButton(){
 const b=document.getElementById('mb-teacher-menu-login');if(!b)return;
 const active=teacherActive(),name=active?cleanTeacherName(teacherLoginSession.displayName):'';
 b.dataset.signedIn=String(active);b.querySelector('span').textContent=active?(name||'Акаунт'):'Увійти';
 b.title=active?(name?name+' · ':'')+'Google-вхід підтверджено · керувати входом':'Увійти через Google для створення занять';
 b.setAttribute('aria-label',b.title);
 const roomOwner=inWorkspace()&&session.role==='owner'&&!sharedCopyMode()&&!invitation()&&!codeLink();
 b.hidden=!personalToolbar()&&!roomOwner;
}
function installTeacherMenuButton(){
 if(document.getElementById('mb-teacher-menu-login'))return;
 const top=document.querySelector('.bar > .top');if(!top)return;
 const b=document.createElement('button');b.id='mb-teacher-menu-login';b.type='button';b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-expanded','false');b.setAttribute('aria-controls','mb310-rooms');
 b.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.3"/><path d="M5 20v-2a7 7 0 0 1 14 0v2"/></svg><span>Увійти</span>';
 b.onclick=()=>open('auth');top.append(b);
 const css=document.createElement('style');css.id='mb-teacher-menu-login-style';
 css.textContent='html body:not(.lesson-presenting):not(.mb939-classroom):not(.mb128-student-mode) .bar>.top>#mb-teacher-menu-login:not([hidden]){order:8!important;display:inline-flex!important;align-items:center;justify-content:center;gap:5px;flex:0 0 auto;min-width:0;min-height:34px;padding:4px 8px;margin:0 0 0 auto;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--ink);font:700 13px system-ui;white-space:nowrap}'+
 '#mb-teacher-menu-login[hidden],body:is(.lesson-presenting,.mb939-classroom,.mb128-student-mode) #mb-teacher-menu-login{display:none!important}'+
 '#mb-teacher-menu-login[data-signed-in="true"]{border-color:var(--accent,#a5b4fc)!important}#mb-teacher-menu-login span{display:block;max-width:112px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#mb-teacher-menu-login svg{flex:none}'+
 '#mb-teacher-menu-login:hover{background:var(--accent-soft,var(--panel))!important}'+
 'body.mb1708-mobile .bar>.top>#mb-teacher-menu-login:not([hidden]){min-height:36px;min-width:32px;padding:3px;margin-left:0}body.mb1708-mobile #mb-teacher-menu-login span{display:none}';
 css.textContent+='html body #mb310-rooms.mb-teacher-dropdown[open]{position:fixed!important;inset:auto!important;top:var(--mb-teacher-menu-top,50px)!important;left:var(--mb-teacher-menu-left,8px)!important;right:auto!important;bottom:auto!important;transform:none!important;margin:0!important;width:var(--mb-teacher-menu-width,260px)!important;max-width:calc(100vw - 16px)!important;min-width:0!important;max-height:var(--mb-teacher-menu-height,75dvh)!important;overflow-y:auto!important;z-index:2147483000!important;box-sizing:border-box!important;border-radius:12px!important;padding:12px!important;box-shadow:0 8px 24px #0003}#mb310-rooms.mb-teacher-dropdown .mb-room-head{padding-bottom:8px}#mb310-rooms.mb-teacher-dropdown [data-teacher-auth]{padding:8px 0 2px!important;gap:6px!important}#mb310-rooms.mb-teacher-dropdown .mb-auth-emblem{width:40px;height:40px;border-radius:11px}#mb310-rooms.mb-teacher-dropdown[data-room-screen=auth][data-account-compact=true] :is(.mb-room-head,.mb-auth-emblem,[data-auth-title]){display:none!important}#mb310-rooms.mb-teacher-dropdown[data-room-screen=auth][data-account-compact=true] [data-teacher-auth]{padding:0!important}#mb310-rooms.mb-teacher-dropdown[data-room-screen=auth][data-account-compact=true] [data-teacher-status][hidden]{display:none!important}#mb310-rooms.mb-teacher-dropdown [data-teacher-status]{font-size:12px}#mb310-rooms [data-teacher-services]{width:100%;display:grid;gap:5px;min-width:0}#mb310-rooms [data-teacher-services][hidden]{display:none!important}#mb310-rooms [data-teacher-services] :is(.mb-account-service,button){display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;box-sizing:border-box;min-width:0;min-height:36px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--ink);font-size:12px;text-align:left;margin:0}#mb310-rooms [data-teacher-services] small{font-size:11px;color:var(--accent,var(--ink));white-space:nowrap}#mb310-rooms [data-teacher-services] button:disabled small{color:var(--muted,var(--ink))}';
 document.head.append(css);paintTeacherMenuButton();
 document.addEventListener('pointerdown',e=>{if(dialog?.open&&dialog.classList.contains('mb-teacher-dropdown')&&!dialog.contains(e.target)&&!b.contains(e.target)&&!e.target.closest?.('#mb-action-dialog'))dialog.close();},true);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&dialog?.open&&dialog.classList.contains('mb-teacher-dropdown')){e.preventDefault();e.stopPropagation();dialog.close();b.focus({preventScroll:true});}},true);
 window.addEventListener('resize',positionTeacherMenu);window.addEventListener('scroll',positionTeacherMenu,true);
}
restore();restoreReviewCache();bootSync();markPupil();installTeacherMenuButton();installRoomVideo();installAccessButton();
function restoreUnifiedDrive(){if(!sharedCopyMode()&&teacherActive()&&!window.mbUnifiedDrive?.ready?.()&&window.mbUnifiedDrive){renewUnifiedDrive().then(()=>{unifiedReauthSession=null;teacherGsiHost=null;renderTeacherAuth()}).catch(()=>{});}}
setTimeout(restoreUnifiedDrive,300);window.addEventListener('pageshow',restoreUnifiedDrive);window.addEventListener('online',restoreUnifiedDrive);
document.addEventListener('DOMContentLoaded',()=>{installTeacherMenuButton();installRoomVideo();installAccessButton()},{once:true});window.addEventListener('pageshow',installRoomVideo);window.addEventListener('pageshow',paintTeacherMenuButton);window.addEventListener('focus',paintTeacherMenuButton);window.addEventListener('hashchange',()=>{paintTeacherMenuButton();installRoomVideo()});document.addEventListener('click',e=>{if(e.target.closest?.('#mb-livekit-panel.mb-lk-collapsed [data-collapse]'))roomDock?.close();if(e.target.closest?.('#mb138-room-button,#mb669-menu .mb670-service')){e.preventDefault();e.stopImmediatePropagation();toggleRoomDock()}},true);
window.addEventListener('hashchange',()=>{if(invitation()||codeLink())openRoomInvitation()});
if(sharedInvitation())setTimeout(openPermanentInvitation,300);
else if(!sharedCopyMode()&&(invitation()||codeLink()||session?.role==='pending'||session?.openOnApproval))setTimeout(openRoomInvitation,150);
window.addEventListener('online',()=>{
 if(session?.openOnApproval&&dialog?.open&&!busy&&!pollingStatus&&document.visibilityState==='visible')status();
});
let pollingStatus=false;
function startStatusTimer(){if(timer!==null||!dialog?.open||document.visibilityState!=='visible')return;
 timer=setInterval(async()=>{
  if(pollingStatus||!session||!dialog?.open||busy||document.visibilityState!=='visible')return;
  pollingStatus=true;try{await status()}finally{pollingStatus=false}
 },session?.openOnApproval||session?.role==='pending'?1500:dialog.hasAttribute('data-quick-access')?3000:10000);}
function stopStatusTimer(){clearInterval(timer);timer=null;}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')startStatusTimer();else stopStatusTimer()});window.addEventListener('pagehide',()=>{stopStatusTimer();clearTimeout(syncTimer);syncTimer=null;syncDue=0});window.addEventListener('pageshow',e=>{if(e.persisted)scheduleSync(100)});window.addEventListener('beforeunload',e=>{if(!leavingCopy&&inWorkspace()&&bridge()&&(baseline===null||canonical(boardNow())!==baseline)){e.preventDefault();e.returnValue=''}});window.addEventListener('pageshow',e=>{if(e.persisted)startStatusTimer()});
})();
