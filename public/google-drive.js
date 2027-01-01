(()=>{'use strict';
const cfg=window.MMCO_GOOGLE_CONFIG||{}, scope='https://www.googleapis.com/auth/drive.file', base='https://www.googleapis.com/drive/v3/files', max=25*1024*1024;
let token='',expires=0,dialog=null,loading=null,authAttempt=null,expiryTimer=null,busy=false,suspended=false,lessons=[],nextPage='',listed=false;
const native={
 'application/vnd.google-apps.document':['application/vnd.openxmlformats-officedocument.wordprocessingml.document','.docx'],
 'application/vnd.google-apps.spreadsheet':['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.xlsx'],
 'application/vnd.google-apps.presentation':['application/vnd.openxmlformats-officedocument.presentationml.presentation','.pptx']
};
const validConfig=()=>typeof cfg.clientId==='string'&&/^[\w.-]+\.apps\.googleusercontent\.com$/.test(cfg.clientId);
const pickerConfig=()=>validConfig()&&typeof cfg.apiKey==='string'&&!!cfg.apiKey.trim()&&/^\d+$/.test(String(cfg.projectNumber||''));
const authOK=()=>!!token&&Date.now()<expires;
// v309: explicit per-tab cloud binding; no credentials or consent persisted.
const syncMax=5*1024*1024, syncDelay=3000;
let binding=null, syncTimer=null, syncing=false, badge=null, syncText='', syncState='idle';
const syncFields='id,name,version,size,mimeType,trashed,hasThumbnail,ownedByMe,shared,appProperties,capabilities(canEdit,canModifyContent,canDownload)';
function syncUI(){
 allStatusSoon();
 if(badge){badge.hidden=!!allBoards()||!binding;badge.dataset.state=syncState;badge.textContent='☁ '+(syncState==='saved'?'Збережено':syncState==='saving'?'Збереження…':syncState==='pending'?'Є зміни':syncState==='paused'?'Призупинено':'Drive');badge.title=syncText;badge.setAttribute('aria-label','Google Drive: '+syncText);}
 if(!dialog)return;const p=dialog.querySelector('[data-sync]');if(!p)return;
 if(allBoards()){p.querySelector('[data-sync-name]').textContent='Усі дошки автоматично зберігаються у ваш Google Drive, у папку MathBoard.';for(const b of p.querySelectorAll('[data-sync-toggle],[data-sync-now],[data-sync-detach]'))b.hidden=true;p.querySelector('[data-sync-note]').textContent=authOK()?'Зміни зберігаються автоматично приблизно кожні 60 секунд.':'Підключіть Google Drive для автозбереження.';return;}
 p.querySelector('[data-sync-name]').textContent=binding?binding.name:'Урок ще не збережено на Drive.';
 for(const b of p.querySelectorAll('[data-sync-toggle],[data-sync-now],[data-sync-detach]'))b.hidden=!binding;
 p.querySelector('[data-sync-note]').textContent=syncText||(binding?'Автозбереження вимкнено.':'');
 const toggle=p.querySelector('[data-sync-toggle]');toggle.textContent=binding?.enabled?'Призупинити автозбереження':'Увімкнути автозбереження';toggle.disabled=!binding||syncing||busy||archiving||(!binding.enabled&&(!authOK()||binding.blocked));
 p.querySelector('[data-sync-now]').disabled=!binding?.enabled||syncing||busy||archiving||!authOK()||binding.blocked||binding.latest===binding.saved;
 p.querySelector('[data-sync-detach]').disabled=!binding||syncing||busy||archiving;
}
function syncStatus(state,message){syncState=state;syncText=message;syncUI()}
function cancelSyncTimer(){clearTimeout(syncTimer);syncTimer=null}
function detach(reason='Хмарну прив’язку відключено. Локальний урок залишився на дошці.'){if(allBoards())allDetach(reason);cancelSyncTimer();binding=null;window.mb78CloudBoard?.clearCloudBoundary?.();syncStatus('idle',reason);}
function pause(reason,block=false){cancelSyncTimer();if(binding){binding.enabled=false;if(block)binding.blocked=true;}syncStatus('paused',reason);}
async function metaFor(id){let r=await request(base+'/'+encodeURIComponent(id)+'?supportsAllDrives=true&fields='+encodeURIComponent(syncFields));return {data:await r.json(),etag:r.headers.get('ETag')||''};}
// v632: fail closed on ambiguous remote identity or missing conditional-write metadata.
function strongETag(v){return typeof v==='string'&&/^"[^"\r\n]+"$/.test(v);}
function sameRemote(a,b,id){return a?.data?.id===id&&b?.data?.id===id&&a.data.trashed===false&&b.data.trashed===false&&/^\d+$/.test(String(a.data.version||''))&&String(a.data.version)===String(b.data.version)&&a.data.mimeType===b.data.mimeType&&(!a.etag||!b.etag||a.etag===b.etag);}
function guardLocal(raw,account){if(token!==account||!authOK())throw Error('Сеанс Google змінився.');if(!dialog?.open||window.mb78CloudBoard.snapshot()!==raw)throw Error('Поточний урок змінився або діалог закрито. Відкриття скасовано.');}
function driveWriteIssue(m,id){
 if(!m||typeof m!=='object')return 'Google Drive не повернув метадані файла.';
 if(id&&m.id!==id)return 'Google Drive повернув інший ID файла. Запис заблоковано.';
 if(m.trashed===true)return 'Файл перебуває в кошику Google Drive.';
 if(m.trashed!==false)return 'Google Drive не підтвердив стан кошика.';
 if(typeof m.mimeType!=='string'||m.mimeType.split(';')[0].trim().toLowerCase()!=='application/json')return 'Невідповідний тип файла: '+(typeof m.mimeType==='string'?m.mimeType.slice(0,90):'не визначено')+'. Очікується JSON.';
 if(m.appProperties?.mmcoMathBoard!=='lesson-v1')return 'Файл не має позначки особистої дошки MathBoard.';
 if(m.capabilities?.canModifyContent!==true)return m.capabilities?.canModifyContent===false?'Google Drive забороняє змінювати вміст цього файла.':'Google Drive не підтвердив дозвіл на зміну вмісту.';
 if(m.capabilities?.canDownload===false)return 'Google Drive забороняє читати вміст файла для перевірки збереження.';
 if(!/^\d+$/.test(String(m.version||'')))return 'Google Drive не повернув номер ревізії файла.';
 return '';
}
function writable(m){return !driveWriteIssue(m);}
function bind(m,raw){if(!writable(m.data)){detach('Файл доступний лише для відкриття або не має потрібних метаданих.');return;}cancelSyncTimer();binding={id:m.data.id,name:m.data.name,version:String(m.data.version),etag:m.etag,saved:raw,latest:raw,enabled:false,blocked:false};window.mb78CloudBoard.markCloudBoundary?.();if(allBoards()){allAdopt(m,raw);syncStatus('saved','Дошка зберігається автоматично.');}else syncStatus('idle','Файл прив’язано. Автозбереження вимкнено до вашої згоди.');}
function changed(raw){if(allBoards()){allKick();if(!binding)return;}if(!binding||typeof raw!=='string'||raw===binding.latest)return;binding.latest=raw;if(binding.enabled){syncStatus('pending','Є локальні зміни. Автозбереження після паузи.');schedule();}else if(!binding.blocked){syncStatus('paused','Є локальні зміни; автозбереження вимкнено.');}}
function schedule(delay=syncDelay){cancelSyncTimer();if(allBoards()){allKick(delay);return;}if(binding?.enabled&&!binding.blocked)syncTimer=setTimeout(()=>{syncTimer=null;syncNow()},delay);}
async function enable(){if(!binding||binding.blocked||!authOK())return;if(!await window.mbDialogs.confirm('Увімкнути автозбереження всього уроку, включно з приватними нотатками, у прив’язаний файл Google Drive? Поки що редагуйте його лише в одній вкладці або на одному пристрої. Перевірка версій не замінює спільне редагування.'))return;try{if(!window.mb78CloudBoard.cloudReady?.())throw Error('Спершу усуньте локальний конфлікт або вийдіть з режиму учня/демонстрації.');binding.latest=window.mb78CloudBoard.snapshot();binding.enabled=true;syncStatus(binding.latest===binding.saved?'saved':'pending',binding.latest===binding.saved?'Хмарна копія актуальна.':'Є зміни для збереження.');schedule();}catch(e){pause(e.message);}}
async function syncNow(){
 if(allBoards()){try{await allEnsure(allBoards().active());}catch(e){syncStatus('paused',e.message);}return;}
 const b=binding;if(!b?.enabled||b.blocked||b.latest===b.saved)return;const account=token;
 if(syncing||busy||archiving){schedule();return;}
 if(!authOK()){pause('Сеанс Google завершився. Підключіть Drive і знову увімкніть автозбереження.');return;}
 if(navigator.onLine===false){syncStatus('pending','Немає мережі. Зміни залишаються локально.');schedule(15000);return;}
 if(!window.mb78CloudBoard.cloudReady?.()){pause('Збереження призупинено через локальний конфлікт або навчальний режим.');return;}
 const raw=b.latest;try{window.mb78CloudBoard.validate(raw);if(new Blob([raw]).size>syncMax)throw Error('Для автоматичного запису підтримуються уроки до 5 МБ. Збережіть нову копію вручну.');}catch(e){pause(e.message);return;}
 syncing=true;refresh();syncStatus('saving','Перевіряю версію файла Google Drive…');let attempted=false;
 try{
  const current=await metaFor(b.id);
  if(binding!==b||!b.enabled)return;if(token!==account||!authOK())throw Error('Сеанс Google змінився.');if(!window.mb78CloudBoard.cloudReady?.()){pause('Локальні зміни не підтверджено або активовано навчальний режим.');return;}
  if(current.data.id!==b.id||!writable(current.data)||String(current.data.version)!==b.version||(b.etag&&current.etag&&b.etag!==current.etag))throw Error('Файл змінився на Google Drive або права редагування втрачено. Збережіть нову копію або відкрийте актуальну версію.');
  if(!strongETag(current.etag))throw Error('Google Drive не надав сильний ETag. Безпечний перезапис недоступний; збережіть нову копію.');const headers={'Content-Type':'application/json; charset=UTF-8','If-Match':current.etag};
  attempted=true;
  const thumb=lessonThumbnail(raw),payload=thumb?thumbnailUpload(raw,{contentHints:{thumbnail:thumb}}):null;if(payload)headers['Content-Type']=payload.type;const response=await request('https://www.googleapis.com/upload/drive/v3/files/'+encodeURIComponent(b.id)+'?uploadType='+(payload?'multipart':'media')+'&fields=id,version',{method:'PATCH',headers,body:payload?payload.body:new Blob([raw],{type:'application/json'})});
  const result=await response.json();if(token!==account||!authOK())throw Error('Сеанс Google змінився після запису.');
  if(result.id!==b.id||!/^\d+$/.test(String(result.version||''))||String(result.version)===b.version)throw Error('Не отримано нову версію запису.');
  const saved=await (await bounded(await request(base+'/'+encodeURIComponent(b.id)+'?alt=media'))).text();
  if(token!==account||!authOK())throw Error('Сеанс Google змінився після читання запису.');
  const verified=await metaFor(b.id);
  if(token!==account||!authOK()||verified.data.id!==b.id||saved!==raw||!writable(verified.data)||String(verified.data.version)!==String(result.version))throw Error('Хмарний запис не вдалося підтвердити.');
  if(binding!==b)return;
  b.version=String(result.version);b.etag=verified.etag;b.saved=raw;b.name=verified.data.name;
  syncStatus(b.enabled?(b.latest===raw?'saved':'pending'):'paused',b.latest===raw?'Запис підтверджено · '+new Date().toLocaleTimeString('uk-UA'):'Попередній запис підтверджено; є нові локальні зміни.');
 }catch(e){if(binding===b)pause((attempted?'Результат запису потребує перевірки. ': 'Автозбереження зупинено. ')+(e.message||'Помилка Google Drive.'),attempted||!/Сеанс Google завершився/.test(e.message||''));}
 finally{syncing=false;refresh();if(binding===b&&b.enabled&&b.latest!==b.saved)schedule();}
}

 // v710: private, account-scoped autosave of all personal board tabs.
 // Never store an OAuth access token in browser storage.
 let allBusy=false, allTimer=null, allDue=0, allAccount=null, allAuthHost=null, allCurrentJob=null, allStatusTimer=null, allManualError='';
 let allManualTail=Promise.resolve(),allManualPending=0;
 const allManualJobs=new Map();
 const allDelay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const allPeriod=60000;
 const allConfirmed=new Map(),allErrors=new Map(),allAdopted=new Map(),allPaused=new Set();
 const allBoards=()=>window.mb710Boards;
 const allAllowed=()=>!!allBoards()&&!new URLSearchParams(location.search).has('mbOnlineRoom')&&!document.body.matches('.mb128-student-mode,.lesson-presenting,.mb939-classroom');
 // On a shared board the teacher's copy is kept by rooms.js; the button and the save state are the same as on an own board.
 const roomCopy=()=>{const r=window.mbRoomCopy;return r?.available()?r:null;};
 const allHash=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),v=>v.toString(16).padStart(2,'0')).join('');
 const allKey=(account,id)=>'mathboard-drive-autosave-v710:'+account+':'+id;
 function allRead(account,id){const raw=localStorage.getItem(allKey(account,id));if(!raw)return null;const r=JSON.parse(raw);if(!r||typeof r.id!=='string'||!r.id)throw Error('Некоректна локальна прив’язка Drive.');return r;}
 function allWrite(account,id,r){localStorage.setItem(allKey(account,id),JSON.stringify(r));}
 function allKick(delay=allPeriod){allStatusSoon();if(!allAllowed()||!authOK())return;const due=Date.now()+delay;if(allTimer!==null&&allDue<=due)return;clearTimeout(allTimer);allDue=due;allTimer=setTimeout(()=>{allTimer=null;allDue=0;allScan().catch(()=>{}).then(tidyDrive).catch(()=>{});},delay);}
 function allStatusSoon(){
  if(allStatusTimer!==null)return;
  allStatusTimer=setTimeout(()=>{allStatusTimer=null;allStatusUI();},250);
 }
 let allStatusPanel=null,allStatusCloseTimer=null,allStatusLastState=null;
 function cancelAllStatusClose(){if(allStatusCloseTimer!==null){clearTimeout(allStatusCloseTimer);allStatusCloseTimer=null;}}
 function closeAllStatus(){cancelAllStatusClose();allStatusPanel?.remove();allStatusPanel=null;allStatusLastState=null;document.getElementById('mb721-save-indicator')?.setAttribute('aria-expanded','false');}
 function positionAllStatus(el){if(!allStatusPanel)return;const r=el.getBoundingClientRect(),w=allStatusPanel.offsetWidth;allStatusPanel.style.left=Math.max(8,Math.min(innerWidth-w-8,r.right-w))+'px';allStatusPanel.style.top=Math.min(r.bottom+6,Math.max(8,innerHeight-allStatusPanel.offsetHeight-8))+'px';}
 function canOpenStatusAccount(){return (allAllowed()||!!roomCopy())&&!new URLSearchParams(location.search).has('mbSharedCopy')&&!authOK();}
 function openStatusAccount(){if(!canOpenStatusAccount()||navigator.onLine===false)return;closeAllStatus();if(typeof window.mbUnifiedAccount?.open==='function')window.mbUnifiedAccount.open();else open('save');}
 function updateAllStatusPanel(el){if(!allStatusPanel)return;allStatusPanel.querySelector('[data-drive-status-title]').textContent=el.textContent;allStatusPanel.querySelector('[data-drive-status-detail]').textContent=el.dataset.detail||'';const signIn=allStatusPanel.querySelector('[data-drive-status-signin]');signIn.hidden=!canOpenStatusAccount();signIn.disabled=navigator.onLine===false;signIn.textContent=window.mbUnifiedAccount?.active?.()?'Відновити доступ до Google Drive':'Увійти через Google';const retry=allStatusPanel.querySelector('[data-drive-status-retry]'),repair=allStatusPanel.querySelector('[data-drive-status-recover]');retry.hidden=!authOK();retry.disabled=allManualJobs.has(allBoards()?.active())||el.dataset.state==='saving'||navigator.onLine===false;repair.hidden=!!roomCopy()||!authOK()||!allErrors.get(allBoards()?.active())?.recoverable;repair.disabled=retry.disabled;positionAllStatus(el);if(el.dataset.state==='saved'){if(allStatusLastState!=='saved'&&allStatusCloseTimer===null){const panel=allStatusPanel;allStatusCloseTimer=setTimeout(()=>{allStatusCloseTimer=null;if(allStatusPanel===panel&&el.dataset.state==='saved')closeAllStatus();},2000);}}else cancelAllStatusClose();allStatusLastState=el.dataset.state;}
 function toggleAllStatus(el){if(allStatusPanel){closeAllStatus();return;}const p=document.createElement('div');p.id='mb723-drive-status-panel';p.setAttribute('role','region');p.setAttribute('aria-label','Стан збереження');p.innerHTML='<strong data-drive-status-title></strong><p data-drive-status-detail aria-live="polite"></p><div class="mb724-drive-actions"><button type="button" data-drive-status-signin hidden>Увійти через Google</button><button type="button" data-drive-status-retry>Зберегти зараз</button><button type="button" data-drive-status-recover hidden>Відновити збереження</button></div>';document.body.append(p);allStatusPanel=p;allStatusLastState=el.dataset.state;p.addEventListener('pointerdown',e=>{if(e.target.closest('button'))cancelAllStatusClose();});el.setAttribute('aria-expanded','true');p.querySelector('[data-drive-status-signin]').onclick=openStatusAccount;p.querySelector('[data-drive-status-retry]').onclick=async()=>{await saveCurrentBoard();allStatusUI();};p.querySelector('[data-drive-status-recover]').onclick=async()=>{const id=allBoards()?.active();if(!id||!allErrors.get(id)?.recoverable)return;allManualError='';try{await allEnsure(id,true);}catch(e){allManualError=e.message||'Не вдалося відновити збереження.';}allStatusUI();};updateAllStatusPanel(el);}
 document.addEventListener('pointerdown',e=>{if(allStatusPanel&&!allStatusPanel.contains(e.target)&&!e.target.closest?.('#mb721-save-indicator,#mb-action-dialog'))closeAllStatus();},true);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&allStatusPanel)closeAllStatus();});
 window.addEventListener('resize',()=>{const el=document.getElementById('mb721-save-indicator');if(el)positionAllStatus(el);});
 function allStatusUI(){
  const room=roomCopy(),nav=document.getElementById('mb709-board-tabs')||(room?document.querySelector('.bar>.top'):null);if(room)syncGoogleButtons();
  if(!nav){closeAllStatus();document.getElementById('mb721-save-indicator')?.setAttribute('hidden','');return;}
  let el=document.getElementById('mb721-save-indicator');
  if(!el){el=document.createElement('button');el.type='button';el.id='mb721-save-indicator';el.setAttribute('aria-live','polite');el.setAttribute('aria-expanded','false');el.setAttribute('aria-controls','mb723-drive-status-panel');el.onclick=()=>toggleAllStatus(el);nav.append(el);
   if(!document.getElementById('mb723-drive-status-style')){const style=document.createElement('style');style.id='mb723-drive-status-style';style.textContent='.bar>.top>#mb721-save-indicator{order:2;margin-left:auto!important}body.mb1708-mobile .bar>.top>#mb721-save-indicator:not([data-state=error]){display:none!important}@media(max-width:900px){.bar>.top>#mb721-save-indicator:not([data-state=error]){display:none!important}}:is(#mb709-board-tabs,.bar>.top)>#mb721-save-indicator{flex:0 0 auto;margin-left:auto!important;margin-inline-start:auto!important;max-width:48%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:inherit;font-size:11px;color:var(--ink,#405a70);opacity:.85;padding:4px 5px;border:0;background:transparent;cursor:pointer;min-height:26px}#mb721-save-indicator:hover,#mb721-save-indicator:focus-visible{background:var(--accent-soft,var(--panel));border-radius:6px}#mb721-save-indicator[data-state=error]{color:#d97706;opacity:1}#mb721-save-indicator[hidden]{display:none!important}#mb723-drive-status-panel{position:fixed;z-index:2147483000;width:min(340px,calc(100vw - 16px));box-sizing:border-box;padding:14px;border:1px solid var(--line,#789);border-radius:12px;background:var(--panel,#fff);color:var(--ink,#123);box-shadow:0 8px 24px #0003;overflow-wrap:anywhere;font:13px system-ui}#mb723-drive-status-panel p{margin:8px 0;line-height:1.45}#mb723-drive-status-panel .mb724-drive-actions{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:6px}#mb723-drive-status-panel button{display:block;width:max-content;max-width:100%;margin-inline-start:auto;margin-inline-end:0;padding:7px 12px;border:1px solid var(--line);background:var(--accent-soft,var(--panel));color:var(--ink);border-radius:7px;cursor:pointer}#mb723-drive-status-panel button:disabled{opacity:.55;cursor:not-allowed}#mb723-drive-status-panel button[data-drive-status-signin]{min-height:36px}#mb723-drive-status-panel button[hidden]{display:none!important}@media(max-width:480px){#mb721-save-indicator{font-size:10px;max-width:43%}}';document.head.append(style);}}
  if(el.parentNode!==nav)nav.append(el); // The row of boards can appear later than the bar.
  el.hidden=!allAllowed()&&!room;if(el.hidden){closeAllStatus();return;}
  let label='',detail='',state='idle';
  try{
   // Connection and in-flight states do not depend on board contents.
   // Avoid reading/parsing every local snapshot on these frequent UI updates.
   let last=room?room.state().at:0;
   for(const done of allConfirmed.values())last=Math.max(last,done?.at||0);
   const time=last?new Date(last).toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'}):'';
   if(!authOK()){label='☁ Drive не підключено';detail='Локальне автозбереження працює окремо. Підключіть Google Drive для хмарного збереження.';}
   else if(navigator.onLine===false){label='☁ Немає мережі';detail='Хмарне збереження очікує відновлення мережі.';state='error';}
   else if(room?room.state().saving:allBusy||allManualPending){label='☁ Збереження…';detail='Збереження до Google Drive.';state='saving';}
   else if(room){
    const {error,pending}=room.state();
    if(error){label='☁ Не збережено в Drive';detail=error;state='error';}
    else if(pending){label='☁ Є зміни';detail='Автозбереження приблизно кожні 60 секунд.';state='pending';}
    else if(time){label='✓ Збережено '+time;detail='Копія цієї дошки на Google Диску має останні зміни.';state='saved';}
    else {label='☁ Автозбереження';detail='Google Drive підключено.';}
   }
   else{
    const rows=allBoards().list().filter(r=>r.meaningful||allConfirmed.has(r.id));
    const pending=rows.filter(r=>{const d=allConfirmed.get(r.id);return d?.raw!==r.raw||d?.name!==r.name;});
    const failed=pending.find(r=>r.id===allBoards().active()&&allErrors.has(r.id))||pending.find(r=>allErrors.has(r.id));const error=allManualError||(failed?((failed.name||'Дошка')+': '+allErrors.get(failed.id).message):'');
    if(error){label='☁ Не збережено в Drive';detail=error;state='error';}
    else if(pending.length){label='☁ Є зміни';detail='Автозбереження приблизно кожні 60 секунд.';state='pending';}
    else if(rows.length){label='✓ Збережено'+(time?' '+time:'');detail='Поточні дані підтверджені Google Drive.';state='saved';}
    else {label='☁ Автозбереження';detail='Google Drive підключено.';}
   }
   if(time&&state!=='saved')detail+=' Останнє підтверджене збереження: '+time+'.';
  }catch(e){label='☁ Перевірте збереження';detail=e.message||'Не вдалося перевірити локальну копію.';state='error';}
  if(el.textContent!==label)el.textContent=label;el.title=detail;el.dataset.detail=detail;el.dataset.state=state;el.setAttribute('aria-label',label+'. '+detail+' Натисніть для деталей.');updateAllStatusPanel(el);
 }
 // The menu closes at once, so the answer to the press stands on the board itself.
 let saveNote=null,saveNoteTimer=null;
 function hideSaveNote(){clearTimeout(saveNoteTimer);saveNote?.remove();saveNote=null;}
 function showSaveNote(text,{link='',retry=null,stay=false}={}){
  hideSaveNote();const note=saveNote=document.createElement('div');note.id='mb-drive-note';note.setAttribute('role','status');
  const p=document.createElement('span');p.textContent=text;note.append(p);
  if(link){const a=document.createElement('a');a.href=link;a.target='_blank';a.rel='noopener';a.textContent='Відкрити папку';note.append(a);}
  const button=(label,run)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>{hideSaveNote();run?.();};note.append(b);};
  if(retry)button('Спробувати ще раз',retry);
  if(!stay||retry)button('Закрити');
  if(!document.getElementById('mb-drive-note-style')){
   const style=document.createElement('style');style.id='mb-drive-note-style';
   style.textContent='#mb-drive-note{position:fixed;z-index:2147483000;left:50%;bottom:84px;transform:translateX(-50%);box-sizing:border-box;width:max-content;max-width:min(620px,calc(100vw - 24px));display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 14px;border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--ink);font:14px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px #0004}#mb-drive-note span{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}#mb-drive-note :is(a,button){display:inline-flex;align-items:center;min-height:34px;box-sizing:border-box;padding:4px 11px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit;font:600 13px system-ui;text-decoration:none;cursor:pointer}#mb-drive-note :is(a,button):hover{background:var(--accent-soft)}';
   document.head.append(style);
  }
  document.body.append(note);
  if(!stay)saveNoteTimer=setTimeout(()=>{if(saveNote===note)hideSaveNote();},9000);
 }
 // The teacher may have moved the file, so its present folder is asked from the Drive.
 async function placeOf(fileId){
  try{
   if(!fileId)return {};
   const f=await(await request(base+'/'+encodeURIComponent(fileId)+'?fields=name,parents')).json(),folder=f.parents?.[0];
   return {name:f.name,link:folder?'https://drive.google.com/drive/folders/'+encodeURIComponent(folder):''};
  }catch{return {};}
 }
 async function savedPlace(id){try{return await placeOf(allRead(await allIdentity(),id)?.id);}catch{return {};}}
 async function saveRoomCopy(room){
  if(!authOK()){openStatusAccount();return;}
  showSaveNote('Зберігаю на Google Диск…',{stay:true});
  try{const {name,link}=await placeOf(await room.save());showSaveNote('✓ Збережено на Google Диску'+(name?': «'+name+'»':''),{link});}
  catch(e){showSaveNote('Не збережено на Google Диск. '+(e.message||''),{retry:()=>void saveCurrentBoard(),stay:true});}
 }
 async function saveCurrentBoard(id=allBoards()?.active()){
  const room=roomCopy();if(room)return saveRoomCopy(room);
  if(!allAllowed()){open('save');return;}
  if(!authOK()){open('save');return;}
  if(typeof id!=='string')id=allBoards().active();
  allManualError='';allStatusSoon();showSaveNote('Зберігаю на Google Диск…',{stay:true});
  try{await allEnsure(id);const {name,link}=await savedPlace(id);showSaveNote('✓ Збережено на Google Диску'+(name?': «'+name+'»':''),{link});}
  catch(e){allManualError=e.message||'Не вдалося зберегти дошку.';allStatusSoon();showSaveNote('Не збережено на Google Диск. '+allManualError,{retry:()=>void saveCurrentBoard(id),stay:true});}
 }
 function allReset(){clearTimeout(allTimer);allTimer=null;allDue=0;allManualError='';allAccount=null;allConfirmed.clear();allErrors.clear();allAdopted.clear();allPaused.clear();}
 async function allIdentity(){if(allAccount?.token===token)return allAccount.id;const account=token,r=await(await request('https://www.googleapis.com/drive/v3/about?fields=user(permissionId)')).json();const id=r?.user?.permissionId;if(account!==token||!authOK()||typeof id!=='string'||!id)throw Error('Не вдалося підтвердити акаунт Google Drive.');allAccount={token:account,id};return id;}
 function allAdopt(m,raw){const id=allBoards()?.active();if(!id)return;allAdopted.set(id,{id:m.data.id,name:m.data.name,version:String(m.data.version),raw});allConfirmed.delete(id);allErrors.delete(id);allPaused.delete(id);allKick(100);}
 function allDetach(reason){const id=allBoards()?.active();if(!id)return;if(/Відкрито інший урок|Перехід до іншого уроку/.test(reason||'')){allAdopted.delete(id);allConfirmed.delete(id);allErrors.delete(id);allPaused.delete(id);try{const suffix=':'+id;for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k?.startsWith('mathboard-drive-autosave-v710:')&&k.endsWith(suffix))localStorage.removeItem(k);}}catch{allPaused.add(id);}}}
 function allForget(id){allAdopted.delete(id);allConfirmed.delete(id);allErrors.delete(id);allPaused.delete(id);mb709CloudTabs.delete(id);try{const suffix=':'+id;for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k?.startsWith('mathboard-drive-autosave-v710:')&&k.endsWith(suffix))localStorage.removeItem(k);}}catch{}}
 function allCheck(session){if(!allAllowed()||!authOK()||token!==session)throw Error('Сеанс Google або режим дошки змінився.');}
 // Google goes on working on a file it has just received, and its version grows by itself. Such a
 // check is repeated from the beginning; content of an unknown origin still stops the save.
 function fileStillChanging(text){return Object.assign(Error(text),{transient:true});}
 async function allRemote(id,session){
  const before=await metaFor(id);allCheck(session);
  const issue=driveWriteIssue(before.data,id);if(issue)throw Error(issue);
  const raw=await(await bounded(await request(base+'/'+encodeURIComponent(id)+'?alt=media&supportsAllDrives=true'))).text();
  const after=await metaFor(id);allCheck(session);
  const afterIssue=driveWriteIssue(after.data,id);if(afterIssue)throw Error(afterIssue);if(!sameRemote(before,after,id))throw fileStillChanging('Файл змінився під час перевірки.');
  window.mb78CloudBoard.validate(raw);return {raw,meta:after};
 }
 // Drive v3 does not guarantee a strong ETag on file metadata. For private
 // personal boards only, compare the last confirmed version and content before
 // writing. This is optimistic conflict detection, not an atomic cross-device CAS.
 async function personalWriteHeaders(remote,rec,session,type){
  const headers={'Content-Type':type};
  if(strongETag(remote.etag)){headers['If-Match']=remote.etag;return headers;}
  const privateFile=m=>m?.ownedByMe===true&&m.shared===false;
  if(!privateFile(remote.data))throw Error('Без ETag автозбереження доступне лише для власних приватних дощок. Локальна копія збережена.');
  if(typeof rec.hash!=='string'||!rec.hash)throw Error('Немає підтвердженого стану попередньої версії. Відкрийте дошку з Google Drive.');
  const check=await allRemote(rec.id,session);
  const hash=await allHash(check.raw);allCheck(session);
  if(!privateFile(check.meta.data)||String(check.meta.data.version)!==String(rec.version)||hash!==rec.hash)throw Error('Файл змінився в Google Drive. Автозбереження зупинено, щоб не перезаписати інші зміни.');
  const latest=await metaFor(rec.id);allCheck(session);
  if(!privateFile(latest.data)||!writable(latest.data)||!sameRemote(check.meta,latest,rec.id))throw fileStillChanging('Файл змінився під час перевірки. Повторіть збереження або відкрийте актуальну версію.');
  if(strongETag(latest.etag))headers['If-Match']=latest.etag;
  return headers;
 }
 // Recognize metadata-only revisions and our own earlier unconfirmed writes.
 // Never treat an unknown remote content hash as our own.
 function reconcilePersonalRevision(rec,row,hash,observedHash,meta,desiredName){
  const {pending,...clean}=rec;
  const version=String(meta.version),name=meta.name;
  if(typeof name!=='string'||!/^\d+$/.test(version))return null;
  if(pending&&pending.hash===observedHash&&pending.name===name){
   return {...clean,version,name,hash:observedHash,tabName:pending.tabName,thumbnailVersion:pending.thumbnailVersion,savedAt:Date.now()};
  }
  if(rec.hash===observedHash&&rec.name===name)return {...clean,version};
  if(hash===observedHash&&(name===desiredName||name===rec.name)){
   return {...clean,version,name,hash:observedHash,tabName:name===desiredName?row.name:rec.tabName,savedAt:Date.now()};
  }
  return null;
 }
 // A reserved ID makes creation idempotent even if the POST response is lost.
 async function createReservedPersonalFile(payload,rec,raw,session){
  try{
   await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,version&ignoreDefaultVisibility=true',{method:'POST',headers:{'Content-Type':payload.type},body:payload.body});
   return null;
  }catch(e){
   if(e?.httpStatus!==409)throw e;
   allCheck(session);
   const existing=await verifyPersonalCreation(rec.id,session);allCheck(session);
   if(existing.raw!==raw||existing.meta.data.name!==rec.pending?.name)throw Object.assign(Error('Файл із зарезервованим ID вже існує, але його вміст або назва відрізняються. Локальні зміни збережені.'),{recoverable:true});
   return existing;
  }
 }
 // A just-created file may not be immediately visible to Drive readback.
 // Retry only read-only verification of the exact reserved ID, never create
 // a second file or accept a write without matching content and metadata.
 async function verifyPersonalCreation(id,session){
  for(let attempt=0;;attempt++){
   allCheck(session);
   try{return await allRemote(id,session);}
   catch(e){
    if(attempt>=3||!(e?.httpStatus===404||allRetryable(e))||navigator.onLine===false)throw e;
    await allDelay(400*(2**attempt));
   }
  }
 }
 async function allSaveRow(row,force=false,recover=false){
  const session=token;allCheck(session);
  if(!row||typeof row.raw!=='string'||row.raw.length===0)throw Error('Локальна копія дошки недоступна.');
  if(row.id===allBoards().active()&&!window.mb78CloudBoard.cloudReady?.())throw Error('Локальні зміни ще не збережено або є конфлікт.');
  if(allPaused.has(row.id)&&!force)throw Error('Автозбереження призупинено.');
  window.mb78CloudBoard.validate(row.raw);if(new Blob([row.raw]).size>max)throw Error('Дошка перевищує 25 МБ. Збережіть JSON локально.');
  const account=await allIdentity(),hash=await allHash(row.raw);allCheck(session);
  const perform=async()=>{
   allCheck(session);
   let rec=allRead(account,row.id),adopt=allAdopted.get(row.id);
   if(adopt){rec={id:adopt.id,version:adopt.version,hash:await allHash(adopt.raw),tabName:row.name,name:adopt.name};allCheck(session);allWrite(account,row.id,rec);allAdopted.delete(row.id);}
   if(rec?.hash===hash&&rec.tabName===row.name&&rec.version&&rec.thumbnailVersion===720&&!rec.pending&&!force){allConfirmed.set(row.id,{raw:row.raw,name:row.name,at:rec.savedAt||0});return;}
   if(rec){
    for(const other of allBoards().list()){if(other.id!==row.id&&(allAdopted.get(other.id)?.id||allRead(account,other.id)?.id)===rec.id)throw Error('Цей файл відкрито у двох дошках. Закрийте одну або збережіть окрему копію.');}
   }
   const name=lessonName(row.name||'Дошка');
   async function reserve(previous){
    const generated=await(await request('https://www.googleapis.com/drive/v3/files/generateIds?count=1&space=drive')).json();allCheck(session);
    const id=generated?.ids?.[0];if(typeof id!=='string'||!id)throw Error('Google не надав ID нової дошки.');
    const fresh={id,version:null,hash:null,tabName:row.name,name,...(previous?{previousFileId:previous.id}:{})};
    allWrite(account,row.id,fresh);return fresh;
   }
   if(!rec)rec=await reserve(null);
   let remote,thumbnailUpdated=false,verifiedCreation=null;
   try{remote=await metaFor(rec.id);}catch(e){
    if(e.httpStatus!==404)throw e;
    if(rec.version){
     if(!recover)throw Object.assign(Error('Попередній файл не знайдено або доступ до нього втрачено (404). Відновіть збереження або перевірте файл у Google Drive.'),{recoverable:true});
     allCheck(session);
     localStorage.setItem(allKey(account,row.id)+':previous',JSON.stringify(rec));
     rec=await reserve(rec);
    }
   }
   allCheck(session);
   if(remote){
    const issue=driveWriteIssue(remote.data,rec.id);if(issue)throw Error(issue);
    if(rec.pending||!rec.version||String(remote.data.version)!==String(rec.version)){
     const check=await allRemote(rec.id,session),observedHash=await allHash(check.raw);allCheck(session);
     const reconciled=reconcilePersonalRevision(rec,row,hash,observedHash,check.meta.data,name);
     if(!reconciled){
      if(!recover)throw Object.assign(Error('На Google Drive є інша версія вмісту або назви. Локальна дошка збережена. Можна відкрити хмарну версію або відновити збереження в окремому файлі.'),{recoverable:true});
      localStorage.setItem(allKey(account,row.id)+':previous',JSON.stringify(rec));
      rec=await reserve(rec);remote=null;
     }else{rec=reconciled;allWrite(account,row.id,rec);remote=check.meta;}
    }
   }
   function rememberWrite(targetName){
    rec={...rec,pending:{hash,name:targetName,tabName:row.name,thumbnailVersion:thumbnailUpdated?720:rec.thumbnailVersion}};
    allWrite(account,row.id,rec);
   }
   if(!remote){
    const meta={id:rec.id,name,mimeType:'application/json',parents:[await driveFolder().catch(()=>'root')],appProperties:{mmcoMathBoard:'lesson-v1'}};
    const thumbnail=lessonThumbnail(row.raw);if(thumbnail){meta.contentHints={thumbnail};thumbnailUpdated=true;}
    allCheck(session);const payload=thumbnailUpload(row.raw,meta);
    rememberWrite(name);
    verifiedCreation=await createReservedPersonalFile(payload,rec,row.raw,session);
   }else{
    if(rec.hash!==hash||rec.tabName!==row.name||rec.thumbnailVersion!==720||(force&&remote.data.hasThumbnail===false)){
     const meta={};if(rec.tabName!==row.name)meta.name=name;
     const thumbnail=lessonThumbnail(row.raw);if(thumbnail){meta.contentHints={thumbnail};thumbnailUpdated=true;}
     const payload=thumbnailUpload(row.raw,meta);
     const headers=await personalWriteHeaders(remote,rec,session,payload.type);allCheck(session);
     rememberWrite(meta.name||remote.data.name);
     const response=await request('https://www.googleapis.com/upload/drive/v3/files/'+encodeURIComponent(rec.id)+'?uploadType=multipart&supportsAllDrives=true&fields=id,version',{method:'PATCH',headers,body:payload.body});
     const result=await response.json();allCheck(session);
     if(result.id!==rec.id||!/^\d+$/.test(String(result.version||''))||String(result.version)===String(rec.version))throw Error('Google Drive не підтвердив нову версію файла.');
     remote={...remote,writtenVersion:String(result.version)};
    }
   }
   const verified=verifiedCreation||await (remote?allRemote(rec.id,session):verifyPersonalCreation(rec.id,session));if(verified.raw!==row.raw)throw Error('Google Drive не підтвердив запис дошки або файл знову змінився.');
   if(rec.pending&&verified.meta.data.name!==rec.pending.name||rec.tabName!==row.name&&verified.meta.data.name!==name)throw Error('Google Drive не підтвердив нову назву.');
   allWrite(account,row.id,{id:rec.id,version:String(verified.meta.data.version),hash,tabName:row.name,name:verified.meta.data.name,thumbnailVersion:thumbnailUpdated?720:rec.thumbnailVersion,...(rec.previousFileId?{previousFileId:rec.previousFileId}:{}),savedAt:Date.now()});
   allConfirmed.set(row.id,{raw:row.raw,name:row.name,at:Date.now()});allErrors.delete(row.id);allManualError='';
   if(row.id===allBoards().active()&&binding?.id===rec.id){binding.saved=row.raw;binding.latest=row.raw;binding.version=String(verified.meta.data.version);binding.etag=verified.meta.etag;binding.name=verified.meta.data.name;}
  };
  if(navigator.locks?.request)await navigator.locks.request(allKey(account,row.id),perform);else await perform();
 }
 async function allScan(only=null,force=false,recover=false){
  if(!allAllowed()||!authOK()||navigator.onLine===false){if(only)throw Error('Підключіть Google Drive та перевірте мережу.');return;}
  if(!only&&allManualPending)return;
  while(allCurrentJob){if(!only)return;await allCurrentJob.catch(()=>{});}
  if(busy||syncing||archiving||dialog?.open||authAttempt){if(only)throw Error('Завершіть поточну операцію Google Drive.');allKick();return;}
  if(allCurrentJob){if(only)throw Error('Збереження ще триває.');return;}
  const work=async()=>{
   const rows=allBoards().list().filter(r=>(!only||r.id===only)&&(only||r.meaningful||allConfirmed.has(r.id)||allAdopted.has(r.id)));
   if(only&&!rows.length)throw Error('Дошку не знайдено.');
   // Idle scans must not enter the saving state or refresh the entire Drive UI.
   if(!only&&!force&&!rows.some(r=>{
    const done=allConfirmed.get(r.id),err=allErrors.get(r.id);
    return !allPaused.has(r.id)&&!(done?.raw===r.raw&&done?.name===r.name)&&!(err?.raw===r.raw&&err?.name===r.name&&Date.now()-err.at<30000);
   }))return;
   allBusy=true;refresh();
   try{
    for(const r of rows){
     if(!allAllowed()||!authOK()){if(only)throw Error('Сеанс Google завершився.');break;}
     const done=allConfirmed.get(r.id),err=allErrors.get(r.id);
     if(!force&&(allPaused.has(r.id)||(done?.raw===r.raw&&done?.name===r.name)||(err?.raw===r.raw&&err?.name===r.name&&Date.now()-err.at<30000)))continue;
     try{await allSaveWithRetry(r,force,recover);allErrors.delete(r.id);}
     catch(e){allErrors.set(r.id,{raw:r.raw,name:r.name,at:Date.now(),message:e.message||'Помилка Google Drive.',recoverable:e.recoverable===true});if(only)throw e;}
    }
   }finally{allBusy=false;refresh();}
  };
  const job=Promise.resolve().then(work);allCurrentJob=job;try{await job;}finally{if(allCurrentJob===job)allCurrentJob=null;allKick();}
 }
 function allRetryable(e){return e?.transient===true||[429,500,502,503,504].includes(e?.httpStatus);}
 async function allSaveWithRetry(row,force,recover){
  const session=token;
  for(let attempt=0;;attempt++){
   allCheck(session);
   try{return await allSaveRow(row,force,recover&&attempt===0);}
   catch(e){if(attempt>=2||!allRetryable(e)||navigator.onLine===false)throw e;await allDelay(800*(2**attempt));}
  }
 }
 function allEnsure(id,recover=false){
  if(!allAllowed()||!authOK())return Promise.reject(Error('Спочатку підключіть Google Drive.'));
  if(allManualJobs.has(id))return allManualJobs.get(id);
  const session=token;
  allManualPending++;allStatusSoon();
  const job=allManualTail.catch(()=>{}).then(async()=>{
   allCheck(session);
   const waitUntil=Date.now()+30000;
   while(allCurrentJob||busy||syncing||archiving||dialog?.open||authAttempt){
    allCheck(session);if(Date.now()>=waitUntil)throw Error('Google Drive зайнятий іншою операцією. Локальні зміни збережені.');
    await allDelay(150);
   }
   for(let attempt=0;attempt<3;attempt++){
    allCheck(session);
    if(!allBoards().flush(id)){if(attempt<2){await allDelay(250);continue;}throw Error('Не вдалося підтвердити локальне збереження.');}
    await allScan(id,true,recover&&attempt===0);
    const row=allBoards().list().find(r=>r.id===id),done=allConfirmed.get(id);
    if(row&&done?.raw===row.raw&&done?.name===row.name)return true;
    if(!row)throw Error('Дошку закрито.');
    if(attempt<2)await allDelay(250);
   }
   allKick(100);
   throw Error('Під час запису з’явилися нові зміни. Автозбереження продовжиться.');
  });
  const tracked=job.finally(()=>{allManualJobs.delete(id);allManualPending--;allStatusSoon();allKick();});
  allManualJobs.set(id,tracked);allManualTail=tracked;allStatusUI();
  return tracked;
 }
 function allConnect(done){
  if(authOK()){done(true);return;}
  open('save');const host=dialog;if(!host?.open){done(false);return;}
  allAuthHost=host;host.addEventListener('close',()=>{if(allAuthHost===host)allAuthHost=null;setTimeout(()=>done(authOK()),0);},{once:true});
  const note=host.querySelector('[data-status]');if(note)note.textContent='Підключіть Google, щоб автоматично зберігати всі особисті дошки.';
  beginAuth();
 }
 window.mb710Drive={authorized:authOK,ensure:allEnsure,connect:allConnect,forget:allForget,kick:allKick,busy:()=>allBusy,confirmed(id){const r=allBoards()?.list().find(x=>x.id===id),d=allConfirmed.get(id);return !!r&&d?.raw===r.raw&&d?.name===r.name;}};
 window.addEventListener('online',()=>allKick(100));
 window.addEventListener('offline',allStatusSoon);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){allStatusSoon();if(allDue&&Date.now()>=allDue)allKick(0);}});
 window.addEventListener('beforeunload',e=>{if(!allAllowed())return;try{if(allBoards().list().some(r=>{const d=allConfirmed.get(r.id);return r.meaningful&&!(d?.raw===r.raw&&d?.name===r.name);})){e.preventDefault();e.returnValue='';}}catch{}});
 
 const mb709CloudTabs=new Map();
 function mb709CanSwitch(){return !busy&&!syncing&&!archiving&&!authAttempt&&!dialog?.open;}
 function mb709Switch(from,to){
  if(!mb709CanSwitch())return false;
  cancelSyncTimer();
  if(binding)mb709CloudTabs.set(from,{binding,state:syncState,text:syncText});else mb709CloudTabs.delete(from);
  const saved=mb709CloudTabs.get(to);mb709CloudTabs.delete(to);
  binding=saved?.binding||null;
  syncStatus(saved?.state||'idle',saved?.text||'');
  if(binding?.enabled){if(!authOK())pause('Сеанс Google завершився. Підключіть Drive повторно.');else schedule();}
  return true;
 }
 window.mb309Cloud={changed,detach,canSwitchTab:mb709CanSwitch,switchTab:mb709Switch,localFailure(){if(binding?.enabled)pause('Локальне збереження не підтверджено. Збережіть JSON та усуньте помилку перед відновленням автозбереження.');}};
