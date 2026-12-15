import assert from 'node:assert/strict';
import worker,{Room,signTeacherSession} from './worker.mjs';
const origin='https://mathboard.example',secret='fixture-secret-not-production-123456789',scope='https://www.googleapis.com/auth/drive.file';
const rooms=new Map(),files=new Map();let seq=0,failUpload=false,revoke=false,exchanges=0;
const env={ALLOWED_ORIGIN:origin,ROOM_CREATE_KEY:secret,GOOGLE_CLIENT_ID:'fixture.apps.googleusercontent.com',GOOGLE_OAUTH_CLIENT_SECRET:'fixture-oauth-only',DRIVE_TOKEN_KEY:'fixture-key-only-not-for-production-123456',DRIVE_REQUIRED:'true',ROOMS:{idFromName:id=>id,get(id){if(!rooms.has(id)){const map=new Map();let alarm=null;const storage={get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{if(typeof k==='string')map.set(k,structuredClone(v));else for(const [key,value] of Object.entries(k))map.set(key,structuredClone(value))},delete:async k=>map.delete(k),getAlarm:async()=>alarm,setAlarm:async t=>{alarm=t},deleteAlarm:async()=>{alarm=null},deleteAll:async()=>map.clear()};let lock=Promise.resolve();rooms.set(id,new Room({storage,blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}},env))}return {fetch:(url,opts)=>rooms.get(id).fetch(new Request(url,opts))}}}};
const actualFetch=globalThis.fetch;
const json=(d,status=200)=>Response.json(d,{status});
globalThis.fetch=async(url,opts={})=>{
 const u=new URL(url),method=opts.method||'GET',auth=new Headers(opts.headers).get('Authorization');
 // Simulate older Workers: redirect:error fails before any request.
 if(opts.redirect==='error')throw new TypeError('Unsupported redirect mode');
 assert.equal(opts.redirect,'manual');
 if(u.origin==='https://oauth2.googleapis.com'){const body=new URLSearchParams(opts.body);assert.equal(body.get('client_secret'),env.GOOGLE_OAUTH_CLIENT_SECRET);if(body.get('grant_type')==='authorization_code'){assert.equal(body.get('redirect_uri'),origin);if(body.get('code')==='redirect')return new Response(null,{status:302,headers:{Location:'https://example.invalid/'}});return json({access_token:body.get('code')==='wrong'?'wrong-account':'owner-access',refresh_token:body.get('code')==='no-offline'?undefined:'fixture-refresh-token',scope:'openid '+scope})}assert.equal(body.get('refresh_token'),'fixture-refresh-token');exchanges++;return revoke?json({error:'invalid_grant'},400):json({access_token:'owner-access',expires_in:3600});}
 if(u.origin==='https://openidconnect.googleapis.com')return json({sub:auth==='Bearer wrong-account'?'other':'owner'});
 assert.equal(auth,'Bearer owner-access');
 if(u.pathname.endsWith('/generateIds'))return json({ids:['fixture-file-'+String(++seq).padStart(5,'0')]});
 const id=u.pathname.split('/').at(-1),isUpload=u.pathname.startsWith('/upload/'),isCollection=id==='files';
 if(method==='GET')return files.has(id)?json(files.get(id)):json({},404);
 if(isUpload){if(failUpload)return json({},503);const parts=String(opts.body).split('\r\n\r\n');const meta=JSON.parse(parts[1].split('\r\n--')[0]);const raw=parts[2].split('\r\n--')[0],fileId=isCollection?meta.id:id;const old=files.get(fileId)||{};const f={...old,...meta,id:fileId,raw,trashed:false,version:String(Number(old.version||0)+1)};files.set(fileId,f);return json({id:fileId,version:f.version});}
 if(isCollection&&method==='POST'){const meta=JSON.parse(opts.body);files.set(meta.id,{...meta,trashed:false,version:'1'});return json({id:meta.id})}
 if(method==='PATCH'){const old=files.get(id);if(!old)return json({},404);Object.assign(old,JSON.parse(opts.body));return json({id,trashed:old.trashed});}
 throw Error('Unexpected mock request '+method+' '+u.pathname);
};
try{
 const teacher=await signTeacherSession('owner',secret),other=await signTeacherSession('other',secret),teacherToken=teacher.teacherToken;
 async function call(body,status=200){const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);const d=await r.json();assert.equal(r.status,status,body.action+': '+JSON.stringify(d));return d}
 const raw=n=>JSON.stringify({pi:0,pages:[[{_id:1,type:'point',x:n}]],imgs:{}});
 const payload={action:'create',teacherToken,permanent:true,label:'Geometry',raw:raw(1)};
 assert.equal((await call({action:'drive-state',teacherToken})).connected,false);
 await call(payload,409);
 await call({action:'drive-connect',teacherToken,code:'wrong'},403);
 assert.equal((await call({action:'drive-connect',teacherToken,code:'redirect'},503)).reason,'google_redirect');
 await call({action:'drive-connect',teacherToken,code:'no-offline'},409);
 assert.equal((await call({action:'drive-connect',teacherToken,code:'ok'})).connected,true);
 const grant=await rooms.get('drive-account:'+teacher.subject).storage.get('drive-grant');
 assert.ok(grant.secret.iv&&grant.secret.data);assert.ok(!JSON.stringify(grant).includes('fixture-refresh-token'));
 assert.equal((await call({action:'drive-state',teacherToken:other.teacherToken})).connected,false);
 const a=await call(payload,201);assert.equal(a.driveBacked,true);assert.equal(a.driveRevision,1);
 const owner={room:a.room,token:a.token},file=[...files.values()].find(f=>f.appProperties?.room===a.room);
 assert.equal(file.raw,raw(1));assert.equal(file.appProperties.mmcoMathBoard,'shared-board-v1');assert.ok(file.parents.length===1);
 const c=await call({action:'code-create',rooms:[a]},201),student=await call({action:'code-join',code:c.code});
 await call({action:'access-set',...owner,access:'edit'});
 const guest={room:a.room,token:student.token};await call({action:'board-write',...guest,base:1,raw:raw(2)});
 assert.equal((await call({action:'status',...owner})).drivePending,true);assert.ok(await rooms.get(a.room).storage.getAlarm());
 failUpload=true;await rooms.get(a.room).alarm();assert.equal((await call({action:'status',...owner})).drivePending,true);assert.equal(files.get(file.id).raw,raw(1));
 failUpload=false;await rooms.get(a.room).alarm();assert.equal(files.get(file.id).raw,raw(2));assert.equal((await call({action:'status',...owner})).driveRevision,2);
 await call({action:'board-write',...guest,base:2,raw:raw(3)});revoke=true;await rooms.get(a.room).alarm();assert.equal((await call({action:'drive-state',teacherToken})).connected,false);
 assert.equal((await call({action:'status',...owner})).drivePending,true);await call({action:'close',...owner},503);
 revoke=false;await call({action:'drive-connect',teacherToken,code:'ok'});await rooms.get(a.room).alarm();assert.equal(files.get(file.id).raw,raw(3));
 const group=await call({...payload,action:'create-task',kind:'group'},201),individual=await call({...payload,action:'create-task',kind:'individual'},201);
 assert.ok(group.driveBacked&&individual.driveBacked);assert.ok([...files.values()].some(f=>f.name==='Групові завдання'));assert.ok([...files.values()].some(f=>f.name==='Індивідуальні завдання'));
 const first=await call({action:'teacher-boards',teacherToken,pageSize:1});assert.equal(first.total,3);assert.equal(first.limit,200);assert.equal(first.boards.length,1);assert.ok(first.nextCursor);
 const second=await call({action:'teacher-boards',teacherToken,pageSize:1,cursor:first.nextCursor});assert.equal(second.boards.length,1);assert.notEqual(first.boards[0].room,second.boards[0].room);
 await call({action:'close',...owner});assert.equal(files.get(file.id).trashed,true);await call({action:'code-join',code:c.code},403);
 assert.ok(exchanges>3);
 console.log('PASS offline Drive: account matching, encrypted grant, initial private save, student edits, retries, revocation/reconnect, folders, pagination, trash');
}finally{globalThis.fetch=actualFetch}
