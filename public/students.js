/* MathBoard: the teacher's private list of students, lessons and payments.
   Data stays in this browser and, after Google sign-in, in one private file on the teacher's own Drive.
   Nothing here is sent to the MathBoard server, to rooms or into lesson files, except the random id
   of an entry when the teacher opens its lasting board or its flash cards, and, once Telegram reminders are connected, the
   times of coming lessons; a summary for parents only passes through it. An entry may be one pupil or a whole group. A group either pays as one entry
   or has members from the same list, and then every member pays the price of the lesson separately. */
(()=>{'use strict';
const KINDS=['students','lessons','payments'];
const DAY=86400000,MAX_BYTES=4*1024*1024;
const PLAN_DAYS=60;
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9][\w@-]{0,99}$/.test(v);
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&addDays(v,0)===v;
const validTime=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const whole=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const line=(v,max)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,max):'';

// Calendar days are plain strings, so daylight saving never shifts a lesson.
function addDays(day,n){const t=Date.parse(day+'T00:00:00Z');return Number.isFinite(t)?new Date(t+n*DAY).toISOString().slice(0,10):'';}
const daysBetween=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/DAY);
const weekStart=day=>addDays(day,-((new Date(day+'T00:00:00Z').getUTCDay()+6)%7));
const pad=n=>String(n).padStart(2,'0');
const localDay=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const localMoment=d=>localDay(d)+' '+pad(d.getHours())+':'+pad(d.getMinutes());
function endTime(time,minutes){const [h,m]=time.split(':').map(Number),t=(h*60+m+minutes)%1440;return pad(Math.floor(t/60))+':'+pad(t%60);}

const empty=()=>({students:new Map(),lessons:new Map(),payments:new Map()});
function cleanMembers(list){
 return Array.isArray(list)?list.filter(m=>m&&validId(m.sid)&&validDate(m.from)).slice(0,120).map(m=>({sid:m.sid,from:m.from,...(validDate(m.to)?{to:m.to}:{})})):[];
}
const cleanAway=list=>Array.isArray(list)?[...new Set(list.filter(validId))].sort().slice(0,60):[];
function cleanRecord(kind,r){
 if(!r||typeof r!=='object'||!validId(r.id)||!whole(r.t,0,Number.MAX_SAFE_INTEGER))return null;
 // A deleted record keeps no personal data, only the fact of deletion for other devices.
 if(r.del===true)return {id:r.id,t:r.t,del:true};
 if(kind==='students'){
  const name=line(r.name,80),members=cleanMembers(r.members);
  return name&&whole(r.price,0,1e6)?{id:r.id,t:r.t,name,price:r.price,note:line(r.note,300),...(r.board===true?{board:true}:{}),...(r.cards===true?{cards:true}:{}),...(members.length?{members}:{})}:null;
 }
 if(!validId(r.sid)||!validDate(r.date))return null;
 if(kind==='payments')return whole(r.amount,1,1e7)?{id:r.id,t:r.t,sid:r.sid,date:r.date,amount:r.amount,lid:validId(r.lid)?r.lid:''}:null;
 if(!validTime(r.time)||!whole(r.min,5,600)||!whole(r.price,0,1e6))return null;
 const away=cleanAway(r.away);
 return {id:r.id,t:r.t,sid:r.sid,date:r.date,time:r.time,min:r.min,price:r.price,topic:line(r.topic,200),weekly:r.weekly===true,until:validDate(r.until)?r.until:'',...(away.length?{away}:{})};
}
function decode(raw){
 const v=JSON.parse(raw);
 if(v?.format!=='MathBoard-students'||v.version!==1)throw Error('Невідомий формат списку учнів.');
 const data=empty();
 for(const kind of KINDS){
  if(!Array.isArray(v[kind]))throw Error('Список учнів пошкоджено.');
  for(const r of v[kind]){const clean=cleanRecord(kind,r);if(clean)data[kind].set(clean.id,clean);}
 }
 return data;
}
function encode(data){
 const out={format:'MathBoard-students',version:1};
 for(const kind of KINDS)out[kind]=[...data[kind].values()].sort((a,b)=>a.id<b.id?-1:1);
 return JSON.stringify(out);
}
// The newest version of each record wins, so devices agree in whichever order they sync.
function newer(a,b){
 if(a.t!==b.t)return a.t>b.t?a:b;
 if(!!a.del!==!!b.del)return a.del?a:b;
 return JSON.stringify(a)>=JSON.stringify(b)?a:b;
}
function merge(...sources){
 const data=empty();
 for(const source of sources)for(const kind of KINDS)for(const r of source[kind].values()){
  const old=data[kind].get(r.id);data[kind].set(r.id,old?newer(old,r):r);
 }
 return data;
}
function put(data,kind,record,now=Date.now()){
 const old=data[kind].get(record.id),clean=cleanRecord(kind,{...record,t:Math.max(now,(old?.t||0)+1)});
 if(!clean)throw Error('Перевірте введені дані.');
 data[kind].set(clean.id,clean);return clean;
}
const remove=(data,kind,id,now)=>put(data,kind,{id,del:true},now);
const alive=(data,kind)=>[...data[kind].values()].filter(r=>!r.del);

// A weekly lesson is one rule. Occurrence "rule@date" may be replaced or cancelled by its own record.
function occurrences(data,from,to){
 const out=[];
 for(const r of alive(data,'lessons')){
  if(!r.weekly){if(r.date>=from&&r.date<=to)out.push({...r,rule:r.id.includes('@')?r.id.split('@')[0]:''});continue;}
  const last=r.until&&r.until<to?r.until:to;
  for(let day=r.date;day<=last;day=addDays(day,7)){
   const id=r.id+'@'+day;
   if(day>=from&&!data.lessons.has(id))out.push({...r,id,date:day,rule:r.id,weekly:false,until:''});
  }
 }
 return out.sort((a,b)=>(a.date+a.time+a.id<b.date+b.time+b.id?-1:1));
}
// Change or cancel one occurrence together with all the later ones; earlier history stays.
function splitWeekly(data,occurrence,next,newId,now){
 const [ruleId,origin]=occurrence.id.split('@'),rule=data.lessons.get(ruleId);
 if(!rule||rule.del)throw Error('Серію занять уже змінено.');
 const shift=next?daysBetween(origin,next.date):0;
 const moved=day=>newId+'@'+addDays(day,shift);
 for(const r of [...data.lessons.values()]){
  const [owner,day]=r.id.split('@');
  if(owner!==ruleId||!day||day<origin)continue;
  if(next&&r.del)remove(data,'lessons',moved(day),now);
  if(!r.del)remove(data,'lessons',r.id,now);
 }
 for(const p of alive(data,'payments')){
  const [owner,day]=p.lid.split('@');
  if(next&&owner===ruleId&&day&&day>=origin)put(data,'payments',{...p,sid:p.sid===occurrence.sid?next.sid:p.sid,lid:moved(day)},now);
 }
 if(next)put(data,'lessons',{...next,id:newId,weekly:true,until:rule.until?addDays(rule.until,shift):''},now);
 if(origin<=rule.date)remove(data,'lessons',ruleId,now);
 else put(data,'lessons',{...rule,until:addDays(origin,-1)},now);
}
// Members are remembered with dates, so joining or leaving never changes the debts for earlier lessons.
const activeMembers=(s,day)=>(s?.members||[]).filter(m=>m.from<=day&&(!m.to||day<m.to)).map(m=>m.sid);
function setMember(data,gid,sid,on,moment,now){
 const group=data.students.get(gid),day=moment.slice(0,10),members=(group.members||[]).map(m=>({...m})),last=members.findLast(m=>m.sid===sid);
 if(on){if(last&&(!last.to||last.to>=day))delete last.to;else members.push({sid,from:day});}
 else if(last&&!last.to){
  const held=occurrences(data,day,day).some(l=>l.sid===gid&&day+' '+l.time<=moment);
  last.to=held&&last.from<day?addDays(day,1):day;
 }
 put(data,'students',{...group,members:members.filter(m=>!m.to||m.from<m.to)},now);
}
// A new price for the lessons of one entry from the day on which its members start to pay separately.
function repriceComing(data,sid,price,day,newId,now){
 const done=new Set();
 for(const l of occurrences(data,day,addDays(day,400))){
  if(l.sid!==sid||l.price===price||done.has(l.rule))continue;
  if(!l.rule||data.lessons.has(l.id)){put(data,'lessons',{...l,price},now);continue;}
  done.add(l.rule);
  // Lessons already moved to another day stay moved in the new series.
  const from=l.id.split('@')[1],own=alive(data,'lessons').filter(r=>{const [rule,origin]=r.id.split('@');return rule===l.rule&&origin>from;}),rule=newId();
  splitWeekly(data,l,{...l,price},rule,now);
  for(const r of own)put(data,'lessons',{...r,id:rule+'@'+r.id.split('@')[1],price},now);
 }
}
function removeStudent(data,id,now){
 const own=new Set(alive(data,'lessons').filter(l=>l.sid===id).map(l=>l.id));
 for(const p of alive(data,'payments'))if(p.sid===id||own.has(p.lid)||own.has(p.lid.split('@')[0]))remove(data,'payments',p.id,now);
 for(const lid of own)remove(data,'lessons',lid,now);
 const day=localDay(new Date(now??Date.now()));
 for(const g of alive(data,'students'))if(g.members?.some(m=>m.sid===id&&!m.to))
  put(data,'students',{...g,members:g.members.map(m=>m.sid===id&&!m.to?{...m,to:addDays(day,1)}:m)},now);
 remove(data,'students',id,now);
}
// Who pays for a lesson: the entry itself, or every member of the group who was there.
function payers(data,l){
 const members=activeMembers(data.students.get(l.sid),l.date);
 return members.length?{group:true,sids:members.filter(id=>!l.away?.includes(id))}:{group:false,sids:[l.sid]};
}
// Payments marked on a lesson cover that lesson; the rest covers lessons in date order.
function ledger(data,moment,horizon){
 const people=new Map(alive(data,'students').map(s=>[s.id,{pool:0,paid:0,debt:0,used:0}])),linked=new Map();
 const lessons=occurrences(data,'0000-01-01',horizon).filter(l=>people.has(l.sid)).map(l=>{const {group,sids}=payers(data,l);return {...l,group,sids:sids.filter(id=>people.has(id))};});
 const known=new Map(lessons.map(l=>[l.id,l.sids])),mark=(lid,sid)=>lid+'|'+sid;
 for(const p of alive(data,'payments')){
  const person=people.get(p.sid);if(!person)continue;
  person.paid+=p.amount;
  if(known.get(p.lid)?.includes(p.sid))linked.set(mark(p.lid,p.sid),(linked.get(mark(p.lid,p.sid))||0)+p.amount);else person.pool+=p.amount;
 }
 for(const l of lessons)for(const sid of l.sids){const extra=(linked.get(mark(l.id,sid))||0)-l.price;if(extra>0){people.get(sid).pool+=extra;linked.set(mark(l.id,sid),l.price);}}
 const rows=[];
 for(const {sids,...l} of lessons){
  const held=l.date+' '+l.time<=moment,parts=sids.map(sid=>{
   const person=people.get(sid),direct=linked.get(mark(l.id,sid))||0,fromPool=Math.min(person.pool,l.price-direct);person.pool-=fromPool;
   const due=l.price-direct-fromPool;
   if(held){person.debt+=due;person.used+=l.price-due;}
   return {sid,due,direct};
  });
  const sum=key=>parts.reduce((n,p)=>n+p[key],0);
  rows.push({...l,parts,charge:l.price*parts.length,due:sum('due'),direct:sum('direct'),held});
 }
 for(const person of people.values())person.advance=person.paid-person.used;
 return {people,lessons:rows};
}
function monthTotals(data,book,month){
 const held=book.lessons.filter(l=>l.held&&l.date.startsWith(month));
 return {count:held.length,charged:held.reduce((n,l)=>n+l.charge,0),
  received:alive(data,'payments').filter(p=>p.date.startsWith(month)&&book.people.has(p.sid)).reduce((n,p)=>n+p.amount,0),
  debt:[...book.people.values()].reduce((n,p)=>n+p.debt,0)};
}
// Coming lessons for Telegram reminders: random ids and times only. Names are added when the teacher asked for them.
function reminderPlan(data,day,names){
 const known=new Map(alive(data,'students').map(s=>[s.id,s.name])),lessons=[],sids=[];
 for(const l of occurrences(data,day,addDays(day,PLAN_DAYS))){
  if(!known.has(l.sid)||lessons.length>=1500)continue;
  const place=id=>{const i=sids.indexOf(id);return i>=0?i:sids.length<300?sids.push(id)-1:-1;},i=place(l.sid);if(i<0)continue;
  // The teacher's own clock, daylight saving included.
  const at=Math.floor(new Date(l.date+'T'+l.time).getTime()/60000);lessons.push([i,at,l.min]);
  // A member with an own Telegram link hears about the lesson of the group too; the teacher hears about it once.
  const {group,sids:who}=payers(data,l);
  if(group)for(const id of who){const n=known.has(id)?place(id):-1;if(n>=0&&lessons.length<1500)lessons.push([n,at,l.min,i]);}
 }
 return {sids,lessons,...(names?{names:Object.fromEntries(sids.map(id=>[id,known.get(id)]))}:{})};
}
// A move agreed in Telegram or here. Times are minutes since 1970 on the teacher's own clock, as in the plan above.
const placeOf=at=>{const d=new Date(at*60000);return {date:localDay(d),time:pad(d.getHours())+':'+pad(d.getMinutes())};};
function moveLesson(data,{gid,at,to},now){
 const was=placeOf(at),l=occurrences(data,was.date,was.date).find(x=>x.sid===gid&&x.time===was.time);
 if(!l)return false;
 put(data,'lessons',{...l,...placeOf(to),weekly:false,until:''},now);return true;
}
if(typeof module==='object'&&module.exports){module.exports={moveLesson,setMember,repriceComing,activeMembers,reminderPlan,empty,decode,encode,merge,put,remove,alive,occurrences,splitWeekly,removeStudent,ledger,monthTotals,addDays,weekStart,endTime};return;}