window.addEventListener('online',()=>{if(binding?.enabled)schedule(1000)});
window.addEventListener('offline',()=>{if(binding?.enabled)syncStatus('pending','Немає мережі. Зміни залишаються локально.')});
window.addEventListener('beforeunload',e=>{if(binding&&binding.latest!==binding.saved&&(binding.enabled||syncing)){e.preventDefault();e.returnValue='';}});

// v648: a new access token cannot inherit a previous account's list or writable binding.
function adoptSession(value,expiry){
 if(token!==value){allReset();mb709CloudTabs.clear();if(binding)detach('Сеанс Google оновлено. Відкрийте файл повторно для автозбереження.');lessons=[];nextPage='';listed=false;if(dialog){for(const [selector,value] of [['[data-name]','MathBoard — урок'],['[data-search]',''],['[data-sort]','new']]){const field=dialog.querySelector(selector);if(field)field.value=value;}const star=dialog.querySelector('[data-starred]');if(star)star.checked=false;}}
 token=value;expires=expiry;if(dialog)renderList();if(authOK())allKick(100);
 window.mbStudents?.driveChanged();window.mbOwnExercise?.driveChanged();
}
let profile=null;
async function showProfile(){const account=token,host=dialog;const data=await(await request('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)')).json();if(token!==account||!authOK()||dialog!==host||!host?.open)throw Error('Сеанс Google змінився.');if(!data?.user||typeof data.user.displayName!=='string'&&typeof data.user.emailAddress!=='string')throw Error('Профіль Drive недоступний.');profile={account,label:[data.user.displayName,data.user.emailAddress].filter(v=>typeof v==='string'&&v).join(' · ')};refresh();}
function status(t){if(dialog?.open)dialog.querySelector('[data-status]').textContent=t}
function refresh(){if(profile&&(!authOK()||profile.account!==token))profile=null;syncUI();if(!dialog?.open)return;for(const b of dialog.querySelectorAll('button[data-op]')){let op=b.dataset.op;b.disabled=busy||syncing||archiving||allBusy||!!authAttempt||(op==='connect'?!validConfig()||authOK():op==='disconnect'?!token:op==='student-export'?false:!authOK()||(op==='pick'&&!pickerConfig())||(op==='more'&&!nextPage));}for(const b of dialog.querySelectorAll('[data-file-action]'))b.disabled=busy||syncing||archiving||allBusy||!authOK()||b.dataset.allowed==='false';const accountLabel=dialog.querySelector('[data-profile]');if(accountLabel)accountLabel.textContent=profile?.label||'';dialog.querySelector('[data-state]').textContent=authOK()?'Підключено до Google Drive':'Підключіть Google Drive, щоб продовжити.';dialog.querySelector('[data-op=connect]').hidden=authOK();const consent=dialog.querySelector('[data-auto-consent]');if(consent)consent.hidden=authOK();dialog.querySelector('[data-drive-content]').hidden=!authOK();}
function loadScript(url,ready){return new Promise((resolve,reject)=>{
 const el=document.createElement('script');let done=false,timer=null;
 const finish=error=>{if(done)return;done=true;clearTimeout(timer);el.onload=el.onerror=null;
  if(!error&&ready&&!ready())error=Error('Бібліотека Google не готова. Повторіть підключення.');
  if(error){el.remove();reject(error)}else resolve();
 };
 timer=setTimeout(()=>finish(Error('Google не відповідає. Перевірте мережу та повторіть.')),20000);
 el.src=url;el.async=true;el.onload=()=>finish();el.onerror=()=>finish(Error('Не вдалося завантажити Google. Перевірте підключення.'));
 try{document.head.append(el)}catch(error){finish(error)}
})}
async function prepare(){if(!validConfig())return;const ready=()=>!!window.google?.accounts?.oauth2?.initTokenClient;if(ready())return;loading??=loadScript('https://accounts.google.com/gsi/client',ready).finally(()=>{loading=null});await loading;}
// v653: one authorization attempt per dialog, no persistent tokens.
function endSession(message){clearTimeout(expiryTimer);expiryTimer=null;adoptSession('',0);status(message);refresh();}
let unifiedDrive=false,unifiedSubject='';
function canRenewUnified(){return unifiedDrive&&!!window.mbUnifiedAccount?.active();}
function watchExpiry(delay){
 clearTimeout(expiryTimer);const account=token;
 expiryTimer=setTimeout(async()=>{
  expiryTimer=null;if(token!==account)return;
  if(canRenewUnified()){
   if(busy||syncing||archiving||allBusy){watchExpiry(10000);return;}
   if(navigator.onLine===false){if(!authOK())refresh();watchExpiry(30000);return;}
   try{await window.mbUnifiedAccount.renew();return;}catch(e){
    if(token!==account||!canRenewUnified())return;
    if(e?.code===401||e?.code===409){
     expires=0;status('Потрібно відновити доступ Google Drive. Локальні зміни збережено.');refresh();return;
    }
    if(!authOK()){status('Google Drive тимчасово недоступний. Відновлюємо доступ; зміни залишаються локально.');refresh();}
    watchExpiry(30000);return;
   }
  }
  if(!authOK())endSession('Сеанс Google завершився. Увійдіть у MathBoard повторно.');
  else watchExpiry(Math.max(0,expires-Date.now())+50);
 },delay??(Math.max(0,expires-Date.now()-(unifiedDrive?120000:0))+50));
}
function recoverExpiredDrive(){
 if(canRenewUnified()){expires=0;status('Відновлюємо Google Drive. Зміни залишаються локально.');refresh();watchExpiry(1000);}
 else endSession('Сеанс Google завершився. Підключіть Drive повторно.');
}
window.mbUnifiedDrive={ready:()=>unifiedDrive&&authOK(),accept(d){const sec=Number(d?.expiresIn);if(typeof d?.accessToken!=='string'||!d.accessToken||!Number.isFinite(sec)||sec<=60)return false;
 if(typeof d.subject!=='string'||!d.subject)return false;const same=unifiedDrive&&!!token&&unifiedSubject===d.subject;unifiedDrive=true;unifiedSubject=d.subject;const next=d.accessToken,expiry=Date.now()+(Math.min(sec,86400)-30)*1000;
 if(same){token=next;expires=expiry;if(allAccount)allAccount.token=next;if(profile)profile.account=next;allKick(100);}else adoptSession(next,expiry);
 watchExpiry();refresh();return true;},clear(){unifiedDrive=false;unifiedSubject='';endSession('Ви вийшли з Google-акаунта.');}};
