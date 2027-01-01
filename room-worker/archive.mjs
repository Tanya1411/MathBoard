// Past lessons of a lasting board, put away to make room for the next ones. A lesson is one page with everything on it,
// what the pupil wrote included. It is kept in the room's own storage as a board of a single page, so its file opens by itself.
// The page leaves the board in the same write that stores it: there is no moment when it is in neither place.
import {links} from './pages.mjs';
import {squeeze,expand,imageRef} from './board-store.mjs';
export const ARCHIVE_ACTIONS=['archive-list','archive-put','archive-restore','archive-read','archive-delete','archive-exercises'];
const LIST='archives',WORK='archive-exercises',MAX_LESSONS=200,MAX_BYTES=60*1024*1024,MAX_WORK=1024*1024;
const key=id=>'archive:'+id,json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const err=(message,status=400)=>json({error:message},status);
const bytes=text=>new TextEncoder().encode(text).length;
const idsOf=page=>new Set(page.map(o=>o._id)),pageWith=(d,ids)=>{const set=new Set(ids);return d.pages.findIndex(page=>page.some(o=>set.has(o._id)))};
const photosOf=d=>Object.values(d.imgs||{}).filter(imageRef).map(ref=>ref.slice(6));
const exercises=page=>page.filter(o=>o.type==='model'&&['find-error','order-steps'].includes(o.kind));
const empty=n=>({title:'Сторінка '+n,notes:''});

// One page of a board as a board of its own.
function single(d,i){
 const page=d.pages[i],imgs={};for(const o of page)if(o.type==='img'&&d.imgs?.[o.iid]!==undefined)imgs[o.iid]=d.imgs[o.iid];
 return {pi:0,pages:[page],imgs,...(d.boardAppearance?{boardAppearance:d.boardAppearance}:{}),lessonV4:{...d.lessonV4,pages:[d.lessonV4?.pages?.[i]||empty(i+1)]}};
}
function usedPhotos(d){if(!d.imgs)return;const used=new Set(d.pages.flat().filter(o=>o.type==='img').map(o=>o.iid));d.imgs=Object.fromEntries(Object.entries(d.imgs).filter(([id])=>used.has(id)))}
async function packed(text){
 const data=await squeeze(text);
 // The page is about to leave the board, so what is kept is read back first.
 if(await expand(data,Infinity)!==text)throw Error('Archive not confirmed');
 return data;
}
const workOf=async storage=>await storage.get(WORK)||{};

