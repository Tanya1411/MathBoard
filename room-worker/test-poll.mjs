import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
const origin='https://mathboard.example',rooms=new Map(),sent=[];
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:'test-key-not-real-123456789',ROOMS:{idFromName:id=>id,get(id){
 if(!rooms.has(id)){const data=new Map();let lock=Promise.resolve();
  const storage={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>{if(typeof k==='string')data.set(k,structuredClone(v));else for(const [a,b] of Object.entries(k))data.set(a,structuredClone(b))},list:async()=>new Map(),delete:async()=>{},setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>data.clear()};
  rooms.set(id,new Room({storage,getWebSockets:()=>sockets.get(id)||[],blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}},env));}
 return {fetch:(url,opts)=>rooms.get(id).fetch(new Request(url,opts))};
}}};
const sockets=new Map();
async function call(body,expect=200){
 const r=await worker.fetch(new Request('https://worker.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
 const d=await r.json();assert.equal(r.status,expect,JSON.stringify([body.action,d]));return d;
}
const made=await call({action:'create',teacherToken:(await signTeacherSession('fixture',env.ROOM_CREATE_KEY)).teacherToken},201);
const owner={room:made.room,token:made.token},pupils=[];
for(const alias of ['Оля','Марко','']){
 const d=await call({action:'join',room:made.room,token:made.invite}),pupil={room:made.room,token:d.token};
 if(alias)await call({action:'alias-set',...pupil,alias});pupils.push(pupil);
}
const [a,b,c]=pupils,members=(await call({action:'status',...owner})).members;
sockets.set(made.room,members.map((m,i)=>({readyState:1,deserializeAttachment:()=>({id:m.id}),send:raw=>{const d=JSON.parse(raw);if(d.type==='poll')sent.push([i,d.poll])}})));

// The page offers a vote only when the server names it in every answer.
assert.equal((await call({action:'status',...owner})).poll,null);
await call({action:'poll-start',...a,size:4},403);
await call({action:'poll-start',...owner,size:3},400);
let {poll}=await call({action:'poll-start',...owner,size:4});
assert.deepEqual([poll.open,poll.votes,poll.people.map(p=>p.alias||p.label)],[true,[0,0,0,0],['Оля','Марко','Учасник 3']]);
assert.deepEqual(sent.map(([i])=>i),[0,1,2,3],'everybody hears about a new vote');sent.length=0;

// A viewer votes and may change the answer; pupils learn nothing about the others while the vote is open.
assert.deepEqual((await call({action:'poll-vote',...a,id:poll.id,answer:'А'})).poll,{id:poll.id,size:4,open:true,my:'А'});
await call({action:'poll-vote',...a,id:poll.id,answer:'Б'});
await call({action:'poll-vote',...b,id:poll.id,answer:'В'});
assert.ok(sent.every(([i])=>i===0),'votes go to the teacher only');
assert.deepEqual(sent.at(-1)[1].votes,[0,1,1,0]);
assert.deepEqual((await call({action:'status',...c})).poll,{id:poll.id,size:4,open:true,my:''});
for(const [who,fields,code] of [[owner,{id:poll.id,answer:'А'},403],[c,{id:poll.id,answer:'Д'},400],[c,{id:poll.id,answer:'АБ'},400],[c,{id:poll.id},400],[c,{id:poll.id-1,answer:'А'},409]])await call({action:'poll-vote',...who,...fields},code);

// А–Д on the way: answers stay; back to А–Г drops only the letter that is gone.
await call({action:'poll-size',...owner,id:poll.id,size:5});
await call({action:'poll-vote',...c,id:poll.id,answer:'Д'});
assert.deepEqual((await call({action:'poll-size',...owner,id:poll.id,size:4})).poll.votes,[0,1,1,0]);

// Somebody who left still counts, with the name the teacher knew.
await call({action:'leave',...b});sent.length=0;
await call({action:'poll-finish',...owner,id:poll.id,right:'Ж'},400);
poll=(await call({action:'poll-finish',...owner,id:poll.id,right:'Б'})).poll;
assert.deepEqual(poll.people,[{v:'Б',label:'Учасник 1',alias:'Оля'},{v:'В',label:'Учасник 2',alias:'Марко'}]);
const pupil=sent.find(([i])=>i===1)[1];
assert.deepEqual(pupil,{id:poll.id,size:4,open:false,my:'Б',right:'Б',votes:[0,1,1,0]});
assert.ok(!JSON.stringify(pupil).includes('Марко'));
await call({action:'poll-vote',...a,id:poll.id,answer:'А'},409);
assert.equal((await call({action:'poll-finish',...owner,id:poll.id,right:'В'})).poll.right,'В');

// The next vote starts empty, and a forgotten one is gone by the next lesson.
const next=(await call({action:'poll-start',...owner,size:4})).poll;
assert.ok(next.id>poll.id&&next.votes.every(n=>!n));
const {pollView}=await import('./poll.mjs');
assert.equal(pollView({poll:{id:1,size:4,open:true,answers:{}},members:[]},{role:'owner'},5*3600e3),null);
assert.equal((await call({action:'poll-clear',...owner})).poll,null);
console.log('PASS votes: one answer per person, private until the end, names for the teacher only');
