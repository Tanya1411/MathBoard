// Rules of the trial calls: who may do what, what the service is asked for, and what is left open. No network.
import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
import {createRealtimeApi} from './realtime-api.mjs';
import {realtimeConfig} from './cloudflare-video.mjs';
const origin='https://127.0.0.1:9000',secret='fixture-secret-01234567890123456789',rooms=new Map(),calls=[],told=[];
let n=0,refuse=null,hold=null;
const offer={type:'offer',sdp:'v=0\r\n'},answer={type:'answer',sdp:'v=0\r\n'};
const transport=async(url,init)=>{
 assert.equal(new URL(url).origin,'https://rtc.live.cloudflare.com');
 assert.equal(init.headers.Authorization,'Bearer '+secret);assert.equal(init.redirect,'manual');
 const path=new URL(url).pathname.replace('/v1/apps/fixture-app',''),body=init.body?JSON.parse(init.body):null;
 calls.push({path,body});
 if(hold&&path.endsWith(hold.path))await hold.wait;
 const bad=refuse?.(path,body);if(bad)return bad;
 if(path==='/sessions/new')return Response.json({sessionId:'s'+(++n)},{status:201});
 if(path.endsWith('/tracks/new'))return Response.json(body.sessionDescription?{sessionDescription:{...answer,sdp:'v=0\r\na=simulcast:recv a;b\r\n'},tracks:body.tracks}:{sessionDescription:offer,tracks:body.tracks.map((t,i)=>({...t,mid:'r'+calls.length+i}))});
 if(path.endsWith('/renegotiate'))return Response.json({});
 if(path.endsWith('/tracks/close'))return Response.json({tracks:body.tracks,...(body.force?{}:{sessionDescription:answer})});
 throw Error('unexpected '+path);
};
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,REALTIME_APP_ID:'fixture-app',REALTIME_APP_SECRET:secret,REALTIME_TEST_TRANSPORT:transport,ROOMS:{idFromName:id=>id,get(id){
 if(!rooms.has(id)){
  const values=new Map();
  const storage={get:async k=>structuredClone(values.get(k)),put:async(k,v)=>{for(const [key,value] of typeof k==='string'?[[k,v]]:Object.entries(k))values.set(key,structuredClone(value))},delete:async()=>{},list:async()=>new Map(),setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>values.clear()};
  let lock=Promise.resolve();
  const room=new Room({storage,getWebSockets:()=>[{readyState:1,send:d=>told.push(JSON.parse(d).type),deserializeAttachment:()=>({})}],blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}},env);
  rooms.set(id,{room,values});
 }
 return {fetch:(url,opts)=>rooms.get(id).room.fetch(new Request(url,opts))};
}}};
async function call(body,expect=200){
 const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
 const out=await r.json();assert.equal(r.status,expect,body.action+' '+JSON.stringify(out));
 assert.ok(!/"s\d+"/.test(JSON.stringify(out)),'a session of the service reached a browser');return out;
}
const closed=()=>calls.filter(c=>c.path.endsWith('/tracks/close')).flatMap(c=>c.body.tracks.map(t=>c.path.split('/')[2]+':'+t.mid));

// The keys work for the main site only, and never with a broken value.
const live={...env,ALLOWED_ORIGIN:'https://mathboard.pp.ua',REALTIME_TEST_TRANSPORT:undefined};
assert.ok(realtimeConfig(live,'https://mathboard.pp.ua'));assert.equal(realtimeConfig(live,null),null);
for(const bad of [{REALTIME_APP_ID:''},{REALTIME_APP_ID:'a/b/c/d/e/f'},{REALTIME_APP_SECRET:'short'},{REALTIME_APP_SECRET:secret+' x'}])assert.equal(realtimeConfig({...live,...bad},'https://mathboard.pp.ua'),null);