/* ---------- Storage ---------- */
const PREFIX='mathboard-students-v1:',ACTIVE='mathboard-students-active-v1';
let account='local',data=empty(),dirty=false,storageError='';
function readStored(id){const raw=localStorage.getItem(PREFIX+id);return raw?decode(raw):empty();}
function load(){
 storageError='';
 try{account=localStorage.getItem(ACTIVE)||'local';data=readStored(account);}
 catch{data=empty();storageError='Не вдалося прочитати список учнів у цьому браузері. Щоб не втратити його, зміни вимкнено.';}
}
function persist(){
 if(storageError)throw Error(storageError);
 // Another tab may have saved meanwhile: merge instead of overwriting.
 data=merge(readStored(account),data);
 try{localStorage.setItem(PREFIX+account,encode(data));}
 catch{throw Error('Браузер не дозволив зберегти дані. Звільніть місце або ввімкніть збереження для сайту.');}
}
function change(fn){
 try{const next=merge(data);fn(next);const before=data;data=next;try{persist();}catch(e){data=before;throw e;}
  dirty=true;scheduleSync(1200);return true;}
 catch(e){void window.mbDialogs.alert(e.message);return false;}
}
const uid=()=>crypto.randomUUID();

/* ---------- Private copy on the teacher's own Drive ---------- */
let syncing=null,syncAgain=false,syncTimer=null,syncState='';
const drive=()=>window.mbStudentsDrive;
const driveReady=()=>!!drive()?.ready();
function scheduleSync(delay){clearTimeout(syncTimer);if(driveReady())syncTimer=setTimeout(sync,delay);else paintSync();}
// Data entered before the first sign-in joins the account; accounts never mix with each other.
function useAccount(id){
 if(account===id)return;
 let next=readStored(id);
 if(account==='local')next=merge(next,data);
 localStorage.setItem(PREFIX+id,encode(next));localStorage.setItem(ACTIVE,id);
 if(account==='local')localStorage.removeItem(PREFIX+'local');
 account=id;data=next;
}
function sync(){
 clearTimeout(syncTimer);
 if(!driveReady()||storageError){paintSync();return Promise.resolve();}
 if(syncing){syncAgain=true;return syncing;}
 syncState='saving';paintSync();
 syncing=(async()=>{
  const session=await drive().session();
  const id=session.account,previous=account;useAccount(id);
  const files=await session.load(),remote=files.map(f=>decode(f.raw));
  if(account!==id)throw Error('Акаунт змінився.');
  const before=encode(data);dirty=false;data=merge(data,...remote);persist();
  const raw=encode(data);
  if(new Blob([raw]).size>MAX_BYTES)throw Error('Список учнів завеликий.');
  const isEmpty=KINDS.every(k=>!data[k].size);
  if(!isEmpty&&raw!==files[0]?.raw)await session.save(files[0]?.id||'',raw);
  syncState='saved';
  if(before!==raw||previous!==id)refreshView();
  void updateReminders();
 })().catch(e=>{dirty=true;syncState='error';console.warn('MathBoard students sync:',e?.message);}).finally(()=>{
  syncing=null;paintSync();if(syncAgain){syncAgain=false;scheduleSync(300);}
 });
 return syncing;
}

/* ---------- Telegram reminders ---------- */
// The server is the only record of what is connected, so every device of the teacher shows the same.
const REMIND_HINT='mathboard-remind-v1:';
let remindRead=0;const movesDone=new Set();
let remind=null,remindAccount='',remindRun=null,remindAgain=false,remindError='';
const remindCall=(action,extra={})=>window.mbTeacher.call('remind-'+action,extra);
const remindHint=on=>{try{if(on===undefined)return localStorage.getItem(REMIND_HINT+account)==='1';if(on)localStorage.setItem(REMIND_HINT+account,'1');else localStorage.removeItem(REMIND_HINT+account);}catch{}return false;};
async function readReminders(){
 const who=account,d=await remindCall('read');if(who!==account)return;
 remind=d;remindAccount=account;remindRead=Date.now();remindHint(!!d.active);paintRequests();
}
// Runs after a successful merge with Drive, so an old device cannot replace a newer schedule.
function updateReminders(){
 if(!window.mbTeacher?.active()||!driveReady())return Promise.resolve();
 if(remindRun){remindAgain=true;return remindRun;}
 remindRun=(async()=>{
  if(remindAccount!==account)remind=null;
  if(!remind||Date.now()-remindRead>30000)await readReminders();
  if(!remind?.active)return;
  // Agreed moves enter the schedule first. Saving it brings us back here with the new times.
  const agreed=(remind.requests||[]).filter(m=>m.yes),coming=agreed.filter(m=>!movesDone.has(m.id));
  if(coming.length){
   let moved=false;if(!change(d=>{for(const m of coming)moved=moveLesson(d,m)||moved;}))return;
   for(const m of coming)movesDone.add(m.id);
   refreshView();if(moved)return;
  }
  for(const sid of Object.keys(remind.links))if(data.students.get(sid)?.del){await remindCall('unlink',{sid});delete remind.links[sid];}
  for(const sid of Object.keys(remind.parents||{}))if(data.students.get(sid)?.del){await remindCall('unlink',{sid,parent:true});delete remind.parents[sid];}
  if(!data.students.size)return;
  const plan={...reminderPlan(data,localDay(new Date()),remind.names),zone:Intl.DateTimeFormat().resolvedOptions().timeZone||'Europe/Kyiv'};
  const mark=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(plan)))),x=>x.toString(16).padStart(2,'0')).join('');
  if(mark!==remind.mark){await remindCall('plan',{...plan,mark});if(remind)remind.mark=mark;}
  // Only now is the new time both on the teacher's Drive and in the plan of the server.
  if(agreed.length){await remindCall('moved',{ids:agreed.slice(0,20).map(m=>m.id)});if(remind)remind.requests=remind.requests.filter(m=>!agreed.slice(0,20).includes(m));}
  remindError='';
 })().catch(e=>{remindError=e?.message||'error';console.warn('MathBoard reminders:',e?.message);}).finally(()=>{
  remindRun=null;paintSync();paintRemindTab();if(remindAgain){remindAgain=false;void updateReminders();}
 });
 return remindRun;
}
const remindFail=e=>window.mbDialogs.alert(e?.limit?'Досягнуто ліміту підключень до Telegram. Від’єднайте зайві.':e?.code===503?'Telegram зараз не відповідає. Спробуйте за хвилину.':e?.code===429?'Забагато повідомлень або підключень. Спробуйте за годину.':e?.code===404?'Telegram цього учня вже від’єднано.':e?.name==='TypeError'||e?.name==='TimeoutError'?'Немає зв’язку із сервером. Спробуйте ще раз.':e?.message||'Не вдалося виконати дію.',{support:e?.limit});
const linkedCount=sid=>remindAccount===account&&remind?.links?.[sid]||0;
const parentsOf=sid=>remindAccount===account&&remind?.parents?.[sid]||{n:0,told:0};

