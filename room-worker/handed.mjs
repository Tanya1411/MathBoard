// Homework on a lasting board: a pupil says that it is done, and the teacher hears about it.
// The room keeps who handed in what. The teacher's own object keeps what they have not looked at yet, so «Учні» shows
// it on any board, and Telegram brings it at once to a teacher who has connected the bot.
// The name is the one the pupil goes by on this board; the teacher's private list never takes part.
import {veil} from './pages.mjs';
import {remindHanded} from './remind.mjs';
import {MAX_PHOTO,MAX_PHOTOS,PHOTO} from './homework.mjs';
import {missOf} from './again.mjs';
import {isTask,taskRight} from './exercises.mjs';
export const WORK_ACTIONS=['work-submit','work-seen'];
// Photos of the pupil's notebook. The room keeps them apart from the board, so they are never sent with it.
export const PHOTO_ACTIONS=['work-photo-put','work-photo-read','work-photo-delete'];
const PHOTO_LIFE=90*86400000,PHOTO_SPACE=60*1024*1024;
const MAX_ROWS=100,MAX_NEWS=200,SETTLE=5000;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const err=(message,status=400)=>json({error:message},status);
const account=subject=>'lasting-boards:'+subject;
const word=v=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,80):'';
// The same rule and the same keys as in public/board-pages.js.
const isHomework=name=>/^\s*(домашн|дз(?![а-яіїєґ]))/i.test(name);
const keyOf=(title,block)=>block?.stage?'s:'+block.stage:'n:'+title+'|'+(block?.name||'');
function works(d){
 const out=[];
 d.pages.forEach((objects,page)=>{
  const m=d.lessonV4?.pages?.[page];if(!m||typeof m!=='object'||m.access==='closed')return;
  const title=typeof m.title==='string'?m.title:'';
  for(const b of Array.isArray(m.blocks)?m.blocks:[])if(b&&typeof b.name==='string'&&isHomework(b.name)&&(!b.stage||objects.some(o=>o.lessonStage===b.stage)))out.push({key:keyOf(title,b),page,name:b.name,title,block:b});
  if(isHomework(title)&&objects.length)out.push({key:keyOf(title),page,name:title,title:''});
 });
 return out;
}

// Ready tasks of this homework whose typed answer is wrong, as in public/task-panel.js. Writing by hand is for the teacher to judge.
const belongs=(o,b)=>!b||(b.stage?o.lessonStage===b.stage:o.a?.x>=b.x&&o.a.x<=b.x+b.w&&o.a.y>=b.y&&o.a.y<=b.y+b.h);
const isWrong=o=>isTask(o)&&typeof o.mbTaskReply==='string'&&taskRight(o)===false;
function mistakes(d,{page,block},wrongIn=isWrong){
 const wrong=d.pages[page].filter(o=>wrongIn(o)&&belongs(o,block));
 return [...new Set(wrong.map(o=>missOf({ref:String(o.mbTaskRef||'')})).filter(Boolean))].slice(0,30);
}

