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
// A test in variants: one link, tasks after the name, handed in once, marked by the key of the pupil's own variant.
{
 const one=(a,b)=>[{text:`Обчисліть: ${a} + ${b}`,answer:String(a+b),hint:'Додайте.',topic:'Тест',ref:'К|a8-semestr|6'},{text:`Обчисліть: √${a*a}`,answer:String(a),topic:'Тест'}];
 const variants=[one(2,3),one(4,7)],body={action:'homework-create',teacherToken,title:'Контрольна'};
 for(const bad of [[],[variants[0]],[variants[0],variants[1].slice(1)],Array(5).fill(variants[0]),'x'])await call({...body,variants:bad},400);
 const {id:test}=await call({...body,variants},201),closed=await call({action:'homework-open',id:test});
 assert.equal(closed.count,2);assert(!('tasks' in closed)&&!/Обчисліть/.test(JSON.stringify(closed)),'tasks are hidden before the name');
 const pupils=[];for(const name of ['Аня','Богдан','Віра'])pupils.push(await call({action:'homework-join',id:test,name}));
 assert.deepEqual(pupils.map(p=>p.variant),[1,2,1]);assert(!/Додайте|"ref"|"answer"/.test(JSON.stringify(pupils)));
 const two={id:test,pupil:pupils[1].pupil,token:pupils[1].token};
 assert.equal(pupils[1].tasks[0].text,'Обчисліть: 4 + 7');
 await call({action:'homework-save',...two,answers:['5','']});
 assert.deepEqual((await call({action:'homework-open',...two})).marks,[]);
 const done=await call({action:'homework-submit',...two,answers:['11','√16']});
 assert.deepEqual(done.marks,[true,false],'an unsolved root is not an answer');assert(done.tasks[0].ref);
 assert.deepEqual((await call({action:'homework-submit',...two,answers:['11','4']})).marks,[true,false],'handed in once');
 await call({action:'homework-save',...two,answers:['11','4']},409);
 const r=await call({action:'homework-report',teacherToken,id:test});
 assert.equal(r.variants.length,2);assert.equal(r.works.find(w=>w.name==='Богдан').variant,1);
 assert.deepEqual((await call({action:'homework-mark',teacherToken,id:test,pupil:pupils[1].pupil,task:1,ok:true})).marks,[true,true]);
 const l=await call({action:'homework-list',teacherToken});
 assert.equal(l.works.find(w=>w.id===test).variants,2);assert.deepEqual(l.pupils.find(p=>p.name==='Богдан').topics,{'Тест':[2,2]});
 await call({action:'homework-delete',teacherToken,id:test});await call({action:'homework-pupil-delete',teacherToken,key:'богдан'});
}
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
// The teacher's own result joins the pupil's progress; the same work graded again is replaced.
{
 const work='c'.repeat(64),topicsOf=async name=>(await call({action:'homework-list',teacherToken})).pupils.find(p=>p.name===name)?.topics;
 const before=(await topicsOf('Іван'))['Квадратні корені']||[0,0];
 await call({action:'homework-grade',teacherToken,work,name:'Іван',topics:{'Квадратні корені':[1,5]}});
 await call({action:'homework-grade',teacherToken,work,name:'Іван',topics:{'Квадратні корені':[2,5]}});
 assert.deepEqual((await topicsOf('Іван'))['Квадратні корені'],[before[0]+2,before[1]+5]);
 await call({action:'homework-grade',teacherToken,name:'Новий',topics:{'Функції':[0,1]}});assert.deepEqual(await topicsOf('Новий'),{'Функції':[0,1]});
 await call({action:'homework-grade',name:'Іван',topics:{'Функції':[0,1]}},401);
 for(const bad of [{},null,[],{'Функції':[2,1]},{'Функції':[0,0]},{'Функції':[.5,1]},{'':[0,1]}])await call({action:'homework-grade',teacherToken,name:'Іван',topics:bad},400);
 await call({action:'homework-grade',teacherToken,name:'<b>',topics:{'Функції':[0,1]}},400);
 // An answer that waits for the teacher does not count against the topic.
 const own=await call({action:'homework-create',teacherToken,title:'Власна',tasks:[{text:'Доведіть',answer:'',topic:'Доведення'}]},201),kid=await call({action:'homework-join',id:own.id,name:'Лев'});
 await call({action:'homework-submit',id:own.id,pupil:kid.pupil,token:kid.token,answers:['так']});assert.deepEqual(await topicsOf('Лев'),{});
 const w=(await call({action:'homework-report',teacherToken,id:own.id})).works[0];await call({action:'homework-mark',teacherToken,id:own.id,pupil:w.id,task:0,ok:false});
 assert.deepEqual(await topicsOf('Лев'),{'Доведення':[0,1]});
}
// Photos of the notebook: only the teacher and the pupil who sent them.
{
 const jpeg='data:image/jpeg;base64,/9j/'+'A'.repeat(4000);
 const put=async(id,body,expect=201)=>{const r=await worker.fetch(new Request('https://rooms.example/api/rooms/photo/'+id,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env),d=await r.json();assert.equal(r.status,expect,JSON.stringify(d));return d};
 const hw=await call({action:'homework-create',teacherToken,title:'Зошит',tasks},201),a=await call({action:'homework-join',id:hw.id,name:'Аня'}),b=await call({action:'homework-join',id:hw.id,name:'Богдан'});
 const anna={pupil:a.pupil,token:a.token},bob={pupil:b.pupil,token:b.token},map=objects.get('homework:'+hw.id).storage.map,kept=()=>[...map.keys()].filter(k=>k.startsWith('photo:')).length;
 assert.deepEqual(a.photos,[]);
 const {photo}=await put(hw.id,{...anna,data:jpeg});
 await put(hw.id,{...anna,token:b.token,data:jpeg},403);await put(hw.id,{data:jpeg},403);await put('f'.repeat(64),{...anna,data:jpeg},404);
 for(const data of ['','data:image/svg+xml;base64,PHN2Zz4=','data:image/jpeg;base64,/9j/"><script>',jpeg+'A'.repeat(896000),null])await put(hw.id,{...anna,data},400);
 await put(hw.id,{...anna,data:jpeg+'A'.repeat(910000)},413);
 const read=(who,expect,id=photo)=>call({action:'homework-photo-read',id:hw.id,photo:id,...who},expect);
 assert.equal((await read(anna)).data,jpeg);await read(bob,404);await read({},403);await read({teacherToken:other},403);
 // The teacher sees the work, photos included, only after it is handed in.
 await read({teacherToken},404);assert.deepEqual((await call({action:'homework-report',teacherToken,id:hw.id})).works[0].photos,[]);
 const handed=await call({action:'homework-submit',id:hw.id,...anna,answers:['3/4','','']});
 assert.deepEqual(handed.marks,[true,null,null],'an empty field with a photo waits for the teacher');assert.deepEqual(handed.photos,[photo]);
 const work=(await call({action:'homework-report',teacherToken,id:hw.id})).works.find(w=>w.name==='Аня');
 assert.deepEqual(work.photos,[photo]);assert.equal((await read({teacherToken})).data,jpeg);await read({teacherToken:other},403);
 const mark=(task,ok)=>call({action:'homework-mark',teacherToken,id:hw.id,pupil:work.id,task,ok});await mark(1,false);await mark(2,true);
 const again=()=>call({action:'homework-submit',id:hw.id,...anna,answers:['3/4','','']});
 assert.deepEqual((await again()).marks,[true,false,true]);
 for(let i=0;i<5;i++)await put(hw.id,{...anna,data:jpeg});await put(hw.id,{...anna,data:jpeg},413);
 assert.deepEqual((await again()).marks,[true,null,true],'a new photo asks for another look at a refused task');
 const {token}=await call({action:'homework-parent',teacherToken,key:'Аня'});assert(!/photo/.test(JSON.stringify(await call({action:'homework-progress',token}))));
 await call({action:'homework-photo-delete',id:hw.id,photo,...bob},404);await call({action:'homework-photo-delete',id:hw.id,photo,teacherToken},403);assert.equal(kept(),6);
 await call({action:'homework-photo-delete',id:hw.id,photo,...anna});assert.equal(kept(),5);await read({teacherToken},404);
 await put(hw.id,{...bob,data:jpeg});await call({action:'homework-pupil-delete',teacherToken,key:'Аня'});assert.equal(kept(),1,'photos go with the pupil');
 await call({action:'homework-delete',teacherToken,id:hw.id});assert.equal(map.size,0);
}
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
// Mock НМТ: the server's clock, one attempt, points and the result of a paper that was never handed in.
{
 const {createRequire}=await import('node:module'),{variant}=createRequire(import.meta.url)('../public/nmt-variant.js'),paper=variant(),real=Date.now;let shift=0;Date.now=()=>real()+shift;
 const jpeg='data:image/jpeg;base64,/9j/'+'A'.repeat(4000),photo=async(key,expect=201)=>{const r=await worker.fetch(new Request('https://rooms.example/api/rooms/photo/'+key.id,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({...key,data:jpeg})}),env);assert.equal(r.status,expect);return (await r.json()).photo};
 const wrongOf=t=>t.kind==='short'?'12345':t.kind==='match'?'---':t.answer==='А'?'Б':'А';
 await call({action:'homework-create',teacherToken,title:'x',exam:true,tasks:paper.slice(1)},400);
 await call({action:'homework-create',teacherToken,title:'x',exam:true,tasks:paper.map((t,i)=>i?t:{...t,answer:'Е'})},400);
 const row=await call({action:'homework-create',teacherToken,title:'Пробний НМТ',exam:true,tasks:paper},201);assert.equal(row.exam,true);
 const before=await call({action:'homework-open',id:row.id});assert.equal(before.count,22);assert(!before.tasks,'the paper is closed before the start');
 const one=await call({action:'homework-join',id:row.id,name:'Марта'}),key={id:row.id,pupil:one.pupil,token:one.token};
 assert.equal(one.left,3600000);assert.equal(one.tasks.length,22);assert(!/"answer"|"ref"|"topic"|"hint"/.test(JSON.stringify(one.tasks)));
 shift+=600000;assert.equal(Math.round((await call({action:'homework-open',...key})).left/60000),50);
 const answers=paper.map((t,i)=>i===0||i===21?wrongOf(t):t.answer);answers[15]=paper[15].answer.slice(0,2)+'-';
 const handed=await call({action:'homework-submit',...key,answers});
 assert.equal(handed.points.reduce((n,p)=>n+p,0),28);assert.deepEqual([handed.points[0],handed.points[15],handed.points[21]],[0,2,0]);assert(handed.tasks[0].ref&&!/"answer"/.test(JSON.stringify(handed.tasks)));
 assert.equal((await call({action:'homework-submit',...key,answers:paper.map(t=>t.answer)})).points[0],0,'one attempt');
 // A photo after the hand-in reaches the teacher and changes no points.
 const after=await photo(key),seen=await call({action:'homework-open',...key});assert.deepEqual(seen.photos,[after]);assert.deepEqual(seen.points,handed.points);
 assert.equal((await call({action:'homework-photo-read',teacherToken,id:row.id,photo:after})).data,jpeg);
 await call({action:'homework-save',...key,answers},409);
 // The second pupil closes the page: the alarm hands in what was saved.
 const two=await call({action:'homework-join',id:row.id,name:'Назар'}),his={id:row.id,pupil:two.pupil,token:two.token},store=objects.get('homework:'+row.id);
 await call({action:'homework-save',...his,answers:paper.map((t,i)=>i<5?t.answer:'')});
 const draft=await photo(his);await call({action:'homework-photo-read',teacherToken,id:row.id,photo:draft},404);await call({action:'homework-photo-read',...key,photo:draft},404);
 assert(store.storage.alarm>Date.now()+3600000&&store.storage.alarm<=Date.now()+3660000);
 let rep=await call({action:'homework-report',teacherToken,id:row.id});assert.equal(rep.works.find(w=>w.name==='Назар').submitted,0);
 shift+=3600000+61000;
 await call({action:'homework-save',...his,answers:paper.map(t=>t.answer)},409);
 await store.alarm();
 rep=await call({action:'homework-report',teacherToken,id:row.id});const late=rep.works.find(w=>w.name==='Назар');
 assert.equal(late.points.reduce((n,p)=>n+p,0),5);assert(late.submitted&&!('unsent' in late));assert.deepEqual(late.photos,[draft]);assert(!late.marks.includes(null),'an empty answer with a photo is still an empty answer');assert.equal(store.storage.alarm,row.expires);
 // Without the alarm a late hand-in changes nothing either.
 const three=await call({action:'homework-join',id:row.id,name:'Іра'});shift+=3600000+61000;
 assert.equal((await call({action:'homework-submit',id:row.id,pupil:three.pupil,token:three.token,answers:paper.map(t=>t.answer)})).points.reduce((n,p)=>n+p,0),0);
 await call({action:'homework-mark',teacherToken,id:row.id,pupil:late.id,task:0,ok:false},400);
 const all=(await call({action:'homework-list',teacherToken})).pupils,his2=all.find(p=>p.name==='Назар').works[0];
 assert.deepEqual([his2.exam,his2.right,his2.total,his2.wait],[true,5,32,0]);assert.equal(all.length,3);
 await call({action:'account-delete',teacherToken,confirm:'DELETE_ACCOUNT_DATA'});Date.now=real;
}
console.log('PASS: homework link, private answers, check, manual mark, sets, progress, parents, isolation, expiry, account deletion and mock НМТ');