/* ---------- Homework handed in on lasting boards ---------- */
// Kept by the server until the teacher has looked, so it is here also without Telegram.
let handed=[],handedRead=0,handedRun=null;
function readHanded(){
 if(!signedIn()||!allowed()||!boards())return Promise.resolve();
 return handedRun||=(async()=>{
  handedRead=Date.now();const d=await window.mbTeacher.call('lasting-handed',{});
  handed=Array.isArray(d.handed)?d.handed.slice().reverse():[];paintRequests();
 })().catch(e=>console.warn('MathBoard homework:',e?.message)).finally(()=>{handedRun=null;});
}
const handedPhotos=new Map();
function handedPhoto(id,photo){
 if(!handedPhotos.has(photo))handedPhotos.set(photo,window.mbTeacher.call('lasting-handed-photo',{id,photo}).then(d=>d.data).catch(e=>{handedPhotos.delete(photo);throw e;}));
 return handedPhotos.get(photo);
}
function handedRows(){
 return handed.map(w=>{
  const s=data.students.get(w.sid),known=s&&!s.del?s.name:'',name=w.name+(known&&known!==w.name?' ('+known+')':'');
  const when=new Date(w.at).toLocaleString('uk-UA',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const act=fn=>async()=>{for(const b of box.querySelectorAll('button'))b.disabled=true;try{await fn();}catch(e){await boardError(e);}for(const b of box.querySelectorAll('button'))b.disabled=false;};
  const box=h('section',{class:'st-request','aria-label':'Домашнє здано: '+name},
   h('span',{},h('b',{text:name}),': домашнє здано'+(w.again?' ще раз':'')+' · '+[w.work,w.title,when].filter(Boolean).join(' · ')),
   h('div',{class:'st-row'},button('Відкрити дошку',act(async()=>{if(await boards().start(w.sid,known||w.name)==='here')dialog.close();}),'st-main',{'aria-label':'Відкрити дошку: '+name}),
    w.photos?.length&&window.mbNotebook?button('📷 Фото: '+w.photos.length,()=>window.mbNotebook.view(w.photos.map(photo=>({name:w.name,load:()=>handedPhoto(w.id,photo)}))),'',{'aria-label':'Фото із зошита: '+name}):null,
    button('Оцінити',()=>window.mbHomework?.grade({id:w.id,name:w.name,sid:w.sid}),'',{'aria-label':'Оцінити домашнє: '+name}),
    button('Переглянуто',act(async()=>{await window.mbTeacher.call('lasting-handed-seen',{id:w.id});handed=handed.filter(x=>x!==w);paintRequests();render();}),'',{'aria-label':'Переглянуто: '+name})));
  return box;
 });
}
window.addEventListener('mb-handed',()=>void readHanded());

/* ---------- Requests to move a lesson ---------- */
const requests=()=>remindAccount===account&&remind?.active?(remind.requests||[]).filter(m=>!m.yes&&data.students.get(m.gid)&&!data.students.get(m.gid).del):[];
let shownRequests='';
function paintRequests(){
 const list=requests(),n=list.length+handed.length,ids=[...list,...handed].map(m=>m.id).join()+Object.entries(remind?.parents||{}).map(([sid,p])=>account+sid+p.told).join(),b=document.getElementById('mb-students-open');
 if(ids!==shownRequests){shownRequests=ids;if(view==='week')refreshView();}
 if(!b)return;
 b.textContent=n?'Учні · '+n:'Учні';b.title=[list.length&&'Просять перенести заняття: '+list.length,handed.length&&'Здано домашніх: '+handed.length].filter(Boolean).join('. ')||'Учні, розклад і оплати';b.toggleAttribute('data-asked',n>0);
}
async function answerRequest(m,yes,box){
 for(const b of box.querySelectorAll('button'))b.disabled=true;
 try{
  const {sent}=await remindCall('answer',{id:m.id,yes});
  if(!sent)void window.mbDialogs.alert('Відповідь збережено, але повідомлення в Telegram не доставлено. Напишіть учневі самі.');
 }catch(e){await (e?.code===409?window.mbDialogs.alert('На цей час уже є інше заняття. Змініть час у розкладі або відмовте.'):e?.code===404?window.mbDialogs.alert('Це прохання вже не діє.'):remindFail(e));}
 try{await readReminders();await updateReminders();}catch(e){console.warn('MathBoard reminders:',e?.message);}
 render();
}
function requestRows(){
 const when=at=>{const p=placeOf(at);return dayDate(p.date).toLocaleDateString('uk-UA',{weekday:'short',day:'numeric',month:'short'})+', '+p.time;};
 return requests().map(m=>{
  const name=data.students.get(m.sid)?.name||'Учень',group=m.gid!==m.sid?' ('+data.students.get(m.gid).name+')':'';
  const box=h('section',{class:'st-request','aria-label':'Прохання перенести: '+name},
   h('span',{},h('b',{text:name+group}),' просить перенести: '+when(m.at)+' → ',h('b',{text:when(m.to)})),
   h('div',{class:'st-row'},button('Погодитись',()=>answerRequest(m,true,box),'st-main',{'aria-label':'Погодитись: '+name}),button('Не можу',()=>answerRequest(m,false,box),'',{'aria-label':'Не можу: '+name})));
  return box;
 });
}

/* ---------- Interface ---------- */
let dialog=null,view='week',shownWeek='',shownMonth='',openStudent='',openGroup='',editing=null;
const money=n=>n.toLocaleString('uk-UA')+' ₴';
const dayDate=day=>new Date(day+'T12:00:00');
const dayTitle=day=>dayDate(day).toLocaleDateString('uk-UA',{weekday:'short',day:'numeric',month:'long'});
const shortDay=day=>dayDate(day).toLocaleDateString('uk-UA',{day:'numeric',month:'short'});
const today=()=>localDay(new Date());
function h(tag,props={},...children){
 const n=document.createElement(tag);
 for(const [k,v] of Object.entries(props)){
  if(v==null||v===false)continue;
  if(k==='class')n.className=v;else if(k==='text')n.textContent=v;else if(k.startsWith('on'))n[k]=v;
  else if(k==='value')n.value=v;else if(k==='checked')n.checked=v;else n.setAttribute(k,v===true?'':v);
 }
 n.append(...children.flat().filter(c=>c!=null&&c!==false));return n;
}
const button=(text,onclick,cls='',props={})=>h('button',{type:'button',class:cls,text,onclick,...props});
const field=(label,input)=>h('label',{},h('span',{text:label}),input);
// On a shared board the list belongs to its teacher.
const inRoom=()=>new URLSearchParams(location.search).has('mbOnlineRoom');
const allowed=()=>{const p=new URLSearchParams(location.search);return (!inRoom()||window.mbRoomAccess?.().role==='owner'||window.mbRoomAccess?.().cutOff)&&!p.has('mbSharedCopy')&&!document.body.matches('.mb128-student-mode,.lesson-presenting,.mb939-classroom');};
const people=()=>alive(data,'students').sort((a,b)=>a.name.localeCompare(b.name,'uk'));
const book=()=>ledger(data,localMoment(new Date()),addDays(shownWeek>today()?shownWeek:today(),70));

/* ---------- Lasting board of a pupil or a group ---------- */
const boards=()=>window.mbLasting?.available()?window.mbLasting:null;
const signedIn=()=>!!window.mbTeacher?.active();
let waiting=null;
// The board lives on the server, so its owner has to be recognised. After the sign-in the same action goes on.
function withTeacher(next){
 if(signedIn())return next();
 dialog.close();window.mbTeacher.signIn();
 clearInterval(waiting);const until=Date.now()+300000;
 waiting=setInterval(()=>{if(Date.now()>until)clearInterval(waiting);else if(signedIn()&&!document.querySelector('dialog[open]')){clearInterval(waiting);next();}},400);
}
// Reminders also need the merged list from Drive, so an expired Drive access is renewed the same way.
const withDrive=next=>{if(!signedIn()||driveReady())return withTeacher(next);dialog.close();window.mbUnifiedAccount?.open();};
const boardError=e=>e?.plan?undefined:window.mbDialogs.alert(e?.limit?'Досягнуто ліміту постійних дошок. Видаліть ті, що вже не потрібні.':e?.code===429?'Забагато спроб. Спробуйте трохи згодом.':e?.name==='TypeError'||e?.name==='TimeoutError'?'Немає зв’язку із сервером. Спробуйте ще раз.':e?.message||'Не вдалося відкрити дошку.',{support:e?.limit});
const markBoard=s=>s.board||change(d=>put(d,'students',{...d.students.get(s.id),board:true}));
function startButton(s,cls=''){
 return boards()&&button('Почати урок',e=>{const b=e.currentTarget;withTeacher(async()=>{
  b.disabled=true;try{markBoard(s);const gone=await boards().start(s.id,s.name);if(gone===false||gone==='here')b.disabled=false;if(gone==='here')dialog.close();}catch(error){b.disabled=false;await boardError(error);}
 });},cls,{'aria-label':'Почати урок: '+s.name,title:'Відкрити постійну дошку'});
}
function linkRow(s){
 const field=h('input',{readonly:true,hidden:true,'aria-label':'Постійне посилання: '+s.name,onclick:()=>field.select()});
 const telegram=h('a',{hidden:true,target:'_blank',rel:'noopener noreferrer',text:'Telegram'});
 const copy=button('Посилання на дошку',()=>withTeacher(async()=>{
  copy.disabled=true;
  try{
   markBoard(s);field.value=await boards().link(s.id);field.hidden=telegram.hidden=false;
   telegram.href='https://t.me/share/url?url='+encodeURIComponent(field.value)+'&text='+encodeURIComponent('Наша дошка для уроків');
   try{await navigator.clipboard.writeText(field.value);copy.textContent='Скопійовано';}catch{field.focus();field.select();}
  }catch(e){await boardError(e);}finally{copy.disabled=false;}
 }),'',{title:'Скопіювати постійне посилання для учня або групи'});
 return h('div',{class:'st-link-row'},copy,field,telegram);
}
async function deleteStudent(s){
 if(!await window.mbDialogs.confirm('Видалити «'+s.name+'» разом із розкладом, історією оплат'+(s.board?' і постійною дошкою':'')+'?'+(s.board?' Копія дошки на вашому Google Диску залишиться.':'')+(s.members?' Заняття групи та їх оплати зникнуть і в її учнів.':'')))return;
 if(s.board&&boards()){
  if(!signedIn()){await window.mbDialogs.alert('Увійдіть через Google, щоб разом видалити й постійну дошку.');return;}
  try{await boards().remove(s.id);}catch(e){await boardError(e);return;}
 }
 if((s.board||s.cards)&&boards()){
  if(!signedIn()){await window.mbDialogs.alert('Увійдіть через Google, щоб разом видалити й поступ карток.');return;}
  try{await window.mbTeacher.call('cards-drop',{sid:s.id});}catch(e){await boardError(e);return;}
 }
 change(d=>removeStudent(d,s.id));openStudent='';render();
}

/* ---------- Flash cards of a pupil ---------- */
// The server keeps the progress; here it is only shown. Several rows mean several pupils on the board of a group.
const cardRows=new Map();let openCards='';
const cardsOf=()=>boards()&&window.mbFlashCards?.overview;
const cardError=e=>boardError(e?.limit?{message:'Забагато посилань на картки. Видаліть поступ, який уже не потрібен.'}:e);
async function loadCards(sid){
 const who=account;cardRows.set(sid,{...cardRows.get(sid),loading:true});paintCards(sid);
 let next;try{next={rows:(await window.mbTeacher.call('cards-read',{sid})).rows};}catch(e){next={rows:cardRows.get(sid)?.rows,error:e?.code===429?'Забагато запитів. Спробуйте трохи згодом.':'Не вдалося завантажити поступ.'};}
 if(who===account){cardRows.set(sid,next);paintCards(sid);}
}
// Only this part is drawn anew, so that an answer from the server never touches what is being typed.
function paintCards(sid){const box=dialog?.querySelector('[data-cards]'),s=data.students.get(sid);if(box?.dataset.cards===sid&&s&&!s.del)box.replaceChildren(...cardsBody(s));}
function cardTopic(t){
 const formula=(row,more='')=>h('li',{title:row.name},window.mbFlashCards.formula(row.text),more&&h('small',{text:more}));
 const side=row=>row.sides.length===1?(row.sides[0]==='direct'?', зліва направо':', справа наліво'):'';
 const group=(title,rows,cls,more)=>rows.length>0&&h('div',{class:'st-card-group '+cls},h('b',{text:title+': '+rows.length}),h('ul',{},rows.map(row=>formula(row,more?.(row)))));
 return h('section',{class:'st-card-topic','aria-label':t.title},h('strong',{text:t.title}),
  group('Плутає',t.confused,'st-card-bad',row=>'помилок '+row.miss+' з '+row.n+side(row)),group('Знає',t.known,'st-card-good'),group('Ще вчить',t.learning,''),
  t.unseen.length>0&&h('small',{text:'Ще не траплялися: '+t.unseen.length}));
}
function cardsBody(s){
 if(!signedIn())return [h('small',{text:'Увійдіть через Google, щоб бачити, які формули учень знає, а які плутає.'}),h('div',{class:'st-row'},button('Увійти через Google',()=>withTeacher(()=>{open();view='people';openStudent=openCards=s.id;render();void loadCards(s.id);}),'st-main'))];
 const state=cardRows.get(s.id)||{},rows=(state.rows||[]).map(row=>({...row,view:window.mbFlashCards.overview(row.cards)})),grouped=activeMembers(s,today()).length>0;
 const fieldURL=h('input',{readonly:true,hidden:true,'aria-label':'Посилання на картки: '+s.name,onclick:()=>fieldURL.select()});
 const copy=button('Посилання на картки',async()=>{
  copy.disabled=true;
  try{
   const {key}=await window.mbTeacher.call('cards-link',{sid:s.id});
   if(!data.students.get(s.id).cards)change(d=>put(d,'students',{...d.students.get(s.id),cards:true}));
   fieldURL.value=new URL('./kartky.html',location.origin+location.pathname).href+'#u='+key;
   try{await navigator.clipboard.writeText(fieldURL.value);copy.textContent='Скопійовано';}catch{fieldURL.hidden=false;fieldURL.focus();fieldURL.select();}
  }catch(e){await cardError(e);}finally{copy.disabled=false;}
 },rows.length?'':'st-main',{'aria-label':'Скопіювати посилання на картки: '+s.name});
 const drop=row=>button('Видалити поступ',async()=>{
  if(!await window.mbDialogs.confirm('Видалити поступ карток: «'+(row.name||s.name)+'»? Якщо учень має особисте посилання на картки, воно перестане діяти.'))return;
  try{await window.mbTeacher.call('cards-drop',{sid:s.id,id:row.id});}catch(e){await boardError(e);}
  await loadCards(s.id);
 },'st-danger',{'aria-label':'Видалити поступ карток: '+(row.name||s.name)});
 const when=at=>new Date(at).toLocaleString('uk-UA',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
 return [
  h('small',{text:grouped?'Поступ учнів, які відкривають картки на дошці групи. Особисте посилання є в картці кожного учня.':'Надішліть учневі його особисте посилання. Картки, які учень відкриває на постійній дошці, враховуються й без нього.'}),
  h('div',{class:'st-link-row'},!grouped&&copy,button(state.loading?'Завантаження…':'Оновити',()=>loadCards(s.id),'',{disabled:!!state.loading,'aria-label':'Оновити поступ карток'}),fieldURL),
  state.error&&h('p',{class:'st-empty',role:'status',text:state.error}),
  state.rows&&!rows.some(row=>row.view.at)&&h('p',{class:'st-empty',text:'Учень ще не відповідав на картки.'}),
  rows.filter(row=>row.view.at).map(row=>h('article',{class:'st-cards','aria-label':'Поступ карток: '+(row.name||s.name)},
   h('span',{},(rows.length>1||grouped)&&h('b',{text:(row.name||'За посиланням')+'. '}),'Остання відповідь: '+when(row.view.at)),
   row.view.topics.filter(t=>t.known.length+t.learning.length+t.confused.length).map(cardTopic),h('div',{class:'st-row'},drop(row)))),
  rows.some(row=>row.view.at)&&h('small',{text:'Учень сам позначає, чи відповів правильно. «Знає»: щонайменше дві правильні відповіді поспіль, а після помилки три.'})
 ].flat().filter(Boolean);
}
function cardsBox(s){
 return h('details',{class:'st-card-box',open:openCards===s.id,ontoggle:e=>{const on=e.currentTarget.open;if(on===(openCards===s.id))return;openCards=on?s.id:'';if(on&&signedIn())void loadCards(s.id);}},
  h('summary',{text:'Картки формул: що знає, а що плутає'}),h('div',{class:'st-cards-body','data-cards':s.id},cardsBody(s)));
}

/* ---------- Map of progress ---------- */
// One page about the pupil for the teacher and the parents; progress-map.js gathers and draws it.
let shownMap=null;
const mapOf=()=>boards()&&window.mbProgressMap&&window.mbHomework;
function startMap(s){view='map';shownMap={sid:s.id,map:null,error:''};render();dialog.querySelector('[data-st-body]').scrollTop=0;if(signedIn())void fillMap(shownMap);}
async function fillMap(now){
 const s=data.students.get(now.sid),list=people(),show=()=>{if(shownMap===now&&view==='map')render();};
 now.map=null;now.error='';show();
 try{
  const held=book().lessons.filter(l=>l.held&&l.parts.some(p=>p.sid===s.id)).length;
  const map=await window.mbProgressMap.collect({id:s.id,name:s.name,board:s.board===true,held,twins:list.some(x=>x.id!==s.id&&x.name.toLocaleLowerCase('uk')===s.name.toLocaleLowerCase('uk')),
   groups:list.filter(g=>g.board&&activeMembers(g,today()).includes(s.id)).map(g=>({id:g.id,name:g.name}))});
  now.map=map;
 }catch(e){console.warn('MathBoard progress map:',e?.message);now.error='Не вдалося скласти карту. Спробуйте ще раз.';}
 show();
}
function mapView(){
 const now=shownMap,s=data.students.get(now.sid),back=button('Назад',()=>{view='people';shownMap=null;render();});
 if(!s||s.del)return [h('p',{class:'st-empty',text:'Цього учня вже немає у списку.'}),back];
 if(!signedIn())return [h('p',{class:'st-empty',text:'Карта складається з постійної дошки й домашніх учня. Щоб побачити її, увійдіть через Google.'}),h('div',{class:'st-row st-actions'},button('Увійти через Google',()=>withTeacher(()=>{open();openStudent=s.id;startMap(s);}),'st-main'),back)];
 const again=()=>void fillMap(now);
 if(!now.map)return [h('p',{class:'st-empty',role:'status',text:now.error||'Складаємо карту: '+s.name+'…'}),h('div',{class:'st-row st-actions'},now.error&&button('Спробувати ще раз',again,'st-main'),back)];
 // A phone hands the picture to Telegram or Viber itself; elsewhere it is saved as a file.
 const phone=matchMedia('(pointer:coarse)').matches&&!!navigator.canShare?.({files:[new File(['x'],'x.png',{type:'image/png'})]});
 const save=button(phone?'Надіслати картинку':'Зберегти картинку',async()=>{
  save.disabled=true;
  try{
   const file=await window.mbProgressMap.picture(now.map);
   if(phone)await navigator.share({files:[file]});
   else{const url=URL.createObjectURL(file),a=h('a',{href:url,download:file.name});a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  }catch(e){if(e?.name!=='AbortError')await window.mbDialogs.alert('Не вдалося зберегти картинку. Спробуйте ще раз.');}finally{save.disabled=false;}
 },'st-main',{title:'Та сама карта однією картинкою, щоб показати батькам'});
 return [h('div',{class:'st-row st-actions'},back,save,button('Оновити',again)),window.mbProgressMap.view(h,now.map)];
}

function paintRemindTab(){
 // The tab appears once the owner of the site has connected a bot.
 const tab=dialog?.querySelector('[data-st-tab=remind]');if(tab)tab.hidden=!remind?.bot||remind.bot.problem==='missing';
}
let remindAsked=false;
async function askForBot(){
 if(remind||remindAsked)return;remindAsked=true;
 try{if(signedIn())await readReminders();else{const d=await window.mbTeacher.ask('remind-read');if(!remind)remind={bot:d.bot,active:false,links:{},leads:[]};}}
 catch{remindAsked=false;}
 paintRemindTab();
}
// Every action of the reminders tab: one at a time, then the server's own state is shown.
function remindButton(text,action,cls='',props={}){
 return button(text,async e=>{const b=e.currentTarget;b.disabled=true;try{await action(b);}catch(error){await remindFail(error);}finally{b.disabled=false;}},cls,props);
}
async function reloadReminders(){await readReminders();await updateReminders();if(view==='remind')render();}
const LEADS=[[1440,'За день'],[180,'За 3 години'],[60,'За годину'],[15,'За 15 хвилин']];
function remindView(){
 if(!signedIn()||!driveReady())return [h('p',{class:'st-empty',text:'Бот у Telegram нагадає вам і учням про заняття, навіть коли дошку закрито. Щоб підключити його, увійдіть через Google.'}),
  h('div',{class:'st-row'},button('Увійти через Google',()=>withDrive(()=>{open();view='remind';render();void loadRemindView();}),'st-main'))];
 if(remindAccount!==account||!remind?.leads.length)return [h('p',{class:'st-empty',text:remindError?'Немає зв’язку із сервером.':'Завантаження…'}),remindError&&button('Спробувати ще раз',()=>{remindError='';void loadRemindView();})].filter(Boolean);
 if(!remind.bot.name)return [h('p',{class:'st-empty',text:remind.bot.problem==='invalid'?'Telegram не приймає ключ бота. Перевірте секрет TELEGRAM_BOT_TOKEN у Cloudflare.':'Telegram зараз не відповідає. Спробуйте за хвилину.'}),remindButton('Спробувати ще раз',reloadReminders)];
 const save=async change=>{const next={leads:remind.leads,names:remind.names,moves:remind.moves,again:remind.again,...(remind.daily===undefined?{}:{daily:remind.daily}),...change};await remindCall('set',next);await reloadReminders();};
 const toggle=key=>{const box=h('input',{type:'checkbox',checked:remind[key]});
  box.onchange=async()=>{box.disabled=true;try{await save({[key]:box.checked});}catch(e){box.checked=!box.checked;await remindFail(e);}finally{box.disabled=false;}};return box;};
 // Flash cards every day: the hour is shown only when they are on.
 const dailySet=async(box,daily,undo)=>{box.disabled=true;try{await save({daily});}catch(e){undo();await remindFail(e);}finally{box.disabled=false;}};
 const daily=h('input',{type:'checkbox',checked:!!remind.daily,onchange:()=>void dailySet(daily,daily.checked?16:0,()=>{daily.checked=!daily.checked;})});
 const hour=remind.daily>0&&h('select',{'aria-label':'О котрій надсилати картки',onchange:()=>void dailySet(hour,Number(hour.value),()=>{hour.value=remind.daily;})},Array.from({length:15},(_,i)=>h('option',{value:i+7,text:(i+7)+':00',selected:i+7===remind.daily})));
 const list=people();
 return [
  h('div',{class:'st-row st-remind-me'},h('span',{},h('b',{text:'Мої нагадування'}),h('small',{text:remind.me?'Telegram підключено':'Бот писатиме вам перед заняттями'})),
   remind.me?remindButton('Від’єднати мій Telegram',async()=>{await remindCall('unlink',{me:true});await reloadReminders();})
    :remindButton('Підключити мій Telegram',async()=>{
     // Opened at once, otherwise the browser blocks a window that appears after waiting.
     const w=window.open('about:blank','_blank');
     try{const {url}=await remindCall('link',{me:true});remind.active=true;await updateReminders();if(w){w.opener=null;w.location.replace(url);}else location.assign(url);}
     catch(e){w?.close();throw e;}
    },'st-main')),
  h('div',{class:'st-chips',role:'group','aria-label':'Коли нагадувати'},LEADS.map(([lead,text])=>{const on=remind.leads.includes(lead);
   return remindButton(text,async()=>{const leads=on?remind.leads.filter(x=>x!==lead):[...remind.leads,lead];if(!leads.length){await window.mbDialogs.alert('Залиште хоча б один час нагадування.');return;}await save({leads});},'st-chip',{'aria-pressed':String(on)});})),
  h('small',{text:'Учням бот пише щоразу, вам — лише '+(LEADS.findLast(([lead])=>remind.leads.includes(lead))?.[1].toLowerCase()||'')+' до заняття.'}),
  h('label',{class:'st-check'},toggle('moves'),h('span',{text:'Учні й батьки можуть попросити перенести заняття'})),
  h('label',{class:'st-check'},toggle('again'),h('span',{text:'Повертати помилки: через 3 дні після домашнього бот надсилає учневі 2–3 схожі задачі, у групі — кожному за його помилками'})),
  remind.again&&list.some(s=>activeMembers(s,today()).length)&&h('small',{text:'Щоб учень групи отримував задачі й після роботи на дошці групи, надішліть йому його власне посилання на бота. Ім’я на дошці має бути таке саме, як тут.'}),
  remind.daily!==undefined&&h('div',{class:'st-row'},h('label',{class:'st-check'},daily,h('span',{text:'Картки щодня: бот надсилає учневі 5 карток, спершу формули, у яких він помиляється'})),hour),
  hour&&h('small',{text:'Отримує кожен підключений учень, який помилявся в картках за особистим посиланням або на своїй постійній дошці. Група карток не отримує. Коли всі формули вивчено, бот мовчить.'}),
  h('label',{class:'st-check'},toggle('names'),h('span',{text:'Писати мені імена учнів (тоді їх зберігатиме й сервер дошки)'})),
  h('strong',{text:'Учні та батьки'}),
  h('small',{text:'Надішліть учневі його посилання. Він відкриє його в Telegram і натисне «Почати». Те саме посилання підходить усій групі. За посиланням для батьків приходять лише підсумки занять.'}),
  list.length?h('div',{class:'st-people'},list.map(s=>{
   const n=linkedCount(s.id),field=h('input',{readonly:true,hidden:true,'aria-label':'Посилання на бота: '+s.name,onclick:()=>field.select()});
   return h('section',{class:'st-remind-row'},h('span',{class:'st-name',text:s.name}),h('span',{class:'st-chip'+(n?' st-paid':''),text:n?'✓ Підключено: '+n:'Не підключено'}),
    remindButton('Скопіювати посилання',async b=>{
     const {url}=await remindCall('link',{sid:s.id});remind.active=true;remind.links[s.id]??=0;void updateReminders();
     field.value=url;try{await navigator.clipboard.writeText(url);b.textContent='Скопійовано';}catch{field.hidden=false;field.focus();field.select();}
    },n?'':'st-main',{'aria-label':'Скопіювати посилання: '+s.name}),
    n>0&&remindButton('Від’єднати',async()=>{if(!await window.mbDialogs.confirm('Від’єднати Telegram: «'+s.name+'»? Старе посилання теж перестане діяти.'))return;await remindCall('unlink',{sid:s.id});await reloadReminders();},'',{'aria-label':'Від’єднати: '+s.name}),
    remind.parents&&parentLink(s),parentsOf(s.id).n>0&&remindButton('Від’єднати батьків: '+parentsOf(s.id).n,async()=>{if(!await window.mbDialogs.confirm('Від’єднати батьків: «'+s.name+'»? Їхнє посилання теж перестане діяти.'))return;await remindCall('unlink',{sid:s.id,parent:true});await reloadReminders();},'',{'aria-label':'Від’єднати батьків: '+s.name}),field);
  })):h('p',{class:'st-empty',text:'Спершу додайте учня у вкладці «Учні та оплати».'}),
  h('div',{class:'st-row st-actions'},remindButton('Оновити',reloadReminders),remind.active&&remindButton('Вимкнути всі нагадування',async()=>{
   if(!await window.mbDialogs.confirm('Вимкнути нагадування для вас і всіх учнів? Щоб увімкнути їх знову, доведеться надіслати нові посилання.'))return;await remindCall('off');await reloadReminders();},'st-danger'))].filter(Boolean);
}
async function loadRemindView(){
 if(signedIn()&&driveReady()){try{await readReminders();}catch(e){remindError=e?.message||'error';}}
 paintRemindTab();if(view==='remind')render();
}
/* ---------- Summary of a lesson for parents ---------- */
// The board proposes what it knows, the teacher edits it and sends. Without Telegram the same text can be copied.
let summary=null;
const PARTS=[['topic','Тема','📘 Тема',200],['well','Що вийшло','✅ Що вийшло',800],['repeat','Що повторити','🔁 Що повторити',800],['homework','Домашнє','📝 Домашнє',800]];
const startOf=l=>new Date(l.date+'T'+l.time).getTime();
const summaryDay=l=>dayDate(l.date).toLocaleDateString('uk-UA',{day:'numeric',month:'long'});
const told=l=>{const at=Math.floor(startOf(l)/60000),sids=payers(data,l).sids;return sids.length>0&&sids.every(sid=>parentsOf(sid).told>=at);};
function summaryText(s){
 const parts=PARTS.map(([key,,title])=>[title,s[key].trim()]).filter(([,v])=>v);if(!parts.length)return '';
 return ['Підсумок заняття, '+summaryDay(s.lesson)+(s.name.trim()?'\n'+s.name.trim():''),...parts.map(([title,v])=>title+(v.includes('\n')?':\n':': ')+v)].join('\n\n');
}
function startSummary(l,sid='',old=null){
 const {group,sids}=payers(data,l),known=sids.filter(id=>{const s=data.students.get(id);return s&&!s.del;});if(!known.length)return;
 const who=known.includes(sid)?sid:known[0],s=data.students.get(who);
 // The topic and the homework are the same for the whole group; the rest belongs to one pupil.
 const kept=old?{topic:old.topic,homework:old.homework}:{topic:l.topic||'',homework:''};
 summary={lesson:l,sid:who,sids:known,group,name:s.name,well:'',repeat:'',...kept,pick:old?.pick||'',board:old?.board||null,typed:new Set(old?['topic','homework'].filter(k=>old.typed.has(k)):l.topic?['topic']:[]),back:old?.back||view,note:''};
 view='summary';render();dialog.querySelector('[data-st-body]').scrollTop=0;void fillSummary(summary);
}
async function fillSummary(now){
 const l=now.lesson,start=startOf(l),well=[],repeat=new Set(),homework=[],run=now.run=(now.run||0)+1;
 const show=()=>{
  if(summary!==now||now.run!==run)return;
  for(const [key,value] of [['topic',topic],['well',well.join('\n')],['repeat',[...repeat].join('\n')],['homework',homework.join('\n')]]){
   if(now.typed.has(key)||!value)continue;
   now[key]=value;const box=dialog?.querySelector('[data-part='+key+']');if(box&&view==='summary')box.value=value;
  }
 };
 let topic='';
 // The lasting board of this very pupil or group, whichever board is open now.
 const readBoard=async()=>{
  const here=boards()?.sid?.()===l.sid;if(!here&&!(boards()?.read&&signedIn()&&data.students.get(l.sid)?.board))return;
  const board=now.board||={saved:await boards().read(l.sid),lessons:[],whole:new Map()};if(!board.saved||!window.mbLessonFacts)return;
  // A lesson put away since it began is still the lesson of this day.
  const after=occurrences(data,l.date,addDays(l.date,60)).find(x=>x.sid===l.sid&&startOf(x)>start),until=after?startOf(after)-15*60000:Infinity;
  let kept=[];board.failed=false;
  try{
   if(!board.read)Object.assign(board,await boards().archived(l.sid));
   const rows=board.lessons.filter(r=>r.at>=start-15*60000&&r.at<until).slice(-8),picked=board.lessons.find(r=>'a'+r.id===now.pick);
   if(picked&&!rows.includes(picked))rows.push(picked);
   kept=await Promise.all(board.lessons.filter(r=>rows.includes(r)).map(async r=>{if(!board.whole.has(r.id))board.whole.set(r.id,{id:r.id,...await board.read(r.id)});return board.whole.get(r.id);}));
  }catch(e){board.failed=true;console.warn('MathBoard summary:',e?.message);}
  const facts=window.mbLessonFacts(board.saved.raw,board.saved.page,{kept,past:until<=Date.now(),pick:now.pick});
  if(summary!==now||now.run!==run)return;
  board.pages=facts.pages;board.key=facts.key;dialog?.querySelector('[data-lesson]')?.replaceWith(summaryLesson());
  topic=facts.title;if(facts.homework)homework.push('На дошці: '+facts.homework);
  if(facts.stages.length)well.unshift('На занятті: '+facts.stages.join(', ').toLocaleLowerCase('uk'));
  // On the board of a group nobody knows whose answers these are.
  if(!now.group){well.splice(facts.stages.length?1:0,0,...facts.results);for(const t of facts.weak)repeat.add(t);}
  show();
 };
 const fail=e=>console.warn('MathBoard summary:',e?.message),tools=signedIn()&&window.mbHomework;
 await Promise.all([readBoard().catch(fail),
  tools&&(async()=>{
   const before=occurrences(data,addDays(l.date,-60),l.date).filter(x=>x.sid===l.sid&&startOf(x)<start).at(-1),next=occurrences(data,l.date,l.date).find(x=>x.sid!==l.sid&&startOf(x)>start);
   const d=await tools.results({name:data.students.get(now.sid).name,since:before?startOf(before):start-14*DAY,from:start-15*60000,to:next?startOf(next):start+DAY});
   if(!now.group)for(const w of handed.filter(w=>w.sid===l.sid&&(!before||w.at>=startOf(before))))well.push('Домашнє на дошці здано'+(w.title?': '+w.title:''));
   for(const w of d.done)well.push((w.title==='Домашнє, оцінене вчителем'?'Домашнє':'«'+w.title+'»')+': правильно '+w.right+' з '+w.total+(w.wait?', ще перевіряється: '+w.wait:''));
   for(const title of d.weak.slice(0,3))repeat.add(title);
   for(const title of d.given)homework.push('«'+title+'»');
   show();
  })().catch(fail),
  tools&&driveReady()&&loadSummaryPeople(now)]);
}
// Which lesson of the board the summary is about, also one that was put away. Another choice leaves the teacher's own words.
function summaryLesson(){
 const now=summary,{pages=[],lessons=[],key='',failed}=now.board||{},option=(value,text)=>h('option',{value,text}),box=h('div',{'data-lesson':true,hidden:!failed&&pages.length+lessons.length<2});
 if(box.hidden)return box;
 const pick=h('select',{onchange:()=>{
  now.pick=pick.value;for(const [part] of PARTS)if(!now.typed.has(part)){now[part]='';const field=dialog.querySelector('[data-part='+part+']');if(field)field.value='';}
  void fillSummary(now);
 }},!key&&option('','Оберіть урок'),pages.length>0&&h('optgroup',{label:'На дошці'},pages.map(p=>option(p.key,p.title))),
  lessons.length>0&&h('optgroup',{label:'Прибрані з дошки'},lessons.slice().reverse().map(r=>option('a'+r.id,r.title))));
 pick.value=key;box.append(field('Урок на дошці',pick));
 if(failed)box.append(h('small',{role:'status',text:'Прибрані уроки не завантажилися. Закрийте підсумок і відкрийте ще раз.'}));
 return box;
}
async function loadSummaryPeople(now){
 try{await readReminders();now.failed=false;}catch{now.failed=true;}
 if(summary===now&&view==='summary')dialog.querySelector('[data-send]')?.replaceWith(summarySend());
}
function parentLink(s,cls=''){
 const field=h('input',{readonly:true,hidden:true,'aria-label':'Посилання для батьків: '+s.name,onclick:()=>field.select()});
 return [remindButton('Посилання для батьків',async b=>{
  const {url}=await remindCall('link',{sid:s.id,parent:true});remind.active=true;(remind.parents??={})[s.id]??={n:0,told:0};void updateReminders();
  field.value=url;try{await navigator.clipboard.writeText(url);b.textContent='Посилання скопійовано';}catch{field.hidden=false;field.focus();field.select();}
 },cls,{'aria-label':'Скопіювати посилання для батьків: '+s.name}),field];
}
// Kept apart from the fields, so that news from the server never touches what is being typed.
function summarySend(){
 const now=summary,s=data.students.get(now.sid),{n,told:last}=parentsOf(now.sid),at=Math.floor(startOf(now.lesson)/60000),ready=signedIn()&&driveReady(),loaded=remindAccount===account&&!!remind?.leads.length;
 const box=h('div',{'data-send':true,class:'st-send'}),again=()=>box.isConnected&&box.replaceWith(summarySend());
 const text=()=>{const v=summaryText(now);if(!v)void window.mbDialogs.alert('Впишіть хоча б тему або домашнє.');return v;};
 const copy=button('Скопіювати текст',async()=>{const v=text();if(!v)return;try{await navigator.clipboard.writeText(v);copy.textContent='Скопійовано';}catch{await window.mbDialogs.alert('Браузер не дозволив скопіювати текст.');}});
 const back=button('Назад',()=>{view=now.back;summary=null;render();});
 const bot=loaded&&remind.bot.name&&remind.parents;
 let main=null,note=now.note;
 if(!ready){main=button('Увійти через Google',()=>withDrive(()=>{open();summary=now;view='summary';render();void fillSummary(now);}),'st-main');note='Щоб надіслати підсумок у Telegram, увійдіть через Google. Текст можна скопіювати й без входу.';}
 else if(!loaded)note=now.failed?'Немає зв’язку із сервером. Текст можна скопіювати й надіслати самостійно.':'Перевіряємо, чи підключено батьків…';
 else if(!bot)note='Бот у Telegram зараз недоступний. Текст можна скопіювати й надіслати самостійно.';
 else if(!n)note='Батьків ще не підключено. Надішліть їм посилання: вони відкриють його в Telegram і натиснуть «Почати». Учень підсумків не отримує.';
 else{
  note||=last>=at?'✓ Підсумок цього заняття вже надіслано.':'Отримають: '+n+'. Учень підсумків не отримує.';
  main=remindButton(last>=at?'Надіслати ще раз':'Надіслати батькам',async()=>{
   const v=text();if(!v)return;
   const {sent,failed}=await remindCall('summary',{sid:now.sid,at,text:v});
   if(sent)remind.parents[now.sid]={n,told:Math.max(last,at)};
   now.note=sent?'✓ Надіслано: '+sent+(failed?'. Не доставлено: '+failed:'')+'.':'Не доставлено. Можливо, батьки вимкнули бота.';again();
  },'st-main');
 }
 box.append(h('small',{role:'status',text:note}),h('div',{class:'st-row st-actions'},main,bot&&!n&&parentLink(s,'st-main'),copy,back));return box;
}
function summaryView(){
 const now=summary,input=(key,label,node)=>{node.value=now[key];node.oninput=()=>{now[key]=node.value;now.typed.add(key);};return field(label,node);};
 return [h('div',{class:'st-form st-summary'},h('strong',{text:'Підсумок для батьків'}),h('small',{text:summaryDay(now.lesson)+', '+now.lesson.time+'. Перевірте текст: частину дошка заповнює сама.'}),
  now.group&&h('div',{class:'st-chips',role:'group','aria-label':'Про кого підсумок'},now.sids.map(id=>button(data.students.get(id).name,()=>{if(id!==now.sid)startSummary(now.lesson,id,now);},'st-chip',{'aria-pressed':String(id===now.sid)}))),
  input('name','Ім’я в повідомленні',h('input',{maxlength:80,autocomplete:'off'})),summaryLesson(),
  PARTS.map(([key,label,,max])=>input(key,label,key==='topic'?h('input',{maxlength:max,autocomplete:'off','data-part':key}):h('textarea',{maxlength:max,rows:2,'data-part':key}))),
  summarySend())];
}
function summaryButton(l,cls='',sid=''){
 return button(told(l)?'✓ Підсумок':'Підсумок батькам',()=>startSummary(l,sid),cls,{title:told(l)?'Підсумок уже надіслано':'Надіслати батькам тему, результат і домашнє'});
}

function payReminder(s,debt){
 return debt>0&&linkedCount(s.id)>0&&signedIn()&&remindButton('Нагадати про оплату',async b=>{
  if(!await window.mbDialogs.confirm('Надіслати в Telegram «'+s.name+'» нагадування про оплату '+money(debt)+'?'))return;
  const {sent}=await remindCall('pay',{sid:s.id,sum:debt});
  if(sent)b.textContent='Надіслано';else await window.mbDialogs.alert('Повідомлення не доставлено. Перевірте, чи учень не вимкнув бота.');
 },'',{'aria-label':'Нагадати про оплату: '+s.name});
}

function togglePaid(l,part){
 change(d=>{
  if(part.due>0)put(d,'payments',{id:uid(),sid:part.sid,date:today(),amount:part.due,lid:l.id});
  else for(const p of alive(d,'payments'))if(p.lid===l.id&&p.sid===part.sid)remove(d,'payments',p.id);
 });render();
}
// In a group the button carries the name of the member.
function paidButton(l,part,name=''){
 if(!l.price||!part)return null;
 if(part.due===0&&!part.direct)return h('span',{class:'st-paid st-chip',text:name?'✓ '+name:'✓ З авансу',title:'Оплачено з авансу'});
 return button(name?(part.due?name+'?':'✓ '+name):part.due?'Оплачено?':'✓ Оплачено',()=>togglePaid(l,part),'st-chip '+(part.due?(l.held?'st-due':''):'st-paid'),
  {'aria-pressed':String(!part.due),...(name?{'aria-label':name+(part.due?': позначити оплату '+money(part.due):': оплачено')}:{}),title:part.due?'Позначити оплату '+money(part.due):'Скасувати позначку оплати'});
}
function weekView(){
 const b=book(),now=today(),end=addDays(shownWeek,6),known=new Map(people().map(s=>[s.id,s])),names=new Map([...known].map(([id,s])=>[id,s.name]));
 const go=n=>()=>{shownWeek=addDays(shownWeek,n);render();};
 const days=[];
 for(let i=0;i<7;i++){
  const day=addDays(shownWeek,i),rows=b.lessons.filter(l=>l.date===day);
  days.push(h('section',{class:'st-day'+(day===now?' st-today':''),'aria-label':dayTitle(day)},
   h('header',{},h('strong',{text:dayTitle(day)}),button('+',()=>startLesson(day),'st-add',{'aria-label':'Додати заняття: '+dayTitle(day),title:'Додати заняття'})),
   rows.map(l=>h('article',{class:'st-lesson'+(l.held?' st-held':'')},
    button('',()=>editLesson(l),'st-open',{'aria-label':'Змінити: '+names.get(l.sid)+', '+l.time}),
    h('b',{text:l.time+'–'+endTime(l.time,l.min)}),h('span',{class:'st-name',text:(l.rule?'↻ ':'')+names.get(l.sid)}),
    l.topic&&h('small',{text:l.topic}),h('div',{class:'st-row'},h('span',{text:l.price?money(l.price)+(l.group?' × '+l.parts.length:''):'Без оплати'}),!l.group&&paidButton(l,l.parts[0])),
    l.group&&l.price>0&&h('div',{class:'st-row st-members'},l.parts.map(p=>paidButton(l,p,names.get(p.sid)))),day===now&&known.has(l.sid)&&startButton(known.get(l.sid),'st-main st-start'),
    l.held&&day>=addDays(now,-1)&&known.has(l.sid)&&l.parts.length>0&&summaryButton(l,'st-start')))));
 }
 return [...handedRows(),...requestRows(),h('div',{class:'st-bar'},button('‹',go(-7),'',{'aria-label':'Попередній тиждень'}),h('strong',{text:shortDay(shownWeek)+' – '+shortDay(end)}),button('›',go(7),'',{'aria-label':'Наступний тиждень'}),
  shownWeek!==weekStart(now)&&button('Сьогодні',()=>{shownWeek=weekStart(today());render();}),
  button('+ Заняття',()=>startLesson(now>=shownWeek&&now<=end?now:shownWeek),'st-main')),h('div',{class:'st-week'},days)];
}
function addStudentForm(){
 const name=h('input',{placeholder:'Ім’я учня або назва групи',maxlength:80,required:true,'aria-label':'Ім’я учня або назва групи',autocomplete:'off'});
 const price=h('input',{type:'number',min:0,max:1000000,step:1,inputmode:'numeric',placeholder:'Ціна, ₴','aria-label':'Ціна заняття, ₴',class:'st-price'});
 return h('form',{class:'st-new',onsubmit:e=>{e.preventDefault();const id=uid();if(change(d=>put(d,'students',{id,name:name.value,price:Number(price.value||0),note:''}))){render();dialog.querySelector('.st-new input')?.focus();}}},name,price,h('button',{type:'submit',class:'st-main',text:'Додати'}));
}
function balance(p){return p.debt?h('span',{class:'st-chip st-due',text:'Борг '+money(p.debt)}):p.advance?h('span',{class:'st-chip st-paid',text:'Аванс '+money(p.advance)}):h('span',{class:'st-chip',text:'0 ₴'});}
const pupilCount=n=>n+' '+(n%10===1&&n%100!==11?'учень':n%10>1&&n%10<5&&(n%100<12||n%100>14)?'учні':'учнів');
const moment=()=>localMoment(new Date());
// Any entry becomes a group by choosing its pupils. The price then means what each of them pays.
async function toggleMember(s,sid,name=''){
 const first=!activeMembers(s,today()).length,on=!sid||!activeMembers(s,today()).includes(sid);let price=s.price;
 if(first&&on){
  const answer=await window.mbDialogs.prompt('Скільки гривень платить кожен учень групи за одне заняття? Нова ціна діятиме від сьогодні.',String(s.price));
  if(answer===null)return;
  price=Number(String(answer).trim()||NaN);
  if(!whole(price,0,1e6)){await window.mbDialogs.alert('Введіть ціну цілим числом, наприклад 300.');return;}
 }
 change(d=>{
  if(!sid){sid=uid();put(d,'students',{id:sid,name,price,note:''});}
  if(first&&on){put(d,'students',{...d.students.get(s.id),price});repriceComing(d,s.id,price,today(),uid);}
  setMember(d,s.id,sid,on,moment());
 });render();
}
function memberBox(s){
 const mine=activeMembers(s,today()),others=people().filter(p=>p.id!==s.id&&(!p.members||mine.includes(p.id)));
 if(!mine.length&&people().some(g=>activeMembers(g,today()).includes(s.id)))return null;
 const name=h('input',{maxlength:80,required:true,placeholder:'Новий учень групи','aria-label':'Новий учень групи',autocomplete:'off'});
 return h('details',{class:'st-group',open:mine.length>0||openGroup===s.id,ontoggle:e=>{openGroup=e.currentTarget.open?s.id:'';}},
  h('summary',{text:mine.length?'Склад групи: '+pupilCount(mine.length):'Це група, де кожен платить окремо'}),
  h('small',{text:mine.length?'Торкніться імені, щоб додати чи забрати учня. Минулі заняття та борги не зміняться.':'Оберіть учнів групи. Оплати й борги рахуватимуться для кожного.'}),
  others.length>0&&h('div',{class:'st-chips',role:'group','aria-label':'Склад групи'},others.map(p=>button(p.name,()=>toggleMember(s,p.id),'st-chip',{'aria-pressed':String(mine.includes(p.id))}))),
  h('form',{class:'st-new',onsubmit:e=>{e.preventDefault();if(line(name.value,80))void toggleMember(s,'',name.value);}},name,h('button',{type:'submit',text:'Додати до групи'})));
}
function studentDetails(s,b){
 const grouped=activeMembers(s,today()).length>0;
 const p=b.people.get(s.id),mine=b.lessons.filter(l=>l.sid===s.id||l.parts.some(x=>x.sid===s.id)),next=mine.find(l=>!l.held),held=mine.filter(l=>l.held&&l.parts.some(x=>x.sid===s.id)).at(-1);
 const saveField=(key,input,read)=>{input.onchange=()=>{const value=read(input.value);if(value===''&&key==='name'){input.value=s.name;return;}change(d=>put(d,'students',{...d.students.get(s.id),[key]:value}));render();};return input;};
 const amount=h('input',{type:'number',min:1,max:10000000,step:1,required:true,inputmode:'numeric',value:String(p.debt||s.price||''),placeholder:'Сума, ₴','aria-label':'Сума оплати, ₴'});
 const when=h('input',{type:'date',value:today(),required:true,'aria-label':'Дата оплати'});
 const paid=alive(data,'payments').filter(x=>x.sid===s.id).sort((x,y)=>x.date<y.date?1:x.date>y.date?-1:y.t-x.t);
 return h('div',{class:'st-details'},
  boards()&&linkRow(s),!grouped&&mapOf()&&button('Карта прогресу',()=>startMap(s),'st-main st-map',{'aria-label':'Карта прогресу: '+s.name}),cardsOf()&&cardsBox(s),
  (!grouped||p.debt>0)&&h('form',{class:'st-pay',onsubmit:e=>{e.preventDefault();change(d=>put(d,'payments',{id:uid(),sid:s.id,date:when.value,amount:Number(amount.value),lid:''}));render();}},amount,when,h('button',{type:'submit',class:'st-main',text:'Записати оплату'}),payReminder(s,p.debt)),
  h('div',{class:'st-row'},h('span',{text:next?'Наступне заняття: '+dayTitle(next.date)+', '+next.time:'Занять не заплановано'}),button('+ Заняття',()=>startLesson(today(),s.id))),
  !grouped&&held&&h('div',{class:'st-row'},h('span',{text:'Останнє заняття: '+dayTitle(held.date)+', '+held.time}),summaryButton(held,'',s.id)),
  memberBox(s),
  h('div',{class:'st-grid'},
   field('Ім’я або назва групи',saveField('name',h('input',{value:s.name,maxlength:80}),v=>line(v,80))),
   field(grouped?'Ціна з кожного учня, ₴':'Ціна заняття, ₴',saveField('price',h('input',{type:'number',min:0,max:1000000,step:1,value:String(s.price)}),v=>Number(v||0))),
   field('Нотатка',saveField('note',h('input',{value:s.note,maxlength:300,placeholder:'Клас, контакт батьків…'}),v=>line(v,300)))),
  paid.length?h('ul',{class:'st-history','aria-label':'Оплати'},paid.slice(0,30).map(x=>h('li',{},h('span',{text:shortDay(x.date)+' '+x.date.slice(0,4)}),h('b',{text:'+'+money(x.amount)}),
   button('×',async()=>{if(await window.mbDialogs.confirm('Видалити оплату '+money(x.amount)+'?')){change(d=>remove(d,'payments',x.id));render();}},'st-x',{'aria-label':'Видалити оплату '+money(x.amount)})))):null,
  button('Видалити',()=>deleteStudent(s),'st-danger',{'aria-label':'Видалити: '+s.name}));
}
function peopleView(){
 const membersOf=s=>activeMembers(s,today()).length;
 const b=book(),t=monthTotals(data,b,shownMonth);
 const go=n=>()=>{const [y,m]=shownMonth.split('-').map(Number),d=new Date(Date.UTC(y,m-1+n,1));shownMonth=d.toISOString().slice(0,7);render();};
 const stat=(label,value,cls='')=>h('div',{class:'st-stat '+cls},h('small',{text:label}),h('strong',{text:value}));
 const list=people();
 return [addStudentForm(),
  list.length?[h('div',{class:'st-bar'},button('‹',go(-1),'',{'aria-label':'Попередній місяць'}),h('strong',{text:dayDate(shownMonth+'-01').toLocaleDateString('uk-UA',{month:'long',year:'numeric'})}),button('›',go(1),'',{'aria-label':'Наступний місяць'})),
   h('div',{class:'st-stats'},stat('Проведено занять',String(t.count)),stat('Нараховано',money(t.charged)),stat('Отримано',money(t.received)),stat('Борг зараз',money(t.debt),t.debt?'st-due':''))]:h('p',{class:'st-empty',text:'Додайте учня або групу: достатньо імені чи назви та ціни заняття. Склад групи можна вказати після додавання.'}),
  h('div',{class:'st-people'},list.map(s=>{const open=openStudent===s.id;return h('section',{},h('div',{class:'st-head-row'},
   h('button',{type:'button',class:'st-person','aria-expanded':String(open),onclick:()=>{openStudent=open?'':s.id;render();}},h('span',{class:'st-name',text:s.name}),h('small',{text:membersOf(s)?pupilCount(membersOf(s))+(s.price?' · по '+money(s.price):''):s.price?money(s.price)+' / заняття':''}),(!membersOf(s)||b.people.get(s.id).debt>0||b.people.get(s.id).advance>0)&&balance(b.people.get(s.id))),startButton(s,'st-main st-start')),
   open?studentDetails(s,b):null);}))];
}
function startLesson(day,sid=''){
 const busy=occurrences(data,day,day).at(-1),known=people();
 editing={draft:{sid:sid||(known.length===1?known[0].id:''),date:day,time:busy?endTime(busy.time,busy.min):'16:00',min:60,price:null,topic:'',weekly:false},source:null};view='form';render();
}
function editLesson(l){editing={draft:{...l},source:l};view='form';render();}
function formView(){
 const {draft,source}=editing,known=people(),series=!!source?.rule;
 const name=h('input',{maxlength:80,placeholder:known.length?'або новий учень чи група':'Ім’я учня або назва групи','aria-label':'Новий учень',autocomplete:'off'});
 const price=h('input',{type:'number',min:0,max:1000000,step:1,inputmode:'numeric',required:true,value:String(draft.price??data.students.get(draft.sid)?.price??'')});
 const date=h('input',{type:'date',required:true,value:draft.date}),time=h('input',{type:'time',required:true,value:draft.time});
 const min=h('input',{type:'number',min:5,max:600,step:5,required:true,inputmode:'numeric',value:String(draft.min)});
 const topic=h('input',{maxlength:200,value:draft.topic,placeholder:'Необов’язково'}),weekly=h('input',{type:'checkbox',checked:draft.weekly});
 let sid=draft.sid;
 const away=new Set(draft.away||[]),present=h('div',{class:'st-group'}),priceText=h('span');
 const chips=h('div',{class:'st-chips',role:'group','aria-label':'Учень'},known.map(s=>button(s.name,()=>{sid=s.id;name.value='';price.value=String(s.price);paint();},'st-chip',{'data-sid':s.id})));
 const paint=()=>{for(const c of chips.children)c.setAttribute('aria-pressed',String(c.dataset.sid===sid));
  const group=validDate(date.value)?activeMembers(data.students.get(sid),date.value).map(id=>data.students.get(id)).filter(p=>p&&!p.del):[];
  priceText.textContent=group.length?'Ціна з кожного, ₴':'Ціна, ₴';present.hidden=!group.length;
  present.replaceChildren(...(group.length?[h('small',{text:'Хто був і платить за це заняття'}),h('div',{class:'st-chips',role:'group','aria-label':'Хто був'},group.map(p=>
   button((away.has(p.id)?'':'✓ ')+p.name,e=>{if(!away.delete(p.id))away.add(p.id);const here=!away.has(p.id);e.currentTarget.textContent=(here?'✓ ':'')+p.name;e.currentTarget.setAttribute('aria-pressed',String(here));},'st-chip',{'aria-pressed':String(!away.has(p.id))})))]:[]));};
 date.onchange=()=>paint();
 name.oninput=()=>{if(name.value.trim()){sid='';paint();}};paint();
 const done=()=>{const day=date.value;editing=null;view='week';if(validDate(day))shownWeek=weekStart(day);render();};
 function save(following){
  if(!form.reportValidity())return;
  if(!sid&&!line(name.value,80)){void window.mbDialogs.alert('Оберіть учня або введіть ім’я нового.');return;}
  const ok=change(d=>{
   let who=sid;
   if(!who){who=uid();put(d,'students',{id:who,name:name.value,price:Number(price.value),note:''});}
   const record={sid:who,date:date.value,time:time.value,min:Number(min.value),price:Number(price.value),topic:topic.value,weekly:!series&&weekly.checked,until:''};
   const missed=activeMembers(d.students.get(who),record.date).filter(x=>away.has(x));
   // Somebody's absence belongs to one lesson, never to the whole weekly series.
   const once=rule=>missed.length&&put(d,'lessons',{...record,id:rule+'@'+record.date,weekly:false,away:missed});
   if(following){const rule=uid();splitWeekly(d,source,record,rule);once(rule);return;}
   const id=source?.id||uid();put(d,'lessons',{...record,id,...(record.weekly?{}:{away:missed})});if(record.weekly)once(id);
   // The mark of payment follows the lesson to its first weekly occurrence or to another student.
   for(const p of alive(d,'payments'))if(source&&p.lid===source.id)put(d,'payments',{...p,sid:p.sid===source.sid?who:p.sid,lid:record.weekly?id+'@'+record.date:id});
  });
  if(ok)done();
 }
 async function drop(following){
  if(!await window.mbDialogs.confirm(following?'Видалити це та всі наступні заняття серії?':'Видалити заняття '+dayTitle(source.date)+', '+source.time+'?'))return;
  if(change(d=>following?splitWeekly(d,source,null,''):remove(d,'lessons',source.id)))done();
 }
 const canFollow=series&&!!data.lessons.get(source.rule)&&!data.lessons.get(source.rule).del;
 const form=h('form',{class:'st-form',onsubmit:e=>{e.preventDefault();save(false);}},
  h('strong',{text:source?'Заняття':'Нове заняття'}),chips,name,
  h('div',{class:'st-grid'},field('Дата',date),field('Час',time),field('Тривалість, хв',min),h('label',{},priceText,price)),present,field('Тема',topic),
  series?h('small',{text:'↻ Щотижневе заняття'}):h('label',{class:'st-check'},weekly,h('span',{text:'Повторювати щотижня'})),
  h('div',{class:'st-row st-actions'},h('button',{type:'submit',class:'st-main',text:canFollow?'Зберегти лише це':'Зберегти'}),canFollow&&button('Зберегти це й наступні',()=>save(true)),button('Скасувати',()=>{editing=null;view='week';render();})),
  source&&h('div',{class:'st-row st-actions'},button(canFollow?'Видалити лише це':'Видалити заняття',()=>drop(false),'st-danger'),canFollow&&button('Видалити це й наступні',()=>drop(true),'st-danger')));
 return [form];
}
function paintSync(){
 const box=dialog?.querySelector('[data-st-sync]');if(!box)return;
 box.replaceChildren();
 if(storageError){box.append(h('span',{class:'st-due',text:storageError}));return;}
 if(!driveReady()){
  if(remindHint()){box.append(h('span',{text:'Бот у Telegram дізнається про зміни в розкладі після вашого входу через Google. '}),button('Увійти',()=>withDrive(open),'st-link'));return;}
  box.append(h('span',{text:'🔒 Дані бачите лише ви. Зараз вони тільки в цьому браузері. '}));
  if(window.mbUnifiedAccount)box.append(button('Зберігати й у моєму Google Drive',()=>{dialog.close();window.mbUnifiedAccount.open();},'st-link'));
  return;
 }
 const late=remindHint()&&(!signedIn()||remindError);
 if(syncState==='error'){box.append(h('span',{text:'Збережено в браузері, але не в Google Drive. '}),button('Повторити',sync,'st-link'));return;}
 box.append(h('span',{text:syncState==='saved'&&!dirty?(remind?.active?'🔒 Збережено у вашому Google Drive. Час занять є й на сервері дошки — для нагадувань.':'🔒 Дані бачите лише ви. Збережено у вашому Google Drive.'):'Збереження у вашому Google Drive…'}));
 if(late)box.append(h('span',{class:'st-due',text:' Бот у Telegram ще не знає про останні зміни. '}),button('Повторити',()=>signedIn()?updateReminders():withTeacher(open),'st-link'));
}
function render(){
 if(!dialog?.open)return;
 for(const b of dialog.querySelectorAll('[data-st-tab]'))b.setAttribute('aria-pressed',String(b.dataset.stTab===(['people','remind'].includes(view)?view:view==='map'?'people':'week')));
 const body=dialog.querySelector('[data-st-body]'),scroll=body.scrollTop;
 body.replaceChildren(...(view==='form'?formView():view==='summary'?summaryView():view==='map'?mapView():view==='people'?peopleView():view==='remind'?remindView():weekView()).flat());
 if(view!=='form')body.scrollTop=scroll;paintSync();
}
// A background sync must not wipe what the teacher is typing.
function refreshView(){if(!['form','summary'].includes(view)&&!dialog?.querySelector('[data-st-body]')?.contains(document.activeElement?.closest?.('input')))render();}
// On a phone the week is a list, so start from today.
function showToday(){const day=dialog.querySelector('.st-today'),body=dialog.querySelector('[data-st-body]');if(day&&matchMedia('(max-width:900px)').matches)body.scrollTop+=day.getBoundingClientRect().top-body.getBoundingClientRect().top-8;}
function open(){
 if(!allowed()||dialog?.open||document.querySelector('dialog[open]'))return;
 load();shownWeek=weekStart(today());shownMonth=today().slice(0,7);openStudent=openCards='';cardRows.clear();editing=null;view=people().length?'week':'people';
 if(!dialog){
  style();dialog=h('dialog',{id:'mb-students','aria-label':'Учні, розклад і оплати'});
  const tab=(id,text)=>button(text,()=>{view=id;editing=null;render();},'',{'data-st-tab':id});
  dialog.append(h('header',{class:'st-head'},tab('week','Розклад'),tab('people','Учні та оплати'),button('Нагадування',()=>{view='remind';editing=null;render();void loadRemindView();},'',{'data-st-tab':'remind',hidden:true}),button('×',()=>dialog.close(),'st-x',{'aria-label':'Закрити',title:'Закрити'})),h('div',{'data-st-body':true}),h('footer',{'data-st-sync':true,'aria-live':'polite'}));
  // Board shortcuts must not react to typing here.
  for(const type of ['keydown','keyup','pointerdown','click','paste','copy','cut'])dialog.addEventListener(type,e=>e.stopPropagation());
  document.body.append(dialog);
 }
 dialog.showModal();remindRead=0;render();void readHanded();showToday();sync();paintRemindTab();void askForBot();
}
function style(){
 document.head.append(h('style',{id:'mb-students-style',text:`
#mb-students{position:fixed;inset:0;margin:auto;box-sizing:border-box;width:min(1180px,calc(100vw - 24px));max-width:none;height:min(760px,calc(100dvh - 24px));max-height:none;padding:0;border:1px solid var(--line);border-radius:16px;background:var(--panel);color:var(--ink);font:14px/1.4 system-ui,sans-serif;overflow:hidden!important;scrollbar-gutter:auto!important}
#mb-students[open]{display:flex;flex-direction:column}#mb-students::backdrop{background:#0007}
#mb-students *{box-sizing:border-box}
#mb-students .st-head{display:flex;gap:8px;padding:12px;border-bottom:1px solid var(--line)}#mb-students .st-head .st-x{margin-left:auto}
#mb-students [data-st-body]{flex:1;min-height:0;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:12px}
#mb-students [data-st-body]>*{flex:none}
#mb-students footer{padding:8px 12px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
#mb-students button{font:600 14px/1.2 system-ui,sans-serif;min-height:40px;padding:6px 13px;border:1px solid var(--line);border-radius:9px;background:transparent;color:inherit;cursor:pointer}
#mb-students button:hover{background:var(--accent-soft)}#mb-students :is(button,input):focus-visible{outline:2px solid var(--accent);outline-offset:1px}
#mb-students button[aria-pressed=true]:not(.st-paid){background:var(--accent-soft);border-color:var(--accent)}
#mb-students .st-main{border-color:var(--accent);background:var(--accent-soft)}
#mb-students .st-danger{border-color:#dc6262}#mb-students .st-x{width:40px;padding:0;font-size:20px}
#mb-students .st-link{min-height:24px;padding:0;border:0;text-decoration:underline;font-size:12px;color:var(--accent)}
#mb-students input:not([type=checkbox]){width:100%;min-width:0;min-height:40px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:inherit;font:16px/1.2 system-ui,sans-serif}
#mb-students textarea{width:100%;min-height:60px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:inherit;font:16px/1.4 system-ui,sans-serif;resize:vertical;field-sizing:content;max-height:240px}#mb-students textarea:focus-visible{outline:2px solid var(--accent);outline-offset:1px}#mb-students label textarea{color:var(--ink)}#mb-students .st-summary label input{color:var(--ink)}#mb-students .st-summary select{width:100%;min-width:0;min-height:40px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--ink);font:16px/1.2 system-ui,sans-serif}#mb-students .st-summary select:focus-visible{outline:2px solid var(--accent);outline-offset:1px}#mb-students .st-send{display:grid;gap:8px}
#mb-students label{display:grid;gap:4px;font-size:12px;color:var(--muted)}#mb-students label input{color:var(--ink)}
#mb-students .st-check{display:flex;align-items:center;gap:9px;min-height:40px;font-size:14px;color:inherit}#mb-students .st-check input{flex:none;width:20px;height:20px;margin:0;accent-color:var(--mm-focus,var(--accent))}
#mb-students .st-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}#mb-students .st-bar .st-main{margin-left:auto}
#mb-students .st-week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;flex:1 0 auto}
#mb-students .st-day{display:flex;flex-direction:column;gap:6px;border:1px solid var(--line);border-radius:10px;padding:8px;min-width:0}#mb-students .st-today{border-color:var(--accent)}
#mb-students .st-day header{display:flex;align-items:center;justify-content:space-between;gap:4px;font-size:13px}#mb-students .st-today header strong{color:var(--accent)}
#mb-students .st-add{min-height:32px;width:32px;padding:0;flex:none;font-size:18px}
#mb-students .st-lesson{position:relative;display:grid;gap:3px;padding:8px;border-radius:8px;background:var(--accent-soft);overflow-wrap:anywhere}#mb-students .st-held{opacity:.88}
#mb-students .st-open{position:absolute;inset:0;width:100%;height:100%;min-height:0;border-color:transparent;background:transparent}
#mb-students .st-lesson .st-chip{position:relative;z-index:1}#mb-students .st-name{font-weight:700;overflow-wrap:anywhere}#mb-students small{color:var(--muted)}
#mb-students .st-row{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}#mb-students .st-actions{justify-content:flex-start}
#mb-students .st-chip{display:inline-flex;align-items:center;min-height:32px;padding:3px 9px;border:1px solid var(--line);border-radius:16px;font-size:12px;font-weight:600;background:var(--panel)}
#mb-students .st-paid{border-color:#2f9e6e;box-shadow:inset 0 0 0 1px #2f9e6e}#mb-students .st-due{border-color:#dc6262;box-shadow:inset 0 0 0 1px #dc6262}
#mb-students .st-chips{display:flex;flex-wrap:wrap;gap:6px;max-height:150px;overflow:auto;padding:2px}#mb-students .st-chips .st-chip{min-height:38px;font-size:14px}
#mb-students .st-new,#mb-students .st-pay{display:flex;gap:8px;flex-wrap:wrap}#mb-students .st-new input{flex:3 1 180px;width:auto}#mb-students .st-new .st-price{flex:1 1 90px}#mb-students .st-pay input{flex:1 1 130px;width:auto}
#mb-students .st-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}#mb-students .st-stat{border:1px solid var(--line);border-radius:10px;padding:9px 11px;display:grid;gap:2px}#mb-students .st-stat strong{font-size:18px}
#mb-students .st-people{display:grid;gap:6px}#mb-students .st-people section{border:1px solid var(--line);border-radius:10px;overflow:hidden}
#mb-students .st-person{display:flex;align-items:center;gap:10px;width:100%;min-height:50px;border:0;border-radius:0;text-align:left}#mb-students .st-person .st-chip{margin-left:auto;flex:none}
#mb-students .st-head-row{display:flex;align-items:center}#mb-students .st-head-row .st-person{flex:1;min-width:0}#mb-students .st-head-row .st-start{flex:none;margin-right:8px}
#mb-students .st-lesson .st-start{position:relative;z-index:1;width:100%;padding:6px 4px;background:var(--panel)}
#mb-students .st-link-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}#mb-students .st-link-row input{flex:1 1 200px;width:auto}#mb-students .st-link-row a{color:var(--accent)}#mb-students [hidden]{display:none!important}
#mb-students .st-request{display:flex;align-items:center;justify-content:space-between;gap:8px 14px;flex-wrap:wrap;padding:8px 12px;border:1px solid var(--accent);border-radius:10px;background:var(--accent-soft)}#mb-students .st-request>span{flex:1 1 260px;overflow-wrap:anywhere}#mb-students .st-request .st-main{background:var(--panel)}
#mb-students .st-remind-me>span{display:grid}#mb-students .st-remind-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px}#mb-students .st-remind-row .st-name{flex:1 1 140px}#mb-students .st-remind-row input{flex:1 1 100%}
#mb-students .st-details{display:grid;gap:12px;padding:12px;border-top:1px solid var(--line)}#mb-students .st-details>.st-danger{justify-self:start}
#mb-students .st-members{position:relative;z-index:1;justify-content:flex-start;pointer-events:none}#mb-students .st-members>*{pointer-events:auto;max-width:100%;text-align:left;overflow-wrap:anywhere}
#mb-students .st-map{justify-self:start}
#mb-students .st-group{display:grid;gap:8px}#mb-students .st-group summary{padding:9px 0;cursor:pointer;font-weight:600}#mb-students .st-group>*+*{margin-top:8px}#mb-students div.st-group>*+*{margin-top:0}
#mb-students .st-card-box>summary{padding:9px 0;cursor:pointer;font-weight:600}
#mb-students .st-cards-body,#mb-students .st-cards{display:grid;gap:10px}#mb-students .st-cards{padding-top:10px;border-top:1px solid var(--line)}
#mb-students .st-people .st-card-topic{display:grid;gap:8px;padding:10px 12px}
#mb-students .st-card-group{display:grid;gap:4px}#mb-students .st-card-group ul{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0;list-style:none}
#mb-students .st-card-group li{display:grid;gap:2px;max-width:100%;padding:5px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#0f172a;overflow-x:auto}#mb-students .st-card-group li small{color:#475569}
#mb-students .st-card-group .mbfc{display:block;color:inherit;font:500 18px/1.35 Cambria,"Times New Roman",serif;white-space:nowrap}
#mb-students .st-card-bad li{border-color:#dc6262}#mb-students .st-card-good li{border-color:#2f9e6e}
#mb-students .st-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}
#mb-students .st-history{list-style:none;margin:0;padding:0;max-height:180px;overflow:auto}#mb-students .st-history li{display:flex;align-items:center;gap:12px;border-bottom:1px solid var(--line)}#mb-students .st-history .st-x{margin-left:auto;border:0}
#mb-students .st-form{display:grid;gap:12px;width:100%;max-width:620px;margin:0 auto}#mb-students .st-form>strong{font-size:17px}#mb-students .st-empty{margin:8px 0;color:var(--muted)}
@media(max-width:900px){#mb-students .st-week{grid-template-columns:1fr;gap:6px}}${window.mbProgressMap?.CSS||''}
@media(max-width:600px){#mb-students .st-head{gap:5px;padding:10px 8px}#mb-students .st-head button:not(.st-x){padding:6px 7px;font-size:13px}#mb-students .st-head .st-x{flex:none}#mb-students{width:100vw;height:100dvh;border:0;border-radius:0}#mb-students .st-stats{grid-template-columns:1fr 1fr}#mb-students .st-new .st-main{flex:1 1 100%}}
`}));
}
function install(){
 const nav=document.getElementById('mb709-board-tabs');if(!nav)return;
 let b=document.getElementById('mb-students-open');
 if(!b){
  b=button('Учні',open,'',{id:'mb-students-open','aria-haspopup':'dialog',title:'Учні, розклад і оплати'});
  // The calm board moves it to the end of the toolbar when there is room.
  document.head.append(h('style',{text:':is(#mb709-board-tabs,#mb669-ribbon,.top)>#mb-students-open{flex:0 0 auto;order:9;margin-left:6px;min-height:28px;padding:3px 11px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--ink);font:600 12px system-ui;cursor:pointer}:is(#mb709-board-tabs,#mb669-ribbon,.top)>#mb-students-open:hover,:is(#mb709-board-tabs,#mb669-ribbon,.top)>#mb-students-open[data-asked]{background:var(--accent-soft)}:is(#mb709-board-tabs,#mb669-ribbon,.top)>#mb-students-open[hidden]{display:none!important}:is(#mb709-board-tabs,#mb669-ribbon,.top)>#mb-students-open[data-asked]{border-color:var(--accent)}@media(pointer:coarse){#mb709-board-tabs>#mb-students-open{min-height:34px}}'}));
 }
 if(!b.isConnected)nav.append(b);
 if(!handedRead)void readHanded();
 if(b.hidden===allowed())b.hidden=!allowed();
 if(dialog?.open&&!allowed())dialog.close();
}
window.addEventListener('storage',e=>{if(dialog?.open&&(e.key===ACTIVE||e.key===PREFIX+account)&&!syncing){load();refreshView();}});
window.addEventListener('online',()=>{if(dirty)scheduleSync(1000);});
// Google Drive calls this after sign-in or token renewal, also when this window is closed.
window.mbStudents={open,refresh:sync,driveChanged(){
 void readHanded();
 if(!driveReady()){paintSync();return;}
 // Reminders need a fresh schedule even if this window stays closed all day.
 if(!dialog?.open&&!dirty&&!(remindHint()&&!remind))return;
 scheduleSync(500);
},
// Pupils who can receive homework in Telegram, for the homework window.
async telegramPupils(){
 if(!signedIn()||!driveReady())return [];
 if(remindAccount!==account||!remind?.leads.length)await readReminders();
 return remind?.active?people().filter(s=>linkedCount(s.id)).map(s=>({id:s.id,name:s.name,group:activeMembers(s,today()).length>0})):[];
},
// Whose work it is, when the teacher writes down a result: from this browser's copy, without Drive.
pupils:()=>people().map(s=>{const members=activeMembers(s,today());return {id:s.id,name:s.name,board:s.board===true,group:members.length>0,members}}),
// The window for shared boards offers the same list, so every shared board is kept under a name from it.
boardChoices:()=>allowed()&&!inRoom()&&boards()?people().map(s=>({id:s.id,name:s.name,board:s.board===true})):[],
lessonNow(){
 const now=Date.now(),l=occurrences(data,today(),today()).find(x=>{const at=new Date(x.date+'T'+x.time).getTime();return now>=at-15*60000&&now<at+x.min*60000;});
 return l&&people().some(s=>s.id===l.sid)?l.sid:'';
},
async openBoard({id,name},options){
 if(!boards())throw Error('Спільні дошки зараз недоступні.');
 // A name that is already on the list means the same pupil or group.
 const same=v=>v.toLocaleLowerCase('uk'),wanted=line(name,80);
 let s=id?data.students.get(id):people().find(x=>same(x.name)===same(wanted));
 if(!s){const fresh=uid();if(!change(d=>put(d,'students',{id:fresh,name:wanted,price:0,note:''})))return;s=data.students.get(fresh);}
 if(s.del)throw Error('Цього запису вже немає у списку.');
 const first=!s.board;markBoard(s);await boards().start(s.id,s.name,{...options,welcome:first});
},
sendHomework:(s,row)=>remindCall('homework',{sid:s.id,id:row.id,title:row.title,...(s.group?{}:{solo:true})})};
// Back from Telegram: show that the chat is connected.
document.addEventListener('visibilitychange',()=>{if(document.hidden)return;if(Date.now()-handedRead>60000)void readHanded();if(dialog?.open&&view==='remind')void loadRemindView();else if(dialog?.open&&view==='summary'&&signedIn()&&driveReady())void loadSummaryPeople(summary);else if(remindHint()&&signedIn()&&allowed()&&Date.now()-remindRead>60000)scheduleSync(500);});
load();
window.addEventListener('mb-cut-off',()=>install());
new MutationObserver(install).observe(document.body,{childList:true,attributes:true,attributeFilter:['class']});
let tries=0;const timer=setInterval(()=>{install();if(document.getElementById('mb-students-open')||++tries>100)clearInterval(timer);},100);
})();
