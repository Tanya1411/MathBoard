// Who answered an exercise on a lasting board. On the board of a group the object itself keeps one answer for everybody,
// so the room remembers the first answer of each person: a warm-up needs the weak topics of one pupil.
// Only the answer is kept here. Which line is wrong and which topic it is, the teacher's page knows (public/board-pages.js).
// Kept apart from the room's own record, which is written with every step: { person: { exercise: [answer, at, open] } }.
import checker from '../public/task-check.js';
const STORE='exercise-answers',TASKS='task-answers',MAX_EACH=200;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const KINDS={
 'find-error':{task:'errorTask',given:o=>o.errorPicks?.length>0,
  // The line this person tapped first.
  answer:(a,b)=>Array.isArray(b.errorPicks)?b.errorPicks.find(n=>Number.isInteger(n)&&!a?.errorPicks?.includes?.(n)):undefined},
 'order-steps':{task:'orderTask',given:o=>o.orderTouched===true||o.orderChecked===true,
  // Whether the order this person checked was right. `orderMissed` tells of a wrong one that is corrected already.
  answer:(a,b)=>{
   if(b.orderMissed===true&&a?.orderMissed!==true)return false;
   if(b.orderChecked!==true||!Array.isArray(b.orderRows)||a?.orderChecked===true&&JSON.stringify(a.orderRows)===JSON.stringify(b.orderRows))return undefined;
   return b.orderRows.every((n,i)=>n===i+1);
  }}
};
// The same key as in public/board-pages.js. The name of the exercise outlives a lesson updated from its file, a number does not.
const keyOf=o=>{const k=o?.type==='model'&&Object.hasOwn(KINDS,o.kind)&&KINDS[o.kind];return k?o.kind+':'+(typeof o[k.task]==='string'&&o[k.task].length<=64?o[k.task]:'#'+o._id):''};
const has=raw=>raw.includes('"find-error"')||raw.includes('"order-steps"');
const exercises=raw=>JSON.parse(raw).pages.flat().filter(keyOf);

// What one saved change of the board adds. Returns what to store together with the board, or nothing.
export async function exercisesNoted(storage,member,before,after,now){
 const owner=member.role==='owner';
 if(!owner&&!member.person||!has(owner?before:after))return {};
 const all=await storage.get(STORE);if(owner&&!all)return {};
 const was=exercises(before),is=exercises(after);
 if(owner){
  // The teacher started an exercise again or took it away: the next answer of each person is a new one.
  const given=list=>new Set(list.filter(o=>KINDS[o.kind].given(o)).map(keyOf)),left=given(is),again=[...given(was)].filter(key=>!left.has(key));
  let changed=false;for(const rows of Object.values(all))for(const key of again)if(rows[key]?.[2]){rows[key][2]=0;changed=true}
  return changed?{[STORE]:all}:{};
 }
 const old=new Map(was.map(o=>[o._id,o])),found=is.map(o=>[keyOf(o),KINDS[o.kind].answer(old.get(o._id),o)]).filter(([,v])=>v!==undefined);if(!found.length)return {};
 const next=all||{},rows=next[member.person]||={};let changed=false;
 // The first answer counts, as on the board of one pupil; a mistake in the order of lines stays after it is corrected.
 for(const [key,answer] of found){
  const row=rows[key];if(row?.[2]&&!(row[0]===true&&answer===false))continue;
  rows[key]=[answer,now,1];changed=true;
 }
 const keys=Object.keys(rows);if(keys.length>MAX_EACH)for(const key of keys.sort((a,b)=>rows[a][1]-rows[b][1]).slice(0,keys.length-MAX_EACH))delete rows[key];
 return changed?{[STORE]:next}:{};
}
/* ---------- Ready tasks with a typed answer ---------- */
// The task keeps one answer for everybody too. Here is whether the last answer typed by each person was right:
// { person: { task: [right, at] } }. Homework handed in on the board of a group returns to a pupil only own mistakes.
const show=v=>{try{return new TextDecoder().decode(Uint8Array.from(atob(v),c=>c.charCodeAt(0)))}catch{return ''}};
const plain=o=>o.text.replace(/^\d+\. /,'');
export const isTask=o=>!!o?.mbTask&&typeof o.text==='string'&&typeof o.mbTaskKey==='string';
// Numbers of objects change when a lesson is updated from its file, the task itself does not.
const taskKey=o=>[String(o.mbTaskRef||''),o.mbTaskKey.slice(0,80),plain(o).slice(0,80)].join('|');
export const taskRight=o=>checker.check(o.mbTaskReply,show(o.mbTaskKey),plain(o));
const typed=raw=>(raw.match(/"mbTaskReply":"(?:[^"\\]|\\.)*"/g)||[]).join();
const replies=raw=>new Map(JSON.parse(raw).pages.flat().filter(isTask).map(o=>[o._id,o]));
export async function tasksNoted(storage,member,before,after,now){
 const owner=member.role==='owner';
 if(!owner&&!member.person||typed(before)===typed(after))return {};
 const all=await storage.get(TASKS)||{},was=replies(before);let changed=false;
 for(const [id,o] of replies(after)){
  const reply=typeof o.mbTaskReply==='string'?o.mbTaskReply:'';if(reply===(was.get(id)?.mbTaskReply||''))continue;
  const key=taskKey(o);
  // The teacher cleared the answer: everybody starts this task again.
  if(owner){if(!reply)for(const rows of Object.values(all))if(rows[key]){delete rows[key];changed=true}continue}
  const rows=all[member.person]||={};changed=true;
  if(reply)rows[key]=[taskRight(o),now];else delete rows[key];
 }
 for(const rows of Object.values(all)){const keys=Object.keys(rows);if(keys.length>MAX_EACH)for(const key of keys.sort((a,b)=>rows[a][1]-rows[b][1]).slice(0,keys.length-MAX_EACH))delete rows[key]}
 return changed?{[TASKS]:all}:{};
}
// Tells of a task whether the last answer of this person was wrong.
export async function tasksWrong(storage,person){
 const rows=(await storage.get(TASKS))?.[person]||{};return o=>isTask(o)&&rows[taskKey(o)]?.[0]===false;
}

// For the teacher: answers under the names that people go by on this board, and which homework every handed-in work is,
// so that the map of progress does not count tasks both by the board and by the teacher's grade.
export async function exerciseList(storage,s){
 const all=await storage.get(STORE)||{};
 return json({handed:(s.handed||[]).map(({id,key,was})=>({key,ids:[...was||[],id]})),people:(s.people||[]).filter(p=>p.approved&&all[p.id]).map(p=>({name:p.name,answers:Object.fromEntries(Object.entries(all[p.id]).map(([key,[answer,at]])=>[key,[answer,at]]))}))});
}
export async function exercisesForget(storage,person){
 for(const store of [STORE,TASKS]){const all=await storage.get(store);if(all?.[person]){delete all[person];await storage.put(store,all)}}
}
