import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
const origin='https://127.0.0.1:9000',secret='fixture-secret-01234567890123456789',map=new Map();
let n=0,failClose=false;const calls=[];
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,REALTIME_MODE:'local-test',REALTIME_TEST_TRANSPORT:async(url,opts)=>{
 assert.equal(new URL(url).origin,'https://rtc.live.cloudflare.com');
 assert.equal(opts.headers.Authorization,'Bearer synthetic-secret');
 const path=new URL(url).pathname,body=opts.body?JSON.parse(opts.body):null;
 calls.push({path,body});
 if(path.endsWith('/sessions/new'))return Response.json({sessionId:'fixture'+(++n)});
 if(path.endsWith('/tracks/new')){
  const tracks=body.tracks.map(t=>({...t,mid:t.mid||'9'}));
  return Response.json({tracks,sessionDescription:{type:body.sessionDescription?'answer':'offer',sdp:'v=0\r\n'}});
 }
 if(path.endsWith('/renegotiate'))return Response.json({});
 if(path.endsWith('/tracks/close'))return Response.json({tracks:body.tracks.map(t=>({...t,...(failClose?{errorCode:'internal_error'}:{})}))});
 throw Error('unexpected fixture call');
},ROOMS:{idFromName:id=>id,get(id){
 if(!map.has(id)){
  const values=new Map(),storage={get:async k=>structuredClone(values.get(k)),put:async(k,v)=>{if(typeof k==='string')values.set(k,structuredClone(v));else for(const [key,value] of Object.entries(k))values.set(key,structuredClone(value))},setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>values.clear()};
  let lock=Promise.resolve();map.set(id,new Room({storage,blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}},env));
 }
 return {fetch:(url,opts)=>map.get(id).fetch(new Request(url,opts))};
}}};
async function call(body,expect=200){
 const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:env.ALLOWED_ORIGIN,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
 const out=await r.json();assert.equal(r.status,expect,JSON.stringify(out));assert.equal(r.headers.get('Cache-Control'),'no-store');return out;
}
const owner=await call({action:'create',teacherToken:(await signTeacherSession('fixture-account',secret)).teacherToken},201);
const a={room:owner.room,token:owner.token},g=await call({action:'join',room:owner.room,token:owner.invite}),b={room:g.room,token:g.token};
const guestId=(await call({action:'status',...a})).members.find(m=>!m.me).id;
const ownerId=(await call({action:'status',...a})).members.find(m=>m.me).id;
env.ALLOWED_ORIGIN='https://mathboard.example';
assert.equal((await call({action:'realtime-state',...a})).configured,false);
await call({action:'realtime-start',...a},503);assert.equal(calls.length,0);
env.ALLOWED_ORIGIN=origin;
const transport=env.REALTIME_TEST_TRANSPORT;delete env.REALTIME_TEST_TRANSPORT;
await call({action:'realtime-start',...a},503);env.REALTIME_TEST_TRANSPORT=transport;
await call({action:'realtime-start',...b},403);
await call({action:'realtime-state',room:owner.room,token:owner.invite},403);
const start=await call({action:'realtime-start',...a}),generation=start.generation;
assert.equal(start.active,true);assert.equal(start.allowed,true);
await call({action:'realtime-connect',...b,generation},409);
await call({action:'realtime-admit',...a,generation,id:guestId});
await call({action:'realtime-connect',...a,generation});const result=await call({action:'realtime-connect',...b,generation});
assert.deepEqual(result,{sessionReady:true});
await call({action:'realtime-publish',...a,generation,description:{type:'offer',sdp:'v=0\r\n'},tracks:[{kind:'video',mid:'0'}]});
assert.deepEqual((await call({action:'realtime-state',...b})).publications,[]);
await call({action:'realtime-published',...a,generation});
assert.deepEqual((await call({action:'realtime-state',...b})).publications,[{id:ownerId,kind:'video'}]);
await call({action:'realtime-subscribe',...b,generation,id:ownerId,kind:'video'});
await call({action:'realtime-answer',...b,generation,description:{type:'answer',sdp:'v=0\r\n'}});
await call({action:'realtime-stop',...b,generation},403);
await call({action:'realtime-disconnect',...b,generation:'old'},403);
failClose=true;
await call({action:'leave',...b},503);assert.equal((await call({action:'realtime-state',...a})).stopping,true);
await call({action:'realtime-connect',...b,generation},409);
failClose=false;
await call({action:'leave',...b});assert.equal((await call({action:'realtime-state',...a})).active,false);
assert.ok(calls.some(x=>x.path.includes('fixture1/tracks/close')&&x.body.tracks[0].mid==='0'));
assert.ok(calls.some(x=>x.path.includes('fixture2/tracks/close')&&x.body.tracks[0].mid==='9'));
await call({action:'status',...b},403);
const restarted=await call({action:'realtime-start',...a});assert.notEqual(restarted.generation,generation);
await call({action:'realtime-connect',...a,generation:restarted.generation});await call({action:'realtime-disconnect',...a,generation:restarted.generation});assert.equal((await call({action:'realtime-state',...a})).active,false);
await call({action:'close',...a});await call({action:'status',...a},410);
console.log('PASS Realtime Worker routes: disabled public origin, injectable test transport, authenticated admission, negotiation, leave cleanup, retry and close');
