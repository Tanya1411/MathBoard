import assert from 'node:assert/strict';
import worker,{Room,mergeBoards,signTeacherSession} from './worker.mjs';
import {performance} from 'node:perf_hooks';
const origin='https://mathboard.example', secret='test-secret-only-not-production';
const map=new Map();const storage={get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{if(typeof k==='string')map.set(k,structuredClone(v));else for(const [key,value] of Object.entries(k))map.set(key,structuredClone(value))},setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>map.clear()};
let lock=Promise.resolve();const room=new Room({storage,blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}});
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,ROOMS:{idFromName:x=>x,get:()=>({fetch:(url,opts)=>room.fetch(new Request(url,opts))})}};
const send=(body,headers={})=>worker.fetch(new Request('https://room.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body}),env);
const call=async (d,status=200)=>{const r=await send(JSON.stringify(d));assert.equal(r.status,status);return r.json()};
assert.equal((await send('{}',{'Content-Type':'application/json-not-json'})).status,400);
assert.equal((await send('{}',{'Content-Length':'999999999'})).status,400);
assert.equal((await send(new Uint8Array([123,34,120,34,58,34,255,34,125]))).status,400);
const clock=Date.now;let now=clock();Date.now=()=>now;
try{
 const a=await call({action:'create',teacherToken:(await signTeacherSession('fixture-account',secret)).teacherToken},201),owner={room:a.room,token:a.token};
 const g=await call({action:'join',room:a.room,token:a.invite}),guest={room:a.room,token:g.token};
 await call({action:'board-write',...owner,base:0,raw:'{"pi":0,"pages":[[{"type":"point","_id":1,"x":1e400}]]}'},400);
 const raw=JSON.stringify({pi:0,pages:[[{_id:1,type:'point',x:1}]]});await call({action:'board-write',...owner,base:0,raw});
 for(let i=0;i<78;i++)await call({action:'board-read',...owner,known:1});
 await call({action:'board-read',...owner},429);
 await call({action:'board-read',...guest}); // isolation per member
 now+=1000;await call({action:'board-read',...owner});
 for(let i=0;i<9;i++)await call({action:'board-read',...owner});
 await call({action:'board-read',...owner},429);
 await call({action:'close',...owner}); // emergency close remains available
}finally{Date.now=clock}
const build=(a,b)=>JSON.stringify({pi:0,pages:[Array.from({length:8000},(_,i)=>({_id:i+1,type:'point',x:i===0?a:i===7999?b:i}))]});
const base=build(0,7999),local=build(1,7999),remote=build(0,9999);const start=performance.now();const merged=JSON.parse(mergeBoards(base,local,remote));assert.equal(merged.pages[0].length,8000);assert.equal(merged.pages[0][0].x,1);assert.equal(merged.pages[0][7999].x,9999);console.log('PASS 8000-object independent merge; elapsed ms',Math.round(performance.now()-start));
console.log('PASS strict HTTP type, length, UTF-8, finite numbers, authenticated rate limit, separate budget, refill, emergency close');
