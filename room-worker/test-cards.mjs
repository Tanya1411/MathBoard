// The progress of flash cards: one per pupil, merged from all devices, read only by their teacher.
import assert from 'node:assert/strict';
import lib from '../public/flash-cards.js';
import worker,{Room,signTeacherSession} from './worker.mjs';
import {cardsWipe} from './cards.mjs';
const origin='https://mathboard.pp.ua',secret='test-secret-only-0123456789',objects=new Map();
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',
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
 const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
 const d=await r.json();assert.equal(r.status,expect,body.action+' '+JSON.stringify(d));return d;
}
const teacherToken='one',sid='0b54f0aa-6d1e-4c4b-9d0c-0123456789ab',square='(a+b)^2',now=Date.now();
const sync=(key,cards={},expect)=>call({action:'cards-sync',key,cards},expect),read=async(id=sid)=>(await call({action:'cards-read',teacherToken,sid:id})).rows;

// A link belongs to one entry and stays the same. Only its teacher reads the progress.
const {key}=await call({action:'cards-link',teacherToken,sid});assert.match(key,/^[a-f0-9]{64}$/);
assert.equal((await call({action:'cards-link',teacherToken,sid})).key,key);
assert.notEqual((await call({action:'cards-link',teacherToken,sid:'other'})).key,key);
for(const action of ['cards-link','cards-read','cards-drop'])await call({action,sid},401);
await call({action:'cards-link',teacherToken,sid:'../x'},400);
assert.deepEqual((await call({action:'cards-read',teacherToken:'two',sid})).rows,[]);
await sync('f'.repeat(64),{},404);await sync('x',{},404);assert(!objects.get('cards-key:'+'f'.repeat(64)).storage.map.size,'an unknown key stores nothing');
for(const action of ['cards-key-read','cards-member','cards-list','cards-open'])await call({action,key,sid,room:key},400);

// Two devices: the later answer about each card wins, whichever arrives first.
await sync(key,{[square]:[0,3,now-50,3,2],'a^1':[2,10,now-90,1,0]});
const merged=(await sync(key,{[square]:[3,20,now-70,2,0],['r:'+square]:[2,10,now-10,1,0],'a^1':[3,20,now-40,2,0]})).cards;
assert.deepEqual(merged,{[square]:[0,3,now-50,3,2],'a^1':[3,20,now-40,2,0],['r:'+square]:[2,10,now-10,1,0]});
// Junk is not stored, and a clock that runs ahead does not win for ever.
const odd=(await sync(key,{nope:[3,1,1,1,0],__proto__:[1],'a^0':[9,1,now,1,0],'a^m:a^n':[2,1,now,1,5],'(ab)^n':[2,999,now+1e9,1,0]})).cards;
assert.deepEqual(Object.keys(odd).sort(),[...Object.keys(merged),'(ab)^n'].sort());assert.equal(odd['(ab)^n'][1],20);assert(odd['(ab)^n'][2]<=Date.now());
await sync(key,'x'.repeat(9000),400);
// A full set of cards with long numbers fits into one request.
await sync(key,Object.fromEntries(Object.values(lib.decks).flatMap(d=>[...d.direct,...d.reverse]).map(c=>[c.id,[-1,0,1,999999,999999]])));

let [row]=await read();assert.equal(row.name,'');assert.deepEqual(row.cards[square],[0,3,now-50,3,2]);assert(!JSON.stringify(row).includes(key),'the list does not carry the key');

// On a lasting board the first pupil continues the progress of the link; the second one has their own.
const board=await call({action:'lasting-open',teacherToken,sid}),owner={room:board.room,token:board.token};
const enter=async name=>{
 const kid=await call({action:'lasting-join',code:board.code,name});await call({action:'cards-mine',room:kid.room,token:kid.token},423);
 const m=(await call({action:'status',...owner})).members.find(m=>m.role==='pending');await call({action:'role-set',...owner,id:m.id,role:'viewer'});return {room:kid.room,token:kid.token};
};
const mine=async who=>(await call({action:'cards-mine',...who})).key;
const ivan=await enter('Іван'),olia=await enter('Оля');
assert.equal(await mine(ivan),key);const second=await mine(olia);assert.notEqual(second,key);
assert.equal(await mine(await enter('іван')),key,'a new sign-in under the same name');assert.equal(await mine(olia),second);
await call({action:'cards-mine',...owner},403);await call({action:'cards-mine',room:board.room,token:'0'.repeat(64)},403);
await sync(second,{'a^1':[0,3,now,1,1]});
let rows=await read();assert.deepEqual(rows.map(r=>[r.name.toLowerCase(),r.cards['a^1'][0]]),[['іван',3],['оля',0]]);

// One progress is removed with its link; the rest goes with the pupil or with the account.
await call({action:'cards-drop',teacherToken,sid,id:'x'},400);await call({action:'cards-drop',teacherToken:'two',sid});assert.equal((await read()).length,2);
await call({action:'cards-drop',teacherToken,sid,id:rows[0].id});assert.deepEqual((await read()).map(r=>r.name),['Оля']);await sync(key,{},404);
assert.notEqual((await call({action:'cards-link',teacherToken,sid})).key,key);assert.equal((await read()).length,2);
await call({action:'cards-drop',teacherToken,sid});assert.deepEqual(await read(),[]);await sync(second,{},404);assert.equal((await read('other')).length,1);
const {subject}=await signTeacherSession('one',secret);
assert(await cardsWipe(subject,(id,action,data={})=>env.ROOMS.get(id).fetch('https://room.internal/'+action,{method:'POST',body:JSON.stringify(data)})));
assert.deepEqual(await read('other'),[]);assert(![...objects].some(([id,o])=>id.startsWith('cards')&&o.storage.map.size));
console.log('Card progress: links, merging, lasting boards, privacy and removal OK');
