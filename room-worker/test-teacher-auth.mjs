import assert from 'node:assert/strict';
import worker,{Room} from './worker.mjs';
const origin='https://mathboard.example',aud='test.apps.googleusercontent.com',secret='fixture-only-never-deploy-123456';
const rooms=new Map(),env={ALLOWED_ORIGIN:origin,GOOGLE_CLIENT_ID:aud,ROOM_CREATE_KEY:secret,ROOMS:{idFromName:x=>x,get(id){if(!rooms.has(id)){const map=new Map();let lock=Promise.resolve();rooms.set(id,new Room({storage:{get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{if(typeof k==='string')map.set(k,structuredClone(v));else for(const [a,b] of Object.entries(k))map.set(a,structuredClone(b))},setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>map.clear()},blockConcurrencyWhile(fn){const p=lock.then(fn);lock=p.catch(()=>{});return p}},env))}return {fetch:(u,o)=>rooms.get(id).fetch(new Request(u,o))}}}};
const call=async(d,status)=>{const r=await worker.fetch(new Request('https://rooms.example/api/rooms',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Requested-With':'MathBoard'},body:JSON.stringify(d)}),env);assert.equal(r.status,status,JSON.stringify(d).slice(0,50));return r.json()};
const keys=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk=await crypto.subtle.exportKey('jwk',keys.publicKey);jwk.kid='fixture';
const realFetch=globalThis.fetch;globalThis.fetch=async (u,opts)=>{assert.equal(u,'https://www.googleapis.com/oauth2/v3/certs');assert.equal(opts.redirect,'manual','Worker-compatible redirect handling');return Response.json({keys:[jwk]},{headers:{'Cache-Control':'max-age=600'}})};
const b64=d=>Buffer.from(typeof d==='string'?d:JSON.stringify(d)).toString('base64url');
async function credential(overrides={}){const now=Math.floor(Date.now()/1000),body=b64({alg:'RS256',kid:'fixture'})+'.'+b64({iss:'https://accounts.google.com',aud,sub:'teacher-A',iat:now,exp:now+3600,...overrides});return body+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',keys.privateKey,new TextEncoder().encode(body))).toString('base64url')}
try{
 // Verify public diagnostics are enumerated codes, never raw provider data.
 env.GOOGLE_OAUTH_CLIENT_SECRET='fixture-client-secret';env.DRIVE_TOKEN_KEY='fixture-drive-token-key-long-enough';
 const certFetch=globalThis.fetch;
 try{
  const fixtures=[
   [Response.json({error:'invalid_grant',error_description:'private fixture detail'},{status:400}),'invalid_grant',401],
   [Response.json({error:'unexpected_private_value'},{status:400}),'authorization_failed',401],
   [Response.json({access_token:'fixture',scope:'openid'}),'drive_scope_missing',401],
   [Response.json({access_token:'fixture',scope:'https://www.googleapis.com/auth/drive.file'}),'identity_missing',401],
   [Response.json({access_token:'fixture',scope:'https://www.googleapis.com/auth/drive.file',id_token:'not-a-valid-token'}),'identity_invalid',401]
  ];
  for(const [response,reason,status] of fixtures){
   globalThis.fetch=async u=>{assert.equal(u,'https://oauth2.googleapis.com/token');return response;};
   assert.deepEqual(await call({action:'google-login',code:'fixture-code'},status),{error:'Google authorization failed',reason});
  }
 }finally{globalThis.fetch=certFetch;}
 // A redirect from the certificate endpoint must fail closed; a subsequent
 // valid login must retry key retrieval rather than cache the failure.
 const validCredential=await credential();
 try{
  globalThis.fetch=async (u,opts)=>{assert.equal(u,'https://www.googleapis.com/oauth2/v3/certs');assert.equal(opts.redirect,'manual');return new Response(null,{status:302,headers:{Location:'https://example.invalid/keys'}});};
  assert.deepEqual(await call({action:'teacher-login',credential:validCredential},503),{error:'Google verification unavailable'});
 }finally{globalThis.fetch=certFetch;}
 await call({action:'create',key:secret},401);
 await call({action:'teacher-login',credential:await credential({aud:'other.apps.googleusercontent.com'})},401);
 await call({action:'teacher-login',credential:await credential({exp:1})},401);
 const raw=await credential(),parts=raw.split('.');parts[2]=(parts[2][0]==='A'?'B':'A')+parts[2].slice(1);
 await call({action:'teacher-login',credential:parts.join('.')},401);
 const a=await call({action:'teacher-login',credential:raw},200),b=await call({action:'teacher-login',credential:await credential({sub:'teacher-B'})},200);
 assert.notEqual(a.subject,b.subject);
 const roomA=await call({action:'create',teacherToken:a.teacherToken},201),roomB=await call({action:'create',teacherToken:b.teacherToken},201);
 assert.notEqual(roomA.room,roomB.room);
 await call({action:'status',room:roomA.room,token:roomB.token},403);
 await call({action:'create',teacherToken:a.teacherToken.slice(0,-1)+(a.teacherToken.endsWith('0')?'1':'0')},401);
 const lesson=JSON.stringify({pi:0,pages:[[]]});
 await call({action:'create-task',teacherToken:b.teacherToken,kind:'group',raw:lesson},201);
 const old=Date.now;Date.now=()=>a.expires+1;try{await call({action:'create',teacherToken:a.teacherToken},401)}finally{Date.now=old}
 for(let i=1;i<96;i++)await call({action:'create',teacherToken:a.teacherToken},201);
 await call({action:'create',teacherToken:a.teacherToken},429);
 await call({action:'create',teacherToken:b.teacherToken},201);
 console.log('PASS: Google signature/audience/expiry, no raw key, session tampering/expiry, account isolation and creation quota');
}finally{globalThis.fetch=realFetch}
