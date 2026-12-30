// Plans of teachers: what is counted, what is refused, and what the owner of the site may change.
import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
import {supportCode,cleanCode} from './limits.mjs';
const origin='https://mathboard.pp.ua',secret='test-secret-only-0123456789',objects=new Map(),asked=[];
globalThis.fetch=async url=>{asked.push(String(url).split('/').at(-1));return Response.json({})};
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',GOOGLE_OAUTH_CLIENT_SECRET:'test-secret-1234',DRIVE_TOKEN_KEY:'test-encryption-key-32-characters-long',
 LIVEKIT_MODE:'cloud',LIVEKIT_ENABLED:'true',LIVEKIT_URL:'wss://fixture.livekit.cloud',LIVEKIT_API_KEY:'fixture',LIVEKIT_API_SECRET:'synthetic-only-01234567890123456789',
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
const real=Date.now;let clock=Date.UTC(2027,0,10,12);Date.now=()=>clock;
async function call(body,expect=200){
 const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Requested-With':'MathBoard'},body:JSON.stringify(body)}),env);
 const d=await r.json();assert.equal(r.status,expect,body.action+' '+JSON.stringify(d));return d;
}
const DAY=86400000,people={};
const as=async name=>({teacherToken:(people[name]=await signTeacherSession(name,secret,clock)).teacherToken});
const tasks=[{text:'2+2',answer:'4'}];
const work=async(name,expect=201,extra={})=>call({action:'homework-create',...await as(name),title:'x',tasks,...extra},expect);
const board=async(name,sid,expect=200)=>call({action:'lasting-open',...await as(name),sid},expect);
const state=async name=>call({action:'plan-state',...await as(name)});