const made=await call({action:'create',teacherToken:(await signTeacherSession('fixture-account',secret)).teacherToken},201);
const a={room:made.room,token:made.token},join=async()=>{const g=await call({action:'join',room:made.room,token:made.invite});return {room:g.room,token:g.token}};
const b=await join(),c=await join();
const [bId,cId]=(await call({action:'video-state',...a})).members.map(m=>m.id);
const stored=()=>rooms.get(made.room).values.get('room');

// Offered to the teacher when the keys are there, never to a pupil.
assert.equal((await call({action:'video-state',...a})).trial,true);
assert.equal('trial' in await call({action:'video-state',...b}),false);
delete env.REALTIME_APP_SECRET;
assert.equal((await call({action:'video-state',...a})).trial,false);await call({action:'video-start',...a,provider:'cloudflare'},503);
env.REALTIME_APP_SECRET=secret;
await call({action:'video-start',...b,provider:'cloudflare'},403);
const started=await call({action:'video-start',...a,provider:'cloudflare'}),generation=started.generation;
assert.equal(started.provider,'cloudflare');assert.equal(started.active&&started.allowed&&started.configured,true);
assert.equal(started.cloudUrl,undefined);assert.equal(calls.length,0);assert.ok(told.includes('call'));
await call({action:'video-start',...a,provider:'cloudflare'},409);
await call({action:'video-token',...a,generation},409);
await call({action:'video-connect',...b,generation},403);
await call({action:'video-admit',...a,generation,id:bId,allowed:true});
await call({action:'video-connect',...b,generation:'old'},409);
const A={...a,generation,attempt:(await call({action:'video-connect',...a,generation})).attempt};
const B={...b,generation,attempt:(await call({action:'video-connect',...b,generation})).attempt};
await call({action:'video-publish',...A,attempt:'other',fresh:true,description:offer,tracks:[{kind:'video',mid:'0'}]},409);

// Only known kinds of tracks are accepted; a picture is visible after the browser has confirmed it.
await call({action:'video-publish',...B,fresh:true,description:offer,tracks:[{kind:'other',mid:'0'}]},400);
await call({action:'video-publish',...A,description:offer,tracks:[{kind:'video',mid:'0'}]},409);
const cam=await call({action:'video-publish',...A,fresh:true,description:offer,tracks:[{kind:'video',mid:'0'}]});
assert.deepEqual((await call({action:'video-state',...b})).people[0].tracks,[]);
assert.deepEqual(await call({action:'video-subscribe',...B,fresh:true,ids:[cam.tracks[0].id]}),{description:null,tracks:[]});
await call({action:'video-ready',...A,ids:[cam.tracks[0].id]});
assert.deepEqual((await call({action:'video-state',...b})).people[0].tracks,[{id:cam.tracks[0].id,kind:'video'}]);
const got=await call({action:'video-subscribe',...B,fresh:true,ids:[cam.tracks[0].id,'made-up']});
assert.equal(got.tracks.length,1);assert.equal(calls.at(-1).body.tracks[0].simulcast.preferredRid,'a');
await call({action:'video-answer',...B,description:answer});
await call({action:'video-publish',...A,description:offer,tracks:[{kind:'video',mid:'1'}]},409);
await call({action:'video-mic',...B,on:true});assert.equal((await call({action:'video-state',...a})).people[0].mic,true);
await call({action:'video-mic',...B,on:'yes'},400);

// Traffic: plausible values only, added up over connections.
await call({action:'video-state',...B,received:4e6});await call({action:'video-state',...B,received:9e12});await call({action:'video-state',...B,received:-5});
assert.equal((await call({action:'video-state',...a})).usage.bytes,4e6);

// A second tab of the same pupil takes the call over and leaves nothing open behind it.
const mid=got.tracks[0].mid,second={...b,generation,attempt:(await call({action:'video-connect',...b,generation})).attempt};
assert.ok(closed().includes(calls.find(x=>x.body?.tracks?.[0]?.location==='remote').path.split('/')[2]+':'+mid));
assert.equal((await call({action:'video-state',...B})).replaced,true);await call({action:'video-subscribe',...B,fresh:true,ids:['x']},409);
assert.equal((await call({action:'video-state',...a})).usage.bytes,4e6);

