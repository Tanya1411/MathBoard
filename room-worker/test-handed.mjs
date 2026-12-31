import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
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
let sent=[],hook=null,down=false;
globalThis.fetch=async(url,o)=>{
 const method=String(url).split('/').at(-1),d=JSON.parse(o.body);
 if(method==='getMe')return Response.json({ok:true,result:{username:'mathboard_bot'}});
 if(method==='setWebhook'){hook=d;return Response.json({ok:true})}
 if(down)return Response.json({ok:false,error_code:403},{status:403});
 sent.push([d.chat_id,d.text]);return Response.json({ok:true});
};
const clock=Date.now;let shift=0;Date.now=()=>clock()+shift;
async function call(body,expect=200){
 if(body.teacherToken)body={...body,teacherToken:(await signTeacherSession(body.teacherToken,secret)).teacherToken};
 const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Requested-With':'MathBoard'},body:JSON.stringify(body)}),env);
 const d=await r.json();assert.equal(r.status,expect,body.action+' '+JSON.stringify(d));return d;
}
const teacherToken='one',{subject}=await signTeacherSession('one',secret),sid='0b54f0aa-6d1e-4c4b-9d0c-0123456789ab';
const mine=await call({action:'lasting-open',teacherToken,sid}),owner={room:mine.room,token:mine.token};
const enter=async name=>{
 const kid=await call({action:'lasting-join',code:mine.code,name});
 await call({action:'work-submit',room:kid.room,token:kid.token,key:'s:h1'},423);
 const m=(await call({action:'status',...owner})).members.find(m=>m.role==='pending');await call({action:'role-set',...owner,id:m.id,role:'editor'});
 return {room:kid.room,token:kid.token};
};
const kid=await enter('Іван'),friend=await enter('Оля');
const text=(n,extra={})=>({_id:n,type:'text',a:{x:n*10,y:n*10},text:'t'+n,...extra}),stage=(s,closed)=>({lessonStage:s,...(closed?{teacherOnly:s}:{})});
const board=(own=[],closed=false)=>JSON.stringify({pi:0,pages:[[text(1,stage('w1')),text(2,stage('h1',closed)),text(3,{...stage('h1',closed),teacherOnly:'answer'}),...own],[text(9)]],imgs:{},lessonV4:{title:'',pages:[{title:'Урок 1',notes:'',blocks:[{name:'Разом',x:0,y:0,w:9,h:9,stage:'w1'},{name:'Домашнє завдання',x:0,y:0,w:9,h:9,stage:'h1'}]},{title:'ДЗ на п’ятницю',notes:''}]}});
const save=async raw=>call({action:'board-write',...owner,base:(await call({action:'board-read',...owner})).revision,raw});
const news=async()=>(await call({action:'lasting-handed',teacherToken})).handed;
const status=async who=>call({action:'status',...who});

// Only homework that is open to pupils can be handed in, and only by a pupil.
await save(board([],true));
await call({action:'work-submit',...kid,key:'s:h1'},409);
await save(board());
for(const key of ['s:w1','s:nope','',undefined,{}])await call({action:'work-submit',...kid,key},409);
await call({action:'work-submit',...owner,key:'s:h1'},403);
assert.deepEqual((await status(kid)).handed,[]);assert.equal((await status(kid)).handedKeys,undefined);

// Without Telegram it waits in the teacher's list; a second press changes nothing.
const answer=await call({action:'work-submit',...kid,key:'s:h1'});
assert.equal(answer.push,undefined,'the pupil does not get what is meant for the teacher');
assert.equal(answer.handed.length,1);await call({action:'work-submit',...kid,key:'s:h1'});
let list=await news();assert.equal(list.length,1);
assert.deepEqual([list[0].name,list[0].work,list[0].title,list[0].sid],['Іван','Домашнє завдання','Урок 1',sid]);
assert.deepEqual((await status(owner)).handed.map(h=>[h.name,h.key]),[['Іван','s:h1']]);
assert.deepEqual((await status(friend)).handed,[],'another pupil does not see it');
await call({action:'lasting-handed'},401);assert.deepEqual((await call({action:'lasting-handed',teacherToken:'two'})).handed,[]);
await call({action:'lasting-handed-seen',teacherToken:'two',id:list[0].id});assert.equal((await news()).length,1,'another teacher cannot take it away');
await call({action:'work-seen',...kid,id:list[0].id},403);

// Looked at in «Учні»: gone from the board too, and the pupil's mark stays.
await call({action:'lasting-handed-seen',teacherToken,id:list[0].id});await call({action:'lasting-handed-seen',teacherToken,id:list[0].id});
assert.deepEqual(await news(),[]);assert.deepEqual((await status(owner)).handed,[]);assert.deepEqual((await status(owner)).handedKeys,['s:h1']);
assert.equal((await status(kid)).handed.length,1);await call({action:'work-submit',...kid,key:'s:h1'});assert.deepEqual(await news(),[]);

