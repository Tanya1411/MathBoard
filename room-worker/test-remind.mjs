import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
import {whenText} from './remind.mjs';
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
let hook=null,sent=[],fate={};const methods=[];
globalThis.fetch=async(url,o)=>{
 const m=String(url).match(/^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/);assert.ok(m,'only Telegram is called: '+url);
 assert.equal(m[1],BOT);const d=JSON.parse(o.body);methods.push(m[2]);
 if(m[2]==='getMe')return Response.json({ok:true,result:{username:'mathboard_bot'}});
 if(m[2]==='setWebhook'){hook=d;return Response.json({ok:true,result:true})}
 if(fate[d.chat_id]==='blocked')return Response.json({ok:false,error_code:403,description:'Forbidden: bot was blocked by the user'},{status:403});
 if(fate[d.chat_id]==='down')return Response.json({ok:false,error_code:502},{status:502});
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
const clock=Date.now,MIN=60000,HOUR=60*MIN;let time=Date.parse('2026-12-28T08:00:00+02:00');Date.now=()=>time;
const teacherToken='one',{subject}=await signTeacherSession('one',secret);
const home=()=>env.ROOMS.get('reminders:'+subject);
// Moves the clock like Cloudflare does: every due alarm is run, a message at a time.
async function until(moment){moment=typeof moment==='string'?Date.parse(moment+':00+02:00'):moment;const s=home().storage;let n=0;while(s.alarm&&s.alarm<=moment&&n++<200){time=Math.max(time,s.alarm);s.alarm=0;await home().alarm()}assert.ok(n<200,'alarms do not spin');time=moment;const out=sent;sent=[];return out}
const a='0b54f0aa-6d1e-4c4b-9d0c-0123456789ab',b='1b54f0aa-6d1e-4c4b-9d0c-0123456789ab';
const at=v=>Date.parse(v+':00+02:00')/MIN,mark=c=>c.repeat(64),token=url=>url.split('start=')[1];
const read=()=>call({action:'remind-read',teacherToken});
const plan=(lessons,extra={})=>call({action:'remind-plan',teacherToken,zone:'Europe/Kyiv',mark:mark('a'),sids:[a,b],lessons,...extra});

// Without the bot's token the feature stays hidden and nothing can be connected.
assert.deepEqual(await call({action:'remind-read'}),{bot:{problem:'missing'}});
await call({action:'remind-link',teacherToken,sid:a},503);
env.TELEGRAM_BOT_TOKEN='oops';assert.deepEqual(await call({action:'remind-read'}),{bot:{problem:'invalid'}});
env.TELEGRAM_BOT_TOKEN=BOT;assert.deepEqual(await call({action:'remind-read'}),{bot:{name:'mathboard_bot'}});
for(const action of ['remind-set','remind-plan','remind-link','remind-unlink','remind-pay','remind-homework','remind-off'])await call({action,sid:a},401);
assert.equal((await read()).active,false);
await call({action:'remind-plan',teacherToken,zone:'Europe/Kyiv',mark:mark('a'),sids:[],lessons:[]},409);

// The first link points Telegram at this Worker, protected by a secret that is not the token.
const {url}=await call({action:'remind-link',teacherToken,sid:a});
assert.match(url,/^https:\/\/t\.me\/mathboard_bot\?start=[a-f0-9]{64}$/);
assert.equal(hook.url,'https://rooms.example/api/telegram');assert.match(hook.secret_token,/^[a-f0-9]{64}$/);
assert.equal((await call({action:'remind-link',teacherToken,sid:a})).url,url,'the link of a pupil is lasting');
assert.equal(methods.filter(m=>m==='setWebhook').length,1);
await plan([[0,at('2026-12-30T16:00'),60],[1,at('2026-12-30T11:00'),45]]);
assert.equal((await say(1,'/start '+token(url),'wrong')).status,403);
assert.equal((await say(1,'/start '+token(url),hook.secret_token,'group')).text,undefined);
assert.match((await say(1,'/start '+mark('0'))).text,/не діє/);assert.match((await say(1,'привіт')).text,/лише нагадує/);
let answer=await say(1,'/start '+token(url));
assert.deepEqual([answer.method,answer.chat_id],['sendMessage',1]);assert.match(answer.text,/Наступне заняття: 30 грудня о 16:00/);
await say(2,'/start '+token(url));await say(2,'/start '+token(url));
// The teacher's own link works once.
const own=token((await call({action:'remind-link',teacherToken,me:true})).url);
assert.match((await say(9,'/start '+own)).text,/ваші заняття.*\nНаступне заняття: 30 грудня об 11:00/);
assert.match((await say(8,'/start '+own)).text,/не діє/);
let state=await read();assert.deepEqual([state.me,state.links,state.leads,state.names],[true,{[a]:2},[1440,60],false]);

// A day before only pupils are reminded; an hour before the teacher too, without names.
assert.deepEqual(await until('2026-12-29T15:59'),[]);
assert.deepEqual((await until('2026-12-29T16:00')).sort(),[[1,'⏰ Заняття завтра, 30 грудня, о 16:00 (60 хв)'],[2,'⏰ Заняття завтра, 30 грудня, о 16:00 (60 хв)']]);
assert.deepEqual(await until('2026-12-30T10:00'),[[9,'⏰ Заняття сьогодні об 11:00 (45 хв)']]);
// The lasting board of the pupil is added, but only if the teacher has made it.
const board=await call({action:'lasting-open',teacherToken,sid:a});
const now3=await until('2026-12-30T15:00');
assert.equal(now3.length,3);assert.ok(now3.filter(([c])=>c<9).every(([,t])=>t.endsWith('\nДошка: '+origin+'/#'+board.code)));
assert.deepEqual(await until('2026-12-30T17:00'),[]);
assert.ok(!JSON.stringify([...objects].map(([k,o])=>[k,...o.storage.map])).includes('Андрій'));

// A moved lesson is not announced for its old time, and a schedule added late does not repeat the past.
const plan2=(lessons,extra={})=>call({action:'remind-plan',teacherToken,zone:'Europe/Kyiv',mark:mark('b'),sids:[a,b],lessons,...extra});
await plan2([[0,at('2027-01-02T16:00'),60]]);await plan2([[0,at('2027-01-02T18:00'),60]]);
assert.equal((await until('2027-01-01T17:59')).length,0);assert.equal((await until('2027-01-01T18:00')).length,2);
await plan2([[0,at('2027-01-01T18:30'),60]]);assert.equal((await until('2027-01-01T20:00')).length,0,'an hour before has already passed');

// Names reach the server only when asked for, go to the teacher alone and are erased again.
const names={[a]:'Андрій'};
await plan2([[0,at('2027-01-03T16:00'),60]],{names});assert.ok(!JSON.stringify([...home().storage.map]).includes('Андрій'));
await call({action:'remind-set',teacherToken,leads:[60],names:true});await plan2([[0,at('2027-01-03T16:00'),60]],{names});
const named=await until('2027-01-03T15:00');
assert.deepEqual(named.filter(([,x])=>x.includes('Андрій')).map(([c])=>c),[9]);assert.equal(named.length,3);
await call({action:'remind-set',teacherToken,leads:[60],names:false});assert.ok(!JSON.stringify([...home().storage.map]).includes('Андрій'));
await call({action:'remind-set',teacherToken,leads:[7],names:false},400);await call({action:'remind-set',teacherToken,leads:[],names:false},400);

// Homework goes out at once and is repeated before the next lesson only.
await plan2([[0,at('2027-01-05T16:00'),60],[0,at('2027-01-07T16:00'),60]]);
assert.deepEqual(await call({action:'remind-homework',teacherToken,sid:a,id:mark('c'),title:'Теорема Піфагора'}),{sent:2,failed:0});
assert.equal(sent[0][1],'📝 Домашнє завдання «Теорема Піфагора»: '+origin+'/homework.html#'+mark('c'));sent=[];
assert.equal((await until('2027-01-05T15:00')).filter(([,x])=>x.includes('Піфагора')).length,2);
assert.equal((await until('2027-01-07T15:00')).filter(([,x])=>x.includes('Піфагора')).length,0);

// A debt is sent on request and not kept.
assert.deepEqual(await call({action:'remind-pay',teacherToken,sid:a,sum:9876543}),{sent:2,failed:0});
assert.match(sent[0][1],/9 876 543 ₴/);sent=[];assert.ok(!JSON.stringify([...home().storage.map]).includes('9876543'),JSON.stringify([...home().storage.map]));
await call({action:'remind-pay',teacherToken,sid:a,sum:0},400);await call({action:'remind-pay',teacherToken,sid:b,sum:5},404);

// An outage is retried until the lesson starts, even if the schedule is saved meanwhile; a block disconnects.
fate={1:'down',2:'blocked'};await plan2([[0,at('2027-01-09T16:00'),60]]);
assert.deepEqual((await until('2027-01-09T15:05')).map(([c])=>c),[9]);
await plan2([[0,at('2027-01-09T16:00'),60]]);assert.ok(home().storage.alarm&&home().storage.alarm<=time+MIN);
fate={};assert.deepEqual((await until('2027-01-09T15:10')).map(([c])=>c),[1]);
assert.deepEqual((await read()).links,{[a]:1});
fate={1:'down'};await plan2([[0,at('2027-01-10T16:00'),60]]);await until('2027-01-10T17:00');fate={};
assert.deepEqual(await until('2027-01-10T20:00'),[],'nothing is sent after the lesson has started');

// /stop leaves every teacher; a removed link stops working and gets a new address.
assert.match((await say(1,'/stop')).text,/вимкнено/);assert.deepEqual((await call({action:'remind-read',teacherToken})).links,{[a]:0});
await say(1,'/start '+token(url));await call({action:'remind-unlink',teacherToken,sid:a});
assert.match((await say(1,'/start '+token(url))).text,/не діє/);
const again=(await call({action:'remind-link',teacherToken,sid:a})).url;assert.notEqual(again,url);await say(1,'/start '+again.split('=')[1]);

// A member of a group hears about its lesson once, even with both links, and gets the board of the group; the teacher hears once.
const groupBoard=await call({action:'lasting-open',teacherToken,sid:b});
await plan2([[1,at('2027-01-12T16:00'),60],[0,at('2027-01-12T16:00'),60,1]]);
for(let i=0;i<2;i++){
 const told=await until(i?'2027-01-13T15:00':'2027-01-12T15:00');
 assert.deepEqual(told.map(([c])=>c).sort(),[1,9]);
 assert.ok(told.find(([c])=>c===1)[1].endsWith(origin+'/#'+groupBoard.code));
 await say(1,'/start '+token((await call({action:'remind-link',teacherToken,sid:b})).url));
 await plan2([[1,at('2027-01-13T16:00'),60],[0,at('2027-01-13T16:00'),60,1]]);
}
await plan2([[1,at('2027-01-13T16:00'),60],[0,at('2027-01-13T16:00'),60,2]]).then(()=>assert.fail('unknown group'),()=>{});

// Another teacher sees nothing of this; turning reminders off leaves nothing behind.
const other='two';assert.equal((await call({action:'remind-read',teacherToken:other})).active,false);
await call({action:'remind-unlink',teacherToken:other,sid:a});assert.equal((await call({action:'remind-read',teacherToken})).links[a],1);
await call({action:'remind-off',teacherToken});
for(const [id,o] of objects)if(id.startsWith('remind'))assert.equal(o.storage.map.size,0,id);
assert.equal(home().storage.alarm,0);

// Local clock of the teacher, daylight saving included.
assert.equal(whenText(Date.parse('2027-03-28T13:00:00Z'),Date.parse('2027-03-27T13:00:00Z'),'Europe/Kyiv'),'завтра, 28 березня, о 16:00');
Date.now=clock;
console.log('Telegram reminders: connection, schedule, homework, payments, failures and removal work.');