window.addEventListener('online',()=>{if(canRenewUnified()&&!authOK())watchExpiry(1000);});
function cancelAuth(host){if(authAttempt?.host===host){clearTimeout(authAttempt.timer);authAttempt=null;}}
function beginAuth(){const host=dialog;if(!host?.open||authAttempt||authOK()||!validConfig())return;
 if(window.mbUnifiedAccount){if(window.mbUnifiedAccount.active()){status('Відновлюємо Google Drive…');window.mbUnifiedAccount.renew().then(()=>{if(dialog!==host||!host.open)return;if(allAuthHost===host)host.close();else if(host.dataset.view==='lessons'||host.dataset.view==='pick')run(()=>list());}).catch(()=>{if(dialog!==host||!host.open)return;host.addEventListener('close',()=>setTimeout(()=>window.mbUnifiedAccount.open(),0),{once:true});host.close();});}else{host.addEventListener('close',()=>setTimeout(()=>window.mbUnifiedAccount.open(),0),{once:true});host.close();}return;}if(!window.google?.accounts?.oauth2?.initTokenClient){status('Підготовка Google…');prepare().then(()=>{if(dialog===host&&host.open)status('Google готовий. Натисніть «Підключити Google».')}).catch(e=>{if(dialog===host)status(e.message)});return;}
 const attempt={host,timer:null};authAttempt=attempt;refresh();
 const finish=(r,error)=>{if(authAttempt!==attempt)return;cancelAuth(host);if(dialog!==host||!host.open){refresh();return;}
  if(error||!r||r.error||typeof r.access_token!=='string'||!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,scope)){status(error||'Google не надав дозвіл на вибрані файли Drive.');refresh();return;}
  const seconds=Number(r.expires_in);if(!Number.isFinite(seconds)||seconds<=30){status('Google повернув недійсний термін сеансу. Повторіть підключення.');refresh();return;}
  adoptSession(r.access_token,Date.now()+Math.min(seconds-30,86400)*1000);watchExpiry();status('Доступ отримано. Особисті дошки зберігатимуться автоматично.');refresh();if(allAuthHost===host){host.close();return;}if(host.dataset.view==='lessons'||host.dataset.view==='pick')run(()=>list());};
 attempt.timer=setTimeout(()=>finish(null,'Час входу в Google вичерпано. Повторіть підключення.'),120000);
 try{const client=google.accounts.oauth2.initTokenClient({client_id:cfg.clientId,scope,callback:r=>finish(r),error_callback:e=>finish(null,e?.type==='popup_failed_to_open'?'Браузер заблокував вікно Google. Дозвольте спливні вікна для MathBoard.':'Вхід у Google скасовано або не завершено.')});client.requestAccessToken({prompt:''});}catch(e){finish(null,'Не вдалося відкрити вхід Google. Повторіть підключення.');}}
