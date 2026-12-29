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
const keys=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk={...await crypto.subtle.exportKey('jwk',keys.publicKey),kid:'fixture'},b64=d=>Buffer.from(JSON.stringify(d)).toString('base64url');
const google=async(sub,name=sub,extra={})=>{const iat=Math.floor(Date.now()/1000),body=b64({alg:'RS256',kid:'fixture'})+'.'+b64({iss:'https://accounts.google.com',aud:env.GOOGLE_CLIENT_ID,sub,name,email:sub+'@example.com',email_verified:true,iat,exp:iat+3600,...extra});
 return {credential:body+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',keys.privateKey,new TextEncoder().encode(body))).toString('base64url')}};
const provider=[];globalThis.fetch=async url=>{if(String(url).endsWith('/certs'))return Response.json({keys:[jwk]});provider.push(String(url).split('/').at(-1));return Response.json({})};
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

const owner={room:mine.room,token:mine.token},seat=d=>({room:d.room,token:d.token});
const enter=async(proof,expect=200,code=mine.code)=>call({action:'lasting-join',code,...proof},expect);
const waiting=async()=>(await call({action:'status',...owner})).members.filter(m=>m.role==='pending');

// The link alone, the old invitation and a foreign or expired credential open nothing.
assert.deepEqual(await enter({},401),{error:'Sign in required',room:mine.room});
await call({action:'code-join',code:mine.code},401);
await call({action:'join',room:mine.room,token:mine.invite},403);
await call({action:'join-code',room:mine.room,token:mine.invite},400);
await call({action:'lasting-enter',room:mine.room,token:mine.invite,person:{sub:'x',name:'x'}},400);
await enter({key:'0'.repeat(64)},401);
await enter(await google('kid','Kid',{aud:'other'}),401);await enter(await google('kid','Kid',{exp:1}),401);
await enter({name:'  '},400);
await enter(await google('kid'),403,'A'.repeat(12));

// A signed-in person sees nothing until the teacher lets them in, once.
let kid=await enter(await google('kid','Оля Коваль'));
assert.deepEqual([kid.role,kid.permanent,kid.myAlias,kid.myLabel],['pending',true,'Оля Коваль','Учасник 1']);
await call({action:'board-read',...seat(kid)},423);await call({action:'socket-ticket',...seat(kid)},423);
await call({action:'alias-set',...seat(kid),alias:'Учитель'},400);
await call({action:'role-set',...seat(kid),id:'x',role:'editor'},423);
kid=await enter({key:kid.key});assert.equal(kid.role,'pending');
let asks=await waiting();assert.equal(asks.length,1,'a reload does not leave a second request');
assert.equal(asks[0].identity,'kid@example.com');
await call({action:'role-set',...owner,id:asks[0].id,role:'editor'});
assert.equal((await call({action:'status',...seat(kid)})).role,'editor');
assert.ok(!JSON.stringify(objects.get(mine.room).storage.map.get('room')).includes('kid@example.com'),'the address is erased with the decision');
assert.ok(!JSON.stringify(objects.get(mine.room).storage.map.get('room')).includes(kid.key),'device keys are stored as hashes');

// The same account is known on another device. Another account with the same link is not.
const tablet=await enter(await google('kid','Оля Коваль'));assert.equal(tablet.role,'editor');
const other=await enter(await google('stranger'));assert.equal(other.role,'pending');
await call({action:'board-read',...seat(other)},423);
await call({action:'pending-reject',...owner,id:(await waiting())[0].id});
await call({action:'status',...seat(other)},403);await enter({key:other.key},401);

// Without Google the teacher's consent is tied to the device, and a repeated name is a new request.
let guest=await enter({name:'Іван'});assert.equal((await waiting())[0].identity,'без Google');
await call({action:'role-set',...owner,id:(await waiting())[0].id,role:'viewer'});
guest=await enter({key:guest.key});assert.equal(guest.role,'viewer');
const copy=await enter({name:'Іван'});assert.equal(copy.role,'pending');
await call({action:'pending-reject',...owner,id:(await waiting())[0].id});
// The teacher's own account needs no consent.
assert.equal((await enter(await google('one'))).role,'editor');
const people=async()=>(await call({action:'status',...owner})).people;
assert.deepEqual((await people()).map(p=>[p.name,p.google]),[['Оля Коваль',true],['Іван',false]]);
assert.equal((await call({action:'status',...seat(kid)})).people,undefined,'pupils do not see the list');
const raw=(...ids)=>JSON.stringify({pi:0,pages:[ids.map(_id=>({_id,type:'line',a:{x:0,y:0},b:{x:_id,y:1}}))],imgs:{}});
const pupil=seat(kid);
const first=await call({action:'board-read',...pupil});assert.equal(first.canEdit,true);assert.deepEqual(JSON.parse(first.raw).pages,[[]]);
await call({action:'board-write',...pupil,base:first.revision,raw:raw(1)});

// While only the teacher writes, a pupil who was allowed to write keeps that after coming back, on every device.
const writes=async x=>(await call({action:'status',...seat(x)})).canEdit,alone=()=>call({action:'mode-set',...owner,mode:'demo'});
const kidSeat=async()=>(await call({action:'status',...owner})).members.find(m=>m.alias==='Оля Коваль').id;
await alone();assert.equal(await writes(kid),false);
await call({action:'role-set',...owner,id:await kidSeat(),role:'editor',writeNow:true});
assert.deepEqual([await writes(kid),await writes(tablet)],[true,true]);
let anew=await enter({key:kid.key});assert.equal(await writes(anew),true);
assert.equal(await writes(await enter(await google('one'))),false,'nobody else gets it');
// The teacher takes it back from the pupil, or from everybody at once; also while the pupil is away.
await call({action:'role-set',...owner,id:await kidSeat(),role:'editor',writeNow:false});
assert.equal(await writes(anew),false);assert.equal(await writes(await enter({key:kid.key})),false);
await call({action:'role-set',...owner,id:await kidSeat(),role:'editor',writeNow:true});
for(const x of [kid,tablet,anew])await call({action:'leave',...seat(x)}).catch(()=>{});
await alone();anew=await enter({key:kid.key});assert.equal(await writes(anew),false);
await call({action:'mode-set',...owner,mode:'edit'});assert.equal(await writes(anew),true);
kid=await enter({key:kid.key});

// A week later: the room and link still work, the pupil's old seat does not, the work is intact.
shift=7*DAY;teacherToken=await sign('one');
await call({action:'board-read',...pupil},403);
const back=await enter({key:kid.key});assert.deepEqual([back.role,back.myAlias],['editor','Оля Коваль']);
assert.equal((await enter({key:guest.key})).role,'viewer','the teacher\'s choice is remembered');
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
await enter({key:kid.key},403);assert.equal((await enter({key:kid.key},200,fresh.code)).role,'editor');
assert.equal((await call({action:'lasting-open',teacherToken,sid})).code,fresh.code);

// An interrupted creation is completed by the next opening.
objects.get('lesson-code:'+fresh.code).storage.map.clear();
await call({action:'lasting-open',teacherToken,sid});const live=await enter({key:kid.key},200,fresh.code);

// Taking access away works at once on every device; the next visit asks again.
await call({action:'person-remove',...seat(live),id:(await people())[0].id},403);
await call({action:'person-remove',...owner,id:(await people())[0].id});
await call({action:'board-read',...seat(live)},403);await enter({key:kid.key},401,fresh.code);
assert.equal((await enter(await google('kid'),200,fresh.code)).role,'pending');
assert.deepEqual((await people()).map(p=>p.name),['Іван']);
// An unused device key ends after 90 days.
shift+=91*DAY;teacherToken=await sign('one');await enter({key:guest.key},401,fresh.code);
// A crowd of requests from a leaked link stays bounded.
for(let i=0;i<15;i++)await enter({name:'Гість '+i},200,fresh.code);
await enter({name:'Гість 99'},429,fresh.code);

// Deleting an entry or the whole account removes the board, its link and the list.
await call({action:'lasting-delete',teacherToken:await sign('two'),sid:'other'});
await call({action:'lasting-delete',teacherToken,sid});await call({action:'lasting-delete',teacherToken,sid});
assert.equal(objects.get(mine.room).storage.map.size,0);await enter({name:'Іван'},403,fresh.code);
const last=await call({action:'lasting-open',teacherToken,sid:'g1'});
await call({action:'account-delete',teacherToken,confirm:'DELETE_ACCOUNT_DATA'});
assert.equal(objects.get(last.room).storage.map.size,0);assert.equal(objects.get('lasting-boards:'+subject).storage.map.size,0);
await enter({name:'Іван'},403,last.code);
// Ordinary rooms still expire.
const usual=await call({action:'create',teacherToken},201);shift+=5*3600000;await call({action:'status',room:usual.room,token:usual.token},410);
console.log('PASS: lasting boards, one link for a pupil or a group, sign-in with one-time consent, removal, no expiry, link change, call end and deletion');
