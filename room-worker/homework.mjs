// Homework by link. One storage object per homework, one per teacher for the list,
// saved sets and results, and one per parents' link. Answers never leave the server
// before a pupil hands the work in, and the teacher is known only as a hashed subject.
import checker from '../public/task-check.js';
const DAY=86400000,LIFE=90*DAY,RESULT_LIFE=365*DAY,MAX_TASKS=30,MAX_PUPILS=60,MAX_WORKS=200,MAX_SETS=60,MAX_RESULTS=3000;
const PUPIL=['homework-open','homework-join','homework-save','homework-submit','homework-progress'];
const TEACHER=['homework-create','homework-list','homework-report','homework-mark','homework-delete','homework-pupil-delete','homework-set-save','homework-set-read','homework-set-delete','homework-parent'];
export const HOMEWORK_ACTIONS=[...PUPIL,...TEACHER];
export const homeworkBodyLimit=action=>['homework-create','homework-set-save'].includes(action)?120000:['homework-save','homework-submit'].includes(action)?12000:2048;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const err=(message,status=400)=>json({error:message},status);
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),x=>x.toString(16).padStart(2,'0')).join('');
const line=(v,max)=>typeof v==='string'?v.normalize('NFC').trim().replace(/[ \t]+/g,' ').slice(0,max):'';
const pupilName=v=>{const name=line(v,40);return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’ʼ'–-]*$/u.test(name)?name:''};
const nameKey=name=>name.toLocaleLowerCase('uk');

function cleanFigure(fig){
 if(!fig||typeof fig!=='object')return null;
 const part=(list,max,size)=>{
  if(!Array.isArray(list)||list.length>max)throw Error('Invalid picture');
  return list.map(p=>{
   if(!Array.isArray(p)||p.length<size||p.length>size+1)throw Error('Invalid picture');
   const numbers=p.slice(0,4===size?4:2);
   if(!numbers.every(n=>Number.isFinite(n)&&Math.abs(n)<2000))throw Error('Invalid picture');
   if(size===3)return [...numbers,line(String(p[2]),30)];
   return p[4]?[...numbers,1]:numbers;
  });
 };
 return {l:part(fig.l,40,4),e:part(fig.e,12,4),t:part(fig.t,24,3)};
}
function cleanTasks(list){
 if(!Array.isArray(list)||!list.length||list.length>MAX_TASKS)throw Error('Invalid tasks');
 return list.map(t=>{
  const text=typeof t?.text==='string'?t.text.normalize('NFC').trim().slice(0,600):'';if(!text)throw Error('Invalid task');
  const fig=cleanFigure(t.fig),task={text,answer:line(t.answer,160),hint:line(t.hint,300),topic:line(t.topic,80),ref:line(t.ref,120)};
  return fig?{...task,fig}:task;
 });
}
const cleanAnswers=(list,count)=>Array.from({length:count},(_,i)=>line(Array.isArray(list)?list[i]:'',120));
// true, false, null when only a person can judge, '' without an answer.
function mark(task,typed){
 if(!typed)return '';
 if(!task.answer)return null;
 return checker.check(typed,task.answer,task.text);
}
const marksOf=(hw,work)=>hw.tasks.map((_,i)=>typeof work.manual?.[i]==='boolean'?work.manual[i]:work.marks?.[i]===undefined?'':work.marks[i]);
function resultOf(hw,work){
 const marks=marksOf(hw,work),topics={};
 hw.tasks.forEach((t,i)=>{const name=t.topic||'Інші задачі',row=topics[name]??=[0,0];if(marks[i]===true)row[0]++;row[1]++});
 return {id:hw.id,title:hw.title,name:work.name,key:nameKey(work.name),at:work.submitted,right:marks.filter(m=>m===true).length,wait:marks.filter(m=>m===null).length,total:hw.tasks.length,topics};
}
const stub=(env,id)=>env.ROOMS.get(env.ROOMS.idFromName(id));
const inside=(env,id,action,data)=>stub(env,id).fetch('https://room.internal/'+action,{method:'POST',body:JSON.stringify(data)});

// Public requests. `teacher` is the verified subject or null.
export async function homeworkRequest(d,env,teacher){
 const action=d.action,account='homework-list:'+teacher;
 if(TEACHER.includes(action)&&!teacher)return err('Teacher sign-in required',401);
 if(action==='homework-progress'){
  if(!valid(d.token))return err('Link invalid',404);
  const link=await inside(env,'homework-parent:'+d.token,'homework-link-read',{});if(!link.ok)return link;
  const {owner,key}=await link.json();return inside(env,'homework-list:'+owner,'homework-child',{key,token:d.token});
 }
 if(['homework-list','homework-set-read','homework-set-delete'].includes(action))return inside(env,account,action,{set:d.set});
 if(action==='homework-create'||action==='homework-set-save'){
  let tasks;try{tasks=cleanTasks(d.tasks)}catch{return err('Invalid tasks')}
  const title=line(d.title,80)||'Домашня робота',id=random(),now=Date.now();
  if(action==='homework-set-save')return inside(env,account,action,{id,title,tasks,at:now});
  // The list goes first: its limit is checked there, and an unlisted homework could not be deleted.
  const row={id,title,count:tasks.length,created:now,expires:now+LIFE};
  const listed=await inside(env,account,'homework-row',row);if(!listed.ok)return listed;
  const made=await inside(env,'homework:'+id,'homework-store',{...row,owner:teacher,tasks});
  return made.ok?json(row,201):made;
 }
 if(action==='homework-parent'){
  const key=nameKey(line(d.key,40));if(!key)return err('Invalid pupil');
  const token=random(),saved=await inside(env,account,'homework-parent-row',{key,token});if(!saved.ok)return saved;
  const row=await saved.json();if(!row.fresh)return json({token:row.token});
  const made=await inside(env,'homework-parent:'+token,'homework-link-store',{owner:teacher,key});return made.ok?json({token}):made;
 }
 if(action==='homework-pupil-delete'){
  const key=nameKey(line(d.key,40));if(!key)return err('Invalid pupil');
  const gone=await inside(env,account,action,{key});if(!gone.ok)return gone;
  const {works,token}=await gone.json();
  for(const id of works)await inside(env,'homework:'+id,'homework-work-delete',{owner:teacher,key});
  if(token)await inside(env,'homework-parent:'+token,'homework-wipe',{});
  return json({deleted:true});
 }
 if(!valid(d.id))return err('Homework unavailable',404);
 if(action==='homework-delete'){
  const gone=await inside(env,'homework:'+d.id,action,{owner:teacher});
  if(!gone.ok&&gone.status!==404)return gone;
  return inside(env,account,'homework-row-delete',{id:d.id});
 }
 const response=await inside(env,'homework:'+d.id,action,{owner:teacher,pupil:d.pupil,token:d.token,name:d.name,answers:d.answers,task:d.task,ok:d.ok});
 if(!response.ok||!['homework-submit','homework-mark','homework-join'].includes(action))return response;
 // Results go to the teacher's list outside of the homework's own lock.
 const {push,...rest}=await response.json();
 if(push)await inside(env,'homework-list:'+push.owner,'homework-result',push);
 return json(rest);
}
// Everything a teacher stored is removed together with the account.
export async function homeworkWipe(env,teacher){
 const response=await inside(env,'homework-list:'+teacher,'homework-forget',{});if(!response.ok)return false;
 const {works,parents}=await response.json();
 for(const id of works)await inside(env,'homework:'+id,'homework-wipe',{});
 for(const token of parents)await inside(env,'homework-parent:'+token,'homework-wipe',{});
 return true;
}

/* ---------- Inside a storage object ---------- */
export async function homeworkAlarm(storage){
 const hw=await storage.get('homework');if(!hw)return false;
 if(Date.now()<hw.expires)await storage.setAlarm(hw.expires);else{await storage.deleteAll();await storage.deleteAlarm()}
 return true;
}
const rows=async(storage,prefix)=>[...(await storage.list({prefix})).values()];
export async function homeworkStorage(storage,action,d,allow){
 if(action==='homework-wipe'){await storage.deleteAll();await storage.deleteAlarm();return json({deleted:true})}
 if(action==='homework-link-store'){await storage.put('homework-link',{owner:d.owner,key:d.key});return json({saved:true})}
 if(action==='homework-link-read'){const link=await storage.get('homework-link');return link?json(link):err('Link invalid',404)}
 if(['homework-row','homework-row-delete','homework-list','homework-result','homework-child','homework-parent-row','homework-pupil-delete','homework-set-save','homework-set-read','homework-set-delete','homework-forget'].includes(action))return accountStorage(storage,action,d);

 const now=Date.now();let hw=await storage.get('homework');
 if(action==='homework-store'){
  if(hw)return err('Homework exists',409);
  await storage.setAlarm(d.expires);await storage.put('homework',{id:d.id,title:d.title,owner:d.owner,created:d.created,expires:d.expires,tasks:d.tasks});return json({created:true},201);
 }
 if(!hw||now>=hw.expires)return err('Homework unavailable',404);
 if(['homework-report','homework-mark','homework-delete','homework-work-delete'].includes(action)){
  if(d.owner!==hw.owner)return err('Homework unavailable',404);
  const works=await rows(storage,'work:');
  if(action==='homework-delete'){await storage.deleteAll();await storage.deleteAlarm();return json({deleted:true})}
  if(action==='homework-work-delete'){for(const w of works)if(nameKey(w.name)===d.key)await storage.delete('work:'+w.id);return json({deleted:true})}
  if(action==='homework-report')return json({id:hw.id,title:hw.title,created:hw.created,expires:hw.expires,tasks:hw.tasks,
   works:works.sort((a,b)=>a.name.localeCompare(b.name,'uk')).map(w=>({id:w.id,name:w.name,submitted:w.submitted||0,tries:w.tries||0,answers:w.submitted?w.sent:[],marks:w.submitted?marksOf(hw,w):[],filled:w.answers.filter(Boolean).length}))});
  const work=works.find(w=>w.id===d.pupil);
  if(!work?.submitted||!Number.isInteger(d.task)||!hw.tasks[d.task]||typeof d.ok!=='boolean')return err('Invalid mark');
  work.manual={...work.manual,[d.task]:d.ok};await storage.put('work:'+work.id,work);
  return json({marks:marksOf(hw,work),push:{owner:hw.owner,...resultOf(hw,work)}});
 }
 const open=work=>({id:hw.id,title:hw.title,expires:hw.expires,tasks:hw.tasks.map(({text,hint,fig,ref})=>({text,hint,...(fig?{fig}:{}),...(ref?{ref}:{})})),
  ...(work?{name:work.name,answers:work.answers,submitted:work.submitted||0,tries:work.tries||0,sent:work.sent||[],marks:work.submitted?marksOf(hw,work):[]}:{})});
 if(!allow(valid(d.pupil)?d.pupil:'guest'))return err('Too many requests',429);
 if(action==='homework-join'){
  const name=pupilName(d.name);if(!name)return err('Invalid name');
  const works=await rows(storage,'work:');
  if(works.some(w=>nameKey(w.name)===nameKey(name)))return err('Name taken',409);
  if(works.length>=MAX_PUPILS)return err('Homework is full',429);
  const token=random(),work={id:random(),auth:await hash(token),name,joined:now,answers:cleanAnswers([],hw.tasks.length)};
  await storage.put('work:'+work.id,work);return json({pupil:work.id,token,...open(work)});
 }
 let work=null;
 if(d.pupil!==undefined||d.token!==undefined){
  work=valid(d.pupil)&&valid(d.token)?await storage.get('work:'+d.pupil):null;
  if(!work||work.auth!==await hash(d.token))return err('Work unavailable',403);
 }
 if(action==='homework-open')return json(open(work));
 if(!work)return err('Work unavailable',403);
 work.answers=cleanAnswers(d.answers,hw.tasks.length);
 if(action==='homework-save'){await storage.put('work:'+work.id,work);return json({saved:true})}
 // Handing in: a changed answer loses the teacher's manual mark.
 const before=work.sent||[];
 work.manual=Object.fromEntries(Object.entries(work.manual||{}).filter(([i])=>before[i]===work.answers[i]));
 work.sent=work.answers.slice();work.marks=hw.tasks.map((t,i)=>mark(t,work.sent[i]));work.submitted=now;work.tries=(work.tries||0)+1;
 await storage.put('work:'+work.id,work);
 return json({...open(work),push:{owner:hw.owner,...resultOf(hw,work)}});
}
async function accountStorage(storage,action,d){
 const now=Date.now();
 if(action==='homework-row'){
  let list=await rows(storage,'hw:');
  for(const row of list)if(row.expires<=now)await storage.delete('hw:'+row.id);
  list=list.filter(r=>r.expires>now);if(list.length>=MAX_WORKS)return err('Homework limit',429);
  await storage.put('hw:'+d.id,d);return json({saved:true});
 }
 if(action==='homework-row-delete'){await storage.delete('hw:'+d.id);return json({deleted:true})}
 if(action==='homework-result'){
  const {owner,...result}=d;
  // A result that arrives after the account was erased must not bring the list back.
  if(!await storage.get('hw:'+d.id))return json({saved:false});
  const old=await storage.list({prefix:'result:'});
  for(const [k,r] of old)if(r.at<now-RESULT_LIFE)await storage.delete(k);
  if(old.size>=MAX_RESULTS)return err('Result limit',429);
  await storage.put('result:'+d.id+':'+d.key,result);return json({saved:true});
 }
 if(action==='homework-set-save'){
  if((await rows(storage,'set:')).length>=MAX_SETS)return err('Set limit',429);
  await storage.put('set:'+d.id,{id:d.id,title:d.title,at:d.at,tasks:d.tasks});return json({id:d.id},201);
 }
 if(action==='homework-set-read'){const set=valid(d.set)&&await storage.get('set:'+d.set);return set?json(set):err('Set unavailable',404)}
 if(action==='homework-set-delete'){if(valid(d.set))await storage.delete('set:'+d.set);return json({deleted:true})}
 const results=(await rows(storage,'result:')).sort((a,b)=>b.at-a.at);
 const summary=(list,name)=>{
  const topics={};for(const r of list)for(const [topic,[right,total]] of Object.entries(r.topics)){const row=topics[topic]??=[0,0];row[0]+=right;row[1]+=total}
  return {name,topics,works:list.map(({id,title,at,right,wait,total})=>({id,title,at,right,wait,total}))};
 };
 if(action==='homework-parent-row'){
  if(!results.some(r=>r.key===d.key))return err('Invalid pupil',404);
  const old=await storage.get('parent:'+d.key);if(old)return json({token:old,fresh:false});
  await storage.put('parent:'+d.key,d.token);return json({token:d.token,fresh:true});
 }
 if(action==='homework-child'){
  const list=results.filter(r=>r.key===d.key);
  if(await storage.get('parent:'+d.key)!==d.token||!list.length)return err('Link invalid',404);
  const {name,topics,works}=summary(list,list[0].name);return json({name,topics,works:works.map(({id,...w})=>w)});
 }
 if(action==='homework-pupil-delete'){
  const works=(await rows(storage,'hw:')).map(r=>r.id),token=await storage.get('parent:'+d.key)||null;
  for(const r of results)if(r.key===d.key)await storage.delete('result:'+r.id+':'+r.key);
  await storage.delete('parent:'+d.key);return json({works,token});
 }
 if(action==='homework-forget'){
  const answer={works:(await rows(storage,'hw:')).map(r=>r.id),parents:await rows(storage,'parent:')};
  await storage.deleteAll();return json(answer);
 }
 // homework-list
 const pupils=new Map();for(const r of results){if(!pupils.has(r.key))pupils.set(r.key,[]);pupils.get(r.key).push(r)}
 return json({
  works:(await rows(storage,'hw:')).filter(r=>r.expires>now).sort((a,b)=>b.created-a.created).map(r=>{const mine=results.filter(x=>x.id===r.id);return {...r,submitted:mine.length,wait:mine.reduce((n,x)=>n+x.wait,0)}}),
  sets:(await rows(storage,'set:')).sort((a,b)=>b.at-a.at).map(s=>({id:s.id,title:s.title,count:s.tasks.length})),
  pupils:[...pupils].map(([key,list])=>({key,...summary(list,list[0].name)})).sort((a,b)=>a.name.localeCompare(b.name,'uk'))
 });
}
