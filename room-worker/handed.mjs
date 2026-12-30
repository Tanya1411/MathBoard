// Homework on a lasting board: a pupil says that it is done, and the teacher hears about it.
// The room keeps who handed in what. The teacher's own object keeps what they have not looked at yet, so «Учні» shows
// it on any board, and Telegram brings it at once to a teacher who has connected the bot.
// The name is the one the pupil goes by on this board; the teacher's private list never takes part.
import {veil} from './pages.mjs';
import {remindHanded} from './remind.mjs';
export const WORK_ACTIONS=['work-submit','work-seen'];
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
  for(const b of Array.isArray(m.blocks)?m.blocks:[])if(b&&typeof b.name==='string'&&isHomework(b.name)&&(!b.stage||objects.some(o=>o.lessonStage===b.stage)))out.push({key:keyOf(title,b),page,name:b.name,title});
  if(isHomework(title)&&objects.length)out.push({key:keyOf(title),page,name:title,title:''});
 });
 return out;
}

/* ---------- Inside the room ---------- */
export const handedView=(s,m)=>{
 const all=s.handed||[];
 return m.role==='owner'?{handed:all.filter(h=>!h.seen).map(({id,key,name,work,title,at,again})=>({id,key,name,work,title,at,...(again?{again}:{})})),handedKeys:[...new Set(all.map(h=>h.key))]}
  :{handed:all.filter(h=>h.person===m.person).map(({key,at,edited})=>({key,at,...(edited?{edited}:{})}))};
};
// Returns an error or what the teacher's own object has to learn.
export function handedChange(s,member,action,d,raw,now,random){
 if(!s.permanent)return {error:err('Not a lasting board',409)};
 const about={subject:s.lasting.subject,sid:s.lasting.sid};
 if(action==='work-seen'){
  if(member.role!=='owner')return {error:err('Owner only',403)};
  const row=s.handed?.find(h=>h.id===d.id);if(!row)return {error:err('Work unavailable',404)};
  row.seen=true;return {push:{...about,seen:row.id}};
 }
 if(member.role==='owner'||!member.person)return {error:err('Participants only',403)};
 const work=typeof d.key==='string'&&works(JSON.parse(veil(raw))).find(w=>w.key===d.key);
 if(!work)return {error:err('Homework unavailable',409)};
 let row=s.handed?.find(h=>h.person===member.person&&h.key===work.key);
 // A second press changes nothing; it only repeats a message that may have been lost on the way.
 if(row&&!row.edited)return row.seen?{}:{push:{...about,row:news(row)}};
 const again=!!row;s.handed=(s.handed||[]).filter(h=>h!==row).slice(1-MAX_ROWS);
 row={id:random(),person:member.person,key:work.key,name:member.alias||member.label,work:word(work.name),title:word(work.title),at:now,...(again?{again}:{})};
 s.handed.push(row);return {push:{...about,row:news(row)}};
}
const news=({id,name,work,title,at,again})=>({id,name,work,title,at,...(again?{again}:{})});
// What a pupil changes on the page after handing in may be handed in again. The last touches of a line settle by themselves.
export function handedEdited(s,member,before,after,now){
 const mine=(s.handed||[]).filter(h=>h.person===member.person&&member.person&&!h.edited&&now-h.at>SETTLE);if(!mine.length)return;
 const a=JSON.parse(before),b=JSON.parse(after),was=works(a),is=works(b);
 for(const h of mine){
  const x=was.find(w=>w.key===h.key),y=is.find(w=>w.key===h.key);
  if(x&&y&&JSON.stringify(a.pages[x.page])!==JSON.stringify(b.pages[y.page]))h.edited=true;
 }
}
export const handedForget=(s,person)=>{if(s.handed)s.handed=s.handed.filter(h=>h.person!==person)};

/* ---------- Outside of the room's lock ---------- */
export async function handedFollow(env,answer,inside){
 const {push,...rest}=answer;if(!push)return json(rest);
 if(push.seen){await inside(account(push.subject),'lasting-row-seen',{id:push.seen});return json(rest)}
 const kept=await inside(account(push.subject),'lasting-row-handed',{sid:push.sid,...push.row});
 // The pupil is told only what is true: without this record the teacher would not hear of it.
 if(!kept.ok)return err('Teacher not told',503);
 if((await kept.json()).fresh)try{await remindHanded(env,push.subject,push.sid,push.row)}catch{/* It is in «Учні» all the same. */}
 return json(rest);
}
export async function handedRequest(d,teacher,inside){
 if(d.action==='lasting-handed')return inside(account(teacher),'lasting-row-news',{});
 if(typeof d.id!=='string'||!/^[a-f0-9]{64}$/.test(d.id))return err('Work unavailable',404);
 const gone=await inside(account(teacher),'lasting-row-seen',{id:d.id});if(!gone.ok)return gone;
 const {row}=await gone.json();
 if(row)await inside(row.room,'work-seen',{token:row.token,id:d.id});
 return json({seen:true});
}

/* ---------- Inside the teacher's storage object ---------- */
export async function handedStorage(storage,action,d){
 const all=await storage.get('handed')||[];
 if(action==='lasting-row-news')return json({handed:all});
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
