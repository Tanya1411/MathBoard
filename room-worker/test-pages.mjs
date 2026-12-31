// Closed pages never reach a pupil, and what a pupil sends back never harms them. Locked pages stay as the teacher made them.
import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
import {veil,unveil,lockedObjects,exercisesAnswered} from './pages.mjs';
const origin='https://mathboard.example',secret='test-secret-only-0123456789',rooms=new Map(),stores=new Map();
const RealResponse=globalThis.Response;
globalThis.Response=class extends RealResponse{constructor(body,opts={}){super(opts.status===101?null:body,opts.status===101?{status:200,headers:opts.headers}:opts);if(opts.status===101)this.webSocket=opts.webSocket}};
class Socket{readyState=1;sent=[];send(d){this.sent.push(JSON.parse(d))}serializeAttachment(a){this.saved=structuredClone(a)}deserializeAttachment(){return structuredClone(this.saved)}close(){this.readyState=3}}
globalThis.WebSocketPair=class{constructor(){this[0]={};this[1]=new Socket()}};
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,ROOMS:{idFromName:id=>id,get(id){
 if(!rooms.has(id)){
  const map=new Map(),accepted=[];stores.set(id,map);let lock=Promise.resolve();
  const storage={get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{for(const [key,x] of Object.entries(typeof k==='string'?{[k]:v}:k))map.set(key,structuredClone(x))},delete:async keys=>{for(const k of [keys].flat())map.delete(k)},list:async({prefix=''}={})=>new Map([...map].filter(([k])=>k.startsWith(prefix))),setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>map.clear()};
  rooms.set(id,new Room({storage,acceptWebSocket:s=>accepted.push(s),getWebSockets:()=>accepted.filter(s=>s.readyState===1),blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}},env));
 }
 return {fetch:(url,opts)=>rooms.get(id).fetch(new Request(url,opts))};
}}};
const call=async(body,expect=200)=>{const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env),d=await r.json();assert.equal(r.status,expect,JSON.stringify(d).slice(0,300));return d};

const point=(id,extra={})=>({_id:id,type:'point',x:id,...extra});
const plan=(...pages)=>({title:'Урок',pages:pages.map((m,i)=>({title:'Урок '+(i+1),notes:'',...m}))});
const board=(pages,metas,imgs={})=>JSON.stringify({pi:0,pages,lessonV4:plan(...metas),imgs});
const photo='data:image/png;base64,U0VDUkVU';

// A solution line by line on a locked page takes the pupil's lines and nothing else.
{
 const card=(id,rows,more={})=>({_id:id,type:'model',kind:'steps113',a:{x:0,y:0},b:{x:480,y:240},steps113:{rows,hide:false},...more}),task={expr:'2x=6'};
 const raw=board([[card(1,[task]),card(2,[task],{studentLocked:true})],[card(3,[task])]],[{studentLocked:true},{}]);
 const after=change=>{const d=JSON.parse(raw);change(d.pages[0][0],d);return [...exercisesAnswered(raw,JSON.stringify(d))]};
 const fill=o=>{o.steps113.rows.push({expr:'x=3',own:true});o.b={x:480,y:300}};
 assert.deepEqual(after(fill),[1]);assert.deepEqual(after((o,d)=>fill(d.pages[0][1])),[1],'an exercise locked itself is not answered');
 for(const spoil of [o=>{o.steps113.rows[0].expr='2x=8'},o=>{o.steps113.hide=true},o=>{o.a.x=5},o=>{o.size=9},o=>{o.studentLocked=true},o=>{o.steps113.rows=[]},o=>{o.steps113.rows.push({expr:'1',html:'x'})},o=>{o.b.z=1},(o,d)=>{d.pages[0].shift()}])assert(!after((o,d)=>{fill(o);spoil(o,d)}).includes(1),String(spoil));
}