/* ---------- Without a change of the board ---------- */
export async function archiveRead(storage,action,d){
 const rows=await storage.get(LIST)||[];
 if(action==='archive-list')return json({lessons:rows.map(({id,title,at,size,pupil})=>({id,title,at,size,pupil}))});
 // For the warm-up: mistakes in a lesson that was put away still count.
 if(action==='archive-exercises')return json({exercises:Object.values(await workOf(storage)).flat()});
 const row=rows.find(r=>r.id===d.id);if(!row)return err('Lesson unavailable',404);
 if(action==='archive-read')return json({title:row.title,after:row.after,raw:await expand(await storage.get(key(row.id)),Infinity)});
 const work=await workOf(storage);delete work[row.id];
 await storage.put({[LIST]:rows.filter(r=>r!==row),[WORK]:work});await storage.delete(key(row.id));
 return json({deleted:true});
}
/* ---------- Together with the board ---------- */
// Takes pages `pages` (their numbers) off the board. Returns {error} or the new board and what to store with it.
export async function archivePut(storage,s,d,raw,{now,random,revision}){
 const b=JSON.parse(raw),list=d.pages;
 if(!Array.isArray(list)||!list.length||new Set(list).size!==list.length||!list.every(i=>Number.isInteger(i)&&b.pages[i]?.length))return {error:err('Invalid page')};
 const rows=[...await storage.get(LIST)||[]],work=await workOf(storage),puts={},gone=[...list].sort((x,y)=>x-y);
 // An object drawn from another page could not be drawn without it.
 const home=new Map();b.pages.forEach((page,i)=>page.forEach(o=>home.set(o._id,i)));
 if(b.pages.some((page,i)=>page.some(o=>links(o).some(id=>home.has(id)&&home.get(id)!==i&&(gone.includes(i)||gone.includes(home.get(id)))))))return {error:err('Linked pages',422)};
 for(const i of gone){
  const one=single(b,i),text=JSON.stringify(one),data=await packed(text),id=random(),ids=idsOf(b.pages[i]);
  puts[key(id)]=data;
  rows.push({id,title:String(one.lessonV4.pages[0].title||'Сторінка '+(i+1)).slice(0,120),at:now,size:bytes(text),bytes:data.length,pupil:b.pages[i].some(o=>o.studentWork===true),photos:photosOf(one),
   rev:revision+1,locks:(s.locks||[]).filter(x=>ids.has(x)),
   // The lessons that came after this one: it returns before the first of them that is still on the board.
   after:b.pages.slice(i+1).flatMap(page=>page.slice(0,3).map(o=>o._id))});
  const own=exercises(b.pages[i]);if(own.length)work[id]=own;
 }
 if(rows.length>MAX_LESSONS||rows.reduce((n,r)=>n+r.bytes,0)>MAX_BYTES||bytes(JSON.stringify(rows))>MAX_WORK||bytes(JSON.stringify(work))>MAX_WORK)return {error:err('Archive full',413)};
 const plan=Array.isArray(b.lessonV4?.pages)?b.lessonV4.pages:null,keep=(_,i)=>!gone.includes(i);
 b.pages=b.pages.filter(keep);if(plan)b.lessonV4.pages=plan.filter(keep);
 if(!b.pages.length){b.pages=[[]];if(plan)b.lessonV4.pages=[empty(1)]}
 usedPhotos(b);b.pi=0;
 return {raw:JSON.stringify(b),puts:{...puts,[LIST]:rows,[WORK]:work},
  settle(){
   const at=s.presenterPage||0;if(gone.includes(at))delete s.presenterView;
   s.presenterPage=Math.min(at-gone.filter(i=>i<at).length,b.pages.length-1);
   if(s.locks)s.locks=s.locks.filter(id=>!gone.includes(home.get(id)));
  }};
}
export async function archiveRestore(storage,s,d,raw,{random}){
 const rows=await storage.get(LIST)||[],row=rows.find(r=>r.id===d.id);if(!row)return {error:err('Lesson unavailable',404)};
 const b=JSON.parse(raw),one=JSON.parse(await expand(await storage.get(key(row.id)),Infinity)),page=one.pages[0];
 // An earlier version of the board brought this lesson back already. Numbers taken by something else are changed.
 const taken=new Set(b.pages.flat().map(o=>o._id)),twice=page.filter(o=>taken.has(o._id));
 if(twice.length*2>page.length)return {error:err('Lesson on board',422)};
 renumber(page,twice,new Set([...taken,...page.map(o=>o._id)]),random);
 b.imgs||={};
 for(const o of page)if(o.type==='img'&&one.imgs[o.iid]!==undefined){
  const ref=one.imgs[o.iid];let id=o.iid;while(b.imgs[id]!==undefined&&b.imgs[id]!==ref)id+='r';
  b.imgs[id]=ref;o.iid=id;
 }
 if(!b.lessonV4||typeof b.lessonV4!=='object')b.lessonV4={title:'',grade:'',goal:'',pages:[]};
 const plan=Array.isArray(b.lessonV4.pages)?b.lessonV4.pages:b.lessonV4.pages=[];while(plan.length<b.pages.length)plan.push(empty(plan.length+1));
 const blank=b.pages.length===1&&!b.pages[0].length,next=pageWith(b,row.after),at=blank?0:next<0?b.pages.length:next;
 b.pages.splice(at,blank?1:0,page);plan.splice(at,blank?1:0,one.lessonV4.pages[0]);b.pi=0;
 const work=await workOf(storage);delete work[row.id];
 return {raw:JSON.stringify(b),page:at,puts:{[LIST]:rows.filter(r=>r!==row),[WORK]:work},gone:key(row.id),
  settle(){
   if(!blank&&(s.presenterPage||0)>=at)s.presenterPage=(s.presenterPage||0)+1;
   const ids=idsOf(page),locks=row.locks.filter(id=>ids.has(id)&&!(s.locks||[]).includes(id));if(locks.length)s.locks=[...s.locks||[],...locks].slice(0,100);
  }};
}
// Gives new numbers to `list` and to everything on the page that names them.
function renumber(page,list,used,random){
 if(!list.length)return;
 const now=new Map();for(const o of list){let id;do id=parseInt(random().slice(0,13),16);while(!id||used.has(id));used.add(id);now.set(o._id,id)}
 const walk=v=>{
  if(!v||typeof v!=='object')return;
  for(const [k,x] of Object.entries(v)){
   if(['$id','graphId','mb86PlaneId','otherId'].includes(k)&&now.has(Number(x)))v[k]=typeof x==='string'?String(now.get(Number(x))):now.get(x);
   else if(k==='keepInkIds'&&Array.isArray(x))v[k]=x.map(id=>now.get(id)??id);
   else walk(x);
  }
 };
 for(const o of page){walk(o);if(now.has(o._id))o._id=now.get(o._id)}
}
// A line that was on its way while its lesson was put away goes into the kept lesson. `base` and `raw` are one person's
// board before and after the change. Returns `raw` without those changes, or null when they cannot be put together.
export async function archiveLate(storage,since,base,raw,{merge,intact}){
 const rows=await storage.get(LIST)||[];if(base===raw||!rows.some(r=>r.rev>since))return raw;
 const b=JSON.parse(base),d=JSON.parse(raw);let found=false;
 for(const row of rows.filter(r=>r.rev>since)){
  const text=await expand(await storage.get(key(row.id)),Infinity),kept=JSON.parse(text),ids=idsOf(kept.pages[0]),i=pageWith(b,ids),j=pageWith(d,ids);
  if(i<0||j<0||JSON.stringify(b.pages[i])===JSON.stringify(d.pages[j]))continue;
  const whole=merge(JSON.stringify(single(b,i)),JSON.stringify(single(d,j)),text);
  if(whole===null||!intact(text,whole,row.locks))return null;
  const next=JSON.parse(whole),data=await packed(whole),work=await workOf(storage),own=exercises(next.pages[0]);if(own.length)work[row.id]=own;
  Object.assign(row,{size:bytes(whole),bytes:data.length,pupil:next.pages[0].some(o=>o.studentWork===true),photos:photosOf(next)});
  await storage.put({[key(row.id)]:data,[LIST]:rows,[WORK]:work});
  d.pages[j]=b.pages[i];for(const o of b.pages[i])if(o.type==='img'&&b.imgs?.[o.iid]!==undefined)(d.imgs||={})[o.iid]=b.imgs[o.iid];
  found=true;
 }
 if(!found)return raw;
 usedPhotos(d);return JSON.stringify(d);
}
// Photos that a kept lesson shows: they are never thrown away to make room.
export async function archivePhotos(storage){return new Set((await storage.get(LIST)||[]).flatMap(r=>r.photos))}
