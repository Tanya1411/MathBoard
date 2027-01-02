// Flash cards of the day: which cards are chosen and when the bot sends them.
import assert from 'node:assert/strict';
import lib from '../public/flash-cards.js';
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
let hook=null,sent=[],fate={};
globalThis.fetch=async(url,o)=>{
 const m=String(url).match(/^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/);assert.ok(m,'only Telegram is called: '+url);
 assert.equal(m[1],BOT);const d=JSON.parse(o.body);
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
const token=url=>url.split('start=')[1];
// What is chosen.
const ids=(cards,since)=>lib.daily(cards,since).map(c=>c.id),[A,B,C,D,E,G,H]=[...lib.decks.powers.direct,...lib.decks.fractions.direct].map(c=>c.id);
assert.deepEqual(ids({}),[]);assert.deepEqual(ids({[A]:[2,0,5,1,0],[B]:[3,0,5,3,0]}),[],'no mistakes, no cards');
assert.deepEqual(ids({[A]:[3,0,5,4,1]}),[],'a mistake that has been overcome');
assert.deepEqual(ids({[A]:[3,0,1,2,0],[B]:[1,0,5,2,1],[C]:[0,0,9,1,1],[D]:[0,0,8,1,1],[E]:[2,0,0,1,0],[G]:[3,0,3,2,0],[H]:[3,0,4,2,0]}),[D,C,B,E,A],'mistakes first, then what waited longest');
{const two=lib.decks.powers.reverse[0],id=two.id.slice(2);assert.deepEqual(ids({[id]:[0,0,5,1,1],[two.id]:[0,0,6,1,1]}),[id],'one side of a formula')}
// A page opened again goes on, and a finished set stays finished until the next message.
{const day={[A]:[1,0,100,2,1],[B]:[0,0,101,2,2],[C]:[0,0,7,1,1],[D]:[2,0,8,1,0],[E]:[3,0,9,2,0],[G]:[3,0,10,2,0]};assert.deepEqual(ids(day,100),[C,D,E]);for(const k of [C,D,E])day[k][2]=102;assert.deepEqual(ids(day,100),[]);assert.equal(ids(day,200).length,5)}

env.TELEGRAM_BOT_TOKEN=BOT;
const zone='Europe/Kyiv',set=(extra={},status)=>call({action:'remind-set',teacherToken,leads:[60],names:false,...extra},status);
const connect=async(chat,sid)=>say(chat,'/start '+token((await call({action:'remind-link',teacherToken,sid})).url));
const practise=async(sid,cards)=>{const {key}=await call({action:'cards-link',teacherToken,sid});await call({action:'cards-sync',key,cards});return key};
const read=()=>call({action:'remind-read',teacherToken}),state=()=>home().storage.map.get('remind');
const five=at=>Object.fromEntries([A,B,C,D,E,G].map((id,i)=>[id,[i?2:0,0,at+i,1,i?0:1]]));
await connect(1,a);await connect(2,b);const key=await practise(a,five(time-HOUR));await practise(b,{[A]:[2,0,time,1,0]});
assert.equal((await read()).daily,0);assert.deepEqual(await until('2026-12-29T22:00'),[],'off until the teacher wants it');
for(const daily of [6,22,16.5,true,'16'])await set({daily},400);

// Every day at the chosen hour, only to who has mistakes, with a link to their own cards.
await set({daily:16});assert.equal((await read()).daily,16);
assert.deepEqual(await until('2026-12-30T15:59'),[]);let out=await until('2026-12-30T16:00');
assert.equal(out.length,1);assert.equal(out[0][0],1);
assert.equal(out[0][1],'🃏 5 карток на сьогодні. Спершу формули, у яких були помилки.\nhttps://mathboard.pp.ua/kartky.html#u='+key+'&day='+time/MIN);
assert.deepEqual(await until('2026-12-30T23:00'),[]);assert.equal((await until('2026-12-31T20:00')).length,1);
// An older page does not know the setting and leaves it alone.
await set();assert.equal((await read()).daily,16);
// Another hour later on the same day, then the same schedule across the change of clocks.
await set({daily:21});assert.equal((await until('2026-12-31T21:00')).length,1);
await set({daily:16});await until('2027-03-27T20:00');assert.equal(new Date(state().dailyAt).toISOString(),'2027-03-28T13:00:00.000Z');
// The plan may move the teacher to another zone; an unchanged one does not skip a day.
const plan=(extra={})=>call({action:'remind-plan',teacherToken,zone,mark:'a'.repeat(64),sids:[a,b],lessons:[],...extra});
const was=state().dailyAt;await plan();assert.equal(state().dailyAt,was);await plan({zone:'Europe/London'});assert.equal(state().dailyAt,was+2*HOUR);await plan();assert.equal(state().dailyAt,was);

// Telegram is down: tried again, five times at most, and the next day starts anew.
sent=[];fate={1:'down'};await until(was+5*MIN);fate={};assert.equal((await until(was+30*MIN)).length,1);
fate={1:'down'};await until(was+34*HOUR);assert.deepEqual(home().storage.map.get('remind-cards')||[],[]);fate={};assert.deepEqual(await until(was+47*HOUR),[]);assert.equal((await until(was+48*HOUR)).length,1);
// The link of a group is not the link of one pupil; a member with their own link still gets cards.
await practise(b,{[A]:[0,0,time,2,1]});
await plan({lessons:[[1,time/MIN+9000,60],[0,time/MIN+9000,60,1]]});assert.deepEqual((await until(time+24*HOUR)).map(([c])=>c),[1]);
await plan();assert.deepEqual((await until(time+24*HOUR)).map(([c,t])=>[c,t.slice(3,11)]),[[1,'5 карток'],[2,'1 картка']]);
// All formulas are known, the progress is removed, or the chat has left: silence.
await practise(a,{[A]:[3,0,time,5,1]});assert.deepEqual((await until(time+24*HOUR)).map(([c])=>c),[2]);
await call({action:'cards-drop',teacherToken,sid:b});assert.deepEqual(await until(time+24*HOUR),[]);
await practise(b,{[A]:[0,0,time,2,1]});fate={2:'blocked'};await until(time+24*HOUR);fate={};assert.equal((await read()).links[b],0);
// More pupils than one alarm takes: everybody gets one message.
await connect(2,b);for(let chat=100;chat<145;chat++){await connect(chat,'p'+chat);await practise('p'+chat,{[A]:[0,0,time,1,1]})}
sent=[];out=await until(time+24*HOUR);assert.equal(out.length,46);assert.equal(new Set(out.map(([c])=>c)).size,46);
// Switched off, nothing is planned.
await set({daily:0});assert.equal((await read()).daily,0);assert.equal(home().storage.alarm,0);assert.deepEqual(await until(time+48*HOUR),[]);
Date.now=clock;
console.log('Cards of the day: choice, time, repeats, groups, silence and switching off OK');
