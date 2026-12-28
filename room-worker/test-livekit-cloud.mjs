// End-to-end Worker requests with an in-memory Durable Object and a synthetic RoomService.
// Never read runtime secrets or make network requests.
import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
import {livekitConfig,videoAvailability} from './livekit.mjs';

const origin='https://mathboard.pp.ua',other='https://preview.example',endpoint='wss://fixture-region.livekit.cloud';
const db=new Map(),env={
 ALLOWED_ORIGIN:origin+','+other,ROOM_CREATE_KEY:'synthetic-auth-01234567890123456789',
 LIVEKIT_MODE:'cloud',LIVEKIT_ENABLED:'true',LIVEKIT_URL:endpoint+'/',
 LIVEKIT_API_KEY:'fixture',LIVEKIT_API_SECRET:'synthetic-only-01234567890123456789',
 ROOMS:{idFromName:id=>id,get(id){
  if(!db.has(id)){
   const data=new Map();
   const storage={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v)),
    setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>data.clear()};
   db.set(id,new Room({storage,blockConcurrencyWhile:fn=>fn()},env));
  }
  return {fetch:(url,opts)=>db.get(id).fetch(new Request(url,opts))};
 }}
};
assert.equal(livekitConfig(env).url,endpoint);
assert.ok(livekitConfig({...env,ALLOWED_ORIGIN:'https://mathboard-livekit-preview.pages.dev'}));
for(const url of ['ws://127.0.0.1:7880','wss://livekit.cloud','wss://bad.example.livekit.cloud',
 'https://fixture.livekit.cloud','wss://user@fixture.livekit.cloud',endpoint+':443',endpoint+'.evil.example',
 endpoint+'/room',endpoint+'?token=x',endpoint+'#x','wss://.livekit.cloud',''])
 assert.equal(livekitConfig({...env,LIVEKIT_URL:url}),null,url);
for(const bad of [{LIVEKIT_ENABLED:'false'},{LIVEKIT_MODE:''},{LIVEKIT_MODE:'local-test'},
 {LIVEKIT_API_KEY:''},{LIVEKIT_API_SECRET:'short'},{ALLOWED_ORIGIN:other},{ALLOWED_ORIGIN:'http://mathboard.pp.ua'}])
 assert.equal(livekitConfig({...env,...bad}),null);