function requireAuth(){if(!authOK()){recoverExpiredDrive();throw Error('Сеанс Google завершився. Підключіть Drive повторно.')}}
async function request(url,options={}){requireAuth();const account=token,headers=new Headers(options.headers||{});headers.set('Authorization','Bearer '+account);const signal=options.signal||(typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function'?AbortSignal.timeout(60000):undefined);let res;try{res=await fetch(url,{...options,headers,signal,credentials:'omit',cache:'no-store',redirect:'error'});}catch(e){if(e?.name==='TimeoutError')throw Object.assign(Error('Google Drive не відповів вчасно.'),{transient:true});if(e?.name==='TypeError')throw Object.assign(Error('Тимчасова помилка мережі Google Drive.'),{transient:true});throw e;}if(token!==account)throw Error('Сеанс Google змінився.');if(res.status===401){recoverExpiredDrive();throw Error('Сеанс Google завершився. Підключіть Drive повторно.')}if(!res.ok){let reason='';try{const d=await res.json();const v=d?.error?.errors?.[0]?.reason||d?.error?.status;if(typeof v==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(v))reason=' ('+v+')';}catch{}throw Object.assign(Error('Google Drive: HTTP '+res.status+reason+'. Перевірте дозволи й налаштування API.'),{httpStatus:res.status});}requireAuth();if(options.method==='POST'&&url.includes('/files?'))tidied='';return res;}
async function bounded(res,limit=max){const message='Файл перевищує допустимий розмір ('+limit+' байт).';let size=Number(res.headers.get('content-length'));if(size>limit){try{await res.body?.cancel()}catch{}throw Error(message);}if(!res.body){let b=await res.blob();if(b.size>limit)throw Error(message);return b}let reader=res.body.getReader(),chunks=[],n=0;try{for(;;){let {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>limit){try{await reader.cancel()}catch{}throw Error(message)}chunks.push(value)}return new Blob(chunks)}finally{reader.releaseLock()}}
// v316: archive immutable room snapshots into a new private-by-default folder. No room tokens or Drive tokens cross services.
let archiving=false;
const archiveReady=()=>authOK()&&!busy&&!syncing&&!archiving&&!new URLSearchParams(location.search).has('mbOnlineRoom');
async function archiveRooms(entries,progress=()=>{}){
 if(!archiveReady())throw Error('Google Drive не підключено або зайнято.');
 if(!Array.isArray(entries)||entries.length<1||entries.length>40)throw Error('Некоректний список кімнат.');
 for(const e of entries){if(typeof e.name!=='string'||typeof e.raw!=='string'||new Blob([e.raw]).size>max||!Number.isSafeInteger(e.revision)||e.revision<1)throw Error('Некоректна копія кімнати.');window.mb78CloudBoard.validate(e.raw);}
 archiving=true;refresh();const accountToken=token;let count=0,folder=null;const name='MathBoard — роботи '+new Date().toISOString().replace(/[:.]/g,'-');
 const ensure=()=>{if(token!==accountToken||!authOK())throw Error('Сеанс Google змінився.');};
 try{
  ensure();folder=await(await request(base+'?fields=id,name&ignoreDefaultVisibility=true',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,mimeType:'application/vnd.google-apps.folder'})})).json();
  if(!folder.id)throw Error('Не отримано ID папки.');
  for(const [i,e] of entries.entries()){
   ensure();progress('Збереження '+(i+1)+' із '+entries.length+' · '+e.name);
   const boundary='mmco_'+Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
   const meta={name:String(i+1).padStart(2,'0')+' — '+e.name.slice(0,90)+' — v'+e.revision+'.json',mimeType:'application/json',parents:[folder.id],appProperties:{mmcoMathBoard:'lesson-v1',mmcoRoomRevision:String(e.revision)}};
   const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(meta),'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n',e.raw,'\r\n--'+boundary+'--\r\n']);
   const file=await(await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name&ignoreDefaultVisibility=true',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body})).json();
   ensure();if(!file.id)throw Error('Не отримано ID файла.');const saved=await bounded(await request(base+'/'+encodeURIComponent(file.id)+'?alt=media'),max);
   const text=await saved.text();ensure();if(text!==e.raw)throw Error('Вміст копії не підтверджено.');count++;
  }
  return {count,name:folder.name||name};
 }catch(e){throw Error('Підтверджено '+count+' із '+entries.length+' файлів. '+(folder?'Перевірте папку «'+(folder.name||name)+'». ':'Перевірте Google Drive на наявність нової папки. ')+e.message+' Не повторюйте без перевірки: можуть залишитися часткові копії.');}finally{archiving=false;refresh();}
}
window.mb316Drive={ready:archiveReady,archive:archiveRooms};
// Everything MathBoard keeps on the teacher's Drive lives in one folder. The app sees only what it made itself,
// so a folder that the teacher made by hand under the same name stays unknown to it.
const folderType='application/vnd.google-apps.folder',folderName='MathBoard';
const stored=k=>{try{return localStorage.getItem(k)||''}catch{return ''}},store=(k,v)=>{try{localStorage.setItem(k,v)}catch{}};
const locked=(name,work)=>navigator.locks?.request?navigator.locks.request(name,work):work();
let folderFound=null,tidied='',tidyTries=0;
async function driveFolder(){
 const account=await allIdentity();
 if(folderFound?.account===account&&Date.now()-folderFound.at<300000)return folderFound.id;
 const k='mathboard-drive-folder-v1:'+account;
 return locked(k,async()=>{
  let id=stored(k);
  if(id)try{const f=await(await request(base+'/'+encodeURIComponent(id)+'?fields=id,trashed,mimeType')).json();if(f.trashed!==false||f.mimeType!==folderType)id='';}
  catch(e){if(e.httpStatus!==404)throw e;id='';}
  if(!id){
   const p=new URLSearchParams({q:"trashed = false and 'me' in owners and mimeType = '"+folderType+"' and name = '"+folderName+"'",fields:'files(id,name)',orderBy:'createdTime',pageSize:'5'});
   id=readListing(await(await request(base+'?'+p)).json()).files[0]?.id||'';
  }
  if(!id)id=(await(await request(base+'?fields=id&ignoreDefaultVisibility=true',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:folderName,mimeType:folderType,parents:['root'],appProperties:{mmcoMathBoard:'root-folder-v1'}})})).json()).id;
  if(typeof id!=='string'||!id)throw Error('Не отримано папку MathBoard на Google Диску.');
  store(k,id);folderFound={account,id,at:Date.now()};return id;
 });
}
// Files that older versions left at the top of the Drive move into the folder. What the teacher put elsewhere stays there.
async function tidyDrive(){
 if(!allAllowed()||!authOK()||allCurrentJob||allManualPending||busy||syncing||archiving||dialog?.open||authAttempt||navigator.onLine===false)return;
 const work=async()=>{
  const account=await allIdentity();if(tidied===account||tidyTries>=5)return;
  const p=new URLSearchParams({q:"trashed = false and 'me' in owners and 'root' in parents",fields:'nextPageToken,files(id,name,mimeType,parents,appProperties)',pageSize:'100'});
  const data=readListing(await(await request(base+'?'+p)).json());
  const mine=data.files.filter(f=>(f.appProperties?.mmcoMathBoard||f.name.startsWith('MathBoard — роботи '))&&!(f.mimeType===folderType&&f.name===folderName));
  if(!mine.length){tidied=account;return;}
  const folder=await driveFolder(),queue=mine.slice(0,40);let failed=0;
  await Promise.all([1,2,3,4].map(async()=>{for(let f;f=queue.shift();){
   try{await request(base+'/'+encodeURIComponent(f.id)+'?'+new URLSearchParams({addParents:folder,removeParents:f.parents?.join(',')||'root',fields:'id'}),{method:'PATCH',headers:{'Content-Type':'application/json'},body:'{}'});}
   catch{failed++;}
  }}));
  if(failed)tidyTries++;else if(mine.length<=40&&!data.next)tidied=account;
 };
 const job=work();allCurrentJob=job;try{await job;}finally{if(allCurrentJob===job)allCurrentJob=null;}
}
// A copy of a shared board, one file for each board. The board itself lives on the server; this file only follows it.
async function saveSharedCopy({key,name,raw,once}){
 requireAuth();const own=token,file=lessonName(name),ensure=()=>{if(token!==own||!authOK())throw Error('Сеанс Google змінився.');};
 window.mb78CloudBoard.validate(raw);if(new Blob([raw]).size>max)throw Error('Дошка з фотографіями перевищує 25 МБ.');
 const account=await allIdentity(),hash=await allHash(raw),k='mathboard-drive-shared-v1:'+account+':'+key;
 return locked(k,async()=>{
  ensure();let rec=null;try{rec=JSON.parse(stored(k))}catch{}
  let old=null;const fields='id,name,version,trashed';
  if(rec?.id)try{old=await(await request(base+'/'+encodeURIComponent(rec.id)+'?fields='+fields)).json();if(old.trashed!==false)old=null;}catch(e){if(e.httpStatus!==404)throw e;}
  if(old&&rec.hash===hash&&rec.name===file)return old.id;
  if(!old){
   const p=new URLSearchParams({q:"trashed = false and 'me' in owners and appProperties has { key='mmcoBoard' and value='"+key+"' }",fields:'files('+fields+')',orderBy:'createdTime',pageSize:'5'});
   old=readListing(await(await request(base+'?'+p)).json()).files[0]||null;rec=null;
  }
  // A board for one time opens from the list of lessons as a personal one. Work continued there is not overwritten.
  if(old&&rec&&once&&String(old.version)!==rec.version){
   const there=await(await bounded(await request(base+'/'+encodeURIComponent(old.id)+'?alt=media'))).text();
   if(await allHash(there)!==rec.hash)throw Error('Файл на Google Диску змінено окремо, тому копія більше не оновлюється.');
  }
  const meta={appProperties:{mmcoMathBoard:once?'lesson-v1':'shared-board-v1',mmcoBoard:key}},thumbnail=lessonThumbnail(raw);
  if(thumbnail)meta.contentHints={thumbnail};
  if(!old)Object.assign(meta,{name:file,mimeType:'application/json',parents:[await driveFolder()]});
  else if(rec&&rec.name!==file)meta.name=file;
  ensure();const payload=thumbnailUpload(raw,meta);
  const saved=await(await request('https://www.googleapis.com/upload/drive/v3/files'+(old?'/'+encodeURIComponent(old.id):'')+'?uploadType=multipart&fields=id,version'+(old?'':'&ignoreDefaultVisibility=true'),{method:old?'PATCH':'POST',headers:{'Content-Type':payload.type},body:payload.body})).json();
  if(typeof saved.id!=='string'||!saved.id)throw Error('Google Drive не підтвердив копію.');
  store(k,JSON.stringify({id:saved.id,version:String(saved.version),name:file,hash}));
  return saved.id;
 });
}
window.mbSharedDrive={ready:authOK,save:saveSharedCopy,changed:allStatusSoon};
// Private lists of the teacher: one owned file with its own type tag for each, never listed among lessons.
const listMax=5*1024*1024;
const listSession=(tag,name,folder)=>async()=>{
 const own=token,id=await allIdentity();
 const ensure=()=>{if(token!==own||!authOK())throw Error('Сеанс Google змінився.');};
 ensure();
 return {account:id,
  async load(){
   const p=new URLSearchParams({q:"trashed = false and 'me' in owners and appProperties has { key='mmcoMathBoard' and value='"+tag+"' }",fields:'files(id,name)',orderBy:'createdTime',pageSize:'20'});
   ensure();const found=readListing(await(await request(base+'?'+p)).json()).files,out=[];
   for(const f of found){ensure();out.push({id:f.id,raw:await(await bounded(await request(base+'/'+encodeURIComponent(f.id)+'?alt=media'),listMax)).text()});}
   ensure();return out;
  },
  async save(fileId,raw){
   ensure();
   if(fileId){await request('https://www.googleapis.com/upload/drive/v3/files/'+encodeURIComponent(fileId)+'?uploadType=media&fields=id',{method:'PATCH',headers:{'Content-Type':'application/json; charset=UTF-8'},body:raw});ensure();return;}
   const payload=thumbnailUpload(raw,{name,mimeType:'application/json',...(folder?{parents:[await driveFolder()]}:{}),appProperties:{mmcoMathBoard:tag}});
   await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id&ignoreDefaultVisibility=true',{method:'POST',headers:{'Content-Type':payload.type},body:payload.body});ensure();
  }};
};
window.mbStudentsDrive={ready:authOK,session:listSession('students-v1','MathBoard — учні, розклад і оплати.json')};
window.mbOwnExerciseDrive={ready:authOK,session:listSession('own-exercises-v1','MathBoard — власні вправи.json',true)};
// Textbooks of the teacher: large files in the same folder, never listed among lessons. Numbers of pages stand in appProperties.
const bookTag='textbook-v1',bookUpload='https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size&ignoreDefaultVisibility=true';
// A book may travel for many minutes, so only a minute without a single byte ends it.
function bookStall(stop){let timer;const moved=()=>{clearTimeout(timer);timer=setTimeout(stop,60000);};moved();return {moved,end:()=>clearTimeout(timer)};}
const bookURL=id=>base+'/'+encodeURIComponent(id);
const bookPatch=(id,body)=>request(bookURL(id)+'?fields=id',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
async function bookList(){
 const files=[];let next='';
 do{
  const p=new URLSearchParams({q:"trashed = false and 'me' in owners and appProperties has { key='mmcoMathBoard' and value='"+bookTag+"' }",fields:'nextPageToken,files(id,name,mimeType,size,sha256Checksum,appProperties)',orderBy:'createdTime',pageSize:'100'});
  if(next)p.set('pageToken',next);
  const part=readListing(await(await request(base+'?'+p)).json());files.push(...part.files);next=part.next;
 }while(next&&files.length<1000);
 return files;
}
// 'there'; 'removed' by the teacher in MathBoard on another device; 'gone' when the file was deleted on the Drive itself.
async function bookState(id){
 try{const f=await(await request(bookURL(id)+'?fields=id,trashed,appProperties')).json();return f.trashed===false?'there':f.appProperties?.removed==='1'?'removed':'gone';}
 catch(e){if(e.httpStatus===404)return 'gone';throw e;}
}
async function bookSave(file,name,props,progress){
 const meta={name:name,mimeType:file.type,parents:[await driveFolder()],appProperties:{mmcoMathBoard:bookTag,...props}};
 const place=(await request(bookUpload,{method:'POST',headers:{'Content-Type':'application/json; charset=UTF-8','X-Upload-Content-Type':file.type},body:JSON.stringify(meta)})).headers.get('Location');
 if(!place)throw Error('Google Drive не відкрив завантаження.');
 // The address of the upload carries its own permission, so a token renewed on the way does no harm. Only XMLHttpRequest tells how much is sent.
 const saved=await new Promise((resolve,reject)=>{
  const x=new XMLHttpRequest(),stall=bookStall(()=>x.abort()),lost=()=>{stall.end();reject(Error('Тимчасова помилка мережі Google Drive.'));};
  x.open('PUT',place);x.responseType='json';
  x.upload.onprogress=e=>{stall.moved();if(e.total)progress(e.loaded/e.total);};
  x.onerror=x.onabort=lost;
  x.onload=()=>{stall.end();if(x.status===200||x.status===201)resolve(x.response);else reject(Error('Google Drive: HTTP '+x.status+' ('+(x.response?.error?.errors?.[0]?.reason||'')+').'));};
  x.send(file);
 });
 if(typeof saved?.id!=='string'||!saved.id||Number(saved.size)!==file.size)throw Error('Google Drive не підтвердив файл.');
 return saved.id;
}
async function bookRead(id,size,progress){
 const control=new AbortController(),stall=bookStall(()=>control.abort());
 try{
  const reader=(await request(bookURL(id)+'?alt=media',{signal:control.signal})).body.getReader(),chunks=[];let n=0;
  for(let part;!(part=await reader.read()).done;){stall.moved();chunks.push(part.value);n+=part.value.byteLength;progress(n/size);}
  if(n!==size)throw Error('Файл завантажився не повністю.');
  return new Blob(chunks);
 }finally{stall.end();}
}
window.mbTextbookDrive={ready:authOK,account:allIdentity,list:bookList,state:bookState,save:bookSave,read:bookRead,note:(id,props)=>bookPatch(id,{appProperties:props}),
 async trash(id){try{await bookPatch(id,{trashed:true,appProperties:{removed:'1'}});}catch(e){if(e.httpStatus!==404)throw e;}}};
// v322: template files use a separate type tag and never acquire a lesson autosave binding.
const templateTag='template-v1',templateMax=4*1024*1024+4096;
function readListing(data){
 if(!data||typeof data!=='object'||(data.files!=null&&!Array.isArray(data.files))||data.nextPageToken!=null&&typeof data.nextPageToken!=='string'||(data.files||[]).some(f=>!f||typeof f.id!=='string'||!f.id||typeof f.name!=='string'))throw Error('Google Drive повернув некоректний список файлів.');
 return {files:data.files||[],next:data.nextPageToken||''};
}
function readableSnapshot(m,id,tag,limit){return m?.data?.id===id&&m.data.trashed===false&&m.data.appProperties?.mmcoMathBoard===tag&&m.data.mimeType==='application/json'&&m.data.capabilities?.canDownload!==false&&!(Number(m.data.size)>limit)&&/^\d+$/.test(String(m.data.version||''));}

function templateReady(){return archiveReady()&&!binding?.enabled&&!new URLSearchParams(location.search).has('mbWorkspace');}
async function templateTask(fn){if(!templateReady())throw Error('Підключіть Drive на особистій дошці та призупиніть автозбереження.');archiving=true;refresh();const original=token;const ensure=()=>{if(token!==original||!authOK())throw Error('Сеанс Google змінився.');};try{return await fn(ensure);}finally{archiving=false;refresh();}}
async function templateList(page=''){return templateTask(async ensure=>{const p=new URLSearchParams({q:"trashed = false and appProperties has { key='mmcoMathBoard' and value='template-v1' }",fields:'nextPageToken,files(id,name,modifiedTime)',orderBy:'modifiedTime desc',pageSize:'50'});if(page)p.set('pageToken',page);const data=await(await request(base+'?'+p)).json();ensure();return readListing(data);});}
async function templateRead(id){return templateTask(async ensure=>{const before=await metaFor(id);ensure();if(!readableSnapshot(before,id,templateTag,templateMax))throw Error('Файл не є доступним шаблоном MathBoard.');const raw=await(await bounded(await request(base+'/'+encodeURIComponent(id)+'?alt=media'),templateMax)).text();ensure();const after=await metaFor(id);ensure();if(!sameRemote(before,after,id)||!readableSnapshot(after,id,templateTag,templateMax))throw Error('Шаблон змінився. Повторіть відкриття.');window.mb322Templates.decode(raw);return raw;});}
async function templateSave(name,raw){return templateTask(async ensure=>{const value=window.mb322Templates.decode(raw);if(new Blob([raw]).size>templateMax)throw Error('Шаблон завеликий.');const boundary='mmco_'+Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');const meta={name:'MathBoard — шаблон — '+value.title+'.json',mimeType:'application/json',appProperties:{mmcoMathBoard:templateTag}};const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(meta),'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n',raw,'\r\n--'+boundary+'--\r\n']);let f;try{f=await(await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name&ignoreDefaultVisibility=true',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body})).json();ensure();if(!f.id)throw Error('Не отримано ID файла.');const saved=await(await bounded(await request(base+'/'+encodeURIComponent(f.id)+'?alt=media'),templateMax)).text();ensure();if(saved!==raw)throw Error('Вміст відрізняється.');return f;}catch(e){throw Error('Не вдалося підтвердити нову копію. Перевірте список шаблонів перед повтором. '+e.message);}});}
window.mb322Drive={ready:templateReady,list:templateList,read:templateRead,save:templateSave};
// v325: private project snapshots. Never bind project files to lesson autosave.
const projectTag='project-v1',projectLimit=10*1024*1024;
async function projectList(page=''){return templateTask(async ensure=>{const p=new URLSearchParams({q:"trashed = false and appProperties has { key='mmcoMathBoard' and value='project-v1' }",fields:'nextPageToken,files(id,name,modifiedTime)',orderBy:'modifiedTime desc',pageSize:'50'});if(page)p.set('pageToken',page);const data=await(await request(base+'?'+p)).json();ensure();return readListing(data);});}
async function projectRead(id){return templateTask(async ensure=>{const before=await metaFor(id);ensure();if(!readableSnapshot(before,id,projectTag,projectLimit))throw Error('Файл не є доступною копією проєкту.');const raw=await(await bounded(await request(base+'/'+encodeURIComponent(id)+'?alt=media'),projectLimit)).text();ensure();const after=await metaFor(id);ensure();if(!sameRemote(before,after,id)||!readableSnapshot(after,id,projectTag,projectLimit))throw Error('Проєкт змінився під час читання. Повторіть імпорт.');window.mb325Projects.decode(raw);return raw;});}
async function projectSave(raw){return templateTask(async ensure=>{const v=window.mb325Projects.decode(raw);let folder=null,count=0;const name=['MathBoard',v.grade?(v.grade==='Інший'?v.grade:v.grade+' клас'):'',v.period,v.title,new Date().toISOString().replace(/[:.]/g,'-')].filter(Boolean).join(' — ').slice(0,220);async function upload(name,content,tag,limit){ensure();const boundary='mmco_'+Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');const meta={name,mimeType:'application/json',parents:[folder.id],appProperties:{mmcoMathBoard:tag}};const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(meta),'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n',content,'\r\n--'+boundary+'--\r\n']);const f=await(await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name&ignoreDefaultVisibility=true',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body})).json();ensure();if(!f.id)throw Error('Не отримано ID файла.');const saved=await(await bounded(await request(base+'/'+encodeURIComponent(f.id)+'?alt=media'),limit)).text();ensure();if(saved!==content)throw Error('Не підтверджено вміст файла.');count++;return f;}
 try{ensure();folder=await(await request(base+'?fields=id,name&ignoreDefaultVisibility=true',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,mimeType:'application/vnd.google-apps.folder',appProperties:{mmcoMathBoard:'project-folder-v1'}})})).json();ensure();if(!folder.id)throw Error('Не отримано ID папки.');for(const [i,l] of v.lessons.entries())await upload(String(i+1).padStart(2,'0')+' — '+l.title+'.json',l.raw,'project-lesson-v1',2*1024*1024);const f=await upload('Проєкт — '+v.title+'.json',raw,projectTag,projectLimit);return {name:folder.name||name,id:f.id,count};}catch(e){throw Error('Підтверджено '+count+' із '+(v.lessons.length+1)+' файлів. '+(folder?'Перевірте папку «'+(folder.name||name)+'». ':'Перевірте наявність нової папки. ')+e.message+' Не повторюйте без перевірки: могли залишитися часткові копії.');}});}
