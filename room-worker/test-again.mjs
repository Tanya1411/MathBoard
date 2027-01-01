import assert from 'node:assert/strict';
import lib from '../public/topic-tasks.js';
import {againTasks,againTitle,missOf} from './again.mjs';
import worker,{Room,signTeacherSession} from './worker.mjs';
const origin='https://mathboard.pp.ua',secret='test-secret-only-0123456789',objects=new Map(),BOT='123456789:'+'A'.repeat(35);
const env={ALLOWED_ORIGIN:origin+',https://other.example',ROOM_CREATE_KEY:secret,GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',GOOGLE_OAUTH_CLIENT_SECRET:'test-secret-1234',DRIVE_TOKEN_KEY:'test-encryption-key-32-characters-long',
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
// A stand-in for Telegram. `fate` decides what happens to a message for one chat.
let toasts=[],keys=[],hook=null,sent=[],fate={};const methods=[];
globalThis.fetch=async(url,o)=>{
 const m=String(url).match(/^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/);assert.ok(m,'only Telegram is called: '+url);
 assert.equal(m[1],BOT);const d=JSON.parse(o.body);methods.push(m[2]);
 if(m[2]==='getMe')return Response.json({ok:true,result:{username:'mathboard_bot'}});
 if(m[2]==='setWebhook'){hook=d;return Response.json({ok:true,result:true})}
 if(fate[d.chat_id]==='blocked')return Response.json({ok:false,error_code:403,description:'Forbidden: bot was blocked by the user'},{status:403});
 if(fate[d.chat_id]==='down')return Response.json({ok:false,error_code:502},{status:502});
 if(m[2]==='answerCallbackQuery'){toasts.push(d.text||'');return Response.json({ok:true})}
 if(d.reply_markup)keys=d.reply_markup.inline_keyboard.flat();
 sent.push([d.chat_id,d.text]);return Response.json({ok:true,result:{}});
};
// A session lasts eight hours of the moving clock, so each request signs in anew.
async function call(body,expect=200){
 if(body.teacherToken)body={...body,teacherToken:(await signTeacherSession(body.teacherToken,secret)).teacherToken};
 const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Requested-With':'MathBoard'},body:JSON.stringify(body)}),env);
 const d=await r.json();assert.equal(r.status,expect,body.action+' '+JSON.stringify(d));return d;
}
async function say(chat,text,key=hook.secret_token,type='private'){
 const r=await worker.fetch(new Request(hook.url,{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':key},body:JSON.stringify({update_id:1,message:{chat:{id:chat,type},text}})}),env);
 const raw=await r.text();return {status:r.status,...(raw?JSON.parse(raw):{})};
}
async function press(chat,data,type='private'){
 const r=await worker.fetch(new Request(hook.url,{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':hook.secret_token},body:JSON.stringify({update_id:1,callback_query:{id:'7',data,message:{message_id:5,chat:{id:chat,type}}}})}),env);
 assert.equal(r.status,200);const raw=await r.text(),d=raw?JSON.parse(raw):{};return {...d,keys:d.reply_markup?.inline_keyboard.flat()||[]};
}
const clock=Date.now,MIN=60000,HOUR=60*MIN;let time=Date.parse('2026-12-28T08:00:00+02:00');Date.now=()=>time;
const teacherToken='one',{subject}=await signTeacherSession('one',secret);
const home=()=>env.ROOMS.get('reminders:'+subject);
// Moves the clock like Cloudflare does: every due alarm is run, a message at a time.
async function until(moment){moment=typeof moment==='string'?Date.parse(moment+':00+02:00'):moment;const s=home().storage;let n=0;while(s.alarm&&s.alarm<=moment&&n++<200){time=Math.max(time,s.alarm);s.alarm=0;await home().alarm()}assert.ok(n<200,'alarms do not spin');time=moment;const out=sent;sent=[];return out}
const a='0b54f0aa-6d1e-4c4b-9d0c-0123456789ab',b='1b54f0aa-6d1e-4c4b-9d0c-0123456789ab';
const token=url=>url.split('start=')[1];
const read=()=>call({action:'remind-read',teacherToken}),waiting=()=>home().storage.map.get('remind-again')||[];
const F='Формули скороченого множення',squares='7|'+F+'|0',powers='7|Степінь з натуральним показником';

// What is chosen: two tasks after one mistake, up to three after more, every topic before a second one of the same.
assert.deepEqual(againTasks([]),[]);assert.deepEqual(againTasks(['Невідома тема','7|'+F+'|99','7|'+F+'|length']),[]);
let picked=againTasks([squares,squares]);assert.deepEqual(picked.map(t=>t.ref),[squares,squares]);assert.notEqual(picked[0].text,picked[1].text);
picked=againTasks([squares,'7|'+F+'|1','7|'+F+'|2',powers+'|0']);assert.equal(picked.length,3);assert.ok(picked.some(t=>t.ref===powers+'|0'));
assert.ok(picked.every(t=>t.answer));assert.equal(againTasks([F]).length,2);
for(const t of lib.topics){const list=againTasks([t.title]);assert.equal(list.length,2,t.title);assert.ok(againTitle(list).length<=80);for(let i=0;i<t.make.length;i++)assert.ok(againTasks([t.key+'|'+i]).length,t.key+i)}
assert.deepEqual([missOf({ref:squares}),missOf({ref:'x',topic:F}),missOf({topic:'Своя'}),missOf({})],[squares,F,'','']);

env.TELEGRAM_BOT_TOKEN=BOT;
await say(1,'/start '+token((await call({action:'remind-link',teacherToken,sid:a})).url));
const tasks=[lib.similar(squares),lib.similar(powers+'|0'),{text:'2+2',answer:'4'}].map(({text,answer,ref='',topic=''})=>({text,answer,ref,topic}));
const give=async(extra={solo:true})=>{const {id}=await call({action:'homework-create',teacherToken,title:'Домашнє',tasks},201);sent=[];assert.equal((await call({action:'remind-homework',teacherToken,sid:a,id,title:'Домашнє',...extra})).sent,1);const url=new URL(sent[0][1].match(/https:\S+/)[0]);sent=[];return {id,url}};
const join=async({id,url},name='Оля')=>({id,...(({pupil,token})=>({pupil,token}))(await call({action:'homework-join',id,name,from:url.searchParams.get('u')||undefined}))});
const submit=(me,answers)=>call({action:'homework-submit',...me,answers});
let hw=await give();assert.equal(hw.url.hash,'#'+hw.id);assert.match(hw.url.searchParams.get('u'),/^[a-f0-9]{12}$/);
assert.ok(!hw.url.href.includes(a),'the link does not carry the number of the pupil');

// All right: nothing returns. A mistake corrected at once still does; the time does not move with another try.
let me=await join(hw);await submit(me,tasks.map(t=>t.answer));assert.deepEqual(waiting(),[]);
await submit(me,['немає',tasks[1].answer,'']);
assert.equal(waiting().length,1);assert.deepEqual(waiting()[0].miss,[squares]);assert.equal(waiting()[0].at,Date.parse('2026-12-31T17:00:00+02:00'));
await until('2026-12-29T10:00');await submit(me,tasks.map(t=>t.answer));
assert.equal(waiting()[0].at,Date.parse('2026-12-31T17:00:00+02:00'));assert.ok(!JSON.stringify([...home().storage.map]).includes('Оля'),'no names');
// The teacher's word is final in both directions.
await call({action:'homework-mark',teacherToken,id:hw.id,pupil:me.pupil,task:0,ok:true});assert.deepEqual(waiting(),[]);
await call({action:'homework-mark',teacherToken,id:hw.id,pupil:me.pupil,task:0,ok:false});
// Copied by hand, the link tells nothing about the pupil.
const group=await give({});await submit(await join({id:group.id,url:new URL('https://x.example/')}),['1','2','3']);assert.equal(waiting().length,1);
await submit(await join({id:group.id,url:new URL('https://x.example/?u=0123456789ab')},'Чужий'),['1','2','3']);assert.equal(waiting().length,1);
// A second homework joins the same message once its own time has come.
assert.deepEqual(await until('2027-01-01T16:59'),[]);
let out=await until('2027-01-01T17:00');assert.equal(out.length,1);assert.equal(out[0][0],1);
assert.match(out[0][1],/^🔁 Час повторити: 2 задачі, схожі на ті, де були помилки\.\nhttps:\/\/mathboard\.pp\.ua\/homework\.html\?u=[a-f0-9]{12}#[a-f0-9]{64}$/);
assert.deepEqual(waiting(),[]);assert.deepEqual(await until('2027-01-09T17:00'),[],'once');
await submit(me,['ні','ні','ні']);assert.deepEqual(waiting(),[],'the same work does not return twice');
// The returned tasks are an ordinary work: checked at once, seen by the teacher, and new mistakes return again.
const url=new URL(out[0][1].match(/https:\S+/)[0]),again={id:url.hash.slice(1),url};me=await join(again);
const work=await call({action:'homework-open',...me});assert.equal(work.tasks.length,2);assert.ok(work.tasks.every(t=>t.ref===squares));assert.equal(work.title,'Повторення: '+F);
let done=await submit(me,['ні','ні']);assert.deepEqual(done.marks,[false,false]);assert.equal(waiting().length,1);
let list=await call({action:'homework-list',teacherToken});assert.equal(list.works.find(w=>w.id===again.id).submitted,1);
assert.equal(list.works.find(w=>w.id===again.id).expires-list.works.find(w=>w.id===again.id).created,14*24*HOUR);

// Work graded by the teacher: topics with mistakes return, and without mistakes nothing does.
const graded='c'.repeat(64),grade=(topics,extra={})=>call({action:'homework-grade',teacherToken,work:graded,name:'Оля',topics,sid:a,...extra});
assert.equal((await grade({[F]:[5,5]})).again,0);
const at=(await grade({[F]:[2,5],'Моя тема':[0,1]})).again;assert.equal(new Date(at).toISOString(),'2027-01-12T15:00:00.000Z');
assert.equal((await grade({[F]:[2,5]},{sid:'unknown'})).again,0);assert.equal((await grade({[F]:[2,5]},{sid:undefined})).again,undefined);
assert.equal(waiting().length,2);await call({action:'homework-pupil-delete',teacherToken,key:'оля'});assert.deepEqual(waiting(),[],'a removed pupil takes the mistakes along');

// Telegram is down: the same tasks are tried again, at most five times. A blocked bot loses the chat.
await grade({[F]:[2,5]});fate={1:'down'};const count=()=>[...objects].filter(([k,o])=>k.startsWith('homework:')&&o.storage.map.get('homework')?.title.startsWith('Повторення')).length,before=count();
assert.deepEqual(await until('2027-01-12T17:15'),[]);assert.equal(count(),before+1);fate={};
assert.equal((await until('2027-01-12T17:40')).length,1);assert.equal(count(),before+1);assert.deepEqual(waiting(),[]);
await grade({[F]:[2,5]},{work:'d'.repeat(64)});fate={1:'down'};await until('2027-01-15T20:00');assert.deepEqual(waiting(),[]);fate={};assert.deepEqual(await until('2027-01-16T20:00'),[]);
await grade({[F]:[2,5]},{work:'e'.repeat(64)});fate={1:'blocked'};await until('2027-01-19T18:00');fate={};assert.equal((await read()).links[a],0);assert.deepEqual(waiting(),[]);
assert.equal((await grade({[F]:[2,5]},{work:'f'.repeat(64)})).again,0,'nobody to write to');

// Lesson reminders are not disturbed, and the repeated link of homework keeps the mark.
await say(1,'/start '+token((await call({action:'remind-link',teacherToken,sid:a})).url));
hw=await give();me=await join(hw);await submit(me,['ні','ні','ні']);
await call({action:'remind-plan',teacherToken,zone:'Europe/Kyiv',mark:'a'.repeat(64),sids:[a],lessons:[[0,Date.parse('2027-01-22T18:00:00+02:00')/MIN,60]]});
out=await until('2027-01-22T17:00');assert.equal(out.length,3);assert.ok(out[0][1].includes('⏰')&&out[0][1].includes(hw.url.href));
assert.equal(out.filter(([,t])=>t.includes('🔁')).length,1);

// A permanent board: ready tasks with a wrong typed answer return as soon as the pupil hands the work in.
const enter=async(room,name)=>{
 const kid=await call({action:'lasting-join',code:room.code,name}),m=(await call({action:'status',room:room.room,token:room.token})).members.find(m=>m.role==='pending');
 await call({action:'role-set',room:room.room,token:room.token,id:m.id,role:'editor'});return {room:kid.room,token:kid.token};
};
const board=await call({action:'lasting-open',teacherToken,sid:a}),owner={room:board.room,token:board.token},kid=await enter(board,'Оля');
const onBoard=(n,task,reply,extra={})=>({_id:n,type:'text',a:{x:10,y:n*100},text:n+'. '+task.text,mbTask:n,mbTaskKey:Buffer.from(task.answer).toString('base64'),mbTaskRef:task.ref,...(reply?{mbTaskReply:reply}:{}),lessonStage:'h1',...extra});
const four=[0,1,2,3].map(i=>lib.similar('7|'+F+'|'+i)),write=async(tasks,name='Домашнє завдання')=>call({action:'board-write',...owner,base:(await call({action:'board-read',...owner})).revision,raw:JSON.stringify({pi:0,pages:[tasks],imgs:{},lessonV4:{title:'',pages:[{title:'Урок 1',notes:'',blocks:[{name:'Разом',x:0,y:0,w:9,h:9,stage:'w1'},{name,x:0,y:0,w:9,h:9,stage:'h1'}]}]}})});
// Right, wrong, empty, and a wrong one from the lesson itself.
await write([onBoard(1,four[0],four[0].answer),onBoard(2,four[1],'немає'),onBoard(3,four[2],''),onBoard(4,four[3],'немає',{lessonStage:'w1'})]);
const handIn=who=>call({action:'work-submit',...who,key:'s:h1'});
const answered=await handIn(kid);assert.equal(answered.push,undefined);assert.deepEqual(waiting().map(x=>[x.sid,x.miss]),[[a,['7|'+F+'|1']]]);
const {handed}=await call({action:'status',...owner});assert.equal(handed[0].sid,a);const due=waiting()[0].at;await handIn(kid);assert.equal(waiting().length,1);
// The teacher adds what was written by hand; exact tasks of the same topic stay, and so does the time.
assert.equal((await grade({[F]:[1,3],'Раціональні дроби':[0,1]},{work:handed[0].id})).again,due);assert.deepEqual(waiting()[0].miss,['7|'+F+'|1','Раціональні дроби']);
assert.equal((await grade({[F]:[3,3]},{work:handed[0].id})).again,0);assert.deepEqual(waiting(),[]);
await handIn(kid);out=(await until(new Date(due+2*HOUR).toISOString().slice(0,16))).filter(([,t])=>t.includes('🔁'));
assert.equal(out.length,1,'handed in and not looked at: the pupil still gets the tasks');
// The same homework from another person means a group; so does an entry whose members have lessons in the plan.
await write([onBoard(1,four[0],'ні')],'Домашнє 2');
const group2=await call({action:'lasting-open',teacherToken,sid:b});assert.ok(group2.room);
const second=await enter(board,'Іра');await write([onBoard(1,four[0],'ні'),onBoard(5,four[1],'ні')]);await handIn(second);assert.deepEqual(waiting(),[]);
await say(4,'/start '+token((await call({action:'remind-link',teacherToken,sid:b})).url));
assert.ok((await grade({[F]:[2,5]},{sid:b,work:'8'.repeat(64)})).again);await call({action:'homework-pupil-delete',teacherToken,key:'оля'});
await call({action:'remind-plan',teacherToken,zone:'Europe/Kyiv',mark:'b'.repeat(64),sids:[b,a],lessons:[[0,time/MIN+9000,60],[1,time/MIN+9000,60,0]]});
assert.equal((await grade({[F]:[2,5]},{sid:b,work:'9'.repeat(64)})).again,0);

// Homework sent to a group: one link for everybody, and yet each chat gets back only the mistakes made from it.
await until(time+2*HOUR);
const g='group-1',ira='pupil-ira',oleh='pupil-oleh',connect=async(chat,sid)=>say(chat,'/start '+token((await call({action:'remind-link',teacherToken,sid})).url)),returned=()=>sent.filter(([,t])=>t.includes('🔁'));
for(const chat of [11,12,13])await connect(chat,g);
await call({action:'remind-plan',teacherToken,zone:'Europe/Kyiv',mark:'c'.repeat(64),sids:[g,ira,oleh],lessons:[[0,time/MIN+1500,60],[1,time/MIN+1500,60,0],[2,time/MIN+1500,60,0]]});
{
 const {id}=await call({action:'homework-create',teacherToken,title:'Групі',tasks},201);sent=[];assert.equal((await call({action:'remind-homework',teacherToken,sid:g,id,title:'Групі'})).sent,3);
 const links=new Map(sent.map(([chat,t])=>[chat,{id,url:new URL(t.match(/https:\S+/)[0])}])),marks=[...links.values()].map(x=>x.url.searchParams.get('u'));
 assert.equal(new Set(marks).size,3);assert.ok(marks.every(m=>/^g[a-f0-9]{12}$/.test(m)));
 const before=waiting().length;
 await submit(await join(links.get(11),'Іра'),['ні',tasks[1].answer,'4']);await submit(await join(links.get(12),'Олег'),[tasks[0].answer,'ні','4']);
 await submit(await join(links.get(13),'Марко'),tasks.map(t=>t.answer));
 // The link of Іра passed on to a classmate: the mistakes of the second work are nobody's.
 const guest=await join(links.get(11),'Гість');await submit(guest,['ні','ні','ні']);await call({action:'homework-submit',...guest,answers:['ні','ні','ні'],from:marks[0]});
 assert.deepEqual(waiting().slice(before).map(x=>[x.sid,x.chat,x.miss]),[[g,11,[squares]],[g,12,[powers+'|0']]]);
 // The reminder before the lesson repeats the same personal link.
 let out=await until(time+25*HOUR);
 const again=out.filter(([,t])=>t.includes('⏰')&&t.includes('#'+id));assert.ok(again.length>=3);for(const [chat,t] of again)assert.ok(t.includes(links.get(chat).url.href),'the mark of this chat');
 out=(await until(time+75*HOUR)).filter(([,t])=>t.includes('🔁'));
 assert.deepEqual(out.map(([c])=>c).sort(),[11,12]);
 for(const [chat,ref] of [[11,squares],[12,powers+'|0']]){
  const url=new URL(out.find(([c])=>c===chat)[1].match(/https:\S+/)[0]),me=await join({id:url.hash.slice(1),url},'Учень '+chat),work=await call({action:'homework-open',...me});
  assert.ok(work.tasks.every(t=>t.ref===ref),'only own mistakes');await submit(me,work.tasks.map(()=>'ні'));assert.equal(waiting().at(-1).chat,chat,'and they return again to the same chat');
 }
 // Who leaves the bot hears nothing more.
 await say(11,'/stop');out=(await until(time+100*HOUR)).filter(([,t])=>t.includes('🔁'));assert.deepEqual(out.map(([c])=>c),[12]);
}
// More pupils than one alarm takes: everybody still gets a message, and only one.
{
 for(let chat=100;chat<125;chat++)await connect(chat,g);
 const {id}=await call({action:'homework-create',teacherToken,title:'Класу',tasks},201);sent=[];await call({action:'remind-homework',teacherToken,sid:g,id,title:'Класу'});
 for(const [chat,t] of [...sent])if(chat>=100)await submit(await join({id,url:new URL(t.match(/https:\S+/)[0])},'Учень '+chat),['ні',tasks[1].answer,'4']);
 const out=(await until(time+100*HOUR)).filter(([c,t])=>c>=100&&t.includes('🔁'));
 assert.equal(out.length,25);assert.equal(new Set(out.map(([c])=>c)).size,25);assert.deepEqual(waiting(),[]);
}
// The board of a group: the task keeps one answer for everybody, the mistakes belong to who typed them.
{
 await connect(21,ira);await connect(22,oleh);
 const board=await call({action:'lasting-open',teacherToken,sid:g}),owner={room:board.room,token:board.token},one=await enter(board,'Іра'),two=await enter(board,'Олег'),three=await enter(board,'Хтось');
 const read=who=>call({action:'board-read',...who}),people=async()=>(await call({action:'status',...owner})).people;
 const put=async(who,fn)=>{const d=await read(who),b=JSON.parse(d.raw);fn(b.pages[0],b);await call({action:'board-write',...who,base:d.revision,raw:JSON.stringify(b)})};
 const reply=(who,n,v)=>put(who,p=>{const o=p.find(o=>o._id===n);if(v)o.mbTaskReply=v;else delete o.mbTaskReply});
 await call({action:'board-write',...owner,base:(await read(owner)).revision,raw:JSON.stringify({pi:0,pages:[four.map((t,i)=>onBoard(i+1,t,''))],imgs:{},lessonV4:{title:'',pages:[{title:'Урок 1',notes:'',blocks:[{name:'Домашнє завдання',x:0,y:0,w:9,h:9,stage:'h1'}]}]}})});
 const id=async name=>(await people()).find(p=>p.name===name).id,pairs=[[await id('Іра'),ira],[await id('Олег'),oleh]];
 await call({action:'person-match',...one,pairs},403);await call({action:'person-match',...owner,pairs:[[pairs[0][0],'bad sid!']]},400);
 await call({action:'person-match',...owner,pairs});assert.equal((await people()).find(p=>p.name==='Іра').sid,ira);assert.ok(!JSON.stringify(await call({action:'status',...one})).includes(ira),'pupils do not see it');
 // Іра: wrong in 1, put right by Олег; wrong in 2, corrected by herself. Олег: wrong in 3, typed over by Іра; wrong in 4, cleared by the teacher.
 await reply(one,1,'ні');await reply(two,1,four[0].answer);await reply(one,2,'ні');await reply(one,2,four[1].answer);
 await reply(two,3,'ні');await reply(one,3,four[2].answer);await reply(two,4,'ні');await reply(owner,4,'');
 const submitAs=who=>call({action:'work-submit',...who,key:'s:h1'}),refs=()=>waiting().map(x=>[x.sid,x.chat,x.miss]);
 await submitAs(one);assert.deepEqual(refs(),[[ira,undefined,['7|'+F+'|0']]]);
 await submitAs(two);assert.deepEqual(refs(),[[ira,undefined,['7|'+F+'|0']],[oleh,undefined,['7|'+F+'|2']]],'the second pupil does not take away the mistakes of the first');
 await reply(three,4,'ні');await submitAs(three);assert.equal(waiting().length,2,'nobody knows who this is');
 const out=(await until(time+100*HOUR)).filter(([,t])=>t.includes('🔁'));
 assert.deepEqual(out.map(([c])=>c).sort(),[21,22],'to each pupil, not to the chats of the group');
 for(const [chat,ref] of [[21,'7|'+F+'|0'],[22,'7|'+F+'|2']]){const url=new URL(out.find(([c])=>c===chat)[1].match(/https:\S+/)[0]);assert.ok((await call({action:'homework-open',...await join({id:url.hash.slice(1),url},'Я')})).tasks.every(t=>t.ref===ref))}
 // Taking the board away from a pupil takes the answers along.
 const room=objects.get(board.room).storage.map;assert.ok(room.get('task-answers')[pairs[0][0]]);await call({action:'person-remove',...owner,id:pairs[0][0]});assert.ok(!room.get('task-answers')[pairs[0][0]]);
}

// Switched off, nothing is kept or sent; an older page does not change the choice. Leaving removes everything.
await grade({[F]:[2,5]},{work:'1'.repeat(64)});assert.equal(waiting().length,1);assert.equal((await read()).again,true);
await call({action:'remind-set',teacherToken,leads:[60],names:false,again:false});assert.deepEqual(waiting(),[]);
await call({action:'remind-set',teacherToken,leads:[60],names:false});assert.equal((await read()).again,false);assert.equal((await grade({[F]:[2,5]},{work:'2'.repeat(64)})).again,0);
await call({action:'remind-set',teacherToken,leads:[60],names:false,again:'так'},400);await call({action:'remind-set',teacherToken,leads:[60],names:false,again:true});
await grade({[F]:[2,5]},{work:'3'.repeat(64)});await call({action:'remind-link',teacherToken,sid:a,parent:true});await call({action:'remind-unlink',teacherToken,sid:a,parent:true});assert.equal(waiting().length,1,'parents leaving change nothing for the pupil');await call({action:'remind-unlink',teacherToken,sid:a});assert.deepEqual(waiting(),[]);
await call({action:'remind-off',teacherToken});assert.equal(home().storage.map.size,0);assert.equal(home().storage.alarm,0);
Date.now=clock;
console.log('Mistakes come back: choice of tasks, time, repeats, graded work, failures, switching off and removal work.');
