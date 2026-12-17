/* MathBoard: optional Google Classroom, Calendar and Meet connections. */
(()=>{'use strict';
const scopes={classroom:['https://www.googleapis.com/auth/classroom.courses.readonly','https://www.googleapis.com/auth/classroom.coursework.students'],calendar:['https://www.googleapis.com/auth/calendar.events.owned']};
const base={classroom:'https://classroom.googleapis.com/v1',calendar:'https://www.googleapis.com/calendar/v3/calendars/primary/events'};
const board='https://mathboard.pp.ua/board';
function text(v,max,required=false){const s=String(v??'').trim();if((required&&!s)||s.length>max)throw Error('Перевірте довжину тексту.');return s;}
function coursesPage(data){if(!data||typeof data!=='object'||(data.courses!=null&&!Array.isArray(data.courses))||(data.nextPageToken!=null&&typeof data.nextPageToken!=='string'))throw Error('Некоректний список класів.');const rows=data.courses||[];if(rows.some(c=>!c||typeof c.id!=='string'||!c.id||typeof c.name!=='string'))throw Error('Некоректні дані класу.');return {rows,next:data.nextPageToken||''};}
// Prefer the official course deep link returned by Classroom, without guessing
// account numbers or undocumented teacher-view routes.
function courseLink(course){
 const value=course?.alternateLink;
 if(typeof value!=='string'||!value)return '';
 try{const u=new URL(value);return u.origin==='https://classroom.google.com'&&!u.username&&!u.password&&/^\/(?:u\/\d+\/)?c\/[A-Za-z0-9_=-]+\/?$/.test(u.pathname)?u.href:'';}catch{return '';}
}
function resourcePage(data,key){if(!data||typeof data!=='object'||Array.isArray(data)||(data[key]!=null&&!Array.isArray(data[key]))||(data.nextPageToken!=null&&typeof data.nextPageToken!=='string'))throw Error('Некоректний список Google.');const rows=data[key]||[];if(rows.some(x=>!x||typeof x.id!=='string'||!x.id))throw Error('Некоректний ідентифікатор Google.');return {rows,next:data.nextPageToken||''};}
function ownDrafts(data){const p=resourcePage(data,'courseWork');return {rows:p.rows.filter(x=>x.state==='DRAFT'&&x.associatedWithDeveloper===true),next:p.next};}
function calendarPage(data){const p=resourcePage(data,'items');return {rows:p.rows.filter(x=>x.status!=='cancelled'),next:p.next};}
function calendarQuery(now){return new URLSearchParams({timeMin:new Date(now).toISOString(),timeMax:new Date(now+30*86400000).toISOString(),singleEvents:'true',orderBy:'startTime',maxResults:'50',fields:'nextPageToken,items(id,summary,start,status,extendedProperties/private/mathboard)'});}
function draftQuery(){return new URLSearchParams({courseWorkStates:'DRAFT',pageSize:'50',fields:'nextPageToken,courseWork(id,title,state,associatedWithDeveloper,updateTime)'});}
function permanentLink(value){
 try{const u=new URL(value),m=u.hash.match(/^#mbshare=([a-f0-9]{64})\.([a-f0-9]{184})$/);return u.origin==='https://mathboard.pp.ua'&&!u.username&&!u.password&&u.pathname==='/board'&&m&&u.searchParams.get('mbWorkspace')===m[1].slice(0,32)&&u.searchParams.get('mbSharedCopy')==='1'&&[...u.searchParams].length===2?u.href:'';}catch{return '';}
}
function draft(title,description,link=board,state='DRAFT'){if(link!==board&&!permanentLink(link))throw Error('Некоректне посилання на дошку.');if(!['DRAFT','PUBLISHED'].includes(state))throw Error('Некоректний статус.');return {title:text(title,200,true),description:text(description,2000),workType:'ASSIGNMENT',state,materials:[{link:{url:link}}]};}
function announcementData(title,description,link,state='PUBLISHED'){if(!permanentLink(link)||!['DRAFT','PUBLISHED'].includes(state))throw Error('Некоректне посилання або статус.');return {text:text(title,200,true)+(description.trim()?'\n\n'+text(description,2000):''),state,materials:[{link:{url:link}}]};}
function assignmentLink(item){try{const u=new URL(item?.alternateLink);return u.origin==='https://classroom.google.com'&&!u.username&&!u.password&&/^\/(?:u\/\d+\/)?c\/[A-Za-z0-9_=-]+\/(?:a|m)\/[A-Za-z0-9_=-]+\/(?:details|view)\/?$/.test(u.pathname)?u.href:'';}catch{return '';}}
// Only explicitly reviewed native Google documents; no implicit access to the current board.
function studentMaterial(link,mode,reviewed){const raw=String(link??'').trim();if(!raw){if(mode&&mode!=='NONE')throw Error('Вкажіть посилання на окремий матеріал.');return null;}if(!reviewed)throw Error('Підтвердьте, що матеріал перевірено і дозволено передати учням.');if(!['VIEW','STUDENT_COPY'].includes(mode))throw Error('Оберіть режим доступу до матеріалу.');const m=/^https:\/\/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([A-Za-z0-9_-]{10,200})(?:\/(?:edit|view|preview|copy|present))?\/?(?:\?[^#\s]*)?(?:#[^\s]*)?$/.exec(raw);if(!m)throw Error('Потрібне звичайне посилання Google Docs, Sheets або Slides.');return {driveFile:{driveFile:{id:m[2]},shareMode:mode}};}
function localDate(value){if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw Error('Оберіть дату й час.');const d=new Date(value),p=n=>String(n).padStart(2,'0');if(!Number.isFinite(d.getTime())||`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`!==value)throw Error('Некоректний або неіснуючий місцевий час.');return d;}
function eventData(title,description,start,end){const a=localDate(start),b=localDate(end);if(b<=a)throw Error('Завершення має бути після початку.');const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;if(!zone)throw Error('Не вдалося визначити часовий пояс пристрою.');return {summary:text(title,200,true),description:text(description,2000),start:{dateTime:a.toISOString(),timeZone:zone},end:{dateTime:b.toISOString(),timeZone:zone},visibility:'private'};}
function publishable(item,courseId,id){return !!item&&item.id===id&&item.courseId===courseId&&item.state==='DRAFT'&&item.associatedWithDeveloper===true&&item.workType==='ASSIGNMENT'&&!item.scheduledTime&&Array.isArray(item.materials)&&item.materials.length===1&&(item.materials[0]?.link?.url===board||!!permanentLink(item.materials[0]?.link?.url));}
function editableEvent(item,id){return !!item&&item.id===id&&item.extendedProperties?.private?.mathboard==='1'&&item.organizer?.self===true&&item.eventType==='default'&&item.visibility==='private'&&item.status==='confirmed'&&!item.recurringEventId&&!item.recurrence?.length&&!item.attendees?.length&&!item.attendeesOmitted&&!item.conferenceData&&!item.attachments?.length&&typeof item.etag==='string'&&/^"[^"\r\n]+"$/.test(item.etag)&&typeof item.start?.dateTime==='string'&&typeof item.end?.dateTime==='string';}
function eventPatch(title,description,start,end){const e=eventData(title,description,start,end);return {summary:e.summary,description:e.description,start:e.start,end:e.end};}
function localInput(iso){const d=new Date(iso),p=n=>String(n).padStart(2,'0');if(!Number.isFinite(d.getTime()))throw Error('Некоректний час події.');return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;}
// Accept only canonical Google Meet conference links or meeting codes.
function meetLink(value){
 const raw=String(value??'').trim();
 if(/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(raw))return 'https://meet.google.com/'+raw.toLowerCase();
 if(!/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?(?:\?[^#\s]*)?(?:#[^\s]*)?$/i.test(raw))return '';
 try{const u=new URL(raw);return 'https://meet.google.com'+u.pathname.replace(/\/$/,'').toLowerCase();}catch{return '';}
}
function accepted(r,service,oauth){return !!r&&!r.error&&typeof r.access_token==='string'&&!!r.access_token&&Number.isFinite(Number(r.expires_in))&&Number(r.expires_in)>30&&oauth.hasGrantedAllScopes(r,...scopes[service]);}
if(typeof module==='object'&&module.exports){module.exports={scopes,base,text,coursesPage,courseLink,draft,studentMaterial,permanentLink,announcementData,assignmentLink,localDate,eventData,accepted,resourcePage,ownDrafts,calendarPage,calendarQuery,draftQuery,publishable,editableEvent,eventPatch,localInput,meetLink};return;}
const cfg=window.MMCO_GOOGLE_CONFIG||{};
let dialog=null,service='',token='',expires=0,expiry=null,attempt=null,busy=false,loader=null,courses=new Map(),pendingCourses=new Map(),next='',uncertain=false,events=new Map(),eventNext='',eventParams=null,drafts=new Map(),draftNext='',draftCourse='',editing=null;
let pendingCheckTimer=null,pendingChecking=false;
let boardOptions=new Map(),existingAssignments=new Map(),assignmentNext='',assignmentCourse='';
const configured=()=>/^[\w.-]+\.apps\.googleusercontent\.com$/.test(cfg.clientId||'');
const enabled=s=>s==='classroom'?cfg.classroomEnabled===true:cfg.calendarEnabled===true;
const allowedMode=()=>!new URLSearchParams(location.search).has('mbOnlineRoom')&&!new URLSearchParams(location.search).has('mbSharedCopy')&&!document.body.matches('.mb128-student-mode,.lesson-presenting,.mb939-classroom');
const authOK=()=>!!token&&Date.now()<expires;
const el=s=>dialog?.querySelector(s);
function courseGrantOK(){const g=window.mbUnifiedAccount?.workspaceGrant?.('classroomCreate');return service==='classroom'&&authOK()&&!!g&&g.accessToken===token&&Date.now()<g.expires;}
function announcementGrantOK(){const g=window.mbUnifiedAccount?.workspaceGrant?.('classroomAnnouncement');return service==='classroom'&&authOK()&&!!g&&g.accessToken===token&&Date.now()<g.expires;}
function status(msg){const p=el('[data-status]');if(p)p.textContent=msg;}
function refresh(){if(!dialog?.open)return;el('[data-connect]').disabled=busy||!!attempt||authOK()||!configured()||!enabled(service);for(const b of dialog.querySelectorAll('[data-action]'))b.disabled=busy||!!attempt||!authOK()||!allowedMode()||(b.dataset.action==='more'&&!next)||(b.dataset.action==='create'&&(uncertain||(service==='classroom'&&!courses.size)));const state=el('[data-state]');state.dataset.connected=String(authOK());state.title=authOK()?'Підключено':'Не підключено';state.setAttribute('aria-label',state.title);el('[data-connect]').hidden=authOK();el('[data-workspace-content]').hidden=!authOK();el('[data-close]').disabled=busy;el('[data-disconnect]').disabled=busy||(!authOK()&&!attempt);const sel=el('[data-courses]');if(sel)sel.disabled=busy||!authOK()||!courses.size;const more=el('[data-action=more]');if(more)more.hidden=!next;const pending=el('[data-course-pending]');if(pending)pending.hidden=!pendingCourses.size;const form=el('[data-course-form]');if(form){const granted=courseGrantOK(),upgrade=el('[data-course-permission]');form.hidden=!granted;upgrade.hidden=granted;upgrade.disabled=busy||!window.mbUnifiedAccount?.active?.()||!allowedMode();el('[data-action=course-create]').disabled||=!granted||uncertain;el('[data-course-name]').disabled=busy;el('[data-course-section]').disabled=busy;}const moreEvents=el('[data-action=events-more]');if(moreEvents)moreEvents.disabled||=!eventNext;const draftList=el('[data-action=drafts]');if(draftList)draftList.disabled||=!courses.has(sel?.value);const draftMore=el('[data-action=drafts-more]');if(draftMore)draftMore.disabled||=!draftNext||draftCourse!==sel?.value;const publish=el('[data-action=publish]');if(publish)publish.disabled||=uncertain||draftCourse!==sel?.value||!drafts.has(el('[data-draft-choice]')?.value);for(const action of ['event-edit','event-save','event-delete']){const b=el('[data-action='+action+']');if(b)b.disabled||=uncertain||!events.has(el('[data-event-choice]')?.value)||(action==='event-save'&&editing?.id!==el('[data-event-choice]')?.value);}for(const x of dialog.querySelectorAll('[data-draft-choice],[data-event-choice],[data-title],[data-description],[data-start],[data-end],[data-material],[data-material-mode],[data-material-review]'))x.disabled=busy||!authOK();const createButton=el('[data-action=create]');if(createButton&&editing)createButton.disabled=true;if(service==='classroom')refreshPublication();schedulePendingCheck();}
function clearSession(){clearTimeout(pendingCheckTimer);pendingCheckTimer=null;clearTimeout(expiry);expiry=null;clearTimeout(attempt?.timer);attempt=null;token='';expires=0;courses.clear();pendingCourses.clear();el('[data-course-pending]')?.replaceChildren();next='';events.clear();eventNext='';eventParams=null;editing=null;boardOptions.clear();existingAssignments.clear();assignmentNext='';assignmentCourse='';for(const selector of ['[data-title]','[data-description]','[data-start]','[data-end]','[data-board-link]']){const field=el(selector);if(field)field.value='';}el('[data-board-choice]')?.replaceChildren();el('[data-assignment-choice]')?.replaceChildren();if(el('[data-manual-assignment]'))el('[data-manual-assignment]').hidden=true;el('[data-event-choice]')?.replaceChildren();resetDrafts();if(el('[data-courses]'))el('[data-courses]').replaceChildren();if(el('[data-events]'))el('[data-events]').replaceChildren();refresh();}
function resetDrafts(){drafts.clear();draftNext='';draftCourse='';el('[data-drafts]')?.replaceChildren();el('[data-draft-choice]')?.replaceChildren();}
function prepare(){
 if(window.google?.accounts?.oauth2?.initTokenClient)return Promise.resolve();
 if(loader)return loader;
 loader=new Promise((resolve,reject)=>{
  const script=document.createElement('script');let timer=null,settled=false;
  const done=error=>{
   if(settled)return;
   settled=true;clearTimeout(timer);script.onload=script.onerror=null;
   if(!error&&!window.google?.accounts?.oauth2?.initTokenClient)error=Error('Бібліотека Google не готова.');
   if(error){script.remove();reject(error);}else resolve();
  };
  timer=setTimeout(()=>done(Error('Google не відповідає.')),20000);
  script.src='https://accounts.google.com/gsi/client';script.async=true;
  script.onload=()=>done();script.onerror=()=>done(Error('Не вдалося завантажити Google.'));
  try{document.head.append(script);}catch(error){done(error);}
 }).finally(()=>{loader=null;});
 return loader;
}
function connect(){if(window.mbUnifiedAccount?.active?.()){window.mbUnifiedAccount.upgrade?.();return;}if(!dialog?.open||!configured()||!enabled(service)||attempt||busy||authOK()||!allowedMode())return;const host=dialog,kind=service,oauth=window.google?.accounts?.oauth2;if(!oauth?.initTokenClient){prepare().then(()=>{if(dialog===host)status('Google готовий. Натисніть «Підключити».');}).catch(e=>{if(dialog===host)status(e.message);});return;}const a={host,timer:null};attempt=a;refresh();const finish=(r,error)=>{if(attempt!==a)return;clearTimeout(a.timer);attempt=null;if(dialog!==host||!host.open||!allowedMode())return;if(error||!accepted(r,kind,oauth)){status(error||'Не надано всі необхідні дозволи.');refresh();return;}token=r.access_token;expires=Date.now()+Math.min(Number(r.expires_in)-30,86400)*1000;expiry=setTimeout(()=>{clearSession();status('Сеанс завершився. Підключіть сервіс повторно.');},expires-Date.now()+50);status('Доступ отримано. Перевірте, що вибрали потрібний особистий або робочий акаунт.');refresh();};a.timer=setTimeout(()=>finish(null,'Час авторизації вичерпано.'),120000);try{oauth.initTokenClient({client_id:cfg.clientId,scope:scopes[kind].join(' '),include_granted_scopes:false,callback:r=>finish(r),error_callback:()=>finish(null,'Вхід скасовано або вікно заблоковано.')}).requestAccessToken({prompt:'select_account'});}catch{finish(null,'Не вдалося відкрити Google.');}}
async function request(url,body,method=body?'POST':'GET',etag){const host=dialog,account=token,kind=service;if(!authOK()||!allowedMode()||!host?.open||!enabled(kind))throw Error('Підключіть сервіс у звичайному режимі дошки.');if(!(url===base[kind]||url.startsWith(base[kind]+'/')||url.startsWith(base[kind]+'?')))throw Error('Невідома адреса Google.');const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),30000);try{const response=await fetch(url,{method,headers:{Authorization:'Bearer '+account,...(body?{'Content-Type':'application/json'}:{}),...(etag?{'If-Match':etag}:{})},body:body?JSON.stringify(body):undefined,signal:ctrl.signal,credentials:'omit',cache:'no-store',redirect:'error'});if(dialog!==host||token!==account||!authOK()||!allowedMode())throw Error('Сеанс змінився.');if(response.status===401){clearSession();throw Error('Сеанс Google завершився.');}if(!response.ok)throw Error('Google: HTTP '+response.status+'. '+(response.status===403?'Перевірте дозволи, роль і правила організації. Для Workspace зверніться до адміністратора; для особистого акаунта перевірте доступність сервісу.':'Перевірте дозволи та налаштування API.'));const result=response.status===204?null:await response.json();if(dialog!==host||token!==account||!authOK()||!allowedMode())throw Error('Сеанс змінився.');return result;}finally{clearTimeout(timer);}}
function run(fn){if(busy||!authOK()||!allowedMode())return;const host=dialog;busy=true;refresh();Promise.resolve().then(fn).catch(e=>{if(dialog===host)status(e.message||'Не вдалося виконати дію.');}).finally(()=>{busy=false;if(dialog===host)refresh();});}
// Only poll while Classroom is open, connected, visible and has pending courses.
function canCheckPending(){
 return dialog?.open&&service==='classroom'&&authOK()&&allowedMode()&&!document.hidden&&navigator.onLine!==false&&pendingCourses.size>0;
}
function schedulePendingCheck(delay=5000){
 if(!canCheckPending()){clearTimeout(pendingCheckTimer);pendingCheckTimer=null;return;}
 if(pendingChecking||pendingCheckTimer!==null)return;
 pendingCheckTimer=setTimeout(()=>{pendingCheckTimer=null;checkPendingCourses();},delay);
}
function selectConfirmedCourses(confirmed){
 if(!confirmed.length)return;
 const sel=el('[data-courses]'),old=sel.value;
 for(const course of confirmed){
  courses.set(course.id,course);pendingCourses.delete(course.id);
  if(!Array.from(sel.children).some(o=>o.value===course.id)){const opt=document.createElement('option');opt.value=course.id;opt.textContent=course.name+(course.section?' · '+course.section:'');sel.append(opt);}
 }
 if(old&&courses.has(old))sel.value=old;else{sel.value=confirmed[0].id;resetDrafts();}
 renderPendingCourses();status('✓ '+confirmed.map(c=>'Клас «'+c.name+'» підтверджено').join(' · ')+'.');refresh();
}
async function checkPendingCourses(){
 if(!canCheckPending()||pendingChecking||busy){schedulePendingCheck();return;}
 const host=dialog,account=token;pendingChecking=true;
 try{
  const confirmed=[];
  for(const [id,previous] of [...pendingCourses]){
   if(dialog!==host||token!==account||busy||!canCheckPending())break;
   try{
    const course=await request(base.classroom+'/courses/'+encodeURIComponent(id)+'?fields=id,name,section,courseState,alternateLink');
    if(dialog!==host||token!==account||busy||!canCheckPending()||pendingCourses.get(id)!==previous)continue;
    if(course?.id===id&&typeof course.name==='string'&&course.courseState==='ACTIVE')confirmed.push({course,previous});
   }catch{ // Keep the pending state on network or permission errors.
   }
  }
  if(dialog===host&&token===account&&!busy&&canCheckPending()){
   selectConfirmedCourses(confirmed.filter(({course,previous})=>pendingCourses.get(course.id)===previous).map(({course})=>course));
  }
 }finally{pendingChecking=false;schedulePendingCheck();}
}
function checkPendingOnReturn(){
 clearTimeout(pendingCheckTimer);pendingCheckTimer=null;
 if(canCheckPending())schedulePendingCheck(0);
}
window.addEventListener('focus',checkPendingOnReturn);
window.addEventListener('online',checkPendingOnReturn);
document.addEventListener('visibilitychange',checkPendingOnReturn);
function renderPendingCourses(){
 const host=el('[data-course-pending]');if(!host)return;host.replaceChildren();host.hidden=!pendingCourses.size;
 for(const course of pendingCourses.values()){
  const p=document.createElement('p'),a=document.createElement('a');
  p.textContent=course.name+' — очікує підтвердження. ';
  const direct=courseLink(course);
  a.href=direct||'https://classroom.google.com/';a.target='_blank';a.rel='noopener noreferrer';a.textContent=direct?'Відкрити цей клас і підтвердити':'Відкрити Classroom → Курси, які я викладаю';
  if(!direct)p.title='Google не повернув пряме посилання. Виберіть у Classroom той самий акаунт і розділ курсів, які ви викладаєте.';
  p.append(a);host.append(p);
 }
}
async function listCourses(more=false){const params=new URLSearchParams({teacherId:'me',courseStates:'ACTIVE',pageSize:'50',fields:'nextPageToken,courses(id,name,section,courseState,alternateLink)'});params.append('courseStates','PROVISIONED');if(more&&next)params.set('pageToken',next);const page=coursesPage(await request(base.classroom+'/courses?'+params));const wasPending=new Set(pendingCourses.keys());if(!more){courses.clear();pendingCourses.clear();}for(const c of page.rows){if(c.courseState==='ACTIVE'){courses.set(c.id,c);pendingCourses.delete(c.id);}else if(c.courseState==='PROVISIONED'&&!courses.has(c.id))pendingCourses.set(c.id,c);}renderPendingCourses();next=page.next;const sel=el('[data-courses]'),old=sel.value;sel.replaceChildren();for(const c of courses.values()){const opt=document.createElement('option');opt.value=c.id;opt.textContent=c.name+(c.section?' · '+c.section:'');sel.append(opt);}if(courses.has(old))sel.value=old;else{const confirmed=page.rows.find(c=>c.courseState==='ACTIVE'&&wasPending.has(c.id));if(confirmed)sel.value=confirmed.id;}if(draftCourse!==sel.value)resetDrafts();if(!courses.size&&!next&&!pendingCourses.size){el('[data-course-new]').open=true;status('Активних класів немає. Створіть новий клас нижче.');}else status('Активних учительських класів: '+courses.size+(pendingCourses.size?' · очікують підтвердження: '+pendingCourses.size:'')+(next?' · є ще':'')+'.');}
async function createCourse(){
 if(!courseGrantOK()||uncertain)return;
 const host=dialog,account=token,name=text(el('[data-course-name]').value,200,true),section=text(el('[data-course-section]').value,200);
 if(!await window.mbDialogs.confirm('Створити клас «'+name+'» у вашому Google Classroom? Учнів не буде додано автоматично.'))return;
 if(dialog!==host||token!==account||!courseGrantOK()||!allowedMode())throw Error('Дозвіл або сеанс змінився.');
 uncertain=true;
 try{
  const body={name,ownerId:'me',courseState:'PROVISIONED',...(section?{section}:{})};
  const course=await request(base.classroom+'/courses',body);
  if(typeof course?.id!=='string'||!course.id||course.name!==name||!['ACTIVE','PROVISIONED'].includes(course.courseState))throw Error('Створення класу не підтверджено.');
  uncertain=false;
  if(course.courseState==='PROVISIONED'){pendingCourses.set(course.id,course);renderPendingCourses();el('[data-course-name]').value='';el('[data-course-section]').value='';el('[data-course-new]').open=false;status('Клас «'+name+'» створено. Підтвердьте його в Google Classroom. MathBoard автоматично перевірить статус.');return;}
  courses.set(course.id,course);const sel=el('[data-courses]');
  if(!Array.from(sel.children).some(o=>o.value===course.id)){const opt=document.createElement('option');opt.value=course.id;opt.textContent=name+(section?' · '+section:'');sel.append(opt);}
  sel.value=course.id;resetDrafts();el('[data-course-name]').value='';el('[data-course-section]').value='';el('[data-course-new]').open=false;status('Клас «'+name+'» створено та вибрано.');
 }catch(e){throw Error('Створення класу не підтверджено. Перевірте Classroom перед повтором. '+e.message);}
}
function renderRows(host,rows,format){host.replaceChildren();for(const e of rows){const li=document.createElement('li');li.textContent=format(e);host.append(li);}}
function choices(host,rows){if(!host)return;const prev=host.value;host.replaceChildren();for(const e of rows){const opt=document.createElement('option');opt.value=e.id;opt.textContent=String(e.title||e.summary||'Без назви');host.append(opt);}if(Array.from(host.children).some(x=>x.value===prev))host.value=prev;}
async function listDrafts(more=false){const c=courses.get(el('[data-courses]').value);if(!c)throw Error('Оберіть клас.');const p=draftQuery();if(more){if(draftCourse!==c.id||!draftNext)return;p.set('pageToken',draftNext);}const r=ownDrafts(await request(base.classroom+'/courses/'+encodeURIComponent(c.id)+'/courseWork?'+p));if(!more)resetDrafts();draftCourse=c.id;for(const item of r.rows)drafts.set(item.id,item);draftNext=r.next;renderRows(el('[data-drafts]'),drafts.values(),e=>String(e.title||'Без назви')+' · чернетка');choices(el('[data-draft-choice]'),drafts.values());status('Чернеток MathBoard: '+drafts.size+(draftNext?' · є ще':'')+'. Перед публікацією перевірте завдання.');}
async function listEvents(more=false){if(more&&(!eventParams||!eventNext))return;const p=more?new URLSearchParams(eventParams):calendarQuery(Date.now());if(more)p.set('pageToken',eventNext);const r=calendarPage(await request(base.calendar+'?'+p));if(!more){events.clear();eventParams=new URLSearchParams(p);}for(const item of r.rows)events.set(item.id,item);eventNext=r.next;renderRows(el('[data-events]'),events.values(),e=>String(e.start?.dateTime||e.start?.date||'')+' · '+String(e.summary||'Без назви'));choices(el('[data-event-choice]'),Array.from(events.values()).filter(e=>e.extendedProperties?.private?.mathboard==='1'));status('Події на 30 днів: '+events.size+(eventNext?' · є ще':'')+'.');}
function refreshPublication(){
 const type=el('[data-publish-kind]');if(!type)return;
 const row=boardOptions.get(el('[data-board-choice]').value),mode=type.value,manual=mode==='existing',grant=announcementGrantOK(),canUse=!!window.mbPermanentBoards?.available?.();
 el('[data-existing-box]').hidden=!manual;el('[data-announcement-permission]').hidden=mode!=='announcement'||grant;
 el('[data-announcement-permission]').disabled=busy||!window.mbUnifiedAccount?.active?.();
 el('[data-new-details]').hidden=manual;
 for(const selector of ['[data-board-choice]','[data-publish-kind]','[data-assignment-choice]'])el(selector).disabled=busy||!authOK();
 el('[data-publication-mode]').disabled=busy||!authOK();el('[data-publish-help]').textContent=mode==='announcement'?'Допис стане доступним учням.':'Завдання стане доступним учням.';
 const c=el('[data-courses]').value;
 el('[data-action=assignment-list]').disabled=busy||!courses.has(c)||!authOK();
 el('[data-action=assignment-more]').hidden=!assignmentNext||assignmentCourse!==c;
 el('[data-action=assignment-more]').disabled=busy||!authOK();
 const b=el('[data-action=create]'),draftMode=el('[name=mb-class-publication]:checked')?.value==='DRAFT';b.textContent=manual?'Підготувати посилання':draftMode?(mode==='announcement'?'Зберегти чернетку допису':'Зберегти чернетку завдання'):(mode==='announcement'?'Опублікувати допис':'Опублікувати завдання');b.dataset.publication=manual?'existing':draftMode?'draft':'published';
 b.disabled||=!canUse||!row||row.enabled===false||(mode==='announcement'&&!grant)||(manual&&(!existingAssignments.has(el('[data-assignment-choice]').value)||assignmentCourse!==c));
 el('[data-action=board-list]').disabled=busy||!canUse||!authOK();
 el('[data-board-status]').textContent=canUse?'Доступ за посиланням без строку дії. Одержувач відкриває власну копію.':'Для постійних посилань увійдіть в акаунт MathBoard.';
}
function suggestBoardFields(){
 const row=boardOptions.get(el('[data-board-choice]').value);
 if(!row)return;
 el('[data-title]').value=row.name;
 el('[data-description]').value='Відкрийте дошку MathBoard «'+row.name+'» і виконайте завдання.';
 el('[data-manual-assignment]').hidden=true;el('[data-board-link]').value='';refresh();
}
async function loadPublicationBoards(){
 const api=window.mbPermanentBoards;if(!api?.available?.())return;
 const sel=el('[data-board-choice]'),previous=sel.value,host=dialog,account=token;
 const local=api.local(),saved=await api.list();
 if(dialog!==host||token!==account||!authOK())return;
 boardOptions.clear();sel.replaceChildren();
 const add=(key,row,label)=>{boardOptions.set(key,row);const opt=document.createElement('option');opt.value=key;opt.textContent=label;sel.append(opt);};
 for(const row of local)add('local:'+row.id,{...row,local:true},row.name+(row.active?' · поточна дошка':' · моя дошка'));
 for(const row of saved)add('shared:'+row.id,row,row.name+(row.enabled?' · постійне посилання':' · доступ призупинено'));
 if(boardOptions.has(previous))sel.value=previous;else{const active=local.find(x=>x.active);if(active)sel.value='local:'+active.id;suggestBoardFields();}
}
function clearExistingAssignments(){existingAssignments.clear();assignmentCourse='';assignmentNext='';el('[data-assignment-choice]')?.replaceChildren();if(el('[data-manual-assignment]'))el('[data-manual-assignment]').hidden=true;}
async function listExistingAssignments(more=false){
 const course=el('[data-courses]').value;if(!courses.has(course))throw Error('Оберіть клас.');
 if(more&&assignmentCourse!==course)return;
 const params=new URLSearchParams({courseWorkStates:'PUBLISHED',pageSize:'50',fields:'nextPageToken,courseWork(id,title,state,workType,alternateLink,associatedWithDeveloper)'});params.append('courseWorkStates','DRAFT');if(more&&assignmentNext)params.set('pageToken',assignmentNext);
 const page=resourcePage(await request(base.classroom+'/courses/'+encodeURIComponent(course)+'/courseWork?'+params),'courseWork');
 if(!more)clearExistingAssignments();assignmentCourse=course;assignmentNext=page.next;
 for(const row of page.rows)if(row.workType==='ASSIGNMENT')existingAssignments.set(row.id,row);
 choices(el('[data-assignment-choice]'),existingAssignments.values());status(existingAssignments.size?'Оберіть завдання.':'У цьому класі завдань не знайдено.');
}
async function createPublication(){
 if(uncertain)return;
 const api=window.mbPermanentBoards,c=courses.get(el('[data-courses]').value),key=el('[data-board-choice]').value,row=boardOptions.get(key),kind=el('[data-publish-kind]').value;
 if(!api?.available?.()||!c||!row||row.enabled===false)throw Error('Оберіть доступну дошку та клас.');
 if(!['assignment','announcement','existing'].includes(kind))throw Error('Оберіть тип публікації.');
 if(kind==='announcement'&&!announcementGrantOK())throw Error('Надайте дозвіл на створення дописів.');
 const title=kind==='existing'?'':text(el('[data-title]').value,200,true),description=kind==='existing'?'':text(el('[data-description]').value,2000),state=el('[name=mb-class-publication]:checked')?.value==='PUBLISHED'?'PUBLISHED':'DRAFT';
 const selected=kind==='existing'?existingAssignments.get(el('[data-assignment-choice]').value):null;
 if(kind==='existing'&&(!selected||assignmentCourse!==c.id))throw Error('Оберіть наявне завдання.');
 const what=kind==='existing'?'Підготувати посилання для завдання «'+selected.title+'»':(state==='DRAFT'?'Зберегти чернетку '+(kind==='announcement'?'допису':'завдання'):'Опублікувати '+(kind==='announcement'?'допис':'завдання'))+' «'+title+'»';
 if(!await window.mbDialogs.confirm(what+' у класі «'+c.name+'»?\nДошка: '+row.name+'.\n'+(row.local?'Буде створено постійну копію. Перевірте всі об’єкти, приховані відповіді та відсутність особистих даних. ':'')+'Будь-хто з посиланням зможе відкрити копію. Доступ можна призупинити в розділі «Постійні дошки».'))return;
 const host=dialog,account=token;uncertain=true;
 try{
  const shared=row.local?await api.create(row.id):row;
  if(dialog!==host||token!==account||!authOK())throw Error('Сеанс змінився.');
  const link=api.url(shared);if(!permanentLink(link))throw Error('Некоректне посилання.');
  const newKey='shared:'+shared.id;if(!boardOptions.has(newKey)){boardOptions.set(newKey,shared);const o=document.createElement('option');o.value=newKey;o.textContent=shared.name+' · постійне посилання';el('[data-board-choice]').append(o);}
  el('[data-board-choice]').value=newKey;
  if(kind==='existing'){
   // Classroom does not permit adding arbitrary materials to existing assignments
   // through courseWork.patch. Never overwrite the teacher's existing content.
   el('[data-board-link]').value=link;
   const a=el('[data-assignment-link]');a.href=assignmentLink(selected)||courseLink(c)||'https://classroom.google.com/';
   el('[data-manual-assignment]').hidden=false;uncertain=false;
   status('Посилання готове. Скопіюйте його й додайте у вибраному завданні Classroom.');return;
  }
  const body=kind==='announcement'?announcementData(title,description,link,state):draft(title,description,link,state);
  const result=await request(base.classroom+'/courses/'+encodeURIComponent(c.id)+(kind==='announcement'?'/announcements':'/courseWork'),body);
  if(typeof result?.id!=='string'||!result.id||result.state!==state)throw Error('Google не підтвердив створення.');
  uncertain=false;resetDrafts();status(state==='DRAFT'?'Чернетку з посиланням створено.':'Опубліковано постійне посилання на дошку.');
 }catch(e){throw Error('Дію не підтверджено. Перед повтором перевірте Classroom і розділ «Постійні дошки», щоб не створити дубль. '+e.message);}
}
async function create(){if(service==='classroom')return createPublication();if(uncertain||editing)return;const title=el('[data-title]').value,description=el('[data-description]').value,body=eventData(title,description,el('[data-start]').value,el('[data-end]').value);body.extendedProperties={private:{mathboard:'1'}};const summary='Створити приватну подію «'+body.summary+'» у своєму основному календарі? '+new Date(body.start.dateTime).toLocaleString('uk-UA')+' — '+new Date(body.end.dateTime).toLocaleString('uk-UA')+'. Без гостей.';if(!await window.mbDialogs.confirm(summary))return;uncertain=true;try{const r=await request(base.calendar+'?sendUpdates=none',body);if(typeof r?.id!=='string'||!r.id)throw Error('Результат запису не підтверджено.');uncertain=false;events.clear();eventNext='';eventParams=null;editing=null;el('[data-event-choice]').replaceChildren();el('[data-events]').replaceChildren();el('[data-title]').value='';el('[data-description]').value='';status('Подію створено. Перевірте в Google Calendar.');}catch(e){throw Error('Запис не підтверджено. Перевірте Google перед повтором. '+e.message);}}
async function publishDraft(){if(uncertain)return;const c=courses.get(el('[data-courses]').value),id=el('[data-draft-choice]').value,old=drafts.get(id);if(!c||!old||draftCourse!==c.id)throw Error('Оновіть список чернеток.');const url=base.classroom+'/courses/'+encodeURIComponent(c.id)+'/courseWork/'+encodeURIComponent(id);const item=await request(url);if(!publishable(item,c.id,id)||!old.updateTime||old.updateTime!==item.updateTime){resetDrafts();throw Error('Чернетка змінилася або не належить цьому проєкту. Відкрийте її у Classroom. Чернетки з вкладеннями публікуються там після перевірки.');}if(!await window.mbDialogs.confirm('Опублікувати завдання для учнів класу «'+c.name+'»?\n'+item.title+'\n'+String(item.description||'')+'\nПосилання: '+item.materials[0].link.url+'\nЦя дія робить завдання доступним учням згідно з налаштуваннями Classroom.'))return;uncertain=true;try{const r=await request(url+'?updateMask=state',{state:'PUBLISHED'},'PATCH');if(r?.id!==id||r.state!=='PUBLISHED')throw Error('Публікацію не підтверджено.');uncertain=false;resetDrafts();status('Завдання опубліковано.');}catch(e){throw Error('Результат публікації не підтверджено. Перевірте Classroom перед повтором. '+e.message);}}
function eventUrl(id){return base.calendar+'/'+encodeURIComponent(id);}
async function editEvent(){const id=el('[data-event-choice]').value;editing=null;if(!events.has(id))throw Error('Оберіть подію MathBoard.');const item=await request(eventUrl(id));if(!editableEvent(item,id))throw Error('Цю подію можна змінити лише в Google Calendar.');el('[data-title]').value=item.summary||'';el('[data-description]').value=item.description||'';el('[data-start]').value=localInput(item.start.dateTime);el('[data-end]').value=localInput(item.end.dateTime);editing={id,etag:item.etag,title:item.summary||''};status('Подію завантажено в поля. Збереження змін — окремою кнопкою.');}
async function changeEvent(remove=false){if(uncertain)return;const id=el('[data-event-choice]').value;if(!events.has(id))throw Error('Оберіть подію MathBoard.');const url=eventUrl(id),item=await request(url);if(!editableEvent(item,id))throw Error('Цю подію можна змінити лише в Google Calendar.');if(!remove&&(editing?.id!==id||editing.etag!==item.etag)){editing=null;throw Error('Подія змінилася. Завантажте її повторно.');}const patch=remove?undefined:eventPatch(el('[data-title]').value,el('[data-description]').value,el('[data-start]').value,el('[data-end]').value);if(!await window.mbDialogs.confirm(remove?'Видалити подію «'+String(item.summary||'Без назви')+'» із власного календаря?':'Зберегти зміни події «'+String(item.summary||'Без назви')+'» → «'+patch.summary+'»?'))return;uncertain=true;try{const r=await request(url+'?sendUpdates=none',patch,remove?'DELETE':'PATCH',item.etag);if(remove?r!==null:r?.id!==id)throw Error('Зміну не підтверджено.');uncertain=false;editing=null;for(const sel of ['[data-title]','[data-description]','[data-start]','[data-end]'])el(sel).value='';events.clear();eventNext='';eventParams=null;el('[data-event-choice]').replaceChildren();el('[data-events]').replaceChildren();status(remove?'Подію видалено. Оновіть список.':'Зміни збережено. Оновіть список.');}catch(e){throw Error('Результат зміни не підтверджено. Перевірте Calendar перед повтором. '+e.message);}}
function simplifyWorkspace(d,isClass){
 const q=s=>d.querySelector(s), make=(tag,txt)=>{const n=document.createElement(tag);if(txt)n.textContent=txt;return n;}, group=(title,nodes)=>{const x=make('details');x.append(make('summary',title),...nodes.filter(Boolean));return x;};
 const header=q('header'),intro=header.nextElementSibling, policy=intro.nextElementSibling, footer=d.lastElementChild, disconnect=q('[data-disconnect]'), state=q('[data-state]'), connect=q('[data-connect]'), config=q('[data-config]'), status=q('[data-status]');
 const content=make('div');content.dataset.workspaceContent='';
 const nodes=[];for(let n=disconnect.nextElementSibling;n&&n!==status;n=n.nextElementSibling)nodes.push(n);content.append(...nodes);status.before(content);
 const action=a=>q('[data-action="'+a+'"]');
 if(isClass){const drafts=group('Мої чернетки',[action('drafts'),action('drafts-more'),q('[data-drafts]'),q('[data-draft-choice]').closest('label'),action('publish'),q('a[href="https://classroom.google.com/"]')]);const form=make('div');form.dataset.newDetails='';for(const selector of ['[data-title]','[data-description]'])form.append(q(selector).closest('label'));form.append(q('[data-publication-mode]'));content.insertBefore(form,action('create'));content.append(drafts);}
 else{const edit=group('Керування подіями',[q('[data-event-choice]').closest('label'),action('event-edit'),action('event-save'),action('event-cancel'),action('event-delete'),q('a')]);content.append(edit);}
 const settings=group('Підключення та довідка',[disconnect,intro,policy,footer]);status.before(settings);content.before(status);
 const style=make('style');style.textContent='#mb654-workspace [data-publication-mode]{min-width:0;display:grid;gap:7px;border:0;padding:0;margin:14px 0 10px}#mb654-workspace [data-publication-mode] legend{font-weight:650;margin-bottom:7px;padding:0}#mb654-workspace label.mb-class-mode{display:grid;grid-template-columns:20px minmax(0,1fr);align-items:center;gap:10px;margin:0;padding:10px;border:1px solid var(--line,#526078);border-radius:9px;cursor:pointer}#mb654-workspace .mb-class-mode:has(input:checked){border-color:var(--accent,#75ace0);background:var(--accent-soft,transparent)}#mb654-workspace .mb-class-mode input[type=radio]{width:17px;height:17px;min-height:0;margin:0;accent-color:var(--accent,#75ace0)}#mb654-workspace .mb-class-mode span{display:grid;gap:4px;min-width:0}#mb654-workspace .mb-class-mode small{color:var(--muted,var(--ink));line-height:1.4}#mb654-workspace [data-action=create][data-publication]{width:100%;margin:5px 0;min-height:44px;border:1px solid var(--line);border-radius:9px;font-weight:650}#mb654-workspace [data-action=create][data-publication=published]{border-color:var(--accent,#75ace0);background:var(--accent-soft,var(--panel))}#mb654-workspace [hidden]{display:none!important}#mb654-workspace details{margin:8px 0;padding:8px;border:1px solid var(--line);border-radius:8px}#mb654-workspace summary{cursor:pointer;font-weight:600}#mb654-workspace details[open]>summary{margin-bottom:8px}#mb654-workspace p:empty{display:none}#mb654-workspace h2{display:flex;align-items:center;gap:9px}#mb654-workspace [data-state]{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;color:var(--muted,var(--ink,#8899aa));flex:none}#mb654-workspace [data-state] svg{width:20px;height:20px;display:block}#mb654-workspace [data-state] [data-state-check]{display:none}#mb654-workspace [data-state][data-connected=true]{color:var(--success,#35b981)}#mb654-workspace [data-state][data-connected=true] [data-state-check]{display:inline}#mb654-workspace [data-state][data-connected=true] [data-state-off]{display:none}#mb654-workspace [data-course-new] button{border:1px solid var(--line);border-radius:8px;padding:6px 10px}#mb654-workspace [data-course-new] p{font-size:.9em}';d.append(style);
}
function adoptUnifiedWorkspace(){if(!dialog?.open||!window.mbUnifiedAccount?.active?.()||!allowedMode()||!enabled(service))return false;const g=window.mbUnifiedAccount.workspaceGrant?.(service);if(!g){if(token)clearSession();return false;}clearTimeout(expiry);token=g.accessToken;expires=g.expires;expiry=setTimeout(()=>{clearSession();status('Доступ поновиться при наступному відкритті сервісу.');},Math.max(0,expires-Date.now()));refresh();return true;}
function open(kind){if(dialog||!allowedMode()||document.querySelector('dialog[open]'))return;service=kind;uncertain=false;dialog=document.createElement('dialog');dialog.id='mb654-workspace';const isClass=kind==='classroom';dialog.innerHTML=`<header class="mb324-dialog-head"><h2>${isClass?'Google Classroom':'Google Calendar'} <span data-state role="img" aria-label="Не підключено"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path data-state-check d="m5 12 4 4L19 6"/><circle data-state-off cx="12" cy="12" r="7"/></svg></span></h2><button type="button" data-close>Закрити ×</button></header><p>${isClass?'Постійні посилання на дошки для класів, у яких ви вчитель. Публікація після окремого підтвердження; не читає оцінок і не додає учнів.':'Ваш основний календар: перегляд наступних 30 днів і приватні події без запрошень.'}</p><p>Підтримуються особисті акаунти Google та Google Workspace за наявності дозволів. Виберіть потрібний акаунт у вікні Google. ${isClass?'Для навчання у школі використовуйте Workspace for Education, наданий школою; особистий Classroom — для занять поза школою.':'Для Workspace діють правила організації.'}</p><p data-config></p><button type="button" data-connect>Підключити</button><button type="button" data-disconnect>Від’єднати локальний сеанс</button><button type="button" data-action="list">${isClass?'Оновити список класів':'Показати події'}</button>${isClass?'<label>Клас<select data-courses></select></label><div data-course-pending hidden aria-live="polite"></div><button type="button" data-action="more">Ще класи</button><details data-course-new><summary>＋ Створити клас</summary><p>Створення класу потребує окремого дозволу Google. Новий клас потрібно підтвердити в Google Classroom. Доступ залежить від правил вашої організації.</p><button type="button" data-course-permission>Надати дозвіл на створення класу</button><div data-course-form hidden><label>Назва класу<input data-course-name maxlength="200" placeholder="Наприклад, 8-А · Алгебра"></label><label>Розділ (необов’язково)<input data-course-section maxlength="200"></label><button type="button" data-action="course-create">Створити клас</button></div></details><button type="button" data-action="drafts">Чернетки MathBoard</button><button type="button" data-action="drafts-more">Ще чернетки</button><ul data-drafts></ul><label>Чернетка<select data-draft-choice></select></label><button type="button" data-action="publish">Опублікувати вибрану чернетку</button><a href="https://classroom.google.com/" target="_blank" rel="noopener noreferrer">Відкрити Google Classroom для публікації</a><label>Дошка<select data-board-choice></select></label><button type="button" data-action="board-list">Оновити дошки</button><p data-board-status></p><label>Тип публікації<select data-publish-kind><option value="assignment">Нове завдання</option><option value="announcement">Новий допис</option><option value="existing">До наявного завдання</option></select></label><button type="button" data-announcement-permission hidden>Надати дозвіл на дописи</button><div data-existing-box hidden><button type="button" data-action="assignment-list">Завантажити завдання</button><label>Завдання<select data-assignment-choice></select></label><button type="button" data-action="assignment-more" hidden>Ще завдання</button></div><fieldset data-publication-mode><legend>Режим публікації</legend><label class="mb-class-mode"><input type="radio" name="mb-class-publication" value="DRAFT" checked><span><strong>Чернетка</strong><small>Учні поки не бачать. Можна опублікувати пізніше.</small></span></label><label class="mb-class-mode"><input type="radio" name="mb-class-publication" value="PUBLISHED"><span><strong>Опублікувати одразу</strong><small data-publish-help>Завдання стане доступним учням.</small></span></label></fieldset><div data-manual-assignment hidden><label>Постійне посилання<input data-board-link readonly></label><button type="button" data-copy-board>Копіювати</button> <a data-assignment-link target="_blank" rel="noopener noreferrer">Відкрити завдання у Classroom</a><p>Додайте посилання в наявному завданні вручну. Його вміст не змінюється автоматично.</p></div>':'<ul data-events></ul><label>Подія MathBoard<select data-event-choice></select></label><button type="button" data-action="event-edit">Завантажити для редагування</button><button type="button" data-action="event-save">Зберегти зміни події</button><button type="button" data-action="event-cancel">Скасувати редагування</button><button type="button" data-action="event-delete">Видалити вибрану подію</button><button type="button" data-action="events-more">Ще події</button><a href="https://calendar.google.com/" target="_blank" rel="noopener noreferrer">Редагувати події в Google Calendar</a><p data-zone></p><label>Початок<input type="datetime-local" data-start></label><label>Завершення<input type="datetime-local" data-end></label>'}<label>Назва<input data-title maxlength="200"></label><label>Опис<textarea data-description maxlength="2000" rows="4"></textarea></label><button type="button" data-action="create">${isClass?'Створити завдання':'Створити подію'}</button><p data-status role="status" aria-live="polite"></p><p>Закриття вікна очищає локальний сеанс сервісу. Спільний дозвіл акаунта відновлюється без повторного входу, доки чинний. Дозволи можна відкликати в налаштуваннях Google. Використовуйте лише дозволений акаунт.</p>`;document.body.append(dialog);simplifyWorkspace(dialog,isClass);el('[data-config]').textContent=!configured()?'Власник має налаштувати OAuth Client ID.':!enabled(kind)?'Сервіс ще не увімкнено в конфігурації MathBoard.':'';if(!isClass)el('[data-zone]').textContent='Часовий пояс пристрою: '+Intl.DateTimeFormat().resolvedOptions().timeZone;el('[data-connect]').onclick=connect;el('[data-disconnect]').onclick=()=>{if(!busy){clearSession();status('Локальний сеанс від’єднано. Для іншого акаунта підключіться знову.');}};el('[data-action=list]').onclick=()=>run(isClass?()=>listCourses():listEvents);if(isClass){el('[data-publication-mode]').onchange=refresh;el('[data-board-choice]').onchange=suggestBoardFields;el('[data-publish-kind]').onchange=()=>{el('[data-manual-assignment]').hidden=true;refresh();if(el('[data-publish-kind]').value==='existing'&&courses.has(el('[data-courses]').value))run(()=>listExistingAssignments());};el('[data-action=board-list]').onclick=()=>run(loadPublicationBoards);el('[data-action=assignment-list]').onclick=()=>run(()=>listExistingAssignments());el('[data-action=assignment-more]').onclick=()=>run(()=>listExistingAssignments(true));el('[data-assignment-choice]').onchange=()=>{el('[data-manual-assignment]').hidden=true;refresh();};el('[data-copy-board]').onclick=async()=>{const input=el('[data-board-link]');if(!permanentLink(input.value))return;try{await navigator.clipboard.writeText(input.value);status('Посилання скопійовано.');}catch{input.focus();input.select();}};el('[data-announcement-permission]').onclick=()=>window.mbUnifiedAccount?.upgradeAnnouncement?.();el('[data-course-permission]').onclick=()=>{if(!busy&&allowedMode()&&window.mbUnifiedAccount?.active?.())window.mbUnifiedAccount.upgradeCourse?.();};el('[data-action=course-create]').onclick=()=>run(createCourse);el('[data-action=more]').onclick=()=>run(()=>listCourses(true));el('[data-courses]').onchange=()=>{resetDrafts();clearExistingAssignments();refresh();if(el('[data-publish-kind]').value==='existing')run(()=>listExistingAssignments());};el('[data-action=drafts]').onclick=()=>run(()=>listDrafts());el('[data-action=drafts-more]').onclick=()=>run(()=>listDrafts(true));el('[data-draft-choice]').onchange=refresh;el('[data-action=publish]').onclick=()=>run(publishDraft);}else{el('[data-action=events-more]').onclick=()=>run(()=>listEvents(true));el('[data-event-choice]').onchange=()=>{if(editing){for(const sel of ['[data-title]','[data-description]','[data-start]','[data-end]'])el(sel).value='';}editing=null;refresh();};el('[data-action=event-edit]').onclick=()=>run(editEvent);el('[data-action=event-save]').onclick=()=>run(()=>changeEvent(false));el('[data-action=event-cancel]').onclick=()=>{if(busy)return;editing=null;for(const sel of ['[data-title]','[data-description]','[data-start]','[data-end]'])el(sel).value='';status('Редагування скасовано.');refresh();};el('[data-action=event-delete]').onclick=()=>run(()=>changeEvent(true));}el('[data-action=create]').onclick=()=>run(create);el('[data-close]').onclick=()=>{if(!busy)dialog.close();};dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});const host=dialog;host.addEventListener('close',()=>{clearSession();host.remove();dialog=null;service='';});host.showModal();refresh();if(adoptUnifiedWorkspace()){if(isClass)run(async()=>{await listCourses();await loadPublicationBoards();});}else if(window.mbUnifiedAccount?.active?.()){window.mbUnifiedAccount.renew?.().then(()=>{if(dialog===host&&adoptUnifiedWorkspace()&&isClass)run(async()=>{await listCourses();await loadPublicationBoards();});}).catch(()=>{});}if(configured()&&enabled(kind))prepare().catch(e=>{if(dialog===host)status(e.message);});}
// Meet uses the official Google interface; never capture camera/microphone,
 // transmit board contents, or persist a meeting link in a shared snapshot.
 let meetDialog=null;
 const meetLinks=new Map();
 const meetAllowed=()=>!document.body.matches('.lesson-presenting,.mb128-student-mode,.mb939-classroom');
 const meetBoardKey=()=>new URLSearchParams(location.search).has('mbOnlineRoom')||new URLSearchParams(location.search).has('mbSharedCopy')?'':String(window.mb710Boards?.active?.()||'');
 function openMeet(){
  if(!meetAllowed()||meetDialog||document.querySelector('dialog[open]'))return;
  const key=meetBoardKey(),d=document.createElement('dialog');meetDialog=d;d.id='mb-meet-dialog';d.setAttribute('aria-labelledby','mb-meet-heading');
  d.innerHTML='<header><h2 id="mb-meet-heading">Google Meet</h2><button type="button" data-meet-close aria-label="Закрити" title="Закрити">×</button></header><p>Відеозустріч відкриється в Google Meet, а дошка залишиться доступною.</p><a class="mb-meet-primary" href="https://meet.new/" target="_blank" rel="noopener noreferrer">Створити зустріч</a><label>Посилання або код зустрічі<input data-meet-input type="text" inputmode="url" autocomplete="off" spellcheck="false" maxlength="512" placeholder="abc-defg-hij"></label><div class="mb-meet-actions"><a data-meet-join target="_blank" rel="noopener noreferrer" aria-disabled="true">Приєднатися</a><button type="button" data-meet-copy disabled>Копіювати</button><button type="button" data-meet-clear>Очистити</button></div><p data-meet-note role="status" aria-live="polite"></p><p class="mb-meet-help">У Chrome на комп’ютері: у Meet відкрийте ⋮ → «Картинка в картинці» та поверніться до дошки. Доступ до зустрічі визначають налаштування Google Meet. Передавайте посилання лише запрошеним учасникам.</p><a class="mb-meet-help-link" href="https://support.google.com/meet/answer/13665919?hl=uk" target="_blank" rel="noopener noreferrer">Як відкрити відеовікно поверх дошки</a>';
  document.body.append(d);
  const q=s=>d.querySelector(s),input=q('[data-meet-input]'),join=q('[data-meet-join]'),copy=q('[data-meet-copy]'),note=q('[data-meet-note]');
  input.value=meetLinks.get(key)||'';
  function refreshMeet(){const link=meetLink(input.value);if(link)join.href=link;else join.removeAttribute('href');join.setAttribute('aria-disabled',String(!link));copy.disabled=!link;return link;}
  input.oninput=()=>{note.textContent='';refreshMeet();};
  join.onclick=e=>{const link=refreshMeet();if(!link||!meetAllowed()){e.preventDefault();return;}if(key)meetLinks.set(key,link);};
  copy.onclick=async()=>{const link=refreshMeet();if(!link||!meetAllowed())return;try{await navigator.clipboard.writeText(link);if(key)meetLinks.set(key,link);note.textContent='Посилання скопійовано.';}catch{input.value=link;input.focus();input.select();note.textContent='Скопіюйте виділене посилання вручну.';}};
  q('[data-meet-clear]').onclick=()=>{if(key)meetLinks.delete(key);input.value='';note.textContent='';refreshMeet();input.focus();};
  q('[data-meet-close]').onclick=()=>d.close();
  d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}});
  d.addEventListener('close',()=>{if(meetDialog===d)meetDialog=null;d.remove();},{once:true});
  refreshMeet();d.showModal();
 }
 function installMeet(){
  const nav=document.querySelector('.bar > .top');
  if(!nav)return;
  const account=nav.querySelector('#mb-teacher-menu-login');
  const existing=document.getElementById('mb-meet-button');
  if(existing){if(existing.parentElement!==nav||(account&&existing.nextElementSibling!==account))nav.insertBefore(existing,account||null);return;}
  const b=document.createElement('button');b.type='button';b.id='mb-meet-button';b.title='Google Meet — відеозв’язок';b.setAttribute('aria-label',b.title);b.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3"/></svg>';b.onclick=openMeet;
  nav.insertBefore(b,account||null);
  if(!document.getElementById('mb-meet-style')){const style=document.createElement('style');style.id='mb-meet-style';style.textContent='html body .bar>.top>#mb-meet-button{order:8!important;display:inline-flex!important;align-items:center;justify-content:center;flex:0 0 34px;width:34px;height:34px;min-height:34px;border:1px solid #159b82!important;border-radius:8px;background:#087f69!important;color:#fff!important;cursor:pointer;padding:0;margin:0 0 0 auto!important}html body .bar>.top>#mb-meet-button:is(:hover,:focus-visible){background:#096a58!important;border-color:#50cbb0!important}html body .bar>.top>#mb-meet-button:focus-visible{outline:2px solid #50cbb0;outline-offset:2px}html body .bar>.top>#mb-meet-button:not([hidden])+#mb-teacher-menu-login{margin-left:0!important}html body:is(.lesson-presenting,.mb128-student-mode,.mb939-classroom) .bar>.top>#mb-meet-button,html body .bar>.top>#mb-meet-button[hidden]{display:none!important}html body.mb1708-mobile .bar>.top>#mb-meet-button{margin-left:0!important}#mb-meet-dialog{width:min(390px,calc(100vw - 24px));max-height:calc(100dvh - 24px);box-sizing:border-box;overflow:auto;padding:16px;border:1px solid var(--line,#789);border-radius:14px;background:var(--panel,#fff);color:var(--ink,#123);font:14px system-ui;box-shadow:0 12px 38px #0003}#mb-meet-dialog::backdrop{background:#182c4640}#mb-meet-dialog header{display:flex;align-items:center;justify-content:space-between;gap:10px}#mb-meet-dialog h2{margin:0;font-size:18px;color:inherit}#mb-meet-dialog p{margin:10px 0;line-height:1.45}#mb-meet-dialog label{display:grid;gap:6px;margin:12px 0 8px}#mb-meet-dialog input{width:100%;min-width:0;box-sizing:border-box;padding:9px;color:inherit;background:var(--bg,var(--panel));border:1px solid var(--line,#789);border-radius:7px;font-size:16px}#mb-meet-dialog .mb-meet-actions{display:flex;flex-wrap:wrap;gap:6px}#mb-meet-dialog :is(button,a:not(.mb-meet-help-link)){display:inline-flex;align-items:center;justify-content:center;min-height:36px;box-sizing:border-box;padding:7px 10px;border:1px solid var(--line,#789);border-radius:7px;background:var(--panel);color:inherit;font:inherit;text-decoration:none;cursor:pointer}#mb-meet-dialog .mb-meet-primary{width:100%;background:var(--accent-soft,var(--panel));border-color:var(--accent,#75ace0);font-weight:600}#mb-meet-dialog :is(button:disabled,[aria-disabled=true]){opacity:.45;cursor:not-allowed}#mb-meet-dialog .mb-meet-help,#mb-meet-dialog .mb-meet-help-link{font-size:12px;color:var(--muted,var(--ink))}#mb-meet-dialog [data-meet-note]:empty{display:none}@media(pointer:coarse){html body .bar>.top>#mb-meet-button{height:36px;min-height:36px}#mb-meet-dialog :is(button,a:not(.mb-meet-help-link)){min-height:44px}}';document.head.append(style);}
 }
 function install(){
 installMeet();
 // Classroom is available from the account services menu; no standalone toolbar button.
 const kind='calendar',label='Google Calendar',id='mb654-calendar';
 if(window.mb661GoogleMenu?.register(id,label,'Події Google Calendar',()=>open(kind)))return;
 const grid=document.querySelector('#mb18-board-pop .mb18-pop-grid');
 if(!grid||document.getElementById(id))return;
 const b=document.createElement('button');b.type='button';b.id=id;b.textContent=label;b.onclick=()=>{document.getElementById('mb18-board-btn')?.click();open(kind);};grid.append(b);
}
window.addEventListener('mb-unified-workspace-change',()=>{if(dialog?.open&&adoptUnifiedWorkspace()&&service==='classroom'&&!busy)run(async()=>{await listCourses();await loadPublicationBoards();});});
window.mbWorkspaceClassroom=Object.freeze({available:(kind='classroom')=>configured()&&enabled(kind)&&allowedMode(),open:(kind='classroom')=>{if(Object.hasOwn(scopes,kind))open(kind);},clear:()=>{if(dialog)clearSession();}});
install();if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});for(const t of [500,1500,3200])setTimeout(install,t);
})();