window.mb325Drive={ready:templateReady,list:projectList,read:projectRead,save:projectSave};


async function save(){const account=token;let name=lessonName(dialog.querySelector('[data-name]').value);const raw=window.mb78CloudBoard.snapshot();if(new Blob([raw]).size>max)throw Error('Урок перевищує 25 МБ. Скористайтеся локальним JSON.');window.mb78CloudBoard.validate(raw);let boundary='mmco_'+Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');let meta={name,mimeType:'application/json',appProperties:{mmcoMathBoard:'lesson-v1'}};const thumbnail=lessonThumbnail(raw);if(thumbnail)meta.contentHints={thumbnail};let body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(meta),'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n',raw,'\r\n--'+boundary+'--\r\n']);let result;try{let res=await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name&ignoreDefaultVisibility=true',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});result=await res.json();}catch(e){throw Error('Створення копії не підтверджено. Перевірте список файлів Drive перед повтором. '+e.message);}status('Копію завантажено; перевіряю запис…');try{if(token!==account||!authOK()||typeof result?.id!=='string'||!result.id)throw Error('Сеанс Google змінився або ID копії відсутній.');let before=await metaFor(result.id);if(token!==account||!authOK())throw Error('Сеанс Google змінився.');let check=await bounded(await request(base+'/'+encodeURIComponent(result.id)+'?alt=media'));let saved=await check.text();if(token!==account||!authOK())throw Error('Сеанс Google змінився.');let after=await metaFor(result.id);if(token!==account||!authOK()||!sameRemote(before,after,result.id))throw Error('Файл або сеанс змінився під час перевірки.');window.mb78CloudBoard.validate(saved);if(saved!==raw)throw Error('Вміст копії відрізняється');if(!allBoards()&&dialog?.open&&window.mb78CloudBoard.snapshot()===raw)bind(after,raw);if(listed){try{await list()}catch{}}status('Збережено та перевірено: '+result.name)}catch(e){status('Копію завантажено, але перевірку не завершено: '+e.message+' Не повторюйте збереження без перевірки списку копій.');}}
const lessonFields='id,name,modifiedTime,size,version,mimeType,trashed,starred,thumbnailLink,appProperties,capabilities(canDownload,canRename,canCopy,canTrash)';
function lessonName(raw){let name=String(raw||'').trim();if(!name||name.length>115)throw Error('Введіть назву від 1 до 115 символів.');return /\.json$/i.test(name)?name:name+'.json';}

