// Homework by link. One storage object per homework, one per teacher for the list,
// saved sets and results, and one per parents' link. Answers never leave the server
// before a pupil hands the work in, and the teacher is known only as a hashed subject.
import checker from '../public/task-check.js';
import nmt from '../public/nmt-score.js';
import {missOf} from './again.mjs';
const DAY=86400000,MAX_VARIANTS=4,MAX_TYPES=15,LIFE=90*DAY,RESULT_LIFE=365*DAY,MAX_TASKS=30,MAX_PUPILS=60,MAX_WORKS=200,AGAIN_LIFE=14*DAY,MAX_AGAIN=400,MAX_SETS=60,MAX_RESULTS=3000;
// Photos of a notebook: in the homework's own object, so they are deleted with it. Only the teacher and the pupil who sent one can read it.
export const MAX_PHOTO=900000,MAX_PHOTOS=6;
const MAX_PHOTO_SPACE=40*1024*1024;
export const PHOTO=/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/;
// A mock НМТ ends by the server's clock. The extra minute lets the page send the last answers.
const EXAM=nmt.minutes*60000,GRACE=60000;
const PUPIL=['homework-open','homework-join','homework-save','homework-submit','homework-progress','homework-photo-read','homework-photo-delete'];
const TEACHER=['homework-create','homework-list','homework-report','homework-mark','homework-delete','homework-pupil-delete','homework-set-save','homework-set-read','homework-set-delete','homework-parent','homework-grade'];
export const HOMEWORK_ACTIONS=[...PUPIL,...TEACHER];
export const homeworkBodyLimit=action=>['homework-create','homework-set-save'].includes(action)?120000:['homework-save','homework-submit'].includes(action)?12000:2048;
// A photo is large, so it goes to its homework unread, like the photos of a board.
export async function homeworkPhoto(req,env,id){
 const limit=MAX_PHOTO+1024;if(Number(req.headers.get('content-length')||0)>limit)return err('Photo too large',413);
 const body=await req.arrayBuffer();if(body.byteLength>limit)return err('Photo too large',413);
 return stub(env,'homework:'+id).fetch('https://room.internal/homework-photo-put',{method:'POST',body});
}
const GRADED='Домашнє, оцінене вчителем';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const err=(message,status=400)=>json({error:message},status);
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
// Set by the bot's link: which connected pupil opened it. Only the reminders of the teacher can tell who that is.
// A link sent to one chat of a group begins with «g». It may be passed on to a classmate, so only the first work is its own.
const validFrom=v=>typeof v==='string'&&/^g?[a-f0-9]{12}$/.test(v);
const fromOf=(v,works)=>validFrom(v)&&!(v.startsWith('g')&&works.some(w=>w.from===v))?{from:v}:{};
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),x=>x.toString(16).padStart(2,'0')).join('');
const line=(v,max)=>typeof v==='string'?v.normalize('NFC').trim().replace(/[ \t]+/g,' ').slice(0,max):'';
const pupilName=v=>{const name=line(v,40);return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’ʼ'–-]*$/u.test(name)?name:''};
const nameKey=name=>name.toLocaleLowerCase('uk');

function cleanTopics(v){
 const list=v&&typeof v==='object'&&!Array.isArray(v)?Object.entries(v):[];if(!list.length||list.length>10)return null;
 const out={};
 for(const [topic,row] of list){
  const name=line(topic,80);if(!name||name==='__proto__'||!Array.isArray(row)||row.length!==2)return null;
  const [right,total]=row;if(!Number.isInteger(right)||!Number.isInteger(total)||total<1||total>1000||right<0||right>total)return null;
  out[name]=[right,total];
 }
 return out;
}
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
// The whole paper or nothing: 22 tasks of the three forms, each with a key that can be checked.
function cleanExam(list){
 if(!Array.isArray(list)||list.length!==nmt.count)throw Error('Invalid exam');
 const part=(v,size)=>{const out=Array.isArray(v)?v.map(x=>line(x,120)):[];if(out.length!==size||out.some(x=>!x))throw Error('Invalid exam');return out};
 const tasks=cleanTasks(list).map((task,i)=>{
  const {kind,options,rows,answer}=list[i],key=nmt.clean(kind,answer);if(!key||key.includes('-')&&kind==='match')throw Error('Invalid exam');
  return {...task,answer:key,kind,...(kind==='short'?{}:{options:part(options,5)}),...(kind==='match'?{rows:part(rows,3)}:{})};
 });
 if(tasks.reduce((n,t)=>n+nmt.worth(t.kind),0)!==nmt.total)throw Error('Invalid exam');
 return tasks;
}
// A test: every variant has the same number of tasks in the same order of types.
function cleanVariants(list){
 if(!Array.isArray(list)||list.length<2||list.length>MAX_VARIANTS)throw Error('Invalid variants');
 const out=list.map(cleanTasks);if(out[0].length>MAX_TYPES||out.some(v=>v.length!==out[0].length))throw Error('Invalid variants');
 return out;
}
// The tasks that this pupil has. Everybody has the same ones, unless it is a test in variants.
const tasksOf=(hw,work)=>hw.variants?hw.variants[work.variant]:hw.tasks;
const cleanAnswers=(list,tasks)=>tasks.map((t,i)=>{const v=line(Array.isArray(list)?list[i]:'',120);return t.kind?nmt.clean(t.kind,v):v});
const pointsOf=(hw,work)=>hw.tasks.map((t,i)=>nmt.points(t.kind,t.answer,work.sent?.[i]));
// true, false, null when only a person can judge, '' without an answer.
function mark(task,typed){
 if(!typed)return '';
 if(!task.answer)return null;
 if(task.kind)return nmt.points(task.kind,task.answer,typed)===nmt.worth(task.kind);
 return checker.check(typed,task.answer,task.text);
}
const marksOf=(hw,work)=>tasksOf(hw,work).map((_,i)=>typeof work.manual?.[i]==='boolean'?work.manual[i]:work.marks?.[i]===undefined?'':work.marks[i]);
// A mistake counts even if it was corrected on the next try; an empty answer only while it stays empty.
function missesOf(hw,work){
 const marks=marksOf(hw,work);
 return [...new Set(tasksOf(hw,work).filter((_,i)=>marks[i]===''||work.missed?.includes(i)).map(missOf).filter(Boolean))];
}
function resultOf(hw,work){
 const marks=marksOf(hw,work),topics={},at={id:hw.id,title:hw.title,name:work.name,key:nameKey(work.name),at:work.submitted,...(work.from?{again:{id:work.id,from:work.from,miss:missesOf(hw,work)}}:{})};
 if(hw.exam){
  const points=pointsOf(hw,work);
  hw.tasks.forEach((t,i)=>{const row=topics[t.topic||'Інші задачі']??=[0,0];row[0]+=points[i];row[1]+=nmt.worth(t.kind)});
  return {...at,exam:true,right:points.reduce((n,p)=>n+p,0),wait:0,total:nmt.total,topics};
 }
 // What still waits for the teacher is neither right nor wrong.
 tasksOf(hw,work).forEach((t,i)=>{if(marks[i]===null)return;const name=t.topic||'Інші задачі',row=topics[name]??=[0,0];if(marks[i]===true)row[0]++;row[1]++});
 return {...at,right:marks.filter(m=>m===true).length,wait:marks.filter(m=>m===null).length,total:marks.length,topics};
}
const stub=(env,id)=>env.ROOMS.get(env.ROOMS.idFromName(id));
const inside=(env,id,action,data)=>stub(env,id).fetch('https://room.internal/'+action,{method:'POST',body:JSON.stringify(data)});

// Public requests. `teacher` is the verified subject or null.
export async function homeworkRequest(d,env,teacher,plan){
 const action=d.action,account='homework-list:'+teacher;
 if(TEACHER.includes(action)&&!teacher)return err('Teacher sign-in required',401);
 if(action==='homework-progress'){
  if(!valid(d.token))return err('Link invalid',404);
  const link=await inside(env,'homework-parent:'+d.token,'homework-link-read',{});if(!link.ok)return link;
  const {owner,key}=await link.json();return inside(env,'homework-list:'+owner,'homework-child',{key,token:d.token});
 }
 if(['homework-list','homework-set-read','homework-set-delete'].includes(action))return inside(env,account,action,{set:d.set});
 if(action==='homework-create'||action==='homework-set-save'){
  const exam=d.exam===true&&action==='homework-create';
  let tasks,variants;try{if(!exam&&d.variants!==undefined&&action==='homework-create')[tasks]=variants=cleanVariants(d.variants);else tasks=exam?cleanExam(d.tasks):cleanTasks(d.tasks)}catch{return err('Invalid tasks')}
  const title=line(d.title,80)||'Домашня робота',id=random(),now=Date.now();
  if(action==='homework-set-save')return inside(env,account,action,{id,title,tasks,at:now});
  // The list goes first: its limit is checked there, and an unlisted homework could not be deleted.
  const row={id,title,count:tasks.length,created:now,expires:now+LIFE,...(exam?{exam}:{}),...(variants?{variants:variants.length}:{})};
  const what=exam?'exam':'homework',taken=await plan.take(env,teacher,what);if(taken.refusal)return taken.refusal;
  const listed=await inside(env,account,'homework-row',row),made=listed.ok?await inside(env,'homework:'+id,'homework-store',{...row,owner:teacher,...(variants?{variants}:{tasks})}):listed;
  if(made.ok)return json({...row,...(taken.left===undefined?{}:{left:taken.left})},201);
  await plan.give(env,teacher,what);return made;
 }
 // The teacher's own word about work the board cannot check. The same handed-in work is replaced, not added twice.
 if(action==='homework-grade'){
  const name=pupilName(d.name),topics=cleanTopics(d.topics);if(!name)return err('Invalid name');if(!topics)return err('Invalid topics');
  const sum=i=>Object.values(topics).reduce((n,t)=>n+t[i],0);
  const id=valid(d.work)?d.work:random();
  const saved=await inside(env,account,action,{id,title:GRADED,name,key:nameKey(name),at:Date.now(),right:sum(0),wait:0,total:sum(1),topics});
  if(!saved.ok||typeof d.sid!=='string')return saved;
  const miss=Object.entries(topics).filter(([,[right,total]])=>right<total).map(([topic])=>missOf({topic})).filter(Boolean);
  return json({saved:true,again:await comeBack(env,teacher,{id,sid:d.sid,miss,graded:Object.keys(topics)})});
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
  const {works,token,graded}=await gone.json(),drop=[...graded];
  for(const id of works){const r=await inside(env,'homework:'+id,'homework-work-delete',{owner:teacher,key});if(r.ok)drop.push(...(await r.json()).works)}
  await comeBack(env,teacher,{drop});
  if(token)await inside(env,'homework-parent:'+token,'homework-wipe',{});
  return json({deleted:true});
 }
 if(!valid(d.id))return err('Homework unavailable',404);
 if(action==='homework-delete'){
  const gone=await inside(env,'homework:'+d.id,action,{owner:teacher});
  if(!gone.ok&&gone.status!==404)return gone;
  return inside(env,account,'homework-row-delete',{id:d.id});
 }
 const response=await inside(env,'homework:'+d.id,action,{owner:teacher,pupil:d.pupil,token:d.token,name:d.name,answers:d.answers,task:d.task,ok:d.ok,from:d.from,photo:d.photo});
 if(!response.ok||!['homework-submit','homework-mark','homework-join'].includes(action))return response;
 // Results go to the teacher's list outside of the homework's own lock.
 const {push,...rest}=await response.json();
 if(push)await homeworkPush(env,push);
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
// Returns null for other objects, or the results that still have to reach the teacher's list.
export async function homeworkAlarm(storage){
 const hw=await storage.get('homework');if(!hw)return null;
 if(Date.now()>=hw.expires){await storage.deleteAll();await storage.deleteAlarm();return []}
 const push=[];
 if(hw.exam)for(const work of await rows(storage,'work:')){
  // The time is over and the page did not hand the paper in: what was saved counts.
  if(!work.submitted&&Date.now()>=work.until+GRACE){handIn(hw,work,work.until);work.unsent=true;await storage.put('work:'+work.id,work)}
  if(work.unsent)push.push({work:work.id,data:{owner:hw.owner,...resultOf(hw,work)}});
 }
 await nextAlarm(storage,hw);
 return push;
}
export async function homeworkSent(storage,ids){
 for(const id of ids){const work=await storage.get('work:'+id);if(work?.unsent){delete work.unsent;await storage.put('work:'+id,work)}}
}
export async function homeworkPush(env,{again,...data}){
 const response=await inside(env,'homework-list:'+data.owner,'homework-result',data);
 if(again&&response.ok&&(await response.clone().json()).saved)await comeBack(env,data.owner,again);
 return response;
}
// Mistakes wait in the teacher's reminders. Returns the time of the message, or 0 when the pupil will not get it;
// the homework itself is saved in any case.
async function comeBack(env,owner,data){
 try{const r=await inside(env,'reminders:'+owner,'remind-again',data);return r.ok&&(await r.json()).at||0}catch{return 0}
}
// Similar tasks made by the bot. They are not a homework of the teacher, so no limit of the plan is spent.
export async function homeworkAgain(env,owner,{title,tasks}){
 const now=Date.now(),row={id:random(),title:line(title,80),count:tasks.length,created:now,expires:now+AGAIN_LIFE,again:true};
 const listed=await inside(env,'homework-list:'+owner,'homework-row',row);if(!listed.ok)return null;
 const made=await inside(env,'homework:'+row.id,'homework-store',{...row,owner,tasks:cleanTasks(tasks)});return made.ok?{id:row.id,count:row.count}:null;
}
async function nextAlarm(storage,hw){
 const ends=hw.exam?(await rows(storage,'work:')).filter(w=>!w.submitted).map(w=>w.until+GRACE):[];
 await storage.setAlarm(Math.min(hw.expires,...ends));
}
// With photos an empty field means «solved in the notebook», and that is for the teacher to judge. In an exam only the answers count.
function handIn(hw,work,at){work.sent=work.answers.slice();work.marks=tasksOf(hw,work).map((t,i)=>{const m=mark(t,work.sent[i]);return m===''&&work.photos?.length&&!hw.exam?null:m});work.submitted=at;work.tries=(work.tries||0)+1;missed(work,work.marks.flatMap((m,i)=>m===false?[i]:[]))}
function missed(work,add,gone=-1){work.missed=[...new Set([...work.missed||[],...add])].filter(i=>i!==gone)}
const photoIds=work=>(work.photos||[]).map(p=>p.id);
const rows=async(storage,prefix)=>[...(await storage.list({prefix})).values()];
export async function homeworkStorage(storage,action,d,allow){
 if(action==='homework-wipe'){await storage.deleteAll();await storage.deleteAlarm();return json({deleted:true})}
 if(action==='homework-link-store'){await storage.put('homework-link',{owner:d.owner,key:d.key});return json({saved:true})}
 if(action==='homework-link-read'){const link=await storage.get('homework-link');return link?json(link):err('Link invalid',404)}
 if(['homework-row','homework-grade','homework-row-delete','homework-list','homework-result','homework-child','homework-parent-row','homework-pupil-delete','homework-set-save','homework-set-read','homework-set-delete','homework-forget'].includes(action))return accountStorage(storage,action,d);

 const now=Date.now();let hw=await storage.get('homework');
 if(action==='homework-store'){
  if(hw)return err('Homework exists',409);
  await storage.setAlarm(d.expires);await storage.put('homework',{id:d.id,title:d.title,owner:d.owner,created:d.created,expires:d.expires,...(d.variants?{variants:d.variants}:{tasks:d.tasks}),...(d.exam?{exam:true}:{})});return json({created:true},201);
 }
 if(!hw||now>=hw.expires)return err('Homework unavailable',404);
 if(['homework-report','homework-mark','homework-delete','homework-work-delete'].includes(action)){
  if(d.owner!==hw.owner)return err('Homework unavailable',404);
  const works=await rows(storage,'work:');
  if(action==='homework-delete'){await storage.deleteAll();await storage.deleteAlarm();return json({deleted:true})}
  if(action==='homework-work-delete'){const own=works.filter(w=>nameKey(w.name)===d.key);for(const w of own){await storage.delete('work:'+w.id);for(const p of photoIds(w))await storage.delete('photo:'+p)}return json({deleted:true,works:own.map(w=>w.id)})}
  if(action==='homework-report')return json({id:hw.id,title:hw.title,created:hw.created,expires:hw.expires,...(hw.variants?{tasks:hw.variants[0],variants:hw.variants}:{tasks:hw.tasks}),...(hw.exam?{exam:true}:{}),
   works:works.sort((a,b)=>a.name.localeCompare(b.name,'uk')).map(w=>({id:w.id,name:w.name,...(hw.variants?{variant:w.variant}:{}),submitted:w.submitted||0,tries:w.tries||0,answers:w.submitted?w.sent:[],marks:w.submitted?marksOf(hw,w):[],photos:w.submitted?photoIds(w):[],...(hw.exam?{points:w.submitted?pointsOf(hw,w):[],until:w.until}:{}),filled:w.answers.filter(Boolean).length}))});
  const work=works.find(w=>w.id===d.pupil);
  if(hw.exam||!work?.submitted||!Number.isInteger(d.task)||!tasksOf(hw,work)[d.task]||typeof d.ok!=='boolean')return err('Invalid mark');
  work.manual={...work.manual,[d.task]:d.ok};missed(work,d.ok?[]:[d.task],d.ok?d.task:-1);await storage.put('work:'+work.id,work);
  return json({marks:marksOf(hw,work),push:{owner:hw.owner,...resultOf(hw,work)}});
 }
 if(action==='homework-photo-read'&&d.owner===hw.owner){
  const shown=(await rows(storage,'work:')).some(w=>w.submitted&&photoIds(w).includes(d.photo));
  return shown?json({data:await storage.get('photo:'+d.photo)}):err('Photo unavailable',404);
 }
 // The paper is shown only after the start, so nobody can read it before the time runs.
 // The topic of a task is a hint, so `ref` appears only with the result.
 const openExam=work=>({id:hw.id,title:hw.title,expires:hw.expires,exam:true,count:hw.tasks.length,minutes:nmt.minutes,
  ...(work?{tasks:hw.tasks.map(({text,fig,kind,options,rows,ref})=>({text,kind,...(options?{options}:{}),...(rows?{rows}:{}),...(fig?{fig}:{}),...(ref&&work.submitted?{ref}:{})})),
   name:work.name,answers:work.answers,submitted:work.submitted||0,tries:work.tries||0,sent:work.sent||[],left:Math.max(0,work.until-now),marks:work.submitted?marksOf(hw,work):[],points:work.submitted?pointsOf(hw,work):[],photos:photoIds(work)}:{})});
 // A test shows its tasks after the name is given, and hints and marks only when it is handed in.
 const openTest=work=>({id:hw.id,title:hw.title,expires:hw.expires,test:true,count:hw.variants[0].length,
  ...(work?{variant:work.variant+1,tasks:tasksOf(hw,work).map(({text,fig,ref})=>({text,...(fig?{fig}:{}),...(ref&&work.submitted?{ref}:{})})),
   name:work.name,answers:work.answers,submitted:work.submitted||0,tries:work.tries||0,sent:work.sent||[],marks:work.submitted?marksOf(hw,work):[],photos:photoIds(work)}:{})});
 const open=work=>hw.exam?openExam(work):hw.variants?openTest(work):({id:hw.id,title:hw.title,expires:hw.expires,tasks:hw.tasks.map(({text,hint,fig,ref})=>({text,hint,...(fig?{fig}:{}),...(ref?{ref}:{})})),
  ...(work?{name:work.name,answers:work.answers,submitted:work.submitted||0,tries:work.tries||0,sent:work.sent||[],marks:work.submitted?marksOf(hw,work):[],photos:photoIds(work)}:{})});
 if(!allow(valid(d.pupil)?d.pupil:'guest'))return err('Too many requests',429);
 if(action==='homework-join'){
  const name=pupilName(d.name);if(!name)return err('Invalid name');
  const works=await rows(storage,'work:');
  if(works.some(w=>nameKey(w.name)===nameKey(name)))return err('Name taken',409);
  if(works.length>=MAX_PUPILS)return err('Homework is full',429);
  // The variant that fewest pupils have, so that neighbours in the list write different ones.
  const taken=hw.variants?.map((_,v)=>works.filter(w=>w.variant===v).length),variant=taken?{variant:taken.indexOf(Math.min(...taken))}:{};
  const token=random(),work={id:random(),auth:await hash(token),name,joined:now,...variant,answers:cleanAnswers([],tasksOf(hw,variant)),...fromOf(d.from,works),...(hw.exam?{until:now+EXAM}:{})};
  await storage.put('work:'+work.id,work);if(hw.exam)await nextAlarm(storage,hw);return json({pupil:work.id,token,...open(work)});
 }
 let work=null;
 if(d.pupil!==undefined||d.token!==undefined){
  work=valid(d.pupil)&&valid(d.token)?await storage.get('work:'+d.pupil):null;
  if(!work||work.auth!==await hash(d.token))return err('Work unavailable',403);
 }
 if(action==='homework-open')return json(open(work));
 if(!work)return err('Work unavailable',403);
 if(action.startsWith('homework-photo-')){
  // In an exam too, and also after its time: a photo changes no points.
  if(action==='homework-photo-put'){
   if(typeof d.data!=='string'||d.data.length>MAX_PHOTO||!PHOTO.test(d.data))return err('Invalid photo');
   const used=(await rows(storage,'work:')).reduce((n,w)=>n+(w.photos||[]).reduce((m,p)=>m+p.n,0),0);
   if(photoIds(work).length>=MAX_PHOTOS||used+d.data.length>MAX_PHOTO_SPACE)return err('Photo limit',413);
   const id=random();work.photos=[...(work.photos||[]),{id,n:d.data.length}];work.repictured=true;
   await storage.put({['photo:'+id]:d.data,['work:'+work.id]:work});return json({photo:id},201);
  }
  if(!photoIds(work).includes(d.photo))return err('Photo unavailable',404);
  if(action==='homework-photo-read')return json({data:await storage.get('photo:'+d.photo)});
  work.photos=work.photos.filter(p=>p.id!==d.photo);await storage.put('work:'+work.id,work);await storage.delete('photo:'+d.photo);return json({deleted:true});
 }
 if(!work.from&&validFrom(d.from))Object.assign(work,fromOf(d.from,await rows(storage,'work:')));
 // An exam is handed in once; after its time only the answers saved before count.
 // So is a test.
 if((hw.exam||hw.variants)&&work.submitted)return action==='homework-save'?err('Exam is over',409):json(open(work));
 const late=hw.exam&&now>=work.until+GRACE;
 if(late&&action==='homework-save')return err('Exam is over',409);
 if(!late)work.answers=cleanAnswers(d.answers,tasksOf(hw,work));
 if(action==='homework-save'){await storage.put('work:'+work.id,work);return json({saved:true})}
 // Handing in: a changed answer loses the teacher's manual mark. So does an empty one that was refused, once there is a new photo.
 const before=work.sent||[];
 work.manual=Object.fromEntries(Object.entries(work.manual||{}).filter(([i,ok])=>before[i]===work.answers[i]&&(ok||work.answers[i]||!work.repictured)));delete work.repictured;
 handIn(hw,work,hw.exam?Math.min(now,work.until):now);
 await storage.put('work:'+work.id,work);
 return json({...open(work),push:{owner:hw.owner,...resultOf(hw,work)}});
}
async function accountStorage(storage,action,d){
 const now=Date.now();
 if(action==='homework-row'){
  let list=await rows(storage,'hw:');
  for(const row of list)if(row.expires<=now)await storage.delete('hw:'+row.id);
  list=list.filter(r=>r.expires>now&&!r.again===!d.again);if(list.length>=(d.again?MAX_AGAIN:MAX_WORKS))return err('Homework limit',429);
  await storage.put('hw:'+d.id,d);return json({saved:true});
 }
 if(action==='homework-row-delete'){await storage.delete('hw:'+d.id);return json({deleted:true})}
 if(action==='homework-result'||action==='homework-grade'){
  const {owner,...result}=d;
  // A result that arrives after the account was erased must not bring the list back.
  if(action==='homework-result'&&!await storage.get('hw:'+d.id))return json({saved:false});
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
  return {name,topics,works:list.map(({id,title,at,right,wait,total,exam,topics})=>({id,title,at,right,wait,total,...(exam?{exam}:{}),...(title===GRADED?{graded:topics}:{})}))};
 };
 if(action==='homework-parent-row'){
  if(!results.some(r=>r.key===d.key))return err('Invalid pupil',404);
  const old=await storage.get('parent:'+d.key);if(old)return json({token:old,fresh:false});
  await storage.put('parent:'+d.key,d.token);return json({token:d.token,fresh:true});
 }
 if(action==='homework-child'){
  const list=results.filter(r=>r.key===d.key);
  if(await storage.get('parent:'+d.key)!==d.token||!list.length)return err('Link invalid',404);
  const {name,topics,works}=summary(list,list[0].name);return json({name,topics,works:works.map(({id,graded,...w})=>w)});
 }
 if(action==='homework-pupil-delete'){
  const works=(await rows(storage,'hw:')).map(r=>r.id),token=await storage.get('parent:'+d.key)||null;
  for(const r of results)if(r.key===d.key)await storage.delete('result:'+r.id+':'+r.key);
  await storage.delete('parent:'+d.key);return json({works,token,graded:results.filter(r=>r.key===d.key&&!works.includes(r.id)).map(r=>r.id)});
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
