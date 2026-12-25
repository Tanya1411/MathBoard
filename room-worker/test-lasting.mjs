import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
const origin='https://mathboard.pp.ua',secret='test-secret-only-0123456789',objects=new Map();
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',GOOGLE_OAUTH_CLIENT_SECRET:'test-secret-1234',DRIVE_TOKEN_KEY:'test-encryption-key-32-characters-long',
 LIVEKIT_MODE:'cloud',LIVEKIT_ENABLED:'true',LIVEKIT_URL:'wss://fixture.livekit.cloud',LIVEKIT_API_KEY:'fixture',LIVEKIT_API_SECRET:'fixture-secret-0123456789012345',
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
const provider=[];globalThis.fetch=async url=>{provider.push(String(url).split('/').at(-1));return Response.json({})};
async function call(body,expect=200){
 const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Requested-With':'MathBoard'},body:JSON.stringify(body)}),env);
 const d=await r.json();assert.equal(r.status,expect,body.action+' '+JSON.stringify(d));return d;
}
const clock=Date.now;let shift=0;Date.now=()=>clock()+shift;const DAY=86400000;
const sign=async who=>(await signTeacherSession(who,secret)).teacherToken;
let teacherToken=await sign('one');const {subject}=await signTeacherSession('one',secret);
const sid='0b54f0aa-6d1e-4c4b-9d0c-0123456789ab';

// Only a signed-in teacher opens a board, and the same entry always gives the same board and link.
await call({action:'lasting-open',sid},401);
await call({action:'lasting-open',teacherToken,sid:'../x'},400);
const [mine,again]=await Promise.all([call({action:'lasting-open',teacherToken,sid}),call({action:'lasting-open',teacherToken,sid})]);
assert.deepEqual(mine,again);assert.equal(mine.permanent,true);
const stranger=await call({action:'lasting-open',teacherToken:await sign('two'),sid});
assert.notEqual(stranger.room,mine.room);assert.notEqual(stranger.code,mine.code);
assert.equal(objects.get(mine.room).storage.alarm,0,'a lasting board has no expiry alarm');
assert.equal(objects.get('lesson-code:'+mine.code).storage.alarm,0);

// A group joins by one code, everybody may write at once, and numbers are reused.
const owner={room:mine.room,token:mine.token};
const join=async(expect=200,code=mine.code)=>call({action:'code-join',code},expect);
const [a,b]=[await join(),await join()];
assert.deepEqual([a.role,a.permanent,a.myLabel,b.myLabel],['editor',true,'Учасник 1','Учасник 2']);
const raw=(...ids)=>JSON.stringify({pi:0,pages:[ids.map(_id=>({_id,type:'line',a:{x:0,y:0},b:{x:_id,y:1}}))],imgs:{}});
const pupil={room:a.room,token:a.token};
const first=await call({action:'board-read',...pupil});assert.equal(first.canEdit,true);assert.deepEqual(JSON.parse(first.raw).pages,[[]]);
await call({action:'board-write',...pupil,base:first.revision,raw:raw(1)});

// A week later: the room and link still work, the pupil's old seat does not, the work is intact.
shift=7*DAY;teacherToken=await sign('one');
await call({action:'board-read',...pupil},403);
const back=await join();assert.equal(back.myLabel,'Учасник 1');
assert.equal((await call({action:'board-read',room:back.room,token:back.token})).raw,raw(1));
assert.deepEqual(await call({action:'lasting-open',teacherToken,sid}),mine);
await objects.get(mine.room).alarm();assert.ok(objects.get(mine.room).storage.map.has('board'));

// A call keeps joint writing on, and a forgotten call is ended without touching the board.
await call({action:'video-start',...owner});
assert.equal((await call({action:'status',...owner})).mode,'edit');
assert.ok(objects.get(mine.room).storage.alarm>Date.now());
await objects.get(mine.room).alarm();
assert.ok(provider.includes('DeleteRoom'));
assert.equal((await call({action:'status',...owner})).meetingActive,false);
assert.equal((await call({action:'board-read',...owner})).raw,raw(1));

// Nobody can erase the board from inside a lesson.
await call({action:'close',...owner},409);await call({action:'close',...owner,lasting:true},409);
await call({action:'rotate',room:back.room,token:back.token},403);

// A new link replaces the old one and survives the next opening.
const fresh=await call({action:'rotate',...owner});assert.deepEqual(Object.keys(fresh).sort(),['code','invite']);
await join(403);assert.equal((await join(200,fresh.code)).room,mine.room);
assert.equal((await call({action:'lasting-open',teacherToken,sid})).code,fresh.code);

// An interrupted creation is completed by the next opening.
objects.get('lesson-code:'+fresh.code).storage.map.clear();
await call({action:'lasting-open',teacherToken,sid});await join(200,fresh.code);

// Deleting an entry or the whole account removes the board, its link and the list.
await call({action:'lasting-delete',teacherToken:await sign('two'),sid:'other'});
await call({action:'lasting-delete',teacherToken,sid});await call({action:'lasting-delete',teacherToken,sid});
assert.equal(objects.get(mine.room).storage.map.size,0);await join(403,fresh.code);
const last=await call({action:'lasting-open',teacherToken,sid:'g1'});
await call({action:'account-delete',teacherToken,confirm:'DELETE_ACCOUNT_DATA'});
assert.equal(objects.get(last.room).storage.map.size,0);assert.equal(objects.get('lasting-boards:'+subject).storage.map.size,0);
await join(403,last.code);
// Ordinary rooms still expire.
const usual=await call({action:'create',teacherToken},201);shift+=5*3600000;await call({action:'status',room:usual.room,token:usual.token},410);
console.log('PASS: lasting boards, one link for a pupil or a group, no expiry, link change, call end and deletion');
