// The course of a lesson: recorded by the real Worker, rebuilt by the page's own code.
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import worker,{Room,signTeacherSession} from './worker.mjs';
import {boardDelta} from './replay.mjs';
import {BoardStore} from './board-store.mjs';
import '../public/lesson-replay.js';
const {step,timeline}=globalThis.mbReplayCore;
const origin='https://mathboard.example',secret='test-secret-only-0123456789',stores=new Map(),rooms=new Map();
let writes=0;
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,ROOMS:{idFromName:id=>id,get(id){
 if(!rooms.has(id)){
  const map=new Map();stores.set(id,map);let lock=Promise.resolve();
  const storage={get:async k=>structuredClone(map.get(k)),
   put:async(k,v)=>{const all=typeof k==='string'?{[k]:v}:k;assert(Object.keys(all).length<=128);for(const [key,x] of Object.entries(all)){writes++;assert((x?.length||x?.data?.length||JSON.stringify(x)?.length||0)<2e6,key+' outgrew one value');map.set(key,structuredClone(x))}},
   delete:async keys=>{for(const k of [keys].flat())map.delete(k)},list:async({prefix=''}={})=>new Map([...map].filter(([k])=>k.startsWith(prefix))),setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>map.clear()};
  rooms.set(id,new Room({storage,blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}},env));
 }
 return {fetch:(url,opts)=>rooms.get(id).fetch(new Request(url,opts))};
}}};
const send=async(url,body,expect,type='application/json')=>{const r=await worker.fetch(new Request('https://rooms.example/api/rooms'+url,{method:'POST',headers:{Origin:origin,'Content-Type':type},body}),env);const d=await r.json();assert.equal(r.status,expect,JSON.stringify(d).slice(0,200));return d};
const call=(body,expect=200)=>send('',JSON.stringify(body),expect);
const real=Date.now;let shift=0;Date.now=()=>real()+shift;const MIN=60000;
let revision;const ink=(id,pts='0 0 100 0 0 100',extra={})=>({_id:id,type:'pen',color:'#112233',size:2,pts,...extra});
const board=(pages,imgs={})=>JSON.stringify({pi:0,pages,imgs});
const save=async(me,raw)=>{const d=await send('/board/'+me.room,gzipSync(JSON.stringify({action:'board-write',...me,base:revision,raw,packed:true})),200,'application/octet-stream');revision=d.revision;return d};
const lesson=async(me,id)=>{const events=[];let part=0;do{const d=await call({action:'replay-read',...me,id,part});events.push(...d.events.split('\n').filter(Boolean).map(x=>JSON.parse(x)));part=d.next}while(part!==null);return events};
const last=events=>events.reduce((s,e)=>step(s,e),{pages:[[]],imgs:{}});

// Any change between two boards is restored exactly, objects that stayed are shared.
const random=(()=>{let s=7;return n=>(s=(s*48271)%2147483647)%n})();
for(let round=0;round<400;round++){
 const make=()=>{const ids=Array.from({length:12},(_,i)=>i+1).sort(()=>random(2)-.5).slice(0,random(12)),pages=Array.from({length:1+random(3)},()=>[]);for(const id of ids)pages[random(pages.length)].push(ink(id,'0 0 '+random(3)+' 1'));return {pages,imgs:{}}};
 const a=make(),b=random(4)?make():structuredClone(a),d=boardDelta(a,b);
 if(!d){assert.deepEqual(a,b);continue}
 const copy=JSON.stringify(a);assert.deepEqual(step(a,JSON.parse(JSON.stringify(d))).pages,b.pages);assert.equal(JSON.stringify(a),copy);
}
assert.deepEqual(Object.keys(boardDelta({pages:[[ink(1)]]},{pages:[[ink(1),ink(2)]]})),['s'],'a new line is stored alone');

const teacherToken=(await signTeacherSession('one',secret)).teacherToken;
const mine=await call({action:'lasting-open',teacherToken,sid:'pupil-1'}),own={room:mine.room,token:mine.token},store=stores.get(mine.room);
const enter=async()=>{const d=await call({action:'lasting-join',code:mine.code,name:'Оля'}),id=(await call({action:'status',...own})).members.at(-1).id;return {id,me:{room:d.room,token:d.token}}};
revision=(await call({action:'board-read',...own})).revision;

