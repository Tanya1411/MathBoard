import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
const origin='https://mathboard.example',secret='test-secret-only-0123456789',objects=new Map();
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',GOOGLE_OAUTH_CLIENT_SECRET:'test-secret-1234',DRIVE_TOKEN_KEY:'test-encryption-key-32-characters-long',
 ROOMS:{idFromName:id=>id,get(id){
  if(!objects.has(id)){
   const map=new Map();let queue=Promise.resolve();
   const storage={map,alarm:0,get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{if(typeof k==='string')map.set(k,structuredClone(v));else for(const [a,b] of Object.entries(k))map.set(a,structuredClone(b))},
    delete:async k=>{for(const x of [k].flat())map.delete(x)},list:async({prefix='',limit=Infinity}={})=>new Map([...map].filter(([k])=>k.startsWith(prefix)).slice(0,limit).map(([k,v])=>[k,structuredClone(v)])),
    deleteAll:async()=>map.clear(),setAlarm:async t=>{storage.alarm=t},deleteAlarm:async()=>{storage.alarm=0}};
   const room=new Room({storage,blockConcurrencyWhile:fn=>{const run=queue.then(fn);queue=run.catch(()=>{});return run}},env);
   objects.set(id,{storage,alarm:()=>room.alarm(),fetch:(url,init)=>room.fetch(new Request(url,init))});
  }
  return objects.get(id);
 }}};
