// The course of a lesson on a lasting board: every saved change with its time, so the lesson can be watched again.
// Only what happens while a pupil is on the board is kept, because pupils may watch it too. No names, no sound.
export const REPLAY_ACTIONS=['replay-list','replay-read','replay-delete'];
const BREAK=45*60*1000, PAUSE=3*60*1000, ONLINE=90*1000, MAX_LESSON=8*1024*1024, MAX_TOTAL=30*1024*1024, MAX_LESSONS=100;
// Recent changes travel inside the room record, which every save writes anyway. A part of its own is written rarely:
// the free plan counts written rows, not their size.
const TAIL=24*1024, ANSWER=1500000;
const part=(id,n)=>'replay:'+id+':'+n;
const short=ref=>ref.slice(6,22);

/* A change between two boards. public/lesson-replay.js applies it:
   d — removed objects, s — [page, object] added or changed, l — order of objects when it is not the obvious one, g — new photos. */
export function boardDelta(before,after){
 const old=new Map(),left=new Set(),out={};
 before.pages.forEach((page,p)=>page.forEach(o=>{old.set(o._id,{p,text:JSON.stringify(o)});left.add(o._id)}));
 const set=[];
 after.pages.forEach((page,p)=>page.forEach(o=>{
  const was=old.get(o._id);left.delete(o._id);
  if(!was||was.p!==p||was.text!==JSON.stringify(o))set.push([p,o]);
 }));
 if(left.size)out.d=[...left];
 if(set.length)out.s=set;
 const moved=new Set(set.filter(([p,o])=>old.has(o._id)&&old.get(o._id).p!==p).map(([,o])=>o._id));
 const order=before.pages.map(page=>page.map(o=>o._id).filter(id=>!left.has(id)&&!moved.has(id)));
 for(const [p,o] of set)if(!old.has(o._id)||moved.has(o._id)){while(order.length<=p)order.push([]);order[p].push(o._id)}
 const real=after.pages.map(page=>page.map(o=>o._id));
 if(JSON.stringify(order)!==JSON.stringify(real))out.l=real;
 const photos={};for(const [id,v] of Object.entries(after.imgs||{}))if((before.imgs||{})[id]!==v)photos[id]=v;
 if(Object.keys(photos).length)out.g=photos;
 return Object.keys(out).length?out:null;
}
const whole=d=>({pages:d.pages,imgs:d.imgs||{}});