// The two transformations on their own.
{
 const raw=board([[point(1),{_id:7,type:'label',of:{$id:5}},point(2)],[point(5),{_id:6,type:'img',iid:'i6'}],[point(8)]],[{},{notes:'SECRET',access:'closed'},{}],{i6:photo}),seen=veil(raw),d=JSON.parse(seen);
 assert.deepEqual(d.pages.map(p=>p.map(o=>o._id)),[[1,2],[],[8]],'an object that leans on a closed page waits with it');
 assert.deepEqual(d.lessonV4.pages[1],{title:'Урок 2',notes:'',access:'closed'});assert.deepEqual(d.imgs,{});assert(!/SECRET|U0VD/.test(seen));
 assert.equal(unveil(seen,raw),raw,'an untouched copy comes back whole');
 d.pages[0].push(point(9));assert.deepEqual(JSON.parse(unveil(JSON.stringify(d),raw)).pages[0].map(o=>o._id),[1,7,2,9]);
 for(const spoil of [x=>x.pages[1].push(point(20)),x=>{x.pages.splice(1,1);x.lessonV4.pages.splice(1,1)},x=>{x.pages.unshift([]);x.lessonV4.pages.unshift({title:''})},x=>{delete x.lessonV4.pages[1].access},x=>{delete x.lessonV4}]){const bad=JSON.parse(seen);spoil(bad);assert.equal(unveil(JSON.stringify(bad),raw),null)}
 const extra=JSON.parse(seen);extra.pages.push([point(30)]);extra.lessonV4.pages.push({title:'',access:'closed',studentLocked:true});
 const back=JSON.parse(unveil(JSON.stringify(extra),raw));assert.equal(back.pages.length,4);assert.deepEqual(back.lessonV4.pages[3],{title:''},'only the teacher closes and locks');
 const plain=board([[point(1)]],[{}]);assert.equal(veil(plain),plain);assert.equal(unveil(plain,plain),plain);
 assert.deepEqual(lockedObjects(board([[point(1),point(2,{studentWork:true})],[point(3),point(4,{studentLocked:true})]],[{studentLocked:true},{}])),[1,4]);
}

// On a locked page a pupil answers the exercises, and changes nothing else in them.
{
 const order={_id:1,type:'model',kind:'order-steps',orderTask:'t',orderRows:[2,1,3],orderChecked:false,a:{x:0,y:0},b:{x:9,y:9}},find={_id:2,type:'model',kind:'find-error',errorTask:'e',errorPicks:[],a:{x:0,y:0},b:{x:9,y:9}};
 const raw=board([[order,find,{...find,_id:3,studentLocked:true},point(4)],[{...find,_id:5}]],[{studentLocked:true},{}]);
 const after=change=>{const d=JSON.parse(raw);change(d.pages[0],d);return exercisesAnswered(raw,JSON.stringify(d))};
 assert.deepEqual(after(p=>{p[0].orderRows=[1,2,3];p[0].orderChecked=true;p[0].orderTouched=true;p[0].orderMissed=true;p[1].errorPicks=[2]}),[1,2]);
 assert.deepEqual(after(p=>{p[0].orderMissed='yes'}),[2]);
 assert.deepEqual(after(p=>{p[0].orderRows=[1,2,3];p[0].a.x=5;p[1].errorTask='other'}),[]);
 assert.deepEqual(after(p=>{p[0].orderRows='x'.repeat(99);p[1].errorPicks=[{big:1}]}),[]);
 assert(!after(p=>{p[2].errorPicks=[1];p[3].x=7}).some(id=>id>2),'an object locked by itself stays locked');
 assert.deepEqual(after((p,d)=>{d.pages[1].push(p.shift())}).filter(id=>id===1),[]);
}

// The answer typed under a ready task is the pupil's too; the task and its key are not, and plain text stays locked.
{
 const task={_id:1,type:'text',text:'1. 2+2',mbTask:1,mbTaskKey:'NA==',a:{x:0,y:0}},raw=board([[task,{...task,_id:2,studentLocked:true},{_id:3,type:'text',text:'т',a:{x:0,y:9}}]],[{studentLocked:true}]);
 const after=change=>{const d=JSON.parse(raw);change(d.pages[0]);return exercisesAnswered(raw,JSON.stringify(d)).includes(1)};
 assert(after(p=>{p[0].mbTaskReply='4'}));assert(!after(p=>{p[0].mbTaskReply='4';p[0].mbTaskKey='NQ=='}));assert(!after(p=>{p[0].mbTaskReply='4';p[0].text='1. 1+1'}));
 assert(!after(p=>{p[0].mbTaskReply='4'.repeat(121)}));assert(!after(p=>{p[0].mbTaskReply={x:1}}));
 const d=JSON.parse(raw);for(const o of d.pages[0])o.mbTaskReply='4';assert.deepEqual(exercisesAnswered(raw,JSON.stringify(d)),[1]);
}