await call({action:'plan-state'},401);
// A new teacher has thirty days without limits.
let s=await state('new');
assert.equal(s.plan,'trial');assert.equal(s.owner,false);assert.match(s.code,/^MB-[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$/);
assert.equal(cleanCode(s.code.toLowerCase().replaceAll('-',' ')),await supportCode(people.new.subject));assert.equal(cleanCode('MB-1'),'');
assert.ok(!JSON.stringify(s).includes(people.new.subject));
for(let i=0;i<7;i++)await board('new','s'+i);
for(let i=0;i<12;i++)assert.equal((await work('new')).left,undefined);
s=await state('new');assert.deepEqual([s.used.boards,s.used.homework],[7,12]);

// After that: old boards open, a new one does not, and a deleted one frees a place.
clock+=31*DAY;s=await state('new');
assert.equal(s.plan,'free');assert.equal(s.month,'2027-02');assert.deepEqual(s.used,{boards:7,homework:0,exam:0,minutes:0});assert.deepEqual(s.max,{boards:5,homework:10,exam:1,minutes:120});
await board('new','s6');let no=await board('new','more',402);
assert.equal(no.error,'Plan restricted');assert.equal(no.plan.what,'boards');assert.equal(no.plan.code,s.code);
for(const sid of ['s0','s1','s2'])await call({action:'lasting-delete',...await as('new'),sid});
await board('new','more');await board('new','more2',402);

// Homework of a month. A wrong request is not counted, deleting gives nothing back.
await work('new',400,{tasks:[]});let last;
for(let i=0;i<10;i++){last=await work('new');assert.equal(last.left,i<7?undefined:9-i)}
await call({action:'homework-delete',...await as('new'),id:last.id});
assert.equal((await work('new',402)).plan.what,'homework');
clock=Date.UTC(2027,1,28,21,59);await work('new',402);
clock=Date.UTC(2027,1,28,22,1);await work('new'); // March has begun in Kyiv.

// Whoever used the board before the limits starts with the free plan, and keeps every board.
const old=await as('old'),oldId='lasting-boards:'+people.old.subject;
for(let i=0;i<8;i++)await env.ROOMS.get(oldId).storage.put('board:b'+i,{sid:'b'+i,room:'0'.repeat(63)+i,token:'a'.repeat(64),invite:'b'.repeat(64),code:'ABCDEFGHJKL'+(2+i),revoke:'c'.repeat(64)});
assert.equal((await call({action:'plan-state',...old})).plan,'free');await board('old','b7');await board('old','b9',402);

// The owner is recognised by the code in the settings; nobody else may change anything.
const boss=await as('boss'),code=(await state('old')).code;
const admin=async(set,expect=200,who='boss',c=code)=>call({action:'plan-admin',...await as(who),code:c,set},expect);
await admin({plan:'unlimited'},403);
env.OWNER_CODES='MB-22222-22222, '+(await call({action:'plan-state',...boss})).code;
assert.equal((await state('boss')).owner,true);assert.equal((await state('boss')).plan,'unlimited');
await admin({plan:'unlimited'},403,'old');await admin(undefined,404,'boss','MB-33333-33333');await admin(undefined,400,'boss','x');
s=await admin();assert.equal(s.used.boards,8);assert.ok(!JSON.stringify(s).includes(people.old.subject));
for(const bad of [{},null,'x',{add:'boards',n:-1},{add:'trial',n:1},{plan:'full',until:1},{blocked:1}])await admin(bad,400);
s=await admin({add:'boards',n:4});assert.equal(s.max.boards,9);await board('old','b9');await board('old','b10',402);
await admin({add:'homework',n:2});for(let i=0;i<12;i++)await work('old');await work('old',402);
await admin({plan:'full',until:clock+30*DAY});await work('old');clock+=33*DAY;assert.ok((await state('old')).grace);await work('old');
clock+=5*DAY;s=await state('old');assert.equal(s.plan,'free');assert.equal(s.max.homework,10);assert.equal(s.max.boards,9);

// A blocked teacher creates nothing shared, but opens what there is.
await admin({blocked:true});assert.equal((await work('old',402)).plan.what,'blocked');
await call({action:'create',...await as('old')},402);await board('old','b7');await board('old','b30',402);
await call({action:'account-delete',...await as('old'),confirm:'DELETE_ACCOUNT_DATA'});
assert.deepEqual([...objects.get('teacher-limits:'+cleanCode(code)).storage.map],[['limits',{blocked:true}]]);
assert.equal((await state('old')).blocked,true);await admin({blocked:false});

// Minutes on the server: counted from the requests of open panels, refused before the next call only.
await as('call');await env.ROOMS.get('homework-list:'+people.call.subject).storage.put('set:x',{id:'x',title:'x',tasks:[],at:1});
const room=await call({action:'create',...await as('call')},201);assert.ok(!('teacher' in room));
const owner={room:room.room,token:room.token},join=async()=>{
 const m=await call({action:'join',room:room.room,token:room.invite});
 const id=(await call({action:'status',...owner})).members.at(-1).id;
 await call({action:'role-set',...owner,id,role:'editor'});return {id,room:room.room,token:m.token};
};
const one=await join(),two=await join();
const start=await call({action:'video-start',...owner,admit:[one.id,two.id]}),generation=start.generation;
for(const p of [owner,one,two])await call({action:'video-token',...p,generation});
for(let i=0;i<41*6;i++){clock+=10000;for(const p of [owner,one,two])await call({action:'video-state',...p})}
await call({action:'video-stop',...owner,generation});
s=await state('call');assert.equal(s.plan,'free');assert.equal(s.used.minutes,123);
no=await call({action:'video-start',...owner,direct:true,admit:[one.id,two.id]},402);assert.equal(no.plan.what,'minutes');
await call({action:'video-start',...owner},402);
// Two people still talk directly for free. Neither a third one nor a failed connection reaches the server.
asked.length=0;
const g=(await call({action:'video-start',...owner,direct:true,admit:[one.id]})).generation,direct=(p,op,d={},expect)=>call({action:'video-direct',...p,generation:g,op,...d},expect);
const a=(await direct(owner,'join')).attempt,b=(await direct(one,'join')).attempt;
assert.equal((await call({action:'video-admit',...owner,generation:g,id:two.id,allowed:true},402)).plan.what,'minutes');
assert.equal((await direct(owner,'relay',{attempt:a},402)).plan.what,'minutes');
assert.equal((await direct(one,'relay',{attempt:b},402)).plan,undefined);
assert.deepEqual(await call({action:'video-token',...one,generation:g},402),{error:'Plan restricted'});
assert.equal((await call({action:'video-state',...owner,attempt:a})).direct,true);
await call({action:'video-stop',...owner,generation:g});assert.deepEqual(asked,[]);

// The free plan shows the last lesson, to pupils too, and only the teacher learns that others are kept.
const lasting=await board('call','x'),r=objects.get(lasting.room).storage,seat={room:lasting.room,token:lasting.token};
await r.put('replays',[{id:1000,end:2000,n:1,parts:1,bytes:1},{id:5000,end:6000,n:1,parts:1,bytes:1}]);
let l=await call({action:'replay-list',...seat});assert.deepEqual([l.lessons.map(x=>x.id),l.kept],[[5000],1]);
await call({action:'replay-read',...seat,id:1000},404);
await admin({plan:'unlimited'},200,'boss',(await state('call')).code);clock+=301000;
l=await call({action:'replay-list',...seat});assert.equal(l.lessons.length,2);assert.equal(l.kept,undefined);

// A fault in the bookkeeping stops nobody.
const get=env.ROOMS.get;env.ROOMS.get=id=>id.startsWith('teacher-limits:')?{fetch:async()=>{throw Error('down')}}:get.call(env.ROOMS,id);
await work('new');await board('new','down');env.ROOMS.get=get;
Date.now=real;console.log('limits: passed');
