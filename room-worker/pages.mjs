// Pages a pupil may not see yet, and pages whose content only the teacher changes.
// Both are marks in the lesson plan of the board: lessonV4.pages[i].access==='closed' and .studentLocked===true.
// The room keeps the whole board. A pupil receives a closed page empty, with its title alone, and whatever
// a pupil sends back gets the content of closed pages from the room's own copy.
// The teacher's notes to a page (lessonV4.pages[i].notes) are never sent to pupils either, and neither are
// objects marked `teacherOnly`: answers and hints that wait beside a task.
const INK=new Set(['pen','marker','eraser']);
const LINKS=['$id','graphId','mb86PlaneId'];
const metaOf=(d,i)=>{const m=d?.lessonV4?.pages?.[i];return m&&typeof m==='object'?m:null};
const isClosed=(d,i)=>metaOf(d,i)?.access==='closed';
const isLocked=(d,i)=>metaOf(d,i)?.studentLocked===true;
const marked=raw=>typeof raw==='string'&&/"access":|"studentLocked":|"notes":"[^"]|"teacherOnly":/.test(raw);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const closedPages=d=>d.pages.flatMap((_,i)=>isClosed(d,i)?[i]:[]);
export const hasTeacherOnly=d=>d.pages.some(page=>page.some(o=>o.teacherOnly));

export function links(object){
 const out=[],stack=[object];
 while(stack.length){
  const v=stack.pop();if(!v||typeof v!=='object')continue;
  for(const [k,x] of Object.entries(v)){
   if(LINKS.includes(k)&&Number.isSafeInteger(Number(x))&&x!==''&&x!==null)out.push(Number(x));
   else if(k==='otherId'&&x)out.push(Number(x));
   if(x&&typeof x==='object')stack.push(x);
  }
 }
 return out;
}
// Objects of closed pages, objects only the teacher sees, and objects elsewhere that cannot be drawn without them.
function hiddenIds(d){
 const ids=new Set(),open=[];
 d.pages.forEach((page,i)=>{for(const o of page)if(isClosed(d,i)||o.teacherOnly)ids.add(o._id);else open.push(o)});
 if(!ids.size)return ids;
 for(let grew=true;grew;){
  grew=false;
  for(const o of open)if(!ids.has(o._id)&&links(o).some(id=>ids.has(id))){ids.add(o._id);grew=true}
 }
 return ids;
}
// Every entry of the plan, also one left over from a page that is gone.
const withNotes=d=>Array.isArray(d.lessonV4?.pages)?d.lessonV4.pages.filter(m=>m&&typeof m==='object'&&m.notes):[];
// Where each page of `b` is now in `d`, a later version of the same board: a pupil may add, move or remove open pages.
function whereNow(b,d){
 const at=new Map(),taken=new Set(),to=b.pages.map(()=>-1);
 d.pages.forEach((page,j)=>{for(const o of page)if(!at.has(o._id))at.set(o._id,j)});
 const take=(i,j)=>{if(j>=0&&j<d.pages.length&&!taken.has(j)){to[i]=j;taken.add(j);return true}return false};
 b.pages.forEach((page,i)=>{if(isClosed(b,i)||isLocked(b,i))take(i,i)});
 b.pages.forEach((page,i)=>{if(to[i]<0)for(const o of page)if(at.has(o._id)&&take(i,at.get(o._id)))break});
 // An empty page is known by its neighbours; when there are fewer pages, it may be the removed one.
 if(b.pages.length===d.pages.length)b.pages.forEach((_,i)=>{if(to[i]<0)take(i,i)});
 for(const empty of [true,false]){
  b.pages.forEach((page,i)=>{if(to[i]<0&&!page.length===empty)if(i===0)take(0,0);else if(to[i-1]>=0)take(i,to[i-1]+1)});
  for(let i=b.pages.length-2;i>=0;i--)if(to[i]<0&&!b.pages[i].length===empty&&to[i+1]>0)take(i,to[i+1]-1);
 }
 return to;
}
const usedPhotos=d=>new Set(d.pages.flat().filter(o=>o.type==='img').map(o=>o.iid));

// Stages of the lesson that are not open yet: named blocks of a page whose objects are hidden.
const waiting=(m,page)=>Array.isArray(m?.blocks)&&m.blocks.some(b=>b?.stage&&page.some(o=>o.teacherOnly===b.stage));