// Notes of the teacher: never sent, and never lost, whatever a pupil does with the pages.
{
 const raw=board([[point(1)],[],[point(3)]],[{notes:'SECRET-A'},{notes:'SECRET-B'},{notes:''}]),seen=veil(raw);
 assert(!/SECRET/.test(seen));assert.equal(unveil(seen,raw),raw);
 const after=change=>{const d=JSON.parse(seen);change(d);return JSON.parse(unveil(JSON.stringify(d),raw)).lessonV4.pages.map(m=>m.notes)};
 assert.deepEqual(after(d=>{d.pages.unshift([]);d.lessonV4.pages.unshift({title:'нова',notes:''})}),['','SECRET-A','SECRET-B','']);
 assert.deepEqual(after(d=>{d.pages.reverse();d.lessonV4.pages.reverse()}),['','SECRET-B','SECRET-A']);
 assert.deepEqual(after(d=>{d.pages[0]=[]}),['SECRET-A','SECRET-B',''],'an erased page is still the same page');
 assert.deepEqual(after(d=>{d.pages.shift();d.lessonV4.pages.shift()}),['SECRET-B','']);
 assert.deepEqual(after(d=>{d.lessonV4.pages[0].notes='учень';d.lessonV4.pages[2].notes='учень'}),['SECRET-A','SECRET-B',''],'a pupil does not write notes');
 const left=JSON.parse(raw);left.lessonV4.pages.push({title:'',notes:'SECRET-C'});assert(!/SECRET/.test(veil(JSON.stringify(left))));
}

// Objects only the teacher sees: hidden with whatever leans on them, kept in place, safe from a pupil's eraser.
{
 const pen=(id,extra={})=>({_id:id,type:'pen',pts:'0 0 1 1',...extra});
 const raw=board([[point(1),pen(2,{teacherOnly:'k',text:'SECRET'}),{_id:3,type:'label',of:{$id:2}},point(4),{_id:5,type:'eraser',pts:'0 0'},{_id:6,type:'img',iid:'i6',teacherOnly:true}],[point(9)]],[{},{}],{i6:photo}),seen=veil(raw),d=JSON.parse(seen);
 assert.deepEqual(d.pages[0].map(o=>o._id),[1,4,5]);assert(!/SECRET|U0VD|teacherOnly/.test(seen));assert.deepEqual(d.imgs,{});assert.equal(unveil(seen,raw),raw);
 const after=change=>{const x=JSON.parse(seen);change(x);const back=unveil(JSON.stringify(x),raw);return back&&JSON.parse(back)};
 let back=after(x=>x.pages[0].push({_id:7,type:'eraser',pts:'0 0'}));
 assert.deepEqual(back.pages[0].map(o=>o._id),[1,2,3,4,5,6,7]);assert.deepEqual(back.pages[0].at(-1).keepInkIds,[2]);assert(!('keepInkIds' in back.pages[0][4]),'the eraser that was there before stays as it was');
 const again=veil(JSON.stringify(back));assert(!/keepInkIds/.test(again));assert.equal(unveil(again,JSON.stringify(back)),JSON.stringify(back));
 back=after(x=>{x.pages.unshift([]);x.lessonV4.pages.unshift({title:'',notes:''})});assert.deepEqual(back.pages[1].map(o=>o._id),[1,2,3,4,5,6]);assert(back.imgs.i6);
 assert.equal(after(x=>x.pages[0].push(point(2))),null);
 assert(!('teacherOnly' in after(x=>{x.pages[0][0].teacherOnly=true}).pages[0][0]),'a pupil hides nothing');
}
// Stages of the lesson: a pupil does not learn the names of those ahead, and cannot lose them for the teacher.
{
 const block=(name,stage)=>({name,x:0,y:0,w:9,h:9,...(stage?{stage}:{})}),blocks=[block('Розминка','a'),block('Вид'),block('SECRET','b')];
 const raw=board([[point(1,{lessonStage:'a'}),point(2,{lessonStage:'b',teacherOnly:'b'})],[]],[{title:'Т',blocks,studentLocked:false},{}]),seen=veil(raw),d=JSON.parse(seen);
 assert(!/SECRET/.test(seen));assert.deepEqual(d.lessonV4.pages[0].blocks,blocks.slice(0,2));assert.equal(unveil(seen,raw),raw);
 d.pages.unshift([]);d.lessonV4.pages.unshift({title:'',notes:''});delete d.lessonV4.pages[1].blocks;
 assert.deepEqual(JSON.parse(unveil(JSON.stringify(d),raw)).lessonV4.pages[1].blocks,blocks);
 const first=board([[point(2,{teacherOnly:'b'})]],[{blocks:[blocks[2]]}]);assert(!('blocks' in JSON.parse(veil(first)).lessonV4.pages[0]));assert.equal(unveil(veil(first),first),first);
}

