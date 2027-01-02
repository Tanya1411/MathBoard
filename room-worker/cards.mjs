// What a pupil knows of the flash cards. One storage object per personal link holds the progress, one per teacher the
// links of every entry of their private list. The entry is a random id, as on lasting boards. A name is kept only for
// a pupil who opened the cards on a lasting board: it is the one they go by there, because a board may belong to a group.
// The plain page /kartky has no link and never calls the server.
import cards from '../public/flash-cards.js';
export const CARD_ACTIONS=['cards-link','cards-read','cards-drop','cards-sync','cards-mine'];
export const cardsBodyLimit=action=>action==='cards-sync'?8000:2048;
const MAX_ENTRIES=300,MAX_ROWS=30;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const err=(message,status=400)=>json({error:message},status);
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const validSid=v=>typeof v==='string'&&/^[A-Za-z0-9][\w-]{0,63}$/.test(v);
const account=subject=>'cards:'+subject,holder=key=>'cards-key:'+key;

// `inside(id,action,data)` calls a storage object. `teacher` is the verified subject or null.
export async function cardsRequest(d,teacher,inside){
 if(d.action==='cards-sync')return valid(d.key)?inside(holder(d.key),'cards-key-sync',{key:d.key,cards:d.cards}):err('Link invalid',404);
 if(d.action==='cards-mine'){
  if(!valid(d.room))return err('Invalid room request');
  const who=await inside(d.room,'cards-member',{token:d.token});if(!who.ok)return who;
  const {subject,...person}=await who.json();return open(subject,person,inside);
 }
 if(!teacher)return err('Teacher sign-in required',401);
 if(!validSid(d.sid))return err('Invalid pupil');
 if(d.action==='cards-link')return open(teacher,{sid:d.sid},inside);
 if(d.action==='cards-drop')return d.id===undefined||valid(d.id)?drop(teacher,{sid:d.sid,id:d.id},inside):err('Invalid progress');
 const list=await inside(account(teacher),'cards-list',{sid:d.sid});if(!list.ok)return list;
 const rows=await Promise.all((await list.json()).rows.map(async({id,key,name})=>{
  const kept=await inside(holder(key),'cards-key-read');return {id,name:name||'',...(kept.ok?await kept.json():{cards:{}})};
 }));
 return json({rows});
}
// For the bot: the key of a pupil's own progress and how many cards are due today. Null when there is nothing to repeat.
// Of several rows the one behind the personal link is meant, because the message opens the same link.
export async function cardsToday(subject,sid,inside){
 const list=await inside(account(subject),'cards-list',{sid});if(!list.ok)throw Error('Cards unavailable');
 const row=(await list.json()).rows.find(r=>r.main);if(!row)return null;
 const kept=await inside(holder(row.key),'cards-key-read');if(kept.status===404)return null;if(!kept.ok)throw Error('Cards unavailable');
 const count=cards.daily((await kept.json()).cards).length;return count?{key:row.key,count}:null;
}
// Repeated on every opening, so an interrupted creation is completed by the next one.
async function open(subject,who,inside){
 const row=await inside(account(subject),'cards-open',who);if(!row.ok)return row;
 const {key}=await row.json(),made=await inside(holder(key),'cards-key-make');return made.ok?json({key}):made;
}
// The progress goes first: what is still listed can be removed again.
async function drop(subject,what,inside){
 const list=await inside(account(subject),'cards-list',what);if(!list.ok)return list;
 for(const {key} of (await list.json()).rows){const gone=await inside(holder(key),'cards-key-wipe');if(!gone.ok)return gone}
 return inside(account(subject),'cards-forget',what);
}
export const cardsWipe=async(subject,inside)=>(await drop(subject,{},inside)).ok;

/* ---------- Inside a storage object ---------- */
const same=(a,b)=>!!a&&!!b&&a.toLocaleLowerCase('uk')===b.toLocaleLowerCase('uk');
export async function cardsStorage(storage,action,d,allow){
 if(action==='cards-key-wipe'){await storage.deleteAll();return json({deleted:true})}
 if(action==='cards-key-make'){if(!await storage.get('progress'))await storage.put('progress',{});return json({ready:true})}
 if(action==='cards-key-read'||action==='cards-key-sync'){
  const old=await storage.get('progress');if(!old)return err('Link unavailable',404);
  if(action==='cards-key-read')return json({cards:old});
  if(!allow(d.key))return err('Too many requests',429);
  const next=cards.merge(old,cards.records(d.cards,Date.now()));
  if(JSON.stringify(next)!==JSON.stringify(old))await storage.put('progress',next);
  return json({cards:next});
 }
 if(action==='cards-list'||action==='cards-forget'){
  const all=d.sid===undefined?await storage.list({prefix:'entry:'}):new Map([['entry:'+d.sid,await storage.get('entry:'+d.sid)||[]]]);
  const chosen=row=>d.id===undefined||row.id===d.id;
  if(action==='cards-list')return json({rows:[...all.values()].flat().filter(chosen)});
  for(const [name,rows] of all){const rest=rows.filter(row=>!chosen(row));if(rest.length)await storage.put(name,rest);else await storage.delete(name)}
  return json({deleted:true});
 }
 // cards-open. The personal link and the first pupil on the board share one progress: usually that is one person.
 // Anybody else on the same board gets their own. A new sign-in under the same name is the same pupil.
 const at='entry:'+d.sid,rows=await storage.get(at);
 if(!rows&&(await storage.list({prefix:'entry:',limit:MAX_ENTRIES})).size>=MAX_ENTRIES)return err('Card progress limit',429);
 const list=rows||[],main=list.find(r=>r.main);
 let row=d.person?list.find(r=>r.people.includes(d.person))||list.find(r=>same(r.name,d.name))||(main&&!main.people.length?main:null):main;
 if(!row){
  if(list.length>=MAX_ROWS)return err('Card progress limit',429);
  row={id:random(),key:random(),name:'',people:[],...(main?{}:{main:true})};list.push(row);
 }
 if(d.person){if(!row.people.includes(d.person))row.people=[...row.people,d.person].slice(-10);row.name=d.name}
 await storage.put(at,list);return json({key:row.key});
}
