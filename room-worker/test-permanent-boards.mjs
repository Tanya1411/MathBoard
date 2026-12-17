import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
const origin='https://mathboard.example',secret='test-secret-only-0123456789',rooms=new Map(),alarms=[];
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',GOOGLE_OAUTH_CLIENT_SECRET:'test-secret-1234',DRIVE_TOKEN_KEY:'test-publication-key-32-characters-long',ROOMS:{idFromName:id=>id,get(id){if(!rooms.has(id)){const map=new Map();const storage={get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{if(typeof k==='string')map.set(k,structuredClone(v));else for(const [key,value] of Object.entries(k))map.set(key,structuredClone(value));},delete:async keys=>{for(const k of Array.isArray(keys)?keys:[keys])map.delete(k);},list:async({prefix,limit})=>new Map([...map].filter(([k])=>k.startsWith(prefix)).slice(0,limit)),deleteAll:async()=>map.clear(),setAlarm:async t=>alarms.push(t),deleteAlarm:async()=>{}};let lock=Promise.resolve();rooms.set(id,new Room({storage,blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}},env));}return {fetch:(url,opts)=>rooms.get(id).fetch(new Request(url,opts))}}}};
async function call(body,expect=200,from=origin){const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:from,'Content-Type':'application/json','X-Requested-With':'MathBoard'},body:JSON.stringify(body)}),env);assert.equal(r.status,expect,JSON.stringify(body.action));return r.json();}
const a=await signTeacherSession('owner-a',secret),b=await signTeacherSession('owner-b',secret);
for(const owner of [a,b]){const id='drive-account:'+owner.subject;env.ROOMS.get(id);await rooms.get(id).storage.put('drive-grant',{secret:'fixture'});}
const auth={teacherToken:a.teacherToken},other={teacherToken:b.teacherToken};
const raw=JSON.stringify({pi:0,pages:[[{_id:1,type:'line',a:{x:0,y:0},b:{x:10,y:20}}]],imgs:{unused:'private'},lessonV4:{title:'private teacher notes',pages:[{notes:'not for publication'}]}});
await call({action:'share-create',name:'Board',raw},401);
const board=await call({action:'share-create',...auth,name:'Board',raw},201);
assert.equal(board.locator.length,184);assert.ok(!board.locator.includes(a.subject));assert.equal(alarms.length,0);
assert.equal((await call({action:'share-list',...auth})).boards.length,1);assert.equal((await call({action:'share-list',...other})).boards.length,0);
const read={action:'share-read',id:board.id,locator:board.locator};
const first=await call(read);assert.equal(first.name,'Board');assert.equal(JSON.parse(first.raw).lessonV4,undefined);assert.deepEqual(JSON.parse(first.raw).imgs,{});
const clock=Date.now;Date.now=()=>clock()+366*24*3600000;try{assert.equal((await call(read)).revision,1);}finally{Date.now=clock;}
await call({...read,locator:'0'.repeat(184)},404);await call({...read,id:'f'.repeat(64)},404);await call(read,403,'https://other.example');
await call({action:'share-state',...other,id:board.id,enabled:false},404);
await call({action:'share-state',...auth,id:board.id,enabled:false});await call(read,404);
await call({action:'share-state',...auth,id:board.id,enabled:true});await call(read);
await call({action:'share-update',...auth,id:board.id,name:'Updated',raw,revision:0},400);
const updated=await call({action:'share-update',...auth,id:board.id,name:'Updated',raw,revision:1});assert.equal(updated.locator,board.locator);assert.equal((await call(read)).name,'Updated');await call({action:'share-update',...auth,id:board.id,name:'Stale',raw,revision:1},409);
await call({action:'account-delete',...auth,confirm:'DELETE_ACCOUNT_DATA'},409);
await call({action:'share-delete',...other,id:board.id,confirm:'DELETE_BOARD'},404);
await call({action:'share-delete',...auth,id:board.id,confirm:'DELETE_BOARD'});await call(read,404);
assert.equal((await call({action:'share-list',...auth})).boards.length,0);
assert.equal(await rooms.get('drive-account:'+a.subject).storage.get('share-raw:'+board.id),undefined);
console.log('PASS: permanent board snapshots, no expiry, owner isolation, pause, update, revoke and deletion');