const teacherToken=(await signTeacherSession('one',secret)).teacherToken;
const mine=await call({action:'lasting-open',teacherToken,sid:'pupil-1'}),own={room:mine.room,token:mine.token};
const joined=await call({action:'lasting-join',code:mine.code,name:'Оля'}),me={room:joined.room,token:joined.token};
const id=(await call({action:'status',...own})).members.at(-1).id;await call({action:'role-set',...own,id,role:'editor'});
const read=who=>call({action:'board-read',...who,packed:true});
const write=(who,base,raw,expect=200)=>call({action:'board-write',...who,base,raw,merge:true,packed:true},expect);
const pages=d=>JSON.parse(d.raw).pages.map(p=>p.map(o=>o._id));
const metas=[{studentLocked:true,notes:'SECRET-NOTE'},{access:'closed',notes:'SECRET-NOTES'},{notes:'SECRET-THIRD'}];
const second=[point(5,{text:'SECRET-TASK'}),{_id:6,type:'img',iid:'i6'}];
let raw=board([[point(1),point(2)],second,[]],metas,{i6:photo}),{revision}=await write(own,(await read(own)).revision,raw);

// Reading.
let seen=await read(me);assert.deepEqual(pages(seen),[[1,2],[],[]]);assert(!/SECRET|mbimg/.test(JSON.stringify(seen)));
assert.deepEqual(pages(await read(own)),[[1,2],[5,6],[]]);
assert(!/SECRET|mbimg/.test(JSON.stringify(await call({action:'board-read',...me}))),'also for a page of an older site version');

// A pupil writes beside a locked task; the closed page stays whole, also after a merge of two versions.
const from=JSON.parse(seen.raw),mineToo=structuredClone(from);
mineToo.pages[0].push(point(10,{studentWork:true}));
revision=(await write(me,revision,JSON.stringify(mineToo))).revision;assert.deepEqual(pages(await read(own)),[[1,2,10],[5,6],[]]);
const teacher=JSON.parse((await read(own)).raw);teacher.pages[1].push(point(11,{text:'SECRET-MORE'}));teacher.pages.push([point(12)]);teacher.lessonV4.pages.push({title:'Новий',notes:''});
await write(own,revision,JSON.stringify(teacher));
mineToo.pages[0].push(point(13,{studentWork:true}));
const merged=await write(me,revision,JSON.stringify(mineToo));assert.equal(merged.merged,true);assert(!/SECRET/.test(merged.raw),'the merged answer is veiled too');
assert.deepEqual(pages(merged),[[1,2,10,13],[],[],[12]]);assert.deepEqual(pages(await read(own)),[[1,2,10,13],[5,6,11],[],[12]]);revision=merged.revision;

// What a pupil may not do.
const attempt=async(change,expect=423)=>{const d=JSON.parse((await read(me)).raw);change(d);await write(me,revision,JSON.stringify(d),expect)};
await attempt(d=>{d.pages[0][0].x=99});await attempt(d=>{d.pages[0].splice(1,1)});
// A pupil's page of an older version calls the teacher's object the pupil's own: the room does not believe it.
await attempt(d=>{d.pages[0][0].studentWork=true},200);assert(!('studentWork' in JSON.parse((await read(own)).raw).pages[0][0]));
{const plain=board([[point(1),point(2,{studentWork:true})]],[{}]),d=JSON.parse(plain);d.pages[0][0].studentWork=true;d.pages[0].push(point(3,{studentWork:true}));
 assert.deepEqual(JSON.parse(unveil(JSON.stringify(d),plain)).pages[0].map(o=>o.studentWork===true),[false,true,true])}
await attempt(d=>{d.pages[1].push(point(40))});await attempt(d=>{delete d.lessonV4.pages[1].access});await attempt(d=>{d.pages.splice(1,1);d.lessonV4.pages.splice(1,1)});await attempt(d=>{delete d.lessonV4.pages[0].studentLocked});
assert.deepEqual(pages(await read(own)),[[1,2,10,13],[5,6,11],[],[12]]);
{const d=JSON.parse((await read(me)).raw);d.pages[0]=d.pages[0].filter(o=>o._id!==10);d.pages[0].find(o=>o._id===13).x=7;revision=(await write(me,revision,JSON.stringify(d))).revision}
assert.deepEqual(pages(await read(own))[0],[1,2,13],'their own writing stays theirs');
assert.deepEqual(JSON.parse((await read(own)).raw).lessonV4.pages.map(m=>m.notes),['SECRET-NOTE','SECRET-NOTES','SECRET-THIRD',''],'notes survive every change of a pupil');

