import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
const origin='https://mathboard.example',secret='test-secret-only-not-production';
const map=new Map(),storage={get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{if(typeof k==='string')map.set(k,structuredClone(v));else for(const [key,value] of Object.entries(k))map.set(key,structuredClone(value))},setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>map.clear()};
let lock=Promise.resolve();const room=new Room({storage,blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}});
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,ROOMS:{idFromName:x=>x,get:()=>({fetch:(url,opts)=>room.fetch(new Request(url,opts))})}};
async function call(data,status=200){
 const r=await worker.fetch(new Request('https://room.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)}),env);
 const d=await r.json();assert.equal(r.status,status,JSON.stringify({action:data.action,wanted:status,actual:r.status,error:d.error}));return d;
}
const created=await call({action:'create',teacherToken:(await signTeacherSession('scope-test',secret)).teacherToken},201),owner={room:created.room,token:created.token};
const a=await call({action:'join',room:created.room,token:created.invite}),b=await call({action:'join',room:created.room,token:created.invite});
const pupil={room:created.room,token:a.token},other={room:created.room,token:b.token};
const members=(await call({action:'status',...owner})).members,aid=members.find(m=>m.label===a.myLabel).id,bid=members.find(m=>m.label===b.myLabel).id;
const ownerId=members.find(m=>m.role==='owner').id;
const ink=(id,x,y)=>({_id:id,type:'pen',color:'#123456',size:2,pts:[{x,y},{x:x+10,y:y+10}]});
const given=ink(1,16,16),given2=ink(2,20,20);
let raw=JSON.stringify({pi:0,pages:[[given],[given2]],imgs:{}}),revision=(await call({action:'board-write',...owner,base:0,raw})).revision;
const zone={kind:'zone',page:0,rect:{x:0,y:0,w:100,h:100}};
await call({action:'scope-set',...pupil,id:bid,scope:null,base:revision},403);
await call({action:'scope-set',...owner,id:aid,scope:zone,base:revision-1},409);
await call({action:'scope-set',...owner,id:aid,scope:{kind:'zone',page:0,rect:{x:0,y:0,w:-1,h:100}},base:revision},400);
await call({action:'mode-set',...owner,mode:'demo'});
await call({action:'scope-set',...owner,id:aid,scope:zone,base:revision});
let status=await call({action:'status',...pupil});
assert.equal(status.canEdit,true);assert.equal(status.editScope.kind,'zone');assert.deepEqual(status.editScope.owned,[]);
assert.equal((await call({action:'status',...other})).canEdit,false);
// Teacher cannot accidentally revoke their own permission, or receive a pupil scope.
await call({action:'role-set',...owner,id:ownerId,role:'viewer'},400);
await call({action:'scope-set',...owner,id:ownerId,scope:zone,base:revision},409);
await call({action:'role-set',...pupil,id:ownerId,role:'viewer'},403);
await call({action:'scope-set',...pupil,id:ownerId,scope:zone,base:revision},403);
async function assertOwner(){
 for(const action of ['status','board-read']){
  const d=await call({action,...owner});
  assert.equal(d.role,'owner');assert.equal(d.canEdit,true);assert.equal(d.editScope,null);
 }
}
await assertOwner();
const update=async(auth,d,expected=200,base=revision)=>{
 const newRaw=JSON.stringify(d),r=await call({action:'board-write',...auth,base,raw:newRaw,merge:base!==revision},expected);
 if(expected===200){revision=r.revision;raw=r.raw||newRaw;}
 return r;
};
// Owner retains write privileges on all pages, including objects locked for pupils.
await call({action:'lock-set',...owner,id:2,locked:true,base:revision});
let v=JSON.parse(raw);v.pages[1][0].color='#335577';await update(owner,v);
await assertOwner();
await call({action:'mode-set',...owner,mode:'demo'}); // explain, no pupil writers
v=JSON.parse(raw);v.pages[0][0].color='#334477';await update(owner,v);
await assertOwner();
await call({action:'scope-set',...owner,id:aid,scope:zone,base:revision}); // pupil works
v=JSON.parse(raw);v.pages[1][0].color='#445588';await update(owner,v);
await assertOwner();
v=JSON.parse(raw);v.pages[0].push(ink(3,30,40));
await update(pupil,v);assert.deepEqual((await call({action:'status',...pupil})).editScope.owned,[3]);
v=JSON.parse(raw);v.pages[0][0].pts[0].x=19;await update(pupil,v,423);
v=JSON.parse(raw);v.pages[0].push(ink(4,92,50));await update(pupil,v,423);
v=JSON.parse(raw);v.pages[1].push(ink(4,40,50));await update(pupil,v,423);
v=JSON.parse(raw);v.pages[0][1]=ink(3,45,45);await update(pupil,v);
v=JSON.parse(raw);v.pages[0].push({...ink(4,10,10),type:'eraser'});await update(pupil,v,423);
v=JSON.parse(raw);v.pages[0].push({...ink(4,10,10),face:{s:{$id:1}}});await update(pupil,v,423);
v=JSON.parse(raw);v.pages[0].push({...ink(4,2,2),size:30});await update(pupil,v,423);
v=JSON.parse(raw);v.pages[0].push({...ink(4,30,30),size:2,color:'#123456',type:'marker'});await update(pupil,v);
v=JSON.parse(raw);v.pages[0]=v.pages[0].filter(o=>o._id!==3);await update(pupil,v);
assert.deepEqual((await call({action:'status',...pupil})).editScope.owned,[4]);
await call({action:'scope-set',...owner,id:bid,scope:{kind:'page',page:1},base:revision});
v=JSON.parse(raw);v.pages[1].push(ink(5,160,170));await update(other,v);
v=JSON.parse(raw);v.pages[1][0].pts[0].x=99;await update(other,v,423);
v=JSON.parse(raw);v.pages[0].push(ink(6,50,50));await update(other,v,423);
v=JSON.parse(raw);v.pages.push([]);await update(other,v,423);
v=JSON.parse(raw);v.imgs.evil='data:image/png;base64,AAA';await update(other,v,423);
await call({action:'mode-set',...owner,mode:'edit'});
v=JSON.parse(raw);v.pages[1][0].color='#556699';await update(owner,v);
await assertOwner();
assert.equal((await call({action:'status',...pupil})).editScope.kind,'zone');
v=JSON.parse(raw);v.pages[1].push(ink(6,70,70));await update(pupil,v,423);
// Ordinary per-member approval cannot accidentally widen a scoped grant.
await call({action:'role-set',...owner,id:aid,role:'viewer'});
assert.equal((await call({action:'status',...pupil})).canEdit,false);
await call({action:'role-set',...owner,id:aid,role:'editor'});
assert.equal((await call({action:'status',...pupil})).editScope.kind,'zone');
// Reordering pages invalidates both grants rather than pointing them at other tasks.
v=JSON.parse(raw);v.pages.reverse();await update(owner,v);
for(const auth of [pupil,other]){status=await call({action:'status',...auth});assert.equal(status.canEdit,false);assert.equal(status.editScope.invalid,true)}
await assertOwner();
await call({action:'scope-set',...owner,id:aid,scope:null,base:revision});
assert.equal((await call({action:'status',...pupil})).editScope,null);
assert.equal((await call({action:'status',...pupil})).canEdit,true);
console.log('PASS permanent owner edit access, restricted zone and page grants; protected originals, own work, boundaries, role changes, page reorder, explicit full access');
// Named tasks are independent of any pupil; only the teacher creates, assigns and deletes.
await call({action:'task-zone-create',...pupil,title:'Task',scope:zone,base:revision},403);
await call({action:'task-zone-create',...owner,title:'',scope:zone,base:revision},400);
await call({action:'task-zone-create',...owner,title:'Рівняння',scope:zone,base:revision-1},409);
let taskReply=await call({action:'task-zone-create',...owner,title:'Рівняння',scope:zone,base:revision});
const taskId=taskReply.taskZones[0].id;
assert.equal(taskReply.taskZones[0].title,'Рівняння');
assert.equal((await call({action:'status',...other})).taskZones,undefined);
await call({action:'scope-set',...pupil,id:bid,taskId,base:revision},403);
await call({action:'scope-set',...owner,id:aid,taskId,scope:null,base:revision},400);
await call({action:'scope-set',...owner,id:aid,taskId,base:revision});
status=await call({action:'status',...pupil});assert.equal(status.editScope.taskId,taskId);assert.equal(status.editScope.taskTitle,'Рівняння');assert.equal(status.editScope.taskDone,false);
await call({action:'task-zone-submit',...other,taskId,base:revision},403);
await call({action:'task-zone-submit',...owner,taskId,base:revision},403);
await call({action:'task-zone-submit',...pupil,taskId,base:revision-1},409);
v=JSON.parse(raw);v.pages[0].push(ink(6,30,30));await update(pupil,v);
assert.equal((await call({action:'task-zone-submit',...pupil,taskId,base:revision})).editScope.taskDone,true);
await call({action:'task-zone-return',...pupil,id:aid,taskId,base:revision},403);
await call({action:'task-zone-return',...owner,id:aid,taskId,base:revision});
assert.equal((await call({action:'status',...pupil})).editScope.taskDone,false);
await call({action:'task-zone-submit',...pupil,taskId,base:revision});
v=JSON.parse(raw);v.pages[0].find(o=>o._id===6).color='#123789';await update(pupil,v);
assert.equal((await call({action:'status',...pupil})).editScope.taskDone,false);
await call({action:'task-zone-submit',...pupil,taskId,base:revision});
v=JSON.parse(raw);v.pages[0].find(o=>o._id===6).color='#123456';await update(owner,v);
assert.equal((await call({action:'status',...pupil})).editScope.taskDone,false);
await assertOwner();
await call({action:'task-zone-delete',...pupil,taskId,base:revision},403);
await call({action:'task-zone-delete',...owner,taskId,base:revision});
status=await call({action:'status',...pupil});assert.equal(status.canEdit,false);assert.equal(status.editScope.invalid,true);
assert.ok(JSON.parse(raw).pages[0].some(o=>o._id===6));
await call({action:'scope-set',...owner,id:aid,taskId,base:revision},409);
taskReply=await call({action:'task-zone-create',...owner,title:'Перевірка сторінок',scope:zone,base:revision});
v=JSON.parse(raw);v.pages.reverse();await update(owner,v);
assert.equal((await call({action:'status',...owner})).taskZones[0].invalid,true);
await call({action:'scope-set',...owner,id:aid,taskId:taskReply.taskZones[0].id,base:revision},409);
await assertOwner();
console.log('PASS named task creation, assignment, pupil completion, return, edit reset, deletion and invalidation');
// Geometry must fit in the zone including rotation, radius and stroke width.
await call({action:'scope-set',...owner,id:aid,scope:zone,base:revision});
const shape=(id,type,a,b,options={})=>({_id:id,type,a,b,color:'#123456',size:2,showMarks:false,vl:false,aux:{},...options});
const inside=[
 shape(10,'line',{x:20,y:20},{x:75,y:30},{mb18EndpointNames:['A','B']}),
 shape(11,'arrow',{x:25,y:20},{x:75,y:55}),
 shape(12,'circle',{x:50,y:50},{x:70,y:50}),
 shape(13,'ellipse',{x:25,y:35},{x:75,y:65},{rot:45}),
 shape(14,'tri',{x:20,y:20},{x:70,y:70},{vertices:[{x:20,y:70},{x:70,y:70},{x:45,y:20}]}),
 shape(15,'rect',{x:30,y:30},{x:70,y:70},{rot:45}),
];
v=JSON.parse(raw);v.pages[0].push(...inside);await update(pupil,v);
assert.equal((await call({action:'status',...pupil})).scopeGeometrySupport,true);
for(const bad of [
 shape(16,'line',{x:20,y:20},{x:90,y:90},{infinite:true}),
 shape(16,'circle',{x:20,y:30},{x:70,y:30}),
 shape(16,'ellipse',{x:10,y:10},{x:90,y:30},{rot:90}),
 shape(16,'rect',{x:10,y:10},{x:90,y:90},{rot:45}),
 shape(16,'tri',{x:20,y:20},{x:60,y:60},{vertices:[{x:20,y:20},{x:60,y:20},{x:200,y:50}]}),
 shape(16,'tri',{x:20,y:20},{x:60,y:60},{aux:{circ:true}}),
 shape(16,'tri',{x:20,y:20},{x:60,y:60},{showMarks:true}),
 shape(16,'line',{x:20,y:20},{x:60,y:60},{mb18LabelOffsets:{'endpoint:0':[500,500]}}),
 shape(16,'line',{x:20,y:20},{x:95,y:95},{size:30}),
 shape(16,'line',{x:20,y:20},{x:60,y:60},{face:{s:{$id:1}}}),
]){
 v=JSON.parse(raw);v.pages[0].push(bad);await update(pupil,v,423);
}
v=JSON.parse(raw);v.pages[0].find(o=>o._id===12).b={x:99,y:99};await update(pupil,v,423);
v=JSON.parse(raw);v.pages[0].find(o=>o._id===12).b={x:65,y:50};await update(pupil,v);
v=JSON.parse(raw);v.pages[0].splice(v.pages[0].findIndex(o=>o._id===15),1);await update(pupil,v);
await assertOwner();
console.log('PASS finite geometry in assigned zone; radius, rotated bounds, explicit vertices, labels, marks and references protected');