// Preparing alone leaves no trace: a pupil must not see what the teacher tried out and erased.
await save(own,board([[ink(1),ink(2)]]));await save(own,board([[ink(1)]]));
assert.equal((await call({action:'board-read',...own})).replay,false);
assert.deepEqual((await call({action:'replay-list',...own})).lessons,[]);
const {id,me}=await enter();
await save(own,board([[ink(1),ink(3)]]));
assert.equal((await call({action:'replay-list',...own})).lessons.length,0,'a person who is still waiting is not a pupil');
await call({action:'replay-list',...me},423);
await call({action:'role-set',...own,id,role:'editor'});

// A lesson: lines one by one, a moved and an erased object, a second page, a photo.
const photo=(await send('/board/'+own.room,gzipSync(JSON.stringify({action:'image-put',...own,data:'data:image/png;base64,AAAA'})),200,'application/octet-stream')).ref;
let page=[ink(1),ink(3)];const before=writes;
for(let i=10;i<60;i++){shift+=2000;page=[...page,ink(i,'1000 1000 '+i+' 5 9 9')];await save(i%2?own:me,board([page]))}
assert(writes-before<50*3+8,'watching a lesson again must not cost a written row for every save');
shift+=2000;page=page.filter(o=>o._id!==20).map(o=>o._id===21?{...o,pts:'5 5 5 5'}:o);await save(own,board([page]));
shift+=2000;await save(own,board([page,[{_id:99,type:'img',iid:'i7',a:{x:0,y:0},b:{x:9,y:9}}]],{i7:photo}));
const [row]=(await call({action:'replay-list',...me})).lessons;
assert.equal(row.changes,52);assert.equal(row.teacher,true);assert(row.end-row.start>100000);
let events=await lesson(me,row.id);
assert(!JSON.stringify(events[0]).includes('"_id":2,'),'the erased preparation is not in the lesson');
assert.deepEqual(events[0].k.pages[0].map(o=>o._id),[1,3]);
assert.deepEqual(last(events).pages,[page,[{_id:99,type:'img',iid:'i7',a:{x:0,y:0},b:{x:9,y:9}}]]);
assert.equal(last(events).imgs.i7,photo);
assert((await rooms.get(mine.room).replays.photos()).has(photo.slice(6,22)));
assert(!/Оля|Учасник/.test(JSON.stringify([events,[...store].filter(([k])=>k.startsWith('replay'))])),'no names in the course of a lesson');

// Any moment can be opened, in any order.
const line=timeline(events);
for(const i of [52,3,0,30,29,51,52])assert.deepEqual(line.state(i).pages,events.slice(0,i+1).reduce((s,e)=>step(s,e),null).pages);
assert.equal(line.at(line.length).index,events.length-1);assert.deepEqual(line.at(line.length).strokes,[]);
assert.equal(line.moments.at(-1).page,1);
const m=line.moments[5],half=line.at(m.at-m.writing/2);assert.equal(half.index,5);assert(half.strokes[0].part>.4&&half.strokes[0].part<.6);
const slow=timeline([{t:0,k:{pages:[[]]}},{t:20*MIN,s:[[0,ink(1)]]}]);assert(slow.length<3000,'long pauses are cut');

// The teacher works on while the pupil is away; the next recorded change starts from the board as it is then.
shift+=5*MIN;page=[...page,ink(200)];await save(own,board([page]));
assert.equal((await call({action:'replay-list',...own})).lessons[0].changes,52);
const again=await call({action:'lasting-join',code:mine.code,name:'Оля'}),second=(await call({action:'status',...own})).members.at(-1).id;await call({action:'role-set',...own,id:second,role:'editor'});
const back={room:again.room,token:again.token};
page=[...page,ink(201)];await save(back,board([page]));
events=await lesson(back,row.id);assert.deepEqual(last(events).pages,[page]);assert(events.at(-2).k);

// Going back to an earlier version belongs to the lesson too.
const history=await call({action:'history-list',...own}),older=history.entries.at(-1).revision;
revision=(await call({action:'history-restore',...own,base:revision,revision:older,packed:true})).revision;
const now=JSON.parse((await call({action:'board-read',...own,packed:true})).raw);
assert.deepEqual(last(await lesson(own,row.id)).pages,now.pages);