async function call(body,expect=200){
 const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Requested-With':'MathBoard'},body:JSON.stringify(body)}),env);
 const d=await r.json();assert.equal(r.status,expect,body.action+' '+JSON.stringify(d));return d;
}
const {teacherToken,subject}=await signTeacherSession('teacher-one',secret),other=(await signTeacherSession('teacher-two',secret)).teacherToken;
const tasks=[
 {text:'Обчисліть: 1/2 + 1/4',answer:'3/4',hint:'Спільний знаменник 4.',topic:'Дроби',ref:'6|Дроби|0',fig:{l:[[0,0,10,10]],e:[],t:[[5,5,'A']]}},
 {text:'Розв’яжіть рівняння: x² = 9',answer:'x = −3; x = 3',topic:'Рівняння'},
 {text:'Поясніть, чому кути рівні.',answer:'',topic:'Рівняння'}
];
await call({action:'homework-create',title:'Дроби',tasks},401);
await call({action:'homework-create',teacherToken,title:'x',tasks:[]},400);
await call({action:'homework-create',teacherToken,title:'x',tasks:[{text:'a',fig:{l:[['<img>',0,0,0]],e:[],t:[]}}]},400);
const {id}=await call({action:'homework-create',teacherToken,title:'Дроби',tasks},201);
const seen=await call({action:'homework-open',id});
assert.equal(seen.tasks.length,3);assert.deepEqual(seen.tasks[0].fig.t,[[5,5,'A']]);
assert(!/3\/4|"answer"|owner/.test(JSON.stringify(seen)),'answers stay on the server');
await call({action:'homework-open',id:'f'.repeat(64)},404);
await call({action:'homework-join',id,name:'<b>'},400);
const olya=await call({action:'homework-join',id,name:' Оля  К. '}),me={id,pupil:olya.pupil,token:olya.token};
assert.equal(olya.name,'Оля К.');
await call({action:'homework-join',id,name:'оля к.'},409);
const ivan=await call({action:'homework-join',id,name:'Іван'});
await call({action:'homework-save',...me,token:ivan.token,answers:['1']},403);
await call({action:'homework-save',...me,answers:['0,75','3','']});
assert.deepEqual((await call({action:'homework-open',...me})).answers,['0,75','3','']);
assert.equal((await call({action:'homework-report',teacherToken,id})).works.find(w=>w.name==='Оля К.').answers.length,0,'unfinished work is not shown');
const first=await call({action:'homework-submit',...me,answers:['0,75','3','бо вертикальні']});
assert.deepEqual(first.marks,[true,false,null]);assert(!('push' in first)&&!/3\/4/.test(JSON.stringify(first)));
assert.deepEqual((await call({action:'homework-submit',...me,answers:['0,75','3; -3','бо вертикальні']})).marks,[true,true,null]);
await call({action:'homework-report',teacherToken:other,id},404);
const report=await call({action:'homework-report',teacherToken,id}),mine=report.works.find(w=>w.name==='Оля К.');
assert.equal(mine.tries,2);assert.equal(report.tasks[0].answer,'3/4');assert(!/auth/.test(JSON.stringify(report)));
let list=await call({action:'homework-list',teacherToken});
assert.equal(list.works[0].submitted,1);assert.equal(list.works[0].wait,1);
assert.deepEqual((await call({action:'homework-mark',teacherToken,id,pupil:mine.id,task:2,ok:true})).marks,[true,true,true]);
list=await call({action:'homework-list',teacherToken});
assert.equal(list.works[0].wait,0);assert.deepEqual(list.pupils[0].topics,{'Дроби':[1,1],'Рівняння':[2,2]});
assert.deepEqual((await call({action:'homework-submit',...me,answers:['0,75','3','бо вертикальні']})).marks,[true,false,true],'manual mark stays with the same answer');
assert.deepEqual((await call({action:'homework-submit',...me,answers:['0,75','3','не знаю']})).marks,[true,false,null],'manual mark goes with a changed answer');
assert.equal((await call({action:'homework-list',teacherToken:other})).works.length,0,'teachers are separate');
// Saved sets.
const set=await call({action:'homework-set-save',teacherToken,title:'Мій набір',tasks},201);
assert.equal((await call({action:'homework-set-read',teacherToken,set:set.id})).tasks[1].answer,'x = −3; x = 3');
await call({action:'homework-set-read',teacherToken:other,set:set.id},404);
await call({action:'homework-set-delete',teacherToken,set:set.id});
assert.equal((await call({action:'homework-list',teacherToken})).sets.length,0);
// Parents see one child only.
await call({action:'homework-submit',id,pupil:ivan.pupil,token:ivan.token,answers:['1','','']});
await call({action:'homework-parent',teacherToken,key:'немає'},404);
const {token}=await call({action:'homework-parent',teacherToken,key:'оля к.'});
assert.equal((await call({action:'homework-parent',teacherToken,key:'Оля К.'})).token,token,'one stable link');
const child=await call({action:'homework-progress',token});
assert.equal(child.name,'Оля К.');assert(!/Іван|"id"/.test(JSON.stringify(child)));
await call({action:'homework-progress',token:'e'.repeat(64)},404);
await call({action:'homework-pupil-delete',teacherToken,key:'Оля К.'});
await call({action:'homework-progress',token},404);await call({action:'homework-open',...me},403);
assert.deepEqual((await call({action:'homework-list',teacherToken})).pupils.map(p=>p.name),['Іван']);
// Deleting, expiry and the end of the account.
const second=await call({action:'homework-create',teacherToken,title:'Друга',tasks},201);
await call({action:'homework-delete',teacherToken:other,id:second.id});await call({action:'homework-open',id:second.id}); // Another teacher removes nothing.
await call({action:'homework-delete',teacherToken,id:second.id});await call({action:'homework-open',id:second.id},404);
const third=await call({action:'homework-create',teacherToken,title:'Третя',tasks},201),store=objects.get('homework:'+third.id);
await store.alarm();assert(store.storage.map.size,'a live homework survives an early alarm');
const now=Date.now;Date.now=()=>third.expires+1;await store.alarm();Date.now=now;assert.equal(store.storage.map.size,0);
await call({action:'account-delete',teacherToken,confirm:'DELETE_ACCOUNT_DATA'});
await call({action:'homework-open',id},404);
for(const [name,o] of objects)if(name.startsWith('homework'))assert.equal(o.storage.map.size,0,name);
console.log('PASS: homework link, private answers, check, manual mark, sets, progress, parents, isolation, expiry and account deletion');