// What a pupil receives.
export function veil(raw){
 if(!marked(raw))return raw;
 const d=JSON.parse(raw),noted=withNotes(d);if(!closedPages(d).length&&!noted.length&&!hasTeacherOnly(d))return raw;
 for(const m of noted)m.notes='';
 const hidden=hiddenIds(d);
 d.pages.forEach((page,i)=>{const m=metaOf(d,i);if(waiting(m,page)){m.blocks=m.blocks.filter(b=>!waiting({blocks:[b]},page));if(!m.blocks.length)delete m.blocks}});
 d.pages=d.pages.map((page,i)=>isClosed(d,i)?[]:page.filter(o=>!hidden.has(o._id)));
 for(const page of d.pages)for(const o of page)if(Array.isArray(o.keepInkIds)&&o.keepInkIds.some(id=>hidden.has(id))){
  o.keepInkIds=o.keepInkIds.filter(id=>!hidden.has(id));if(!o.keepInkIds.length)delete o.keepInkIds;
 }
 if(Array.isArray(d.lessonV4?.pages))d.lessonV4.pages=d.lessonV4.pages.map((m,i)=>isClosed(d,i)?{title:typeof m.title==='string'?m.title:'',notes:'',access:'closed'}:m);
 if(d.imgs){const used=usedPhotos(d);d.imgs=Object.fromEntries(Object.entries(d.imgs).filter(([id])=>used.has(id)))}
 return JSON.stringify(d);
}
// Is this object hidden from pupils at the moment?
export function hiddenFrom(raw){return marked(raw)?hiddenIds(JSON.parse(raw)):new Set()}