export class ReplayStore{
 constructor(storage,{squeeze,expand}){this.storage=storage;this.squeeze=squeeze;this.expand=expand}
 async lessons(){return await this.storage.get('replays')||[]}
 // Is a pupil here? A phone may put the page to sleep for a moment, so a running lesson waits for three minutes.
 static watched(s,now){
  const running=s.replay&&now-s.replay.at<PAUSE,limit=running?PAUSE:ONLINE;
  const own=new Set((s.people||[]).filter(p=>p.sub&&p.sub===s.lasting?.subject).map(p=>p.id));
  return s.members.some(m=>!['owner','pending'].includes(m.role)&&!own.has(m.person)&&(now-m.seen<limit||!!s.video?.members?.[m.id]?.allowed));
 }
 // Adds a saved change to the running lesson. `s.replay` is written with the room; everything else goes to `puts`.
 // Returns what may be erased once the save has succeeded.
 async record(s,{from,to,before,after,now,teacher},puts){
  const a=JSON.parse(before),b=JSON.parse(after),events=[];
  let r=s.replay,list=null;
  if(!r||now-r.at>BREAK||now<r.at){
   list=await this.lessons();
   if(r)this.close(list,r);
   // The start of a lesson is its number; two lessons never start in the same millisecond.
   r=s.replay={id:now,at:now,rev:from,n:0,bytes:0,parts:0,tail:[],teacher:false};
   list.push({id:r.id});
   events.push({t:0,k:whole(a)});
  }else if(r.full){r.at=now;return []}
  // Something was changed while nobody was watching: show the board as the pupil found it.
  else if(r.rev!==from)events.push({t:now-r.id,k:whole(a)});
  const delta=boardDelta(a,b);
  if(delta)events.push({t:now-r.id,...delta});
  if(teacher)r.teacher=true;
  r.at=now;r.rev=to;r.n++;
  for(const event of events){
   const text=JSON.stringify(event);
   // A whole board is a part of its own, so no stored value outgrows its limit.
   if(event.k){if(r.tail.length)await this.flush(r,puts);r.tail.push(text);await this.flush(r,puts);list||=await this.lessons();continue}
   r.tail.push(text);
   if(r.tail.reduce((n,x)=>n+x.length,0)>TAIL){await this.flush(r,puts);list||=await this.lessons()}
  }
  if(r.bytes>MAX_LESSON)r.full=true;
  if(!list)return [];
  this.close(list,r);
  // The oldest lessons make room for the new ones.
  const gone=[];let total=list.reduce((n,x)=>n+(x.bytes||0),0);
  while(list.length>1&&(list.length>MAX_LESSONS||total>MAX_TOTAL)){const old=list.shift();total-=old.bytes||0;gone.push(old)}
  puts.replays=list;return gone;
 }
 async flush(r,puts){
  const text=r.tail.join('\n'),data=await this.squeeze(text);
  puts[part(r.id,r.parts++)]=data;r.tail=[];r.bytes+=data.length;
  r.photos=[...new Set([...(r.photos||[]),...(text.match(/mbimg:[a-f0-9]{64}/g)||[]).map(short)])];
 }
 // The list learns about a lesson when a part of it is written and when the next one begins.
 close(list,r){
  const row=list.find(x=>x.id===r.id);if(!row)return;
  Object.assign(row,{end:r.at,n:r.n,bytes:r.bytes,parts:r.parts,teacher:r.teacher,photos:r.photos||[]});
  // The last changes of a finished lesson stay with its row; they are small.
  if(r.tail.length)row.tail=r.tail;else delete row.tail;
 }
 async erase(row){
  const keys=Array.from({length:row.parts||0},(_,i)=>part(row.id,i));
  for(let i=0;i<keys.length;i+=100)await this.storage.delete(keys.slice(i,i+100));
 }
 async rows(s){const list=await this.lessons();if(s.replay)this.close(list,s.replay);return list}
 async list(s){return (await this.rows(s)).map(({id,end,n,teacher})=>({id,start:id,end,changes:n,teacher:!!teacher})).reverse()}
 // Several parts at once, but never more than a phone can take in one answer.
 async read(s,id,from){
  const row=(await this.rows(s)).find(x=>x.id===id);if(!row)return null;
  let text='',n=from;
  for(;n<row.parts;n++){
   const data=await this.storage.get(part(id,n));if(!data)return null;
   const piece=await this.expand(data,Infinity);
   if(text&&text.length+piece.length>ANSWER)break;
   text+=(text?'\n':'')+piece;
  }
  const more=n<row.parts;
  if(!more&&row.tail)text+=(text?'\n':'')+row.tail.join('\n');
  return {events:text,next:more?n:null};
 }
 async remove(s,id){
  const list=await this.rows(s),row=list.find(x=>x.id===id);if(!row)return false;
  await this.erase(row);
  if(s.replay?.id===id)s.replay=null;
  const rest=list.filter(x=>x!==row);
  if(!s.replay&&!rest.length)delete s.replay;
  await this.storage.put({replays:rest,room:s});
  return true;
 }
 // Photos that some lesson still shows, by the beginning of their hash.
 async photos(){
  const used=new Set(),s=await this.storage.get('room');
  for(const row of [...await this.rows(s||{})]){
   for(const p of row.photos||[])used.add(p);
   for(const text of row.tail||[])for(const ref of text.match(/mbimg:[a-f0-9]{64}/g)||[])used.add(short(ref));
  }
  return used;
 }
}