// More than a hundred objects under one lock; the teacher edits them freely.
{const d=JSON.parse((await read(own)).raw);for(let i=0;i<300;i++)d.pages[0].push(point(1000+i));revision=(await write(own,revision,JSON.stringify(d))).revision}
await attempt(d=>{d.pages[0].at(-1).x=1});
{const d=JSON.parse((await read(own)).raw);d.pages[0].at(-1).x=1;revision=(await write(own,revision,JSON.stringify(d))).revision}

// Comments on a hidden task wait for the page.
await call({action:'feedback-add',...own,base:revision,id:5,text:'SECRET-COMMENT'});await call({action:'feedback-add',...own,base:revision,id:1,text:'Гарно'});
const comments=await call({action:'feedback-list',...me});assert.deepEqual(comments.threads.map(t=>t.text),['Гарно']);
const hiddenThread=(await call({action:'feedback-list',...own})).threads[0].id;await call({action:'feedback-reply',...me,thread:hiddenThread,text:'?'},409);

// Live lines, typing, videos and the cursor of the teacher.
const connect=async who=>{const {ticket}=await call({action:'socket-ticket',...who}),room=rooms.get(who.room),before=new Set(room.sockets());await room.socket(new Request('https://room.internal/socket',{headers:{Upgrade:'websocket','Sec-WebSocket-Protocol':'mb-room-v1, ticket.'+ticket}}));return room.sockets().find(s=>!before.has(s))};
const ownWs=await connect(own),myWs=await connect(me),room=rooms.get(own.room);
const live=async(page,n)=>{myWs.sent.length=0;for(const m of [{type:'ink',n,page,t:'pen',color:'#112233',size:2,from:0,p:[0,0,100,0],cursor:true},{type:'ink-text',n:n+1,page,x:1,y:1,look:{color:'#112233',fs:20},text:'SECRET-TYPED'},{type:'video',item:5,n:1,page,v:'abcdefghijk',at:0,play:true},{type:'cursor',page,revision,x:1,y:1}]){const a=ownWs.deserializeAttachment();ownWs.serializeAttachment({...a,last:0,videoAt:0});await room.webSocketMessage(ownWs,JSON.stringify(m))}return myWs.sent.map(m=>m.type)};
assert.deepEqual(await live(1,1),['cursor-hide']);assert.deepEqual(await live(50,3),['cursor-hide']);
const shown=await live(0,5);assert(shown.includes('ink')&&shown.includes('ink-text')&&shown.includes('video')&&shown.includes('cursor'),shown.join());

// The recorded lesson has no closed pages either.
const lessons=(await call({action:'replay-list',...me})).lessons;assert.equal(lessons.length,1);
assert(!/SECRET|mbimg/.test(JSON.stringify(await call({action:'replay-read',...me,id:lessons[0].id}))));

// An answer beside the task: absent for the pupil with its comments, until the teacher shows it.
{const d=JSON.parse((await read(own)).raw);d.pages[2].push(point(60,{text:'SECRET-ANSWER',teacherOnly:'k'}));revision=(await write(own,revision,JSON.stringify(d))).revision}
await call({action:'feedback-add',...own,base:revision,id:60,text:'SECRET-HINT'});
assert(!/SECRET/.test((await read(me)).raw));assert(!/SECRET/.test(JSON.stringify(await call({action:'feedback-list',...me}))));
{const d=JSON.parse((await read(me)).raw);d.pages[2].push(point(61));revision=(await write(me,revision,JSON.stringify(d))).revision}
assert.deepEqual(pages(await read(own))[2],[60,61]);
{const d=JSON.parse((await read(own)).raw);delete d.pages[2][0].teacherOnly;revision=(await write(own,revision,JSON.stringify(d))).revision}
assert(/SECRET-ANSWER/.test((await read(me)).raw));

// One tap opens the page.
{const d=JSON.parse((await read(own)).raw);delete d.lessonV4.pages[1].access;revision=(await write(own,revision,JSON.stringify(d))).revision}
assert(myWs.sent.some(m=>m.type==='revision'&&m.revision===revision));seen=await read(me);assert.deepEqual(pages(seen)[1],[5,6,11]);assert(/SECRET-TASK/.test(seen.raw)&&!/SECRET-(NOTE|THIRD)/.test(seen.raw));
assert.match((await call({action:'image-read',...me,ref:JSON.parse(seen.raw).imgs.i6})).data,/^data:image/);
assert((await live(1,7)).includes('ink'));
console.log('PASS closed and locked pages: reading, merging, refusals, comments, live messages, replay, opening');