const calls=[],original=globalThis.fetch;
let failMethod='',failCode=503;
async function checkJWT(jwt){
 const [header,body,signature]=jwt.split('.');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.LIVEKIT_API_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 assert.ok(await crypto.subtle.verify('HMAC',key,Buffer.from(signature,'base64url'),new TextEncoder().encode(header+'.'+body)));
 const c=JSON.parse(Buffer.from(body,'base64url'));
 assert.equal(c.iss,env.LIVEKIT_API_KEY);assert.equal(c.exp-c.nbf,92);
 return c;
}
globalThis.fetch=async(url,opts)=>{
 const api=new URL(url);
 assert.equal(api.origin,'https://fixture-region.livekit.cloud');
 assert.equal(opts.redirect,'manual');assert.equal(opts.method,'POST');
 const method=api.pathname.split('/').at(-1),body=JSON.parse(opts.body);
 assert.equal(api.pathname,'/twirp/livekit.RoomService/'+method);
 const c=await checkJWT(opts.headers.Authorization.slice(7));
 assert.equal(c.sub,'mathboard-service');
 if(method==='ListRooms'){
  assert.deepEqual(c.video,{roomList:true});
  assert.deepEqual(Object.keys(body),['names']);
  assert.equal(body.names.length,1);
  assert.match(body.names[0],/^mb-check-[a-f0-9-]{36}$/);
 }else if(method==='RemoveParticipant'){
  assert.deepEqual(c.video,{roomAdmin:true,room:body.room});
  assert.ok(body.revoke_token_ts>Math.floor(Date.now()/1000)&&body.revoke_token_ts<=Math.floor(Date.now()/1000)+60);
 }else{
  assert.ok(['CreateRoom','DeleteRoom'].includes(method));assert.deepEqual(c.video,{roomCreate:true});
 }
 calls.push({method,body});
 if(method===failMethod&&failCode===307)return Response.redirect('https://redirect.invalid/blocked',307);
 if(method===failMethod)return Response.json({code:'unavailable'},{status:failCode});
 return Response.json(method==='CreateRoom'?{name:body.name}:{});
};
async function call(body,status=200,site=origin){
 const res=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',
  headers:{Origin:site,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
 const out=await res.json();
 assert.equal(res.status,status,body.action+' '+JSON.stringify(out.error));
 assert.equal(res.headers.get('Cache-Control'),'no-store');
 assert.ok(!JSON.stringify(out).includes(env.LIVEKIT_API_SECRET));
 return out;
}
try{
 const probe={action:'video-availability'};
 assert.deepEqual(await call(probe),{configured:true});
 await call(probe,403,other);
 await call(probe,403,'https://wrong.example');
 assert.equal(calls.length,0);assert.equal(db.size,0);
 assert.deepEqual(await call({...probe,room:'untrusted',token:'untrusted'}),{configured:true});
 env.LIVEKIT_ENABLED='false';
 assert.deepEqual(await call(probe),{configured:false});
 env.LIVEKIT_ENABLED='true';
 assert.equal(calls.length,0);assert.equal(db.size,0);
 console.log('PASS video availability: only a boolean, no provider requests or room allocations');
 const owner=await call({action:'create',teacherToken:(await signTeacherSession('test-account',env.ROOM_CREATE_KEY)).teacherToken},201);
 const a={room:owner.room,token:owner.token};
 const guest=await call({action:'join',room:a.room,token:owner.invite}),b={room:a.room,token:guest.token};
 const id=(await call({action:'status',...a})).members.find(m=>!m.me).id;
 await call({...a,action:'video-start',origin},403,other);
 await call({...b,action:'video-start'},403);
 env.LIVEKIT_ENABLED='false';
 assert.equal((await call({...a,action:'video-state'})).configured,false);
 await call({...a,action:'video-start'},503);
 assert.equal(calls.length,0);
 env.LIVEKIT_ENABLED='true';
 const check={...probe,verify:true};
 await call(check,403,other);
 assert.deepEqual(await call({...check,room:'untrusted'}),{configured:true});
 assert.deepEqual(await videoAvailability({...env,LIVEKIT_ENABLED:'false'},true),{configured:false});
 assert.deepEqual(await videoAvailability({...env,ALLOWED_ORIGIN:'https://mathboard-livekit-preview.pages.dev'},true),{configured:true});
 assert.equal(calls.length,0);
 const roomsBefore=db.size;
 assert.deepEqual(await call(check),{configured:true,verified:true});
 assert.deepEqual(await call(check),{configured:true,verified:true});
 assert.equal(calls.length,1);
 failMethod='ListRooms';
 const outage={...env};
 assert.deepEqual(await videoAvailability(outage,true),{configured:true,verified:false});
 assert.deepEqual(await videoAvailability(outage,true),{configured:true,verified:false});
 assert.deepEqual(calls.map(c=>c.method),['ListRooms','ListRooms']);
 failCode=307;
 assert.deepEqual(await videoAvailability({...env},true),{configured:true,verified:false});
 assert.equal(calls.length,3);
 assert.equal(db.size,roomsBefore);
 console.log('PASS production readiness checks are filtered, cached and disclose only status');
 failMethod='CreateRoom';
 await call({...a,action:'video-start'},503);
 assert.equal(calls.length,4);
 assert.equal((await call({...a,action:'video-state'})).active,false);
 console.log('PASS Worker-compatible LiveKit requests never follow redirects or accept a redirected meeting');
 failCode=429;
 assert.equal((await call({...a,action:'video-start'},429)).error,'LiveKit limit reached');
 failMethod='';failCode=503;
 assert.equal((await call({...b,action:'board-read'})).mode,'edit');
 const first=await call({...a,action:'video-start'});
 assert.equal(first.boardDemo,true);
 assert.equal((await call({...b,action:'board-read'})).mode,'demo');
 assert.equal((await call({...a,action:'board-read'})).canEdit,true);
 const generation=first.generation;
 assert.equal(first.cloud,true);assert.equal(first.cloudUrl,endpoint);assert.equal(first.canShareScreen,true);
 assert.equal(calls.at(-1).body.name,generation);
 assert.equal((await call({...b,action:'video-state'})).canShareScreen,false);
 const token=(auth,status=200)=>call({...auth,action:'video-token',generation,canShareScreen:true},status);
 const admit=(allowed,status=200)=>call({...a,action:'video-admit',id,allowed,generation},status);
 await token(b,403);
 await call({...a,action:'video-token'},409);
 await call({...a,action:'video-admit',id,allowed:true,generation:'old'},409);
 await call({...b,action:'video-admit',id,allowed:true,generation},403);
 await admit(true);
 const host=await checkJWT((await token(a)).token);
 const user=await checkJWT((await token(b)).token);
 assert.equal((await call({...b,action:'video-state'})).canShareScreen,true);
 const videoMember=async()=> (await call({...a,action:'video-state'})).members.find(m=>m.id===id);
 assert.equal((await videoMember()).videoIdentity,user.sub);
 assert.equal((await call({...b,action:'video-state'})).members,undefined);
 await call({...b,action:'edit-request',alias:'Сокіл',requested:true});
 assert.equal((await videoMember()).requested,true);
 await call({...a,action:'role-set',id,role:'editor',writeNow:true});
 const writer=await videoMember();
 assert.equal(writer.canEdit,true);assert.equal(writer.requested,false);
 assert.equal(writer.videoIdentity,user.sub);assert.equal(writer.allowed,true);
 assert.equal((await call({...b,action:'board-read'})).canEdit,true);
 await call({...a,action:'role-set',id,role:'viewer'});
 assert.equal((await videoMember()).canEdit,false);
 assert.equal((await videoMember()).allowed,true);
 console.log('PASS only host can associate a video tile with a board permission, separately from admission');
 assert.deepEqual(host.video.canPublishSources,['camera','microphone','screen_share']);
 assert.deepEqual(user.video.canPublishSources,['camera','microphone','screen_share']);
 for(const c of [host,user]){
  assert.equal(c.video.room,generation);assert.equal(c.video.roomJoin,true);
  assert.equal(c.video.canPublishData,false);assert.equal(c.video.roomAdmin,undefined);
  assert.equal(c.video.roomRecord,undefined);
 }
 const revoked=await admit(false);
 assert.equal(revoked.active,true);assert.equal(revoked.members[0].allowed,false);
 assert.equal(revoked.members[0].videoIdentity,undefined);
 assert.equal(calls.at(-1).method,'RemoveParticipant');assert.equal(calls.at(-1).body.identity,user.sub);
 await token(b,403);
 assert.equal((await token(a)).generation,generation);
 await admit(true);
 const readmitted=await checkJWT((await token(b)).token);
 assert.notEqual(user.sub,readmitted.sub);
 env.LIVEKIT_URL='wss://changed.livekit.cloud';
 await token(b,503);
 env.LIVEKIT_URL=endpoint;
 failMethod='RemoveParticipant';
 await admit(false,503);
 assert.equal((await call({...a,action:'video-state'})).stopping,true);
 await token(a,409);await call({...a,action:'video-start'},409);
 const before=calls.length;
 failMethod='';env.LIVEKIT_ENABLED='false';
 const stopped=await call({...a,action:'video-stop',generation});
 assert.equal(stopped.active,false);
 assert.equal(stopped.boardDemo,false);
 assert.equal((await call({...b,action:'board-read'})).mode,'edit');
 assert.deepEqual(calls.slice(before).map(c=>c.method),['RemoveParticipant','RemoveParticipant','DeleteRoom']);
 assert.deepEqual(new Set(calls.slice(before,-1).map(c=>c.body.identity)),new Set([host.sub,readmitted.sub]));
 env.LIVEKIT_ENABLED='true';
 const second=await call({...a,action:'video-start'});
 assert.notEqual(second.generation,generation);
 assert.equal(second.boardDemo,true);
 await call({...b,action:'mode-set',mode:'edit'},403);
 await call({...a,action:'mode-set',mode:'edit'});
 assert.equal((await call({...b,action:'video-state'})).boardDemo,false);
 assert.equal((await call({...b,action:'board-read'})).mode,'edit');
 console.log('PASS automatic presentation follows successful Cloud start and stop, respects manual editing');
 await call({...a,action:'video-stop',generation},409);await token(a,409);await admit(true,409);
 await call({...a,action:'video-admit',id,allowed:true,generation:second.generation});
 await call({...b,action:'video-token',generation:second.generation});
 await call({...b,action:'leave'});
 assert.equal(calls.at(-1).method,'RemoveParticipant');
 assert.equal((await call({...a,action:'video-state'})).active,true);
 await call({...a,action:'close'});
 assert.equal(calls.at(-1).method,'DeleteRoom');
 console.log('PASS LiveKit Cloud mock: origin, project binding, signed requests, caps, grants, revoke cutoff, leave, retry, disabled cleanup and stale requests');
}finally{globalThis.fetch=original}