// With Telegram the teacher hears at once. The private list lends its name only when names are on.
env.TELEGRAM_BOT_TOKEN=BOT;
const {url}=await call({action:'remind-link',teacherToken,me:true});
await worker.fetch(new Request(hook.url,{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':hook.secret_token},body:JSON.stringify({message:{chat:{id:7,type:'private'},text:'/start '+url.split('start=')[1]}})}),env);
await call({action:'work-submit',...friend,key:'n:ДЗ на п’ятницю|'});
assert.equal(sent.length,1);assert.equal(sent[0][0],7);assert.match(sent[0][1],/^✅ Оля: домашнє здано\.\nДЗ на п’ятницю\n\n/);
// Writing on the page after handing in opens it again; the last touches of a line and other pages do not.
const write=async(who,add,page=0)=>{const d=await call({action:'board-read',...who}),b=JSON.parse(d.raw);b.pages[page].push(add);await call({action:'board-write',...who,base:d.revision,raw:JSON.stringify(b)})};
await write(friend,text(20,{studentWork:true}),1);assert.equal((await status(friend)).handed[0].edited,undefined);
shift+=10000;await write(friend,text(21,{studentWork:true}));assert.equal((await status(friend)).handed[0].edited,undefined);
await write(kid,text(22,{studentWork:true}),1);assert.equal((await status(friend)).handed[0].edited,undefined);
await write(friend,text(23,{studentWork:true}),1);assert.equal((await status(friend)).handed[0].edited,true);
await call({action:'remind-set',teacherToken,leads:[60],names:true});
await call({action:'remind-plan',teacherToken,zone:'Europe/Kyiv',mark:'a'.repeat(64),sids:[sid],lessons:[],names:{[sid]:'8-А'}});
sent=[];await call({action:'work-submit',...friend,key:'n:ДЗ на п’ятницю|'});
assert.match(sent[0][1],/^✅ Оля \(8-А\): домашнє здано ще раз\./);assert.equal((await status(friend)).handed[0].edited,undefined);
assert.deepEqual((await news()).map(h=>h.again),[undefined,true]);

// Marked on the board: gone from «Учні» too. A blocked bot does not stop a pupil.
await call({action:'work-seen',...owner,id:(await status(owner)).handed.at(-1).id});assert.equal((await news()).length,1);
down=true;shift+=10000;await write(kid,text(24,{studentWork:true}));await call({action:'work-submit',...kid,key:'s:h1'});assert.equal((await news()).length,2);
// Photos of the notebook: the pupil's own, for the teacher after handing in, never for another pupil.
{
 down=false;const jpeg='data:image/jpeg;base64,/9j/'+'A'.repeat(4000),map=objects.get(mine.room).storage.map,kept=()=>[...map.keys()].filter(k=>k.startsWith('work-photo:')).length;
 const put=async(who,key,expect=200,data=jpeg)=>{
  const r=await worker.fetch(new Request('https://rooms.example/api/rooms/board/'+mine.room,{method:'POST',headers:{Origin:origin},body:gzipSync(JSON.stringify({action:'work-photo-put',...who,key,data}))}),env),d=await r.json();assert.equal(r.status,expect,JSON.stringify(d));return d;
 };
 const fresh='s:h1',read=(who,photo,expect)=>call({action:'work-photo-read',...who,photo},expect);
 const {photo}=await put(friend,fresh);
 await put(owner,fresh,403);await put({...friend,token:'0'.repeat(64)},fresh,403);await put(friend,'s:w1',409);await put(friend,fresh,400,'data:image/svg+xml;base64,PHN2Zz4=');
 assert.equal((await read(friend,photo)).data,jpeg);await read(kid,photo,404);await read(owner,photo,404);
 assert.deepEqual((await status(kid)).workPhotos,[]);assert(!JSON.stringify(await status(owner)).includes(photo),'not before handing in');
 assert(!(await call({action:'board-read',...kid})).raw.includes('/9j/'));
 await call({action:'work-submit',...friend,key:fresh});
 assert.equal((await read(owner,photo)).data,jpeg);await read(kid,photo,404);
 assert.deepEqual((await status(owner)).workPhotos,[{key:fresh,name:'Оля',ids:[photo]}]);
 const row=(await news()).at(-1);assert.deepEqual(row.photos,[photo]);
 assert.equal((await call({action:'lasting-handed-photo',teacherToken,id:row.id,photo})).data,jpeg);
 await call({action:'lasting-handed-photo',teacherToken:'two',id:row.id,photo},404);await call({action:'lasting-handed-photo',id:row.id,photo},401);await call({action:'lasting-handed-photo',teacherToken,id:row.id,photo:'x'},404);
 // A photo added later may be handed in again, and there is a limit.
 for(let i=0;i<5;i++)await put(friend,fresh);await put(friend,fresh,413);
 assert.equal((await status(friend)).handed.find(h=>h.key===fresh).edited,true);
 await call({action:'work-photo-delete',...kid,photo},404);await call({action:'work-photo-delete',...owner,photo},403);
 await call({action:'work-photo-delete',...friend,photo});assert.equal(kept(),5);await read(owner,photo,404);
 // Photos older than 90 days go when a new one comes.
 await put(kid,fresh);assert.equal(kept(),6);for(const p of map.get('room').workPhotos)p.at-=91*86400000;await put(kid,fresh);assert.equal(kept(),1);
 await put(friend,fresh);assert.equal(kept(),2);
}
// A person who loses access and a deleted board leave nothing behind.
await call({action:'person-remove',...owner,id:(await status(owner)).people.find(p=>p.name==='Іван').id});
assert.ok(!(await status(owner)).handed.some(h=>h.name==='Іван'));
{const left=[...objects.get(mine.room).storage.map.keys()].filter(k=>k.startsWith('work-photo:'));assert.equal(left.length,1,'photos go with the person');}
await call({action:'lasting-delete',teacherToken,sid});assert.equal(objects.get(mine.room).storage.map.size,0);assert.deepEqual(await news(),[]);
assert.equal(objects.get('lasting-boards:'+subject).storage.map.has('handed'),false);
console.log('PASS homework handed in: who may, once, to the board, «Учні» and Telegram, again after changes, photos of a notebook, removal');
