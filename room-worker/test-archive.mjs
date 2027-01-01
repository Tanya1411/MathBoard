// Past lessons leave a lasting board and come back: nothing written is lost, also what was on its way.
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

import {createHash} from 'node:crypto';
import {mergeBoards} from './worker.mjs';
const mine=await call({action:'lasting-open',teacherToken:'one',sid:'s1'}),owner={room:mine.room,token:mine.token},store=objects.get(mine.room).storage.map;
const join=await call({action:'lasting-join',code:mine.code,name:'Іван'}),kid={room:join.room,token:join.token};
await call({action:'role-set',...owner,id:(await call({action:'status',...owner})).members.find(m=>m.role==='pending').id,role:'editor'});
const read=async(who=owner)=>{const d=await call({action:'board-read',...who,packed:true});return {...d,board:JSON.parse(d.raw)}};
const titles=b=>b.lessonV4.pages.map(m=>m.title),list=async()=>(await call({action:'archive-list',...owner})).lessons;
const write=async(who,base,board,expect=200)=>call({action:'board-write',...who,base,merge:true,packed:true,raw:JSON.stringify(board)},expect);
const line=(n,more={})=>({_id:n,type:'line',a:{x:0,y:0},b:{x:n,y:1},...more}),at={a:{x:0,y:0},b:{x:9,y:9}};
const photo='data:image/png;base64,'+'A'.repeat(400);
const plan=n=>({title:'Урок '+n,notes:'нотатка '+n,studentLocked:true,...(n===4?{access:'closed'}:{})});
const lesson=()=>({pi:0,imgs:{i1:photo},lessonV4:{title:'Курс',grade:'8',goal:'',pages:[1,2,3,4].map(plan)},pages:[
 [line(1),{_id:10,type:'line',a:{x:0,y:0},b:{$id:1}},{_id:11,type:'img',iid:'i1',...at},{_id:12,type:'model',kind:'find-error',errorTask:'fraction-add',errorPicks:[2],...at}],
 [line(2)],[line(3),line(30)],[line(4)]]});
await write(owner,(await read()).revision,lesson());

// The pupil writes on two lessons, then the first is put away.
let d=await read(kid);d.board.pages[0].push(line(100,{studentWork:true}));d.board.pages[1].push(line(101,{studentWork:true}));await write(kid,d.revision,d.board);
const before=await read(),late=await read(kid);
await call({action:'archive-put',...kid,base:before.revision,pages:[0]},403);
await call({action:'archive-put',...owner,base:before.revision-1,pages:[0]},409);
for(const pages of [[],[9],[0,0],'0',undefined])await call({action:'archive-put',...owner,base:before.revision,pages},400);
await call({action:'page-set',...owner,base:before.revision,page:1,view:{x:0,y:0,w:100,h:100}});
const put=await call({action:'archive-put',...owner,base:before.revision,pages:[0],packed:true});
assert.deepEqual(titles(JSON.parse(put.raw)),['Урок 2','Урок 3','Урок 4']);assert.equal(put.presenterPage,0,'the teacher stays at the same lesson');assert.ok(put.presenterView);
assert.deepEqual(JSON.parse(put.raw).imgs,{});
let [row]=await list();assert.equal(row.title,'Урок 1');assert.equal(row.pupil,true);
const kept=JSON.parse((await call({action:'archive-read',...owner,id:row.id})).raw);
assert.deepEqual(kept.pages[0],before.board.pages[0],'everything of the lesson is in the archive');assert.deepEqual(kept.lessonV4.pages,[before.board.lessonV4.pages[0]]);
assert.deepEqual((await call({action:'archive-exercises',...owner})).exercises.map(o=>o.errorPicks),[[2]]);
for(const action of ['archive-list','archive-read','archive-exercises','archive-delete','archive-restore'])await call({action,...kid,id:row.id,base:1},403);

// Lines that were on their way: one to another lesson, one to the lesson that is already put away.
late.board.pages[0].push(line(102,{studentWork:true}));late.board.pages[1].push(line(103,{studentWork:true}));
const merged=await write(kid,late.revision,late.board);assert.equal(merged.merged,true);
assert.deepEqual((await read()).board.pages[0].map(o=>o._id),[2,101,103]);
const inside=async()=>JSON.parse((await call({action:'archive-read',...owner,id:row.id})).raw).pages[0].map(o=>o._id);
assert.deepEqual(await inside(),[1,10,11,12,100,102]);
// A pupil cannot change the teacher's task through the archive either.
late.board.pages[0][0]={...late.board.pages[0][0],b:{x:77,y:7}};await write(kid,late.revision,late.board,409);
assert.deepEqual(await inside(),[1,10,11,12,100,102]);