/* ---------- Inside the room ---------- */
export const handedView=(s,m)=>{
 const all=s.handed||[],ids=h=>photosOf(s,h.person,h.key).map(p=>p.id);
 return m.role==='owner'?{handed:all.filter(h=>!h.seen).map(({id,key,name,work,title,at,again})=>({id,sid:s.lasting.sid,key,name,work,title,at,...(again?{again}:{})})),handedKeys:[...new Set(all.map(h=>h.key))],
   workPhotos:all.map(h=>({key:h.key,name:h.name,ids:ids(h)})).filter(h=>h.ids.length)}
  :{handed:all.filter(h=>h.person===m.person).map(({key,at,edited})=>({key,at,...(edited?{edited}:{})})),workPhotos:(s.workPhotos||[]).filter(p=>p.person===m.person).map(({id,key})=>({id,key}))};
};
const photosOf=(s,person,key)=>(s.workPhotos||[]).filter(p=>p.person===person&&p.key===key);
// Only the pupil who sent a photo and the teacher, once the homework is handed in, can read it. `write` stores the room and the photo together.
// Returns {answer} to send as it is, or {change} when everybody has to hear of it.
export async function workPhoto(storage,s,member,action,d,raw,now,random){
 if(!s.permanent)return {answer:err('Not a lasting board',409)};
 const owner=member.role==='owner',drop=async gone=>{s.workPhotos=s.workPhotos.filter(p=>!gone.includes(p));await storage.put('room',s);for(const p of gone)await storage.delete('work-photo:'+p.id)};
 if(action==='work-photo-put'){
  if(owner||!member.person)return {answer:err('Participants only',403)};
  const work=typeof d.key==='string'&&works(JSON.parse(veil(raw))).find(w=>w.key===d.key);if(!work)return {answer:err('Homework unavailable',409)};
  if(typeof d.data!=='string'||d.data.length>MAX_PHOTO||!PHOTO.test(d.data))return {answer:err('Invalid photo')};
  if(photosOf(s,member.person,work.key).length>=MAX_PHOTOS)return {answer:err('Photo limit',413)};
  s.workPhotos||=[];
  // Old photos make room for new ones: first by age, then those the teacher has already looked at.
  const gone=s.workPhotos.filter(p=>now-p.at>PHOTO_LIFE);let size=d.data.length+s.workPhotos.filter(p=>!gone.includes(p)).reduce((n,p)=>n+p.n,0);
  for(const p of s.workPhotos)if(size>PHOTO_SPACE&&!gone.includes(p)&&!(p.person===member.person&&p.key===work.key)&&s.handed?.some(h=>h.seen&&h.person===p.person&&h.key===p.key)){gone.push(p);size-=p.n}
  if(size>PHOTO_SPACE)return {answer:err('Photo limit',413)};
  if(gone.length)await drop(gone);
  const id=random().slice(0,24),row=s.handed?.find(h=>h.person===member.person&&h.key===work.key);
  s.workPhotos.push({id,person:member.person,key:work.key,n:d.data.length,at:now});if(row)row.edited=true;
  await storage.put({room:s,['work-photo:'+id]:d.data});return {change:{photo:id}};
 }
 const photo=s.workPhotos?.find(p=>p.id===d.photo&&(owner?s.handed?.some(h=>h.person===p.person&&h.key===p.key):p.person===member.person));
 if(!photo)return {answer:err('Photo unavailable',404)};
 if(action==='work-photo-read')return {answer:json({data:await storage.get('work-photo:'+photo.id)})};
 if(owner)return {answer:err('Participants only',403)};
 await drop([photo]);return {change:{deleted:true}};
}
// Returns an error or what the teacher's own object has to learn.
export function handedChange(s,member,action,d,raw,now,random,ownWrong){
 if(!s.permanent)return {error:err('Not a lasting board',409)};
 const about={subject:s.lasting.subject,sid:s.lasting.sid};
 if(action==='work-seen'){
  if(member.role!=='owner')return {error:err('Owner only',403)};
  const row=s.handed?.find(h=>h.id===d.id);if(!row)return {error:err('Work unavailable',404)};
  row.seen=true;return {push:{...about,seen:row.id}};
 }
 if(member.role==='owner'||!member.person)return {error:err('Participants only',403)};
 const seen=typeof d.key==='string'&&JSON.parse(veil(raw)),work=seen&&works(seen).find(w=>w.key===d.key);
 if(!work)return {error:err('Homework unavailable',409)};
 let row=s.handed?.find(h=>h.person===member.person&&h.key===work.key);
 // On the board of a group a pupil known from «Учні» gets own mistakes, in the chat of their own link.
 // Nobody knows whose the others are, and the same homework from two people means a group as well: its chat does not get the mistakes of one of them.
 const sidOf=id=>s.people?.find(p=>p.id===id)?.sid,pupil=sidOf(member.person);
 const others=(s.handed||[]).filter(h=>h.key===work.key&&h.person!==member.person&&!sidOf(h.person)).map(h=>h.id);
 const wrong=pupil?{pupil,miss:mistakes(seen,work,ownWrong)}:others.length||s.people?.some(p=>p.sid)?{drop:others}:{miss:mistakes(seen,work)};
 // A second press changes nothing; it only repeats a message that may have been lost on the way.
 if(row&&!row.edited)return row.seen?{}:{push:{...about,row:news(s,row),...wrong}};
 // A result that the teacher gave the earlier version is still about this homework.
 const again=!!row,was=row?[...row.was||[],row.id].slice(-5):[];s.handed=(s.handed||[]).filter(h=>h!==row).slice(1-MAX_ROWS);
 row={id:random(),person:member.person,key:work.key,name:member.alias||member.label,work:word(work.name),title:word(work.title),at:now,...(again?{again,was}:{})};
 s.handed.push(row);return {push:{...about,row:news(s,row),...wrong}};
}
const news=(s,{id,person,key,name,work,title,at,again})=>{const photos=photosOf(s,person,key).map(p=>p.id);return {id,name,work,title,at,...(again?{again}:{}),...(photos.length?{photos}:{})}};
// What a pupil changes on the page after handing in may be handed in again. The last touches of a line settle by themselves.
export function handedEdited(s,member,before,after,now){
 const mine=(s.handed||[]).filter(h=>h.person===member.person&&member.person&&!h.edited&&now-h.at>SETTLE);if(!mine.length)return;
 const a=JSON.parse(before),b=JSON.parse(after),was=works(a),is=works(b);
 for(const h of mine){
  const x=was.find(w=>w.key===h.key),y=is.find(w=>w.key===h.key);
  if(x&&y&&JSON.stringify(a.pages[x.page])!==JSON.stringify(b.pages[y.page]))h.edited=true;
 }
}
// Returns the photos that have to go together with the person.
export function handedForget(s,person){
 if(s.handed)s.handed=s.handed.filter(h=>h.person!==person);
 const gone=(s.workPhotos||[]).filter(p=>p.person===person);if(gone.length)s.workPhotos=s.workPhotos.filter(p=>p.person!==person);
 return gone.map(p=>'work-photo:'+p.id);
}

