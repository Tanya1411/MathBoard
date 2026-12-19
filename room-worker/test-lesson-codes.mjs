import assert from 'node:assert/strict';
import worker,{Room,normalizeLessonCode,signTeacherSession} from './worker.mjs';

const rooms=new Map(),origin='https://mathboard.example',secret='test-secret-only-0123456789';
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,ROOMS:{idFromName:id=>id,get(id){if(!rooms.has(id)){const map=new Map();const storage={get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{if(typeof k==='string')map.set(k,structuredClone(v));else for(const [key,value] of Object.entries(k))map.set(key,structuredClone(value))},setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>map.clear()};let lock=Promise.resolve();rooms.set(id,new Room({storage,blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}},env))}return {fetch:(url,opts)=>rooms.get(id).fetch(new Request(url,opts))}}}};
let count=0;const eq=(actual,expected,label)=>{assert.equal(actual,expected,label);count++};
async function call(body,expect=200){const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);eq(r.status,expect,body.action);return r.json()}
const lesson=JSON.stringify({pi:0,pages:[[]],imgs:{}});
const a=await call({action:'create-task',teacherToken:(await signTeacherSession('fixture-account',secret)).teacherToken,kind:'individual',raw:lesson},201),b=await call({action:'create-task',teacherToken:(await signTeacherSession('fixture-account',secret)).teacherToken,kind:'individual',raw:lesson},201);
await call({action:'code-create',rooms:[{room:a.room,token:a.invite,invite:a.invite}]},403);
const c=await call({action:'code-create',rooms:[a,b].map(({room,token,invite})=>({room,token,invite}))},201);eq(c.code.length,12,'code length');eq(normalizeLessonCode(c.code.toLowerCase().match(/.{4}/g).join('-')),c.code,'normalize');
const p=await call({action:'code-join',code:c.code});eq(p.role,'pending','pending');eq(p.room,a.room,'first assignment');
const q=await call({action:'code-join',code:c.code});eq(q.room,b.room,'second assignment');
await call({action:'code-join',code:c.code},409);
const auth={room:p.room,token:p.token};const owner={room:a.room,token:a.token};
const state=await call({action:'status',...auth});eq(state.members.length,0,'pending roster hidden');
await call({action:'board-read',...auth},423);await call({action:'socket-ticket',...auth},423);await call({action:'feedback-list',...auth},423);
eq('pendingCount' in state,false,'hidden request count');
const waiting=await call({action:'status',...owner});
eq(waiting.pendingCount,1,'owner request count');eq(waiting.meetingActive,false,'no meeting');
eq((await call({action:'board-read',...owner})).pendingCount,1,'live badge');
const id=waiting.members.find(m=>m.role==='pending').id;
await call({action:'role-set',...owner,id,role:'editor'});eq((await call({action:'status',...auth})).role,'editor','approved');eq((await call({action:'board-read',...auth})).raw,lesson,'board access');
eq((await call({action:'board-read',...owner})).pendingCount,0,'badge cleared');
eq('pendingCount' in await call({action:'board-read',...auth}),false,'no participant badge');
const bid=(await call({action:'status',room:b.room,token:b.token})).members.find(m=>m.role==='pending').id;
await call({action:'pending-reject',room:b.room,token:b.token,id:bid});await call({action:'status',room:q.room,token:q.token},403);
const p2=await call({action:'code-join',code:c.code});eq(p2.room,b.room,'freed capacity');
await call({action:'code-revoke',code:c.code,revoke:a.token},403);await call({action:'code-revoke',code:c.code,revoke:c.revoke});await call({action:'code-join',code:c.code},403);
const c2=await call({action:'code-create',rooms:[{room:a.room,token:a.token,invite:a.invite}]},201);
const old=Date.now;Date.now=()=>c2.expires+1;try{await call({action:'code-join',code:c2.code},403)}finally{Date.now=old}
console.log('PASS: '+count+' lesson code assertions');
