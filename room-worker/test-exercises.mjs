import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
const origin='https://mathboard.pp.ua',secret='test-secret-only-0123456789',objects=new Map(),BOT='123456789:'+'A'.repeat(35);
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',GOOGLE_OAUTH_CLIENT_SECRET:'test-secret-1234',DRIVE_TOKEN_KEY:'test-encryption-key-32-characters-long',
 ROOMS:{idFromName:id=>id,get(id){
  if(!objects.has(id)){
   const map=new Map();let queue=Promise.resolve();
   const storage={map,get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{if(typeof k==='string')map.set(k,structuredClone(v));else for(const [a,b] of Object.entries(k))map.set(a,structuredClone(b))},
    delete:async k=>{for(const x of [k].flat())map.delete(x)},list:async({prefix='',limit=Infinity}={})=>new Map([...map].filter(([k])=>k.startsWith(prefix)).slice(0,limit).map(([k,v])=>[k,structuredClone(v)])),
    deleteAll:async()=>map.clear(),setAlarm:async()=>{},deleteAlarm:async()=>{}};
   const room=new Room({storage,blockConcurrencyWhile:fn=>{const run=queue.then(fn);queue=run.catch(()=>{});return run}},env);
   objects.set(id,{storage,fetch:(url,init)=>room.fetch(new Request(url,init))});
  }
  return objects.get(id);
 }}};
async function call(body,expect=200){
 if(body.teacherToken)body={...body,teacherToken:(await signTeacherSession(body.teacherToken,secret)).teacherToken};
 const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Requested-With':'MathBoard'},body:JSON.stringify(body)}),env);
 const d=await r.json();assert.equal(r.status,expect,body.action+' '+JSON.stringify(d));return d;
}
// The board of a group: one exercise, one answer on it, and yet the room knows who answered what.
const mine=await call({action:'lasting-open',teacherToken:'one',sid:'g1'}),owner={room:mine.room,token:mine.token};
const enter=async name=>{
 const kid=await call({action:'lasting-join',code:mine.code,name}),m=(await call({action:'status',...owner})).members.find(m=>m.role==='pending');
 await call({action:'role-set',...owner,id:m.id,role:'editor'});return {room:kid.room,token:kid.token};
};
const ivan=await enter('Іван'),olia=await enter('Оля'),at={a:{x:0,y:0},b:{x:9,y:9}};
const find=(n,task)=>({_id:n,type:'model',kind:'find-error',errorTask:task,errorPicks:[],...at}),order={_id:3,type:'model',kind:'order-steps',orderTask:'o',orderRows:[2,1,3],orderChecked:false,...at};
await call({action:'board-write',...owner,base:(await call({action:'board-read',...owner})).revision,raw:JSON.stringify({pi:0,pages:[[find(1,'a'),find(2,'b'),order]],imgs:{},lessonV4:{title:'',pages:[{title:'Урок',notes:'',studentLocked:true}]}})});
const change=async(who,fn)=>{const d=await call({action:'board-read',...who}),b=JSON.parse(d.raw);fn(b.pages[0],b);return call({action:'board-write',...who,base:d.revision,raw:JSON.stringify(b)})};
const list=async()=>Object.fromEntries((await call({action:'exercise-list',...owner})).people.map(p=>[p.name,Object.fromEntries(Object.entries(p.answers).map(([k,[v]])=>[k,v]))]));
assert.deepEqual(await list(),{});

await change(ivan,p=>{p[0].errorPicks=[1]});
await change(olia,p=>{p[0].errorPicks=[1,3]});
await change(ivan,p=>{p[0].errorPicks=[1,3,2]});
assert.deepEqual(await list(),{'Іван':{'find-error:a':1},'Оля':{'find-error:a':3}},'the first tap of each pupil');

// A wrong order stays a mistake of the one who checked it; the other one only put it right.
await change(ivan,p=>{Object.assign(p[2],{orderChecked:true,orderTouched:true,orderMissed:true})});
await change(olia,p=>{Object.assign(p[2],{orderRows:[1,2,3],orderChecked:false})});
assert.equal((await list())['Оля']['order-steps:o'],undefined,'moving a line is not an answer');
await change(olia,p=>{p[2].orderChecked=true});
assert.deepEqual([(await list())['Іван']['order-steps:o'],(await list())['Оля']['order-steps:o']],[false,true]);

// The teacher starts an exercise again for the next pupil: nobody's answer is lost, and a new one replaces the old.
await change(owner,p=>{p[0].errorPicks=[2]});
await change(owner,p=>{p[0].errorPicks=[]});
assert.equal((await list())['Іван']['find-error:a'],1);
await change(ivan,p=>{p[0].errorPicks=[2]});
assert.deepEqual([(await list())['Іван']['find-error:a'],(await list())['Оля']['find-error:a']],[2,3]);

// A lesson updated from its file has new numbers of objects; the answers stay on their exercises.
await change(owner,p=>{for(const o of p)o._id+=500});
await change(ivan,p=>{p[0].errorPicks=[2,1]});
assert.equal((await list())['Іван']['find-error:a'],2);

// Two pupils at once: each change is told from the board as it was, not from the older copy of the sender.
{
 const d=await call({action:'board-read',...olia}),b=JSON.parse(d.raw);b.pages[0][1].errorPicks=[2];
 await change(ivan,p=>{p[0].errorPicks=[2,1,3]});
 await call({action:'board-write',...olia,base:d.revision,raw:JSON.stringify(b),merge:true});
 const now=await list();assert.equal(now['Оля']['find-error:b'],2);assert.equal(now['Іван']['find-error:b'],undefined);assert.equal(now['Оля']['find-error:a'],3);
}
// Only for the teacher, and gone together with the pupil.
await call({action:'exercise-list',...ivan},403);
assert(!JSON.stringify(await call({action:'status',...ivan})).includes('find-error'));
await call({action:'person-remove',...owner,id:(await call({action:'status',...owner})).people.find(p=>p.name==='Іван').id});
assert.deepEqual(Object.keys(await list()),['Оля']);
console.log('PASS answers to exercises are kept for each pupil of a group');