// A board from a pupil, completed with what they were not shown. `base` is the version it was made from.
// Returns null when marked pages were moved, removed or filled: their order belongs to the teacher.
export function unveil(sent,base){
 const claims=sent.includes('"studentWork":true');
 if(!claims&&!marked(base)&&!marked(sent))return sent;
 const d=JSON.parse(sent),b=JSON.parse(base),hidden=hiddenIds(b);let changed=false;
 // Whose an object is was settled when it came to the room. Pages of an older version of the site
 // marked what the teacher had just added as the pupil's.
 if(claims){
  const others=new Set(b.pages.flat().filter(o=>o.studentWork!==true).map(o=>o._id));
  for(const page of d.pages)for(const o of page)if(o.studentWork===true&&others.has(o._id)){delete o.studentWork;changed=true}
 }
 // An object under the number of a hidden one would take its place.
 if(hidden.size&&d.pages.some(page=>page.some(o=>hidden.has(o._id))))return null;
 for(const page of d.pages)for(const o of page)if(o.teacherOnly!==undefined){delete o.teacherOnly;changed=true}
 const to=whereNow(b,d);
 for(let i=0;i<b.pages.length;i++){
  const closed=isClosed(b,i),locked=isLocked(b,i);
  if(!closed&&isClosed(d,i))return null;
  if(!closed&&!locked)continue;
  if(i>=d.pages.length||closed&&(!isClosed(d,i)||d.pages[i].length)||locked&&!closed&&!isLocked(d,i))return null;
  if(closed)d.pages[i]=b.pages[i];
  if(!same(d.lessonV4.pages[i],b.lessonV4.pages[i]))d.lessonV4.pages[i]=b.lessonV4.pages[i];
  changed=true;
 }
 // Only the teacher closes and locks. A page a pupil copied from a locked one is their own.
 d.pages.forEach((_,i)=>{
  const m=metaOf(d,i);if(!m||isClosed(b,i)||isLocked(b,i))return;
  for(const k of ['access','studentLocked'])if(Object.hasOwn(m,k)){delete m[k];changed=true}
 });
 // Notes come only from the room's copy, whatever the pupil's page says about them.
 const plan=Array.isArray(d.lessonV4?.pages)?d.lessonV4.pages:[];
 if(withNotes(b).length||withNotes(d).length){
  const mine=new Map(to.map((j,i)=>[j,i]));
  d.pages.forEach((_,j)=>{
   const m=metaOf(d,j),from=metaOf(b,mine.get(j)),notes=from?.notes||'';if(!m||(m.notes||'')===notes)return;
   m.notes=notes;changed=true;
  });
  for(const m of plan.slice(d.pages.length))if(m?.notes){m.notes='';changed=true}
 }
 // A pupil has not been told about the stages ahead, so the list of blocks comes from the room's copy too.
 b.pages.forEach((page,i)=>{const m=metaOf(d,to[i]),from=metaOf(b,i);if(m&&waiting(from,page)&&!same(m.blocks,from.blocks)){d.lessonV4.pages[to[i]]={...from,...m,blocks:from.blocks};changed=true}});
 if(!changed&&!hidden.size)return sent;
 const here=new Set(d.pages.flat().map(o=>o._id));
 b.pages.forEach((page,i)=>{
  const now=d.pages[to[i]];if(isClosed(b,i)||!now)return;
  page.forEach((o,at)=>{
   if(!hidden.has(o._id)||here.has(o._id))return;
   // Back to its place: right after the nearest earlier object that is still here.
   let place=0;for(let k=at-1;k>=0;k--){const j=now.findIndex(x=>x._id===page[k]._id);if(j>=0){place=j+1;break}}
   now.splice(place,0,o);here.add(o._id);
  });
  // A pupil's eraser must not cut writing they were not shown.
  const kept=page.filter(o=>hidden.has(o._id)&&INK.has(o.type)).map(o=>o._id),before=new Map(page.map(o=>[o._id,o]));
  if(kept.length)for(const o of now)if(o.type==='eraser'){
   const add=before.has(o._id)?kept.filter(id=>before.get(o._id).keepInkIds?.includes(id)):kept;
   if(add.length)o.keepInkIds=[...new Set([...(o.keepInkIds||[]),...add])];
  }
 });
 if(b.imgs)for(const o of b.pages.flat())if(o.type==='img'&&hidden.has(o._id)&&b.imgs[o.iid]!==undefined){(d.imgs||={});d.imgs[o.iid]=b.imgs[o.iid]}
 return JSON.stringify(d);
}
// Exercises a pupil answers on a locked page: kind → has nothing but the answer changed?
const rest=(o,keys)=>{const {...own}=o;for(const k of keys)delete own[k];return JSON.stringify(Object.keys(own).sort().map(k=>[k,own[k]]))};
const onlyAnswer=(keys,fits)=>(a,b)=>rest(a,keys)===rest(b,keys)&&fits(b);
const numbers=v=>Array.isArray(v)&&v.length<=30&&v.every(n=>Number.isInteger(n)&&n>0&&n<=30);
const flag=v=>v===undefined||typeof v==='boolean';
const typed=r=>r&&typeof r==='object'&&typeof r.expr==='string'&&r.expr.length<=180&&Object.keys(r).every(k=>k==='expr'||k==='own'&&r.own===true||k==='reason'&&typeof r.reason==='string'&&r.reason.length<=160);
const ANSWERS={
 // A solution line by line: the first line is the task, and the card grows with the lines.
 steps113:(a,b)=>{
  const x=a.steps113,y=b.steps113,rows=y?.rows;
  return rest(a,['steps113','b'])===rest(b,['steps113','b'])&&x?.rows?.length>0&&Array.isArray(rows)&&rows.length>0&&rows.length<=20&&rows.every(typed)
   &&rest(x,['rows'])===rest(y,['rows'])&&same(x.rows[0],rows[0])&&Number.isFinite(b.b?.x)&&Number.isFinite(b.b?.y)&&Object.keys(b.b).length===2;
 },
 'find-error':onlyAnswer(['errorPicks'],o=>numbers(o.errorPicks)),
 'order-steps':onlyAnswer(['orderRows','orderChecked','orderTouched','orderMissed'],o=>numbers(o.orderRows)&&flag(o.orderChecked)&&flag(o.orderTouched)&&flag(o.orderMissed))
};
// The answer typed under a ready task.
const REPLY=onlyAnswer(['mbTaskReply'],o=>o.mbTaskReply===undefined||typeof o.mbTaskReply==='string'&&o.mbTaskReply.length<=120);
const answerRule=o=>o.type==='text'&&o.mbTask?REPLY:o.type==='model'&&Object.hasOwn(ANSWERS,o.kind)?ANSWERS[o.kind]:null;
// Objects that only the lock of their page protects and in which only the answer is new.
export function exercisesAnswered(before,after){
 if(before===after||!marked(before))return [];
 const a=JSON.parse(before),now=new Map();JSON.parse(after).pages.forEach((page,i)=>{for(const o of page)now.set(o._id,[i,o])});
 return a.pages.flatMap((page,i)=>!isLocked(a,i)?[]:page.filter(o=>{
  const [at,next]=now.get(o._id)||[];
  return at===i&&o.studentLocked!==true&&!!answerRule(o)?.(o,next);
 }).map(o=>o._id));
}
// Objects a pupil may look at but not change: marked one by one, or everything on a locked page
// except what pupils wrote there themselves.
export function lockedObjects(raw){
 if(!marked(raw))return [];
 const d=JSON.parse(raw);
 return d.pages.flatMap((page,i)=>page.filter(o=>o.studentLocked===true||isLocked(d,i)&&o.studentWork!==true).map(o=>o._id));
}