/* ---------- Outside of the room's lock ---------- */
export async function handedFollow(env,answer,inside){
 const {push,...rest}=answer;if(!push)return json(rest);
 if(push.seen){await inside(account(push.subject),'lasting-row-seen',{id:push.seen});return json(rest)}
 const kept=await inside(account(push.subject),'lasting-row-handed',{sid:push.sid,...push.row});
 // The pupil is told only what is true: without this record the teacher would not hear of it.
 if(!kept.ok)return err('Teacher not told',503);
 if((await kept.json()).fresh)try{await remindHanded(env,push.subject,push.sid,push.row)}catch{/* It is in «Учні» all the same. */}
 // Similar tasks will come to the pupil in some days, also when the teacher has no time to grade the work.
 if(push.drop?.length||push.miss?.length)try{await inside('reminders:'+push.subject,'remind-again',push.drop?{drop:push.drop}:{sid:push.pupil||push.sid,id:push.row.id,miss:push.miss})}catch{/* The work is handed in all the same. */}
 return json(rest);
}
export async function handedRequest(d,teacher,inside){
 if(d.action==='lasting-handed')return inside(account(teacher),'lasting-row-news',{});
 if(typeof d.id!=='string'||!/^[a-f0-9]{64}$/.test(d.id))return err('Work unavailable',404);
 if(d.action==='lasting-handed-photo'){
  const found=await inside(account(teacher),'lasting-row-photo',{id:d.id,photo:d.photo});if(!found.ok)return found;
  const {row}=await found.json();return inside(row.room,'work-photo-read',{token:row.token,photo:d.photo});
 }
 const gone=await inside(account(teacher),'lasting-row-seen',{id:d.id});if(!gone.ok)return gone;
 const {row}=await gone.json();
 if(row)await inside(row.room,'work-seen',{token:row.token,id:d.id});
 return json({seen:true});
}

/* ---------- Inside the teacher's storage object ---------- */
export async function handedStorage(storage,action,d){
 const all=await storage.get('handed')||[];
 if(action==='lasting-row-news')return json({handed:all});
 if(action==='lasting-row-photo'){
  const item=all.find(h=>h.id===d.id&&h.photos?.includes(d.photo)),row=item&&await storage.get('board:'+item.sid);return row?json({row}):err('Photo unavailable',404);
 }
 if(action==='lasting-row-seen'){
  const item=all.find(h=>h.id===d.id);if(item)await storage.put('handed',all.filter(h=>h!==item));
  return json({row:item&&await storage.get('board:'+item.sid)||null});
 }
 if(!await storage.get('board:'+d.sid))return err('Board unavailable',404);
 if(all.some(h=>h.id===d.id))return json({fresh:false});
 await storage.put('handed',[...all,d].slice(-MAX_NEWS));return json({fresh:true});
}
export async function handedDrop(storage,sid){
 const all=await storage.get('handed');if(!all)return;
 const rest=all.filter(h=>h.sid!==sid);if(rest.length)await storage.put('handed',rest);else await storage.delete('handed');
}
