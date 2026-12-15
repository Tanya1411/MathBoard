import assert from 'node:assert/strict';
import worker,{Room,normalizeLessonCode,signTeacherSession} from './worker.mjs';

const rooms=new Map(),origin='https://mathboard.example',secret='test-secret-only-0123456789';
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,ROOMS:{idFromName:id=>id,get(id){if(!rooms.has(id)){const map=new Map();const storage={get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{if(typeof k==='string')map.set(k,structuredClone(v));else for(const [key,value] of Object.entries(k))map.set(key,structuredClone(value))},setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>map.clear()};let lock=Promise.resolve();rooms.set(id,new Room({storage,blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}},env))}return {fetch:(url,opts)=>rooms.get(id).fetch(new Request(url,opts))}}}};
let count=0;const eq=(actual,expected,label)=>{assert.equal(actual,expected,label);count++};
async function call(body,expect=200){const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);eq(r.status,expect,body.action);return r.json()}
const lesson=JSON.stringify({pi:0,pages:[[]],imgs:{}});

const teacherToken=(await signTeacherSession('permanent-owner',secret)).teacherToken;
const otherToken=(await signTeacherSession('other-owner',secret)).teacherToken;
const create=(kind,permanent)=>call({action:kind?'create-task':'create',teacherToken,...(kind?{kind}:{}),permanent,raw:lesson,label:'Test board',lessonId:'test-lesson',lessonName:'Test lesson'},201);
const board=await create(null,true),group=await create('group',true),individual=await create('individual',true),temporary=await create('group',false);
eq(board.permanent,true,'standard permanent');eq(group.permanent,true,'group permanent');eq(individual.permanent,true,'individual permanent');eq(temporary.permanent,false,'temporary group');
const owner={room:board.room,token:board.token};
const invite=()=>call({action:'code-create',rooms:[{...owner,invite:board.invite}]},201);
const first=await invite(),second=await invite();eq(first.code,second.code,'stable short link');
const groupCode=await call({action:'code-create',rooms:[group]},201),individualCode=await call({action:'code-create',rooms:[individual]},201);
const recovered=await call({action:'teacher-boards',teacherToken});eq(recovered.boards.length,3,'owner index');eq(recovered.boards.find(b=>b.room===board.room).invite,board.invite,'same invitation after login');eq((await call({action:'teacher-boards',teacherToken:otherToken})).boards.length,0,'separate account');
const original=Date.now;Date.now=()=>original()+5*60*60*1000;
try{
 await rooms.get(board.room).alarm();await rooms.get('lesson-code:'+first.code).alarm();
 const student=await call({action:'code-join',code:first.code});eq(student.role,'viewer','offline return is read-only');
 const groupStudent=await call({action:'code-join',code:groupCode.code}),individualStudent=await call({action:'code-join',code:individualCode.code});eq(groupStudent.room,group.room,'group link returns same board');eq(individualStudent.room,individual.room,'individual link returns same board');await call({action:'code-join',code:individualCode.code},409);
 const auth={room:student.room,token:student.token};
 eq((await call({action:'board-read',...auth})).raw,lesson,'saved board');
 await call({action:'board-write',...auth,base:1,raw:lesson},423);await call({action:'access-set',...auth,access:'edit'},403);
 await call({action:'access-set',...owner,access:'edit'});eq((await call({action:'status',...auth})).canEdit,true,'edit allowed');
 await call({action:'access-set',...owner,access:'view'});eq((await call({action:'status',...auth})).canEdit,false,'edit revoked');
 await call({action:'access-set',...owner,access:'closed'});await call({action:'board-read',...auth},403);await call({action:'code-join',code:first.code},409);
 await call({action:'access-set',...owner,access:'view'});eq((await call({action:'code-join',code:first.code})).role,'viewer','same link reopened');
 await call({action:'status',room:temporary.room,token:temporary.token},410);
 const rotated=await call({action:'rotate',...owner});eq(rotated.cleanup,undefined,'internal cleanup credentials hidden');await call({action:'code-join',code:first.code},403);const newCode=await call({action:'code-create',rooms:[{...owner,invite:rotated.invite}]},201);await call({action:'code-join',code:newCode.code});
 const closed=await call({action:'close',...owner});eq(closed.cleanup,undefined,'internal cleanup credentials hidden');await call({action:'code-join',code:newCode.code},403);
}finally{Date.now=original}
eq((await call({action:'teacher-boards',teacherToken})).boards.length,2,'deleted board removed from list');
console.log('PASS: '+count+' permanent board assertions');