// Preview is optional metadata; the lesson JSON stays byte-for-byte unchanged.
function lessonThumbnail(raw){
 try{const url=window.mb78CloudBoard?.preview?.(raw);if(!url)return null;const m=/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/.exec(url);if(!m)return null;const image=m[2].replace(/\+/g,'-').replace(/\//g,'_');return {image,mimeType:m[1]}}catch{return null}
}
function thumbnailUpload(raw,meta){
 const boundary='mmco_'+Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
 return {type:'multipart/related; boundary='+boundary,body:new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(meta),'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n',raw,'\r\n--'+boundary+'--\r\n'])};
}
let thumbObserver=null;
function lessonPreview(f,account){
 const box=document.createElement('div');box.className='mb708-thumb';box.setAttribute('aria-label','Мініатюра уроку');
 const fallback=document.createElement('span');fallback.textContent='JSON';box.append(fallback);
 if(typeof f.thumbnailLink!=='string')return box;
 let url;try{url=new URL(f.thumbnailLink);if(url.protocol!=='https:'||!/(^|\.)(googleusercontent\.com|googleapis\.com)$/.test(url.hostname))return box}catch{return box}
 const load=async()=>{try{
  if(!box.isConnected||token!==account||!authOK())return;
  const large=new URL(url.href);large.pathname=large.pathname.replace(/=s\d+(?=-|$)/,'=s800');if(large.searchParams.has('sz')&&/^[sw]\d+$/.test(large.searchParams.get('sz')))large.searchParams.set('sz','s800');
  let blob=null;for(const href of new Set([large.href,url.href])){try{if(token!==account||!authOK()||!box.isConnected)return;const response=await fetch(href,{headers:{Authorization:'Bearer '+account},credentials:'omit',redirect:'error',signal:typeof AbortSignal.timeout==='function'?AbortSignal.timeout(12000):undefined});if(!response.ok||!/^image\/(png|jpeg|webp|gif)(?:;|$)/i.test(response.headers.get('Content-Type')||''))continue;blob=await bounded(response,1024*1024);break}catch{}}if(!blob)return;
  if(!box.isConnected||token!==account||!authOK())return;
  const src=URL.createObjectURL(blob),img=document.createElement('img');img.alt='Прев’ю уроку';img.onload=()=>{URL.revokeObjectURL(src);if(box.isConnected&&token===account)box.replaceChildren(img)};img.onerror=()=>URL.revokeObjectURL(src);img.src=src;
 }catch{}};
 if(thumbObserver){box.mb708Load=load;thumbObserver.observe(box)}else queueMicrotask(load);
 return box;
}
function renderList(){if(!dialog)return;thumbObserver?.disconnect();thumbObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting){thumbObserver?.unobserve(e.target);e.target.mb708Load?.()}},{rootMargin:'100px'}):null;let host=dialog.querySelector('[data-list]');host.replaceChildren();let filter=dialog.querySelector('[data-search]').value.trim().toLocaleLowerCase('uk-UA');const account=token;let rows=lessons.filter(f=>String(f.name).toLocaleLowerCase('uk-UA').includes(filter));if(dialog.querySelector('[data-starred]')?.checked)rows=rows.filter(f=>f.starred===true);const sort=dialog.querySelector('[data-sort]')?.value;if(sort==='name')rows.sort((a,b)=>a.name.localeCompare(b.name,'uk'));else if(sort==='old')rows.reverse();for(let f of rows){let row=document.createElement('article');row.className='mb308-file';let title=document.createElement('strong');title.textContent=(f.starred?'★ ':'')+f.name;let meta=document.createElement('small');let date=new Date(f.modifiedTime);meta.textContent=(Number.isFinite(date.getTime())?date.toLocaleString('uk-UA'):'')+(Number.isFinite(Number(f.size))?' · '+Math.max(1,Math.ceil(Number(f.size)/1024))+' КБ':'');let actions=document.createElement('div');actions.className='mb308-actions';for(let [label,kind,allowed,fn] of [['Відкрити','open',f.capabilities?.canDownload!==false,()=>openFile(f.id)],['Перейменувати','rename',f.capabilities?.canRename===true,()=>renameLesson(f)],['Дублювати','copy',f.capabilities?.canCopy===true,()=>copyLesson(f)],[f.starred===true?'Прибрати з обраних':'До обраних','star',typeof f.starred==='boolean',()=>starLesson(f)],['У кошик','trash',f.capabilities?.canTrash===true,()=>trashLesson(f)]]){let b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.fileAction=kind;b.dataset.allowed=String(allowed);b.onclick=()=>{if(token!==account||!authOK()){status('Сеанс Google змінився. Оновіть список.');return;}run(fn)};actions.append(b)}const extra=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Більше';extra.append(summary);for(const btn of [...actions.children])if(btn.dataset.fileAction!=='open')extra.append(btn);actions.append(extra);const info=document.createElement('div');info.className='mb708-info';info.append(title,meta,actions);row.append(lessonPreview(f,account),info);host.append(row)}dialog.querySelector('[data-count]').textContent=listed?`Показано ${rows.length} з ${lessons.length} завантажених уроків${nextPage?' · є наступна сторінка':''}`:'Натисніть «Оновити список». ';if(listed&&!rows.length){let empty=document.createElement('p');empty.textContent=filter?'За цією назвою нічого не знайдено серед завантажених файлів.':'Уроків MathBoard не знайдено.';host.append(empty)}dialog.querySelector('[data-op=more]').hidden=!nextPage;refresh();}
async function list(append=false){const account=token,host=dialog;let q="trashed = false and appProperties has { key='mmcoMathBoard' and value='lesson-v1' }",params=new URLSearchParams({q,fields:'nextPageToken,files('+lessonFields+')',orderBy:'modifiedTime desc',pageSize:'50'});if(append){if(!nextPage)return;params.set('pageToken',nextPage)}let r=readListing(await(await request(base+'?'+params)).json());if(token!==account||!authOK()||dialog!==host||!host?.open)throw Error('Сеанс або діалог змінився. Оновіть список повторно.');let byId=new Map((append?lessons:[]).map(f=>[f.id,f]));for(let f of r.files||[])if(f.id)byId.set(f.id,f);lessons=[...byId.values()];nextPage=r.next;listed=true;renderList();status('Список уроків оновлено.');}
// v657: use Drive's per-user starred metadata, not local account identifiers.
async function starLesson(f){
 const account=token,host=dialog;
 const ensure=()=>{if(token!==account||!authOK()||dialog!==host||!host?.open)throw Error('Сеанс або діалог змінився. Оновіть список.');};
 ensure();if(!f||typeof f.id!=='string'||!f.id||typeof f.starred!=='boolean')throw Error('Оновіть список уроків.');
 const url=base+'/'+encodeURIComponent(f.id)+'?fields=id,name,trashed,mimeType,starred,appProperties,version';
 const response=await request(url),old=await response.json();ensure();
 if(old?.id!==f.id||old.trashed!==false||old.mimeType!=='application/json'||old.appProperties?.mmcoMathBoard!=='lesson-v1'||typeof old.starred!=='boolean'||old.starred!==f.starred){await list();throw Error('Файл або його позначка змінилися. Оновіть вибір.');}
 const starred=!old.starred;
 if(binding?.id===f.id&&binding.latest!==binding.saved)throw Error('Спочатку збережіть незаписані зміни прив’язаного уроку або локальний JSON і відв’яжіть файл.');
 if(binding?.id===f.id&&!await window.mbDialogs.confirm((starred?'Додати до обраних':'Прибрати з обраних')+' «'+old.name+'»? Автозбереження цього файла буде вимкнено, доки ви не відкриєте його знову.'))return;
 ensure();if(binding?.id===f.id)detach('Позначка файла змінюється. Відкрийте файл повторно для автозбереження.');
 const headers={'Content-Type':'application/json'};const etag=response.headers.get('ETag');if(strongETag(etag))headers['If-Match']=etag;
 try{const result=await(await request(url,{method:'PATCH',headers,body:JSON.stringify({starred})})).json();ensure();if(result?.id!==f.id||result.starred!==starred)throw Error('Зміну не підтверджено.');}catch(e){throw Error('Результат зміни позначки не підтверджено. Оновіть список Drive перед повтором. '+e.message);}
 try{await list();ensure();}catch(e){throw Error('Позначку змінено, але список не оновлено. '+e.message);}
 status(starred?'Урок додано до обраних Google Drive.':'Урок прибрано з обраних Google Drive.');
}
// v659: revalidate the selected remote lesson and keep local unsaved changes intact.
function lessonMutationGuard(f,op){
 const account=token,host=dialog;
 const ensure=()=>{if(token!==account||!authOK()||dialog!==host||!host?.open)throw Error('Сеанс або діалог змінився. Оновіть список.');};
 ensure();if(!f||typeof f.id!=='string'||!f.id||typeof f.name!=='string'||!/^\d+$/.test(String(f.version||'')))throw Error('Оновіть список уроків.');
 const cap={rename:'canRename',copy:'canCopy',trash:'canTrash'}[op];
 if(!cap)throw Error('Невідома операція.');
 return {ensure,cap};
}
async function mutateLesson(f,op){
 const {ensure,cap}=lessonMutationGuard(f,op),url=base+'/'+encodeURIComponent(f.id);
 const response=await request(url+'?fields='+encodeURIComponent(lessonFields)),old=await response.json();ensure();
 if(old?.id!==f.id||old.trashed!==false||old.mimeType!=='application/json'||old.appProperties?.mmcoMathBoard!=='lesson-v1'||old.name!==f.name||String(old.version)!==String(f.version)||old.capabilities?.[cap]!==true){await list();throw Error('Файл змінився або права обмежено. Оновіть вибір.');}
 if(binding?.id===f.id&&binding.latest!==binding.saved)throw Error('Спочатку збережіть незаписані зміни прив’язаного уроку або локальний JSON і відв’яжіть файл.');
 let name;
 if(op==='trash'){if(!await window.mbDialogs.confirm('Перемістити «'+old.name+'» у кошик Google Drive? Файл можна відновити на Диску. Поточне полотно не зміниться.'))return;}
 else {const value=await window.mbDialogs.prompt(op==='copy'?'Назва дубліката:':'Нова назва уроку:',old.name.replace(/\.json$/i,'')+(op==='copy'?' — копія':''));if(value===null)return;name=lessonName(value);if(op==='rename'&&name===old.name)return;}
 ensure();if(binding?.id===f.id&&binding.latest!==binding.saved)throw Error('Є нові незбережені зміни. Операцію скасовано.');
 if(op!=='copy'&&binding?.id===f.id)detach('Метадані прив’язаного файла змінюються. Відкрийте його повторно для автозбереження.');
 const headers={'Content-Type':'application/json'},etag=response.headers.get('ETag');if(strongETag(etag))headers['If-Match']=etag;
 const body=op==='copy'?{name,parents:['root'],appProperties:{mmcoMathBoard:'lesson-v1'}}:op==='trash'?{trashed:true}:{name};
 const target=op==='copy'?url+'/copy?fields=id,name,mimeType,trashed,appProperties&ignoreDefaultVisibility=true':url+'?fields=id,name,trashed';
 let result;
 try{result=await(await request(target,{method:op==='copy'?'POST':'PATCH',headers,body:JSON.stringify(body)})).json();ensure();
  if(op==='copy'?typeof result?.id!=='string'||!result.id||result.id===f.id||result.name!==name||result.mimeType!=='application/json'||result.trashed!==false||result.appProperties?.mmcoMathBoard!=='lesson-v1':result?.id!==f.id||(op==='trash'?result.trashed!==true:result.name!==name))throw Error('Google не підтвердив очікувану зміну.');
 }catch(e){throw Error('Результат операції не підтверджено. Перевірте Google Drive перед повтором. '+e.message);}
 try{await list();ensure();}catch(e){throw Error('Операцію підтверджено, але список не оновлено. '+e.message);}
 status(op==='copy'?'Копію уроку створено. Перевірте права доступу до неї.':op==='trash'?'Урок переміщено в кошик Google Drive.':'Урок перейменовано.');
}
async function renameLesson(f){return mutateLesson(f,'rename');}
async function copyLesson(f){return mutateLesson(f,'copy');}
async function trashLesson(f){return mutateLesson(f,'trash');}
// v660: opt-in, immutable snapshots of non-sensitive cabinet display settings.
const prefsTag='cabinet-settings-v1',prefsLimit=4096;
function encodeCabinet(sort,starred){if(!['new','old','name'].includes(sort)||typeof starred!=='boolean')throw Error('Некоректні налаштування кабінету.');return JSON.stringify({format:prefsTag,sort,starred});}
function decodeCabinet(raw){if(typeof raw!=='string'||raw.length>prefsLimit)throw Error('Некоректний файл налаштувань.');const d=JSON.parse(raw);if(!d||Array.isArray(d)||Object.keys(d).sort().join(',')!=='format,sort,starred'||d.format!==prefsTag)throw Error('Невідомий формат налаштувань.');encodeCabinet(d.sort,d.starred);return d;}
function cabinetGuard(account,host){if(token!==account||!authOK()||dialog!==host||!host?.open)throw Error('Сеанс або діалог змінився.');}
async function readCabinet(id,ensure){const before=await metaFor(id);ensure();if(!readableSnapshot(before,id,prefsTag,prefsLimit))throw Error('Файл налаштувань недоступний.');const raw=await(await bounded(await request(base+'/'+encodeURIComponent(id)+'?alt=media'),prefsLimit)).text();ensure();const after=await metaFor(id);ensure();if(!sameRemote(before,after,id)||!readableSnapshot(after,id,prefsTag,prefsLimit))throw Error('Налаштування змінилися під час читання.');return {raw,data:decodeCabinet(raw)};}
async function saveCabinet(){const account=token,host=dialog,ensure=()=>cabinetGuard(account,host);ensure();const raw=encodeCabinet(host.querySelector('[data-sort]').value,host.querySelector('[data-starred]').checked);const boundary='mmco_'+Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');const meta={name:'MathBoard — налаштування кабінету '+new Date().toISOString()+'.json',mimeType:'application/json',parents:['root'],appProperties:{mmcoMathBoard:prefsTag}};const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(meta),'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n',raw,'\r\n--'+boundary+'--\r\n']);try{const f=await(await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id&ignoreDefaultVisibility=true',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body})).json();ensure();if(typeof f?.id!=='string'||!f.id)throw Error('Відсутній ID.');const check=await readCabinet(f.id,ensure);ensure();if(check.raw!==raw)throw Error('Вміст не збігається.');status('Налаштування збережено та перевірено.');}catch(e){throw Error('Запис налаштувань не підтверджено. Перевірте Drive перед повтором. '+e.message);}}
async function loadCabinet(){const account=token,host=dialog,ensure=()=>cabinetGuard(account,host);ensure();const p=new URLSearchParams({q:"trashed = false and 'me' in owners and appProperties has { key='mmcoMathBoard' and value='cabinet-settings-v1' }",fields:'nextPageToken,files(id,name,modifiedTime)',orderBy:'modifiedTime desc',pageSize:'10'});const rows=readListing(await(await request(base+'?'+p)).json()).files;ensure();if(!rows.length){status('Збережених налаштувань немає.');return;}const f=rows[0],check=await readCabinet(f.id,ensure);ensure();host.querySelector('[data-sort]').value=check.data.sort;host.querySelector('[data-starred]').checked=check.data.starred;renderList();status('Налаштування відновлено.');}
// v660: local, explicitly reviewed export; never grants Google permissions.
function studentIndices(input,count){if(typeof input!=='string'||input.length>1000||!Number.isSafeInteger(count)||count<1)throw Error('Некоректний вибір сторінок.');const selected=new Set();for(const part of input.split(',')){const m=/^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part);if(!m)throw Error('Вкажіть номери або діапазони через кому.');const a=Number(m[1]),b=Number(m[2]||m[1]);if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<1||b<a||b>count)throw Error('Сторінка поза межами уроку.');for(let i=a;i<=b;i++){selected.add(i-1);if(selected.size>150)throw Error('Максимум 150 сторінок.');}}return [...selected].sort((a,b)=>a-b);}
// What only the teacher sees stays out of a pupil's copy, together with objects that cannot be drawn without it.
function withoutTeacherOnly(all){
 const gone=new Set(all.flat().filter(o=>o.teacherOnly).map(o=>o._id));if(!gone.size)return all;
 const leans=v=>!!v&&typeof v==='object'&&Object.entries(v).some(([k,x])=>['$id','graphId','mb86PlaneId','otherId'].includes(k)&&x!=null&&x!==''&&gone.has(Number(x))||leans(x));
 for(let before=0;before!==gone.size;){before=gone.size;for(const o of all.flat())if(!gone.has(o._id)&&leans(o))gone.add(o._id)}
 return all.map(page=>page.filter(o=>!gone.has(o._id)).map(o=>{
  if(!Array.isArray(o.keepInkIds)||!o.keepInkIds.some(id=>gone.has(id)))return o;
  const {keepInkIds,...rest}=o,kept=keepInkIds.filter(id=>!gone.has(id));return kept.length?{...rest,keepInkIds:kept}:rest;
 }));
}
function studentPacket(raw,input,validate){validate(raw);const src=JSON.parse(raw),indices=studentIndices(input,src.pages.length),open=withoutTeacherOnly(src.pages),pages=indices.map(i=>open[i]);const ids=new Set(pages.flat().map(o=>o._id));for(const i of indices){const m=src.lessonV4?.pages?.[i];if(m&&Object.keys(m).some(k=>!['title','notes','mb376Stage','access','studentLocked','blocks'].includes(k)&&m[k]!=null))throw Error('Спеціальні навчальні сторінки експортуйте через пакети завдань.');}const imgs=Object.create(null);for(const o of pages.flat()){for(const id of [o.graphId,o.mb86PlaneId,o.mb168Marks?.otherId])if(id!=null&&id!==''&&!ids.has(Number(id)))throw Error('Потрібна пов’язана сторінка.');if(o.type==='img')imgs[o.iid]=src.imgs[o.iid];}const result=JSON.stringify({pi:0,pages,imgs});validate(result);return {raw:result,count:pages.length,objects:pages.reduce((n,p)=>n+p.length,0)};}
async function exportStudent(){const api=window.mb78CloudBoard,raw=api.snapshot(),count=JSON.parse(raw).pages.length;const input=await window.mbDialogs.prompt('Номери сторінок для окремої учнівської копії (наприклад 1,3-5). У файлі залишаються всі об’єкти вибраних сторінок, крім позначених «Бачить лише вчитель».','1');if(input===null)return;const packet=studentPacket(raw,input,r=>api.validate(r));if(!await window.mbDialogs.confirm('Копія: '+packet.count+' стор., '+packet.objects+' об’єктів. План, нотатки сторінок і об’єкти «Бачить лише вчитель» не включаються, але інший текст, відповіді та приховані об’єкти на полотні можуть залишатися. Завантажити JSON для окремої перевірки?'))return;const url=URL.createObjectURL(new Blob([packet.raw],{type:'application/json'}));try{const a=document.createElement('a');a.href=url;a.download='MathBoard-учнівська-копія.json';a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}status('Копію підготовлено локально. Відкрийте її окремо та перевірте перед поширенням.');}
async function openFile(id){
 const account=token,host=dialog,local=window.mb78CloudBoard.snapshot();
 const ensure=()=>{
  if(dialog!==host)throw Error('Діалог Google Drive змінився. Виберіть файл повторно.');
  guardLocal(local,account);
 };
 const start=await metaFor(id),meta=start.data;
 ensure();
 if(meta.id!==id||meta.trashed!==false)throw Error('Файл недоступний або переміщений у кошик.');
 if(meta.capabilities?.canDownload===false)throw Error('Власник заборонив завантаження.');
 if(Number(meta.size)>max)throw Error('Файл перевищує 25 МБ.');
 const reader=window.mb54Import,board=window.mb54Board;
 if(!reader?.detectFile||!board?.openFiles)throw Error('Оновіть дошку й повторіть спробу відкриття.');
 const ext=native[meta.mimeType];
 let name=meta.name||'Матеріал',url=base+'/'+encodeURIComponent(id);
 if(meta.mimeType==='application/pdf'&&!/\.pdf$/i.test(name))name+='.pdf';
 if(ext){
  url+='/export?'+new URLSearchParams({mimeType:ext[0]});
  name+=ext[1];
 }else{
  if(meta.mimeType?.startsWith('application/vnd.google-apps.'))throw Error('Цей тип Google-файлу не підтримується.');
  url+='?alt=media';
 }
 const blob=await bounded(await request(url));
 ensure();
 const file=await reader.detectFile(new File([blob],name,{type:ext?.[0]||meta.mimeType||''}));
 ensure();
 const kind=reader.fileKind(file);
 if(!kind)throw Error('Невідомий формат. Спробуйте відкрити копію у форматі PDF або зображення.');
 // Only a native board may bind future saves to this Drive file.
 // A conversion bundle is imported as new pages just like a local document.
 let boardRaw;
 if(kind==='json'){
  const raw=await file.text();
  ensure();
  let bundle;
  try{bundle=JSON.parse(raw)?.format==='mathboard-lesson-import-v1'}
  catch{throw Error('Файл JSON пошкоджений або має інший формат.')}
  if(!bundle){
   window.mb78CloudBoard.validate(raw);
   const way=await window.mbDialogs.openLesson();
   if(!way)return;
   ensure();
   // Added pages belong to the open board, so its own Drive file stays bound.
   if(way==='append'){window.mb336Packages.appendLesson(raw);host.close();return}
   boardRaw=raw;
  }
 }
 const end=await metaFor(id);
 ensure();
 if(!sameRemote(start,end,id)||end.data.capabilities?.canDownload===false)throw Error('Файл змінився під час завантаження. Відкрийте його повторно.');
 if(boardRaw!==undefined){
  if(window.mb78CloudBoard.load(boardRaw)){bind(end,window.mb78CloudBoard.snapshot());host.close()}
  else status('Відкриття скасовано.');
  return;
 }
 host.close();
 await board.openFiles([file]);
}
async function pick(){const account=token,host=dialog;if(!pickerConfig())throw Error('Потрібні API key і номер проєкту.');if(!window.gapi?.load)await loadScript('https://apis.google.com/js/api.js',()=>typeof window.gapi?.load==='function');await new Promise((resolve,reject)=>gapi.load('picker',{callback:resolve,onerror:()=>reject(Error('Не вдалося завантажити Google Picker.')),timeout:15000,ontimeout:()=>reject(Error('Google Picker не відповідає.'))}));requireAuth();if(token!==account||dialog!==host||!host?.open)throw Error('Сеанс або діалог змінився.');let view=new google.picker.DocsView(google.picker.ViewId.DOCS);view.setMode(google.picker.DocsViewMode.GRID);view.setIncludeFolders(true);view.setSelectFolderEnabled(false);let picker=new google.picker.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(cfg.apiKey).setAppId(String(cfg.projectNumber)).setOrigin(location.origin).setLocale('uk').setCallback(data=>{if(![google.picker.Action.PICKED,google.picker.Action.CANCEL].includes(data.action))return;if(dialog!==host||!suspended)return;suspended=false;if(!host.open)host.showModal();refresh();if(token!==account||!authOK()){status('Сеанс Google змінився. Повторіть вибір файла.');return;}if(data.action===google.picker.Action.PICKED&&data.docs?.[0]?.id)run(()=>openFile(data.docs[0].id));else status('Вибір скасовано.')}).build();suspended=true;await new Promise(resolve=>{dialog.addEventListener('close',resolve,{once:true});dialog.close()});try{picker.setVisible(true)}catch(e){suspended=false;dialog.showModal();throw e}}
async function run(fn){if(busy||syncing||archiving||allBusy)return;busy=true;refresh();try{await fn()}catch(e){status((e.message||'Не вдалося виконати дію.')+(fn===pick?' Спробуйте відкрити урок зі списку нижче.':''))}finally{busy=false;refresh()}}
function simplifyDrive(d,mode){
 const q=s=>d.querySelector(s), make=(tag,txt)=>{const n=document.createElement(tag);if(txt)n.textContent=txt;return n;}, group=(title,nodes)=>{const x=make('details'),s=make('summary',title);x.append(s,...nodes.filter(Boolean));return x;};
 const names={lessons:'Відкрити з Google Drive',save:'Зберегти в Google Drive',pick:'Імпортувати матеріали',settings:'Налаштування Google Drive'};q('h2').textContent=names[mode]||names.lessons;q('[data-close]').textContent='×';q('[data-close]').setAttribute('aria-label','Закрити');
 const intro=q('[data-profile]').nextElementSibling, account=q('[data-op=connect]').parentNode, connect=q('[data-op=connect]'), disconnect=q('[data-op=disconnect]'), profile=q('[data-op=profile]'), sync=q('[data-sync]'), name=q('[data-name]').closest('label'), save=q('[data-op=save]'), list=q('[data-op=list]'), pick=q('[data-op=pick]'), search=q('[data-search]').closest('label'), sort=q('[data-sort]').closest('label'), star=q('[data-starred]').closest('label'), prefs=q('[data-op=prefs-save]').parentNode, note=prefs.nextElementSibling, count=q('[data-count]'), files=q('[data-list]'), more=q('[data-op=more]');
 const syncHelp=sync.querySelector('small');
 const localExport=q('[data-op=student-export]');
 profile.textContent='Акаунт';disconnect.textContent='Вийти';sync.querySelector('strong').textContent='Автозбереження';
 q('[data-op=prefs-save]').textContent='Зберегти налаштування';q('[data-op=prefs-load]').textContent='Відновити налаштування';
 const accountActions=make('div');accountActions.className='mb78-row';accountActions.append(profile,disconnect);
 const help=group('Довідка',[
 make('p','Після підключення Google особисті дошки автоматично зберігаються у вашому Google Drive.'),
 make('p','Дошки залишаються приватними, доки ви не надасте доступ.'),
 make('p','Підтримуються особисті та шкільні акаунти Google за наявності дозволів.')
 ]);help.open=false;intro.remove();syncHelp?.remove();note?.remove();
 const settings=group('Налаштування',[accountActions,sync,group('Налаштування списку уроків',[prefs]),help]);settings.open=mode==='settings';
 const saveBox=make('section'), listBox=make('section'), pickBox=make('section');saveBox.append(name,save);if(allBoards()){const primary=make('button','Зберегти поточну дошку');primary.type='button';primary.onclick=()=>{if(!authOK()||!dialog?.open)return;const id=allBoards().active(),host=dialog;primary.disabled=true;host.addEventListener('close',()=>saveCurrentBoard(id),{once:true});host.close();};const copy=group('Створити окрему копію',[name,save]);saveBox.replaceChildren(primary,copy);}listBox.append(search,list,group('Фільтри',[sort,star]),count,files,more);pickBox.append(pick);
 save.textContent='Зберегти копію';list.textContent='Оновити уроки';pick.textContent='Вибрати матеріал';connect.textContent=allBoards()?'Підключити Google й увімкнути автозбереження':'Підключити Google';search.firstChild.textContent='Пошук уроку';
 intro.textContent='Після підключення Google усі особисті дошки, включно з нотатками, зберігаються автоматично у вашому Drive. Вони не публікуються.';
 const syncHelpShort=sync.querySelector('small')||syncHelp;if(syncHelpShort)syncHelpShort.textContent='До 25 МБ на особисту дошку. Якщо запис не вдався, локальна копія залишається.';note.textContent='Налаштування зберігають лише сортування та фільтри.';
 const consent=make('p','Підключення Google вмикає автозбереження особистих дощок і нотаток на вашому Диску.');consent.dataset.autoConsent='';connect.parentNode.after(consent);
 const content=make('div');content.dataset.driveContent='';
 const hidden=make('div');hidden.hidden=true;
 
 if(mode==='save'){
  content.append(saveBox);hidden.append(listBox,pickBox,localExport);
  // Keep account and sync controls available without crowding the save action.
  settings.open=false;content.append(settings);
 }else if(mode==='lessons'||mode==='pick'){
  pick.textContent='Вибрати файл Google Drive';
  if(pickerConfig()){content.append(pickBox,listBox);}
  else{content.append(listBox);hidden.append(pickBox);}
  hidden.append(saveBox,localExport);settings.open=false;content.append(settings);
 }else{
  content.append(settings,group('Відкрити з Google Drive',[listBox]),group('Збереження',[saveBox]),group('Імпорт',[pickBox]),group('Експорт',[localExport]));
 }
 q('[data-status]').before(content);content.after(hidden);
 const config=q('[data-config]');config.style.marginBlock='6px';const style=make('style');style.textContent='#mb78-google .mb308-file{display:grid;grid-template-columns:clamp(100px,25vw,160px) minmax(0,1fr);gap:10px;align-items:start}#mb78-google .mb708-info{min-width:0;overflow-wrap:anywhere;display:grid;gap:5px}#mb78-google .mb708-thumb{aspect-ratio:16/9;border:1px solid var(--line);border-radius:7px;background:#f4f7fb;color:#53657d;display:grid;place-items:center;overflow:hidden;font-size:12px;font-weight:600}#mb78-google .mb708-thumb img{width:100%;height:100%;object-fit:contain;display:block}#mb78-google button[data-op=connect]:not([hidden]){display:inline-flex!important;align-items:center;justify-content:center;min-height:44px;max-width:100%;padding:10px 16px!important;white-space:normal;text-align:center;background:var(--mm-fill,#654db5)!important;color:#fff!important;border:1px solid var(--mm-fill,#654db5)!important;border-radius:9px!important;font-weight:600;cursor:pointer}#mb78-google button[data-op=connect]:hover{filter:brightness(1.12)}#mb78-google button[data-op=connect]:focus-visible{outline:2px solid var(--accent,#a5b4fc);outline-offset:3px}#mb78-google [hidden]{display:none!important}#mb78-google details{margin:8px 0;padding:8px;border:1px solid var(--line);border-radius:8px}#mb78-google summary{cursor:pointer;font-weight:600}#mb78-google details[open]>summary{margin-bottom:8px}#mb78-google [data-drive-content]>section{margin:8px 0}#mb78-google p:empty{display:none}#mb78-google [data-sync]{padding:8px;margin:8px 0}#mb78-google [data-sync] p{margin:6px 0}#mb78-google [data-sync] .mb78-row:has(>button[hidden]:first-child){display:none}';d.append(style);
}
function open(mode='lessons'){if(new URLSearchParams(location.search).has('mbSharedCopy')){void window.mbDialogs.alert('Це окрема копія спільної дошки. Для особистого кабінету поверніться до власної дошки.');return;}if(typeof mode!=='string')mode='lessons';if(new URLSearchParams(location.search).has('mbOnlineRoom')){void window.mbDialogs.alert('На спільній дошці Google Drive вимкнено, щоб уникнути конфліктів. Завантажте JSON і відкрийте його на особистій дошці.');return;}if(dialog||document.querySelector('dialog[open]')||document.body.matches('.mb128-student-mode,.lesson-presenting,.mb939-classroom'))return;dialog=document.createElement('dialog');dialog.id='mb78-google';dialog.dataset.view=mode;lessons=[];nextPage='';listed=false;dialog.innerHTML=`<header class="mb324-dialog-head"><h2>Мій кабінет · Google Drive</h2><button type="button" data-close>Закрити ×</button></header><p data-state></p><p data-profile></p><p>Підтримуються особисті акаунти Google і Google Workspace, якщо організація дозволяє доступ. Створюйте, відкривайте та впорядковуйте хмарні уроки. Доступ лише до вибраних і створених через застосунок файлів. Після підключення Google особисті дошки автоматично зберігаються у вашому Drive, включно з усіма сторінками та нотатками. Дошки не публікуються автоматично. Обрані уроки синхронізуються через зірочки Google Drive. Одночасне редагування ще не підтримується.</p><p data-config></p><div class="mb78-row"><button type="button" data-op="connect">Підключити Google Drive</button><button type="button" data-op="disconnect">Відключити</button><button type="button" data-op="profile">Мій акаунт</button></div><section data-sync><strong>Хмарне автозбереження</strong><p data-sync-name></p><p data-sync-note role="status" aria-live="polite"></p><div class="mb78-row"><button type="button" data-sync-toggle>Увімкнути автозбереження</button><button type="button" data-sync-now>Зберегти зараз</button><button type="button" data-sync-detach>Відв’язати файл</button></div><small>До 25 МБ для особистих вкладок (5 МБ у попередньому режимі). Перезапис лише за наявності сильного ETag. Якщо він недоступний або виник конфлікт, локальні дані залишаються на дошці.</small></section><label>Назва копії<input data-name value="MathBoard — урок" maxlength="120"></label><div class="mb78-row"><button type="button" data-op="save">Зберегти нову копію</button><button type="button" data-op="list">Оновити список</button><button type="button" data-op="pick">Вибрати файл Google Drive</button></div><label>Пошук за назвою серед завантажених уроків<input data-search type="search" placeholder="Назва уроку…" maxlength="120"></label><label>Сортування завантажених уроків<select data-sort><option value="new">Спочатку нові</option><option value="old">Спочатку старі</option><option value="name">За назвою</option></select></label><label><span><input type="checkbox" data-starred> Лише обрані в Google Drive</span></label><div class="mb78-row"><button type="button" data-op="prefs-save">Зберегти налаштування в Drive</button><button type="button" data-op="prefs-load">Відновити налаштування з Drive</button><button type="button" data-op="student-export">Учнівська копія JSON</button></div><small>Налаштування: сортування та фільтр обраного. Копія JSON не поширюється автоматично.</small><p data-count aria-live="polite"></p><div data-list class="mb78-list"></div><button type="button" data-op="more" hidden>Завантажити ще</button><p data-status role="status" aria-live="polite"></p>`;document.body.append(dialog);simplifyDrive(dialog,mode);dialog.querySelector('[data-config]').textContent=!validConfig()?'Google Drive ще не налаштовано. Зверніться до адміністратора.':!pickerConfig()?'Імпорт матеріалів наразі недоступний. Збереження уроків працює.':'';dialog.querySelector('[data-op=connect]').onclick=beginAuth;dialog.querySelector('[data-op=disconnect]').onclick=()=>{if(unifiedDrive&&window.mbUnifiedAccount?.active()){window.mbUnifiedAccount.signOut();return;}let old=token;unifiedDrive=false;endSession('Локальний сеанс завершено.');try{if(old)google.accounts.oauth2.revoke(old,()=>{})}catch{}};for(let [op,fn] of [['save',save],['list',()=>list()],['more',()=>list(true)],['pick',pick],['profile',showProfile],['prefs-save',saveCabinet],['prefs-load',loadCabinet],['student-export',exportStudent]])dialog.querySelector('[data-op='+op+']').onclick=()=>run(fn);dialog.querySelector('[data-sync-toggle]').onclick=()=>{if(binding?.enabled)pause('Автозбереження призупинено користувачем.');else enable()};dialog.querySelector('[data-sync-now]').onclick=()=>{cancelSyncTimer();syncNow()};dialog.querySelector('[data-sync-detach]').onclick=async()=>{if(await window.mbDialogs.confirm('Відв’язати файл? Поточний урок залишиться локально. Незбережені зміни не буде надіслано в хмару.'))detach()};dialog.querySelector('[data-search]').oninput=renderList;dialog.querySelector('[data-sort]').onchange=renderList;dialog.querySelector('[data-starred]').onchange=renderList;dialog.querySelector('[data-close]').onclick=()=>{if(!busy)dialog.close()};dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});dialog.addEventListener('close',()=>{if(suspended)return;cancelAuth(dialog);thumbObserver?.disconnect();thumbObserver=null;dialog.remove();dialog=null;allKick(100)});dialog.showModal();refresh();if(authOK()&&(mode==='lessons'||mode==='pick'))run(()=>list());if(validConfig()&&!authOK())prepare().catch(e=>status(e.message));}

