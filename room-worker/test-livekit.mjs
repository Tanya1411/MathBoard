import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
import worker,{Room,signTeacherSession} from './worker.mjs';
import {livekitConfig} from './livekit.mjs';
const origin='https://127.0.0.1:9000',secret='fixture-secret-01234567890123456789',map=new Map();
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,LIVEKIT_ENABLED:'true',LIVEKIT_MODE:'local-test',LIVEKIT_URL:'ws://127.0.0.1:7880',LIVEKIT_API_KEY:'fixture-key',LIVEKIT_API_SECRET:'fixture-livekit-secret-0123456789',ROOMS:{idFromName:id=>id,get(id){
 if(!map.has(id)){const values=new Map(),storage={get:async k=>structuredClone(values.get(k)),put:async(k,v)=>{if(typeof k==='string')values.set(k,structuredClone(v));else for(const [key,value] of Object.entries(k))values.set(key,structuredClone(value))},setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>values.clear()};let lock=Promise.resolve();map.set(id,new Room({storage,blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}},env));}
 return {fetch:(url,opts)=>map.get(id).fetch(new Request(url,opts))};
}}};
const claims=t=>JSON.parse(Buffer.from(t.split('.')[1],'base64url'));
for(const url of ['wss://fixture.livekit.cloud','ws://127.0.0.1.evil.example:7880','ws://127.0.0.1:7880/path','ws://127.0.0.1:7880/','ws://127.0.0.1:7880?x=1','ws://localhost:7880'])assert.equal(livekitConfig({...env,LIVEKIT_URL:url}),null);
assert.equal(livekitConfig({...env,LIVEKIT_MODE:'cloud'}),null);
assert.equal(livekitConfig({...env,ALLOWED_ORIGIN:'https://mathboard.example'}),null);
assert.ok(livekitConfig(env));
assert.equal(livekitConfig({...env,LIVEKIT_ENABLED:'false'}),null);
const operations=[],originalFetch=globalThis.fetch;let failDelete=false;
globalThis.fetch=async(url,opts)=>{
 assert.equal(new URL(url).origin,'http://127.0.0.1:7880');
 const token=opts.headers.Authorization.slice(7),body=JSON.parse(opts.body),method=new URL(url).pathname.split('/').at(-1);
 const c=claims(token);assert.equal(c.iss,env.LIVEKIT_API_KEY);assert.equal(c.exp-c.nbf,92);
 operations.push({method,body,grant:c.video});
 if(failDelete&&method==='DeleteRoom')return Response.json({code:'unavailable'},{status:503});
 return Response.json({});
};
async function call(body,expect=200){const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);const out=await r.json();assert.equal(r.status,expect,JSON.stringify(out));assert.equal(r.headers.get('Cache-Control'),'no-store');return out;}
try{
 const owner=await call({action:'create',teacherToken:(await signTeacherSession('fixture-account',secret)).teacherToken},201);
 const a={room:owner.room,token:owner.token},g=await call({action:'join',room:owner.room,token:owner.invite}),b={room:g.room,token:g.token};
 const memberId=(await call({action:'status',...a})).members.find(m=>!m.me).id;
 env.LIVEKIT_ENABLED='false';
 assert.equal((await call({action:'video-state',...a})).configured,false);
 await call({action:'video-start',...a},503);env.LIVEKIT_ENABLED='true';
 await call({action:'video-start',...b},403);
 await call({action:'video-state',room:owner.room,token:owner.invite},403);
 const start=await call({action:'video-start',...a});assert.equal(start.active,true);assert.equal(start.allowed,true);
 assert.equal(operations[0].method,'CreateRoom');assert.equal(operations[0].body.max_participants,32);
 await call({action:'video-token',...b},403);
 await call({action:'video-admit',...b,id:memberId,allowed:true},403);
 assert.equal((await call({action:'video-admit',...a,id:memberId,allowed:true})).members[0].allowed,true);
 const t=await call({action:'video-token',...b}),c=claims(t.token);
 assert.equal(t.url,env.LIVEKIT_URL);assert.equal(t.generation,start.generation);assert.equal(c.video.room,start.generation);
 assert.equal(c.video.roomJoin,true);assert.equal(c.video.canPublishData,false);assert.deepEqual(c.video.canPublishSources,['camera','microphone','screen_share']);assert.equal(c.video.roomAdmin,undefined);assert.equal(c.video.roomRecord,undefined);
 assert.notEqual(c.sub,memberId);assert.ok(!JSON.stringify(t).includes(env.LIVEKIT_API_SECRET));
 const [header,payload,sig]=t.token.split('.');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.LIVEKIT_API_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 assert.equal(await crypto.subtle.verify('HMAC',key,Buffer.from(sig,'base64url'),new TextEncoder().encode(header+'.'+payload)),true);
 failDelete=true;
 await call({action:'video-admit',...a,id:memberId,allowed:false},503);
 assert.equal((await call({action:'video-state',...a})).stopping,true);
 await call({action:'video-token',...b},409);
 await call({action:'video-start',...a},409);
 failDelete=false;
 const stopped=await call({action:'video-stop',...a});assert.equal(stopped.active,false);assert.equal(operations.at(-1).method,'DeleteRoom');assert.equal(operations.at(-1).body.room,start.generation);
 await call({action:'video-token',...b},409);
 const second=await call({action:'video-start',...a});assert.notEqual(second.generation,start.generation);
 await call({action:'video-token',...b},403);
 await call({action:'video-admit',...a,id:memberId,allowed:true});
 assert.notEqual(claims((await call({action:'video-token',...b})).token).sub,c.sub);
 await call({action:'video-stop',...b},403);
 const revoked=await call({action:'video-admit',...a,id:memberId,allowed:false});
 assert.equal(revoked.active,false);assert.equal(operations.at(-1).method,'DeleteRoom');assert.equal(operations.at(-1).body.room,second.generation);
 await call({action:'video-token',...b},409);
 await call({action:'video-start',...a});
 await call({action:'close',...a});assert.equal(operations.at(-1).method,'DeleteRoom');
 await call({action:'video-token',...a},410);
 // New video rooms are already presenting, including before an AV connection.
 const teacherToken=(await signTeacherSession('demo-fixture',secret)).teacherToken;
 const raw=JSON.stringify({pi:0,pages:[[],[],[]],imgs:{}});
 const created=await call({action:'create',mode:'demo',teacherToken},201);
 assert.equal(created.mode,'demo');
 const host={room:created.room,token:created.token};
 const guest=await call({action:'join',room:created.room,token:created.invite});
 const view={room:guest.room,token:guest.token};
 assert.equal((await call({action:'board-read',...view})).mode,'demo');
 const initialView={x:143,y:225,w:1080,h:620};
 await call({action:'board-write',...host,base:0,raw,presenterPage:2,view:initialView});
 const open=await call({action:'board-read',...view});
 assert.deepEqual(open.presenterView,initialView);assert.equal(open.presenterPage,2);assert.equal(open.canEdit,false);
 assert.equal((await call({action:'video-start',...host})).boardDemo,true);
 await call({action:'page-set',...view,base:1,page:1},403);
 await call({action:'page-set',...host,base:1,page:1});
 const pageOne=await call({action:'board-read',...view,known:1});
 assert.equal(pageOne.presenterPage,1);
 assert.equal(pageOne.presenterView,null);
 await call({action:'mode-set',...host,mode:'edit'});
 assert.equal((await call({action:'video-state',...view})).boardDemo,false);
 assert.equal((await call({action:'board-read',...view})).canEdit,false);
 await call({action:'close',...host});
 for(const kind of ['group','individual']){
  const task=await call({action:'create-task',teacherToken,kind,raw},201);
  const taskHost={room:task.room,token:task.token};
  assert.equal((await call({action:'video-start',...taskHost})).boardDemo,false);
  assert.equal((await call({action:'board-read',...taskHost})).mode,'edit');
  await call({action:'close',...taskHost});
 }
 console.log('PASS default private board demonstration, initial page, navigation, teacher override and assignment isolation');
 console.log('PASS LiveKit: disabled config, private admission, token signature and scopes, whole-generation closure, failed closure and fresh admission');
}finally{globalThis.fetch=originalFetch;}