// A photo of a lesson that was put away is never thrown out to make room.
const ref=Object.values(kept.imgs)[0].slice(6),clock=Date.now;assert.equal(ref,createHash('sha256').update(photo).digest('hex'));
Date.now=()=>clock()+3600000;
for(let i=0;i<12;i++){const now=await read();await write(owner,now.revision,{...now.board,pages:now.board.pages.map((p,k)=>k===1?[line(3),line(30,{n:i})]:p)})}
store.set('images',Object.fromEntries([[ref,{n:10,at:0}],...Array.from({length:400},(_,i)=>[i.toString(16).padStart(64,'0'),{n:10,at:0}])]));
const room=(await import('./board-store.mjs')).BoardStore,{archivePhotos}=await import('./archive.mjs'),storage=objects.get(mine.room).storage;
assert.equal((await new room(storage,undefined,()=>archivePhotos(storage)).putImage('data:image/png;base64,BBBB',Date.now())).status,200);
assert.ok(store.get('images')[ref]&&store.has('image:'+ref));assert.ok(Object.keys(store.get('images')).length<10);
Date.now=clock;
// An hour later the pupil comes in again with the same device.
kid.token=(await call({action:'lasting-join',code:mine.code,key:join.key})).token;

// Two more lessons go at once; they come back in any order, each to its own place.
await call({action:'archive-put',...owner,base:(await read()).revision,pages:[0,1],packed:true});
assert.deepEqual(titles((await read()).board),['Урок 4']);
const id=async title=>(await list()).find(r=>r.title===title).id,back=async title=>call({action:'archive-restore',...owner,base:(await read()).revision,id:await id(title),packed:true});
const old=await read(kid);assert.deepEqual(old.board.pages,[[]],'a closed lesson stays closed');
assert.equal((await back('Урок 2')).page,0);assert.equal((await back('Урок 1')).page,0);assert.equal((await back('Урок 3')).page,2);
const all=await read();assert.deepEqual(titles(all.board),['Урок 1','Урок 2','Урок 3','Урок 4']);
assert.deepEqual(all.board.pages[0].map(o=>o._id),[1,10,11,12,100,102]);assert.equal(all.board.lessonV4.pages[0].notes,'нотатка 1');
assert.equal(all.board.imgs[all.board.pages[0][2].iid],'mbimg:'+ref);
assert.deepEqual(await list(),[]);assert.deepEqual([...store.keys()].filter(k=>k.startsWith('archive:')),[]);

// The same lesson from an earlier version of the board is not doubled.
await call({action:'archive-put',...owner,base:all.revision,pages:[1],packed:true});
await call({action:'history-restore',...owner,base:all.revision+1,revision:all.revision});
await call({action:'archive-restore',...owner,base:all.revision+2,id:await id('Урок 2')},422);
await call({action:'archive-delete',...owner,id:await id('Урок 2')});await call({action:'archive-delete',...owner,id:'x'},404);assert.deepEqual(await list(),[]);

// A lesson whose numbers were taken meanwhile gets new ones, its links too. The only page leaves an empty one behind.
let now=await read();now.board.pages=[now.board.pages[0]];now.board.lessonV4.pages.length=1;await write(owner,now.revision,now.board);
await call({action:'archive-put',...owner,base:(await read()).revision,pages:[0]});
now=await read();assert.deepEqual(now.board.pages,[[]]);assert.equal(titles(now.board)[0],'Сторінка 1');
now.board.pages=[[line(1),line(5)]];await write(owner,now.revision,now.board);
assert.equal((await back('Урок 1')).page,1);
now=await read();const [first,second]=now.board.pages[1];assert.notEqual(first._id,1);assert.equal(second.b.$id,first._id);

// Pages that lean on each other stay together.
now.board.pages[0].push({_id:900,type:'func',graphId:String(first._id)});await write(owner,now.revision,now.board);
for(const pages of [[0],[1],[0,1]])await call({action:'archive-put',...owner,base:(await read()).revision,pages},422);

// The board of one lesson only, and the archive of a room that is not lasting.
const temporary=await call({action:'create',teacherToken:'one'},201);await call({action:'archive-list',room:temporary.room,token:temporary.token},409);

// Merging by itself: pages taken away or put in between are followed only when it is certain where everything is.
const plain=(...pages)=>JSON.stringify({pi:0,pages:pages.map(p=>p.map(n=>line(n))),lessonV4:{pages:pages.map(p=>({title:'p'+p[0]}))}});
const shape=raw=>raw&&JSON.parse(raw).pages.map(p=>p.map(o=>o._id));
assert.deepEqual(shape(mergeBoards(plain([1],[2],[3]),plain([1],[2,9],[3]),plain([2],[3]))),[[2,9],[3]]);
assert.deepEqual(shape(mergeBoards(plain([2],[3]),plain([2,9],[3]),plain([1],[2],[3]))),[[1],[2,9],[3]]);
assert.deepEqual(shape(mergeBoards(plain([1],[2],[3]),plain([1],[2],[3,9]),plain([2],[3],[4]))),[[2],[3,9],[4]],'a lesson away and a new one added');
assert.equal(mergeBoards(plain([1],[2]),plain([1,9],[2]),plain([2])),null,'a changed page is never dropped');
assert.equal(mergeBoards(plain([1],[2],[3]),plain([1],[2,9],[3]),plain([3],[2])),null);
console.log('PASS past lessons are put away and brought back with everything written on them');