/* File actions live in M; Classroom is a direct toolbar action. */
const googleButtons=new Map();
let googleLayoutReady=false,googleLayoutFrame=null;
function scheduleGoogleButtons(){if(googleLayoutFrame!==null)return;googleLayoutFrame=requestAnimationFrame(()=>{googleLayoutFrame=null;syncGoogleButtons()});}
const presentingNow=()=>document.body.matches('.mb128-student-mode,.lesson-presenting,.mb939-classroom');
const googleBlocked=()=>new URLSearchParams(location.search).has('mbOnlineRoom')||presentingNow();
// Lessons are not opened over a shared board, but the teacher can save its copy.
const roomSave=id=>id==='mb661-google-save'&&!presentingNow()&&!!roomCopy();
function syncGoogleButtons(){
 const right=document.querySelector('.bar .top .right'),bar=right?.closest('.bar');
 if(!right)return;
 const more=document.getElementById('mb996-more');
 const mobile=document.body.classList.contains('mb1708-mobile');
 const ribbon=document.getElementById('mb669-ribbon');
 const mobileGroup=ribbon?.querySelector('.mb669-group:last-child')||ribbon;
 const target=mobile?(mobileGroup||right):bar?.classList.contains('mb996-compact')&&more?more.parentNode:right;
 const anchor=mobile?null:target===more?.parentNode?more.nextSibling:document.getElementById('mb18-ribbon-toggle');
 const classroom=googleButtons.get('mb654-classroom');
 if(classroom){
  if(classroom.parentNode!==target)target.insertBefore(classroom,anchor?.parentNode===target?anchor:null);
 }
 const blocked=googleBlocked();
 for(const [id,b] of googleButtons){const hide=blocked&&!roomSave(id);if(b.hidden!==hide)b.hidden=hide;}
}
function registerGoogleService(id,label,title,action){
 const right=document.querySelector('.bar .top .right');
 const classroom=id==='mb654-classroom',calendar=id==='mb654-calendar';
 const popId=calendar?'mb18-lesson-pop':'mb18-board-pop';
 const grid=document.querySelector('#'+popId+' .mb18-pop-grid');
 if(classroom?!right:!grid)return false;
 let b=googleButtons.get(id)||document.getElementById(id);
 if(!b){b=document.createElement('button');b.type='button';b.id=id;}
 googleButtons.set(id,b);
 b.title=title;b.setAttribute('aria-label',label);
 if(classroom){
  b.className='mb18-pill-btn mb-google-direct';
  b.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style="flex:none;stroke:none!important"><g style="stroke:none!important"><rect x="1" y="2.5" width="22" height="19" rx="2" fill="#F4B400" style="stroke:none!important"/><rect x="2.5" y="4" width="19" height="16" rx="1" fill="#188038" style="stroke:none!important"/><circle cx="12" cy="9" r="2.3" fill="#E8F5E9" style="stroke:none!important"/><path d="M7.5 16.5v-1.2a4.5 3 0 0 1 9 0v1.2z" fill="#E8F5E9" style="stroke:none!important"/><circle cx="5.8" cy="10.5" r="1.4" fill="#A8DAB5" style="stroke:none!important"/><circle cx="18.2" cy="10.5" r="1.4" fill="#A8DAB5" style="stroke:none!important"/><path d="M3.6 15.4v-.7a2.2 2 0 0 1 3.3-1.7l-.6 2.4zm16.8 0v-.7a2.2 2 0 0 0-3.3-1.7l.6 2.4z" fill="#A8DAB5" style="stroke:none!important"/><rect x="16.8" y="19.3" width="3.5" height="1.2" rx=".3" fill="#E8F5E9" style="stroke:none!important"/></g></svg>';
 }else{
  if(!grid.contains(b)){
   b.textContent=label;
   // Opening and saving a file have a row each in the menu, and Google Drive is the second way in both.
   const row=!calendar&&grid.querySelector('[data-file-row='+(id==='mb661-google-save'?'save':'open')+']');
   if(row){b.textContent='Google Drive';b.dataset.alone=label;b.setAttribute('aria-label',title);row.append(b)}
   else grid.append(b);
  }
 }
 b.onclick=()=>{
  if(googleBlocked()&&!roomSave(id)||document.querySelector('dialog[open]'))return;
  if(!classroom){
   const pop=document.getElementById(popId);
   if(pop&&!pop.hidden)document.getElementById(calendar?'mb18-lesson-btn':'mb18-board-btn')?.click();
  }
  document.body.classList.remove('mb1708-open');
  action();
 };
 if(!googleLayoutReady){
  googleLayoutReady=true;
  const style=document.createElement('style');style.textContent='html body #mb654-classroom.mb-google-direct{flex:0 0 auto;min-width:34px;min-height:34px;padding:4px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--ink)}html body #mb654-classroom.mb-google-direct[hidden],html body #mb78-google-btn[hidden],html body #mb661-google-save[hidden],html body #mb654-calendar[hidden],html body #mb661-google-import[hidden],html body #mb661-google-settings[hidden]{display:none!important}.bar.mb996-compact>.top>#mb654-classroom{order:2!important;margin-left:0!important}html body #mb654-classroom.mb-google-direct:hover{border-color:var(--accent,#4285f4)}@media(max-width:768px){html body #mb654-classroom.mb-google-direct{min-width:44px;min-height:44px}}';document.head.append(style);
  const observer=new MutationObserver(scheduleGoogleButtons);observer.observe(document.body,{attributes:true,attributeFilter:['class']});const bar=right?.closest('.bar');if(bar)observer.observe(bar,{attributes:true,attributeFilter:['class']});window.addEventListener('resize',scheduleGoogleButtons);
 }
 syncGoogleButtons();return true;
}
window.mb661GoogleMenu={register:registerGoogleService};
function install(){
 if(!badge){let host=document.getElementById('mb932-save-status');if(host){badge=document.createElement('button');badge.type='button';badge.id='mb309-cloud-badge';badge.hidden=true;badge.onclick=()=>open('settings');host.after(badge);syncUI();}}
 registerGoogleService('mb78-google-btn','Відкрити з Google Drive','Відкрити з Google Drive',()=>open('lessons'));
 registerGoogleService('mb661-google-save','Зберегти в Google Drive','Зберегти поточну дошку в Google Drive',saveCurrentBoard);
}
install();allStatusSoon();for(let t of [500,1500,3200])setTimeout(()=>{install();allStatusSoon();},t);
})();