// After a break a new lesson begins. A pupil alone is marked as working without the teacher.
shift+=60*MIN;const kid=await call({action:'lasting-join',code:mine.code,key:again.key}),alone={room:kid.room,token:kid.token};
page=[...now.pages[0],ink(300)];await save(alone,board([page]));
let list=(await call({action:'replay-list',...alone})).lessons;
assert.deepEqual(list.map(l=>l.teacher),[false,true]);
assert.deepEqual(last(await lesson(alone,row.id)).pages,now.pages,'the finished lesson keeps its last changes');

// A failure to record never prevents saving, and the record finds its way back.
const keep=rooms.get(mine.room).replays.record;rooms.get(mine.room).replays.record=async()=>{throw Error('broken')};
page=[...page,ink(301)];await save(alone,board([page]));rooms.get(mine.room).replays.record=keep;
page=[...page,ink(302)];await save(alone,board([page]));
assert.deepEqual(last(await lesson(alone,list[0].id)).pages,[page]);

// Only the teacher deletes, everything of that lesson goes, and foreign numbers open nothing.
await call({action:'replay-delete',...alone,id:row.id},403);
await call({action:'replay-read',...alone,id:1},404);await call({action:'replay-read',...alone,id:'x'},400);await call({action:'replay-read',...alone,id:row.id,part:-1},400);
await call({action:'replay-delete',...own,id:row.id});await call({action:'replay-read',...alone,id:row.id},404);
assert(![...store.keys()].some(k=>k.startsWith('replay:'+row.id)));
await call({action:'replay-delete',...own,id:list[0].id});assert.equal((await call({action:'board-read',...own})).replay,false);
page=[...page,ink(303)];await save(alone,board([page]));assert.equal((await call({action:'board-read',...own})).replay,true);

// Old lessons give way when the space for lessons is used up; the board stays.
const busy=store.get('replays');store.set('replays',[{id:5,start:5,end:6,n:1,bytes:31e6,parts:1,photos:[]},...busy]);store.set('replay:5:0',new Uint8Array(3));
let noise='0 0';for(let i=0;i<90000;i++)noise+=' '+(random(2000)-1000)+' '+(random(2000)-1000);
for(let i=0;i<6;i++){shift+=1000;await save(alone,board([[ink(900+i,noise)]]))}
list=(await call({action:'replay-list',...own})).lessons;
assert(!list.some(l=>l.id===5)&&!store.has('replay:5:0'));
assert.deepEqual(last(await lesson(own,list[0].id)).pages,[[ink(905,noise)]]);

// Photos of kept lessons are the last to go when photos fill the room.
for(const past of [1,400]){
 const hashes=Array.from({length:400},(_,i)=>(i+1).toString(16).padStart(16,'0').padEnd(64,'0')),map=new Map([['images',Object.fromEntries(hashes.map(h=>[h,{n:10,at:0}]))],...hashes.map(h=>['image:'+h,'x'])]);
 const photos=new BoardStore({get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{for(const [a,b] of typeof k==='string'?[[k,v]]:Object.entries(k))map.set(a,b)},delete:async keys=>{for(const k of [keys].flat())map.delete(k)}},async()=>new Set(hashes.slice(0,past).map(h=>h.slice(0,16))));
 assert.equal((await photos.putImage('data:image/png;base64,AAAA',Date.now())).status,200);
 assert.equal(map.has('image:'+hashes[0]),past===1);assert(!map.has('image:'+hashes[399]));
}

// Rooms for one lesson live four hours and keep no lessons.
const short=await call({action:'create',teacherToken},201),host={room:short.room,token:short.token};revision=0;
await call({action:'join',room:short.room,token:short.invite});await save(host,board([[ink(1)]]));await save(host,board([[ink(1),ink(2)]]));
assert.equal((await call({action:'board-read',...host})).replay,undefined);assert(![...stores.get(short.room).keys()].some(k=>k.startsWith('replay')));
console.log('Lessons on a lasting board are kept and can be watched again.');