// While the service thinks, the board works. A pupil removed at that moment gets nothing, and the late track is closed.
let release;hold={path:'/tracks/new',wait:new Promise(done=>release=done)};
const late=call({action:'video-subscribe',...second,fresh:true,ids:[cam.tracks[0].id]},403);
while(!calls.at(-1).path.endsWith('/tracks/new'))await new Promise(r=>setTimeout(r,5));
await call({action:'status',...c});
await call({action:'video-admit',...a,generation,id:bId,allowed:false});
const before=closed().length;release();hold=null;await late;assert.equal(closed().length,before+1);
await call({action:'video-connect',...b,generation},403);
assert.deepEqual((await call({action:'video-state',...a})).usage,{minutes:0,people:2,bytes:4e6});

// A closure without confirmation keeps the meeting blocked until the teacher repeats it.
refuse=path=>path.endsWith('/tracks/close')&&Response.json({},{status:500});
await call({action:'video-stop',...a,generation},503);
assert.equal((await call({action:'video-state',...a})).stopping,true);await call({action:'video-connect',...a,generation},409);
// A session that the service has already forgotten is closed.
refuse=path=>path.endsWith('/tracks/close')&&Response.json({errorCode:'session_error'},{status:410});
const end=await call({action:'video-stop',...a,generation});refuse=null;
assert.equal(end.active,false);assert.equal(end.trial,true);assert.deepEqual(end.lastCall,{minutes:0,people:2,bytes:4e6});
assert.equal(stored().video,undefined);

// Leaving the call keeps the admission; leaving the board ends the pupil's part; the teacher's exit ends everything.
const g2=(await call({action:'video-start',...a,provider:'cloudflare'})).generation;
await call({action:'video-admit',...a,generation:g2,id:cId,allowed:true});
let C={...c,generation:g2,attempt:(await call({action:'video-connect',...c,generation:g2})).attempt};
const voice=await call({action:'video-publish',...C,fresh:true,description:offer,tracks:[{kind:'audio',mid:'0'}]});
await call({action:'video-unpublish',...C,id:voice.tracks[0].id,description:offer});assert.equal(calls.at(-1).body.force,false);
assert.deepEqual(stored().video.members[cId].out.tracks,[]);
await call({action:'video-leave',...C,received:10});await call({action:'video-mic',...C,on:true},409);
C.attempt=(await call({action:'video-connect',...c,generation:g2})).attempt;
await call({action:'video-publish',...C,fresh:true,description:offer,tracks:[{kind:'audio',mid:'0'}]});
await call({action:'leave',...c});assert.ok(!stored().video.members[cId]);assert.ok(calls.at(-1).path.endsWith('/tracks/close'));
await call({action:'close',...a});assert.equal(stored(),undefined);

// The adapter never takes a doubtful answer for success.
const api=reply=>createRealtimeApi({appId:'app',appSecret:'x',transport:async()=>reply});
await assert.rejects(api(Response.json({errorCode:'x'})).createSession());await assert.rejects(api(Response.json({sessionId:'../x'})).createSession());
await assert.rejects(api(Response.json({tracks:[]})).publish('s',{type:'offer',sdp:'v=0\r\nm=application 9\r\n'},[{mid:'0',trackName:'t'}]));
assert.deepEqual(await api(Response.json({tracks:[{mid:'1'},{mid:'2',errorCode:'internal_error'},{mid:'3',errorCode:'close_track_error'}]})).forceClose('s',['1','2','3','4']),['2','4']);
assert.equal((await api(Response.json({tracks:[{sessionId:'p',trackName:'t',errorCode:'empty_track_error'}]})).subscribe('s',[{sessionId:'p',trackName:'t'}])).description,null);
console.log('PASS trial calls: keys, admission, tracks, second tab, late answers, closure and traffic');
