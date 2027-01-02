import {driveConfigured,driveAccount,unifiedGoogleGrant} from './drive.mjs';
import {boardDemonstration,videoAction,admit,callPolicy,closeVideo,leaveVideo,cloudVideoOrigin,videoAvailability,trialConfig} from './livekit.mjs';
import {directFields} from './direct-video.mjs';
import {CALL_ACTIONS,CALL_SDP_ACTIONS,callFields,callAction} from './cloudflare-video.mjs';
import {HOMEWORK_ACTIONS,homeworkBodyLimit,homeworkRequest,homeworkPhoto,homeworkStorage,homeworkAlarm,homeworkSent,homeworkPush,homeworkWipe} from './homework.mjs';
import {LASTING_ACTIONS,PERMANENT,BLANK_BOARD,lastingRequest,lastingRenew,lastingWipe,lastingStorage,lastingPerson,lastingDecide,lastingWriting,lastingRow,lastingPeople,lastingMatch,cleanName} from './lasting.mjs';
import {REMIND_ACTIONS,remindBodyLimit,remindRequest,remindWebhook,remindStorage,remindAlarm,remindWipe} from './remind.mjs';
import {PLAN_ACTIONS,planRequest,limitStorage,planBlocked,planBoard,planCall,planTake,planGive,planReplay,planWipe} from './limits.mjs';
import {BoardStore,MAX_BOARD,MAX_IMAGE,expand,squeeze,tooLarge} from './board-store.mjs';
import {REPLAY_ACTIONS,ReplayStore} from './replay.mjs';
import {closedPages,veil,unveil,hiddenFrom,lockedObjects,exercisesAnswered} from './pages.mjs';
import {exercisesNoted,exerciseList,exercisesForget,tasksNoted,tasksWrong} from './exercises.mjs';
import {WORK_ACTIONS,PHOTO_ACTIONS,workPhoto,handedView,handedChange,handedEdited,handedForget,handedFollow} from './handed.mjs';
import {CARD_ACTIONS,cardsBodyLimit,cardsRequest,cardsStorage,cardsWipe} from './cards.mjs';
import {ARCHIVE_ACTIONS,archiveRead,archivePut,archiveRestore,archiveLate,archivePhotos} from './archive.mjs';
import {POLL_ACTIONS,pollView,pollChange} from './poll.mjs';
// MathBoard room service. Google ID tokens accepted only at teacher-login; Drive tokens never accepted.
// Published snapshots and task copies still travel whole, in one JSON body.
const MAX_SNAPSHOT=512*1024, MAX_REQUEST=MAX_SNAPSHOT*6+4096, MAX_PACKED=MAX_BOARD+512*1024;
const TTL=4*60*60*1000, LIVE=90_000, LIMIT=32;
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),x=>x.toString(16).padStart(2,'0')).join('');


 // Google Sign-In is separate from Drive permissions. Existing server secret is
 // used only to sign short-lived MathBoard sessions, never sent to the browser.
 const TEACHER_TTL=8*60*60*1000, TEACHER_LIMIT=96, TEACHER_WINDOW=60*60*1000;
 const enc=new TextEncoder();
 const un64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
 const hexBytes=s=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
 const toHex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
 const sessionSecret=env=>env.TEACHER_SESSION_SECRET||env.ROOM_CREATE_KEY;
 const sessionConfigured=env=>typeof sessionSecret(env)==='string'&&sessionSecret(env).length>=24;
 async function hmacKey(secret){return crypto.subtle.importKey('raw',enc.encode('mathboard-teacher-v1:'+secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])}
 export async function signTeacherSession(sub,secret,now=Date.now()){
  const subject=await hash('google:'+sub),expires=now+TEACHER_TTL,body=subject+'.'+expires+'.'+random();
  const sig=toHex(await crypto.subtle.sign('HMAC',await hmacKey(secret),enc.encode(body)));
  return {teacherToken:body+'.'+sig,expires,subject};
 }
 async function teacherIdentity(token,secret,now=Date.now()){
  if(typeof token!=='string'||!/^([a-f0-9]{64})\.\d{13}\.[a-f0-9]{64}\.[a-f0-9]{64}$/.test(token))return null;
  const [subject,expiry,nonce,sig]=token.split('.'),expires=Number(expiry);
  if(expires<=now||expires>now+TEACHER_TTL)return null;
  return await crypto.subtle.verify('HMAC',await hmacKey(secret),hexBytes(sig),enc.encode(subject+'.'+expiry+'.'+nonce))?subject:null;
 }
 let googleKeys=null,googleKeysUntil=0,googleKeysRequest=null;
 async function getGoogleKeys(){
  if(googleKeys&&Date.now()<googleKeysUntil)return googleKeys;
  if(!googleKeysRequest)googleKeysRequest=(async()=>{
   // Match the Worker-compatible Google token exchange: manual redirects,
   // then reject every non-success response without following redirects.
   const r=await fetch('https://www.googleapis.com/oauth2/v3/certs',{redirect:'manual',signal:AbortSignal.timeout(10000)});
   if(!r.ok||r.status>=300)throw Error('Google keys unavailable');
   const data=await r.json();if(!Array.isArray(data.keys)||!data.keys.length)throw Error('Invalid Google keys');
   const ttl=Number(r.headers.get('Cache-Control')?.match(/max-age=(\d+)/)?.[1]||300);
   googleKeys=data.keys;googleKeysUntil=Date.now()+Math.max(60,Math.min(ttl,3600))*1000;return googleKeys;
  })().finally(()=>{googleKeysRequest=null});
  return googleKeysRequest;
 }
 async function verifyGoogleCredential(token,clientId){
  if(typeof token!=='string'||token.length>8000||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(token))return null;
  const [h,p,s]=token.split('.');let header,claims;
  try{header=JSON.parse(new TextDecoder().decode(un64(h)));claims=JSON.parse(new TextDecoder().decode(un64(p)))}catch{return null}
  const now=Math.floor(Date.now()/1000);
  if(header?.alg!=='RS256'||typeof header.kid!=='string'||!claims||!['accounts.google.com','https://accounts.google.com'].includes(claims.iss)||claims.aud!==clientId||(claims.azp!==undefined&&claims.azp!==clientId)||!Number.isInteger(claims.exp)||claims.exp<=now||!Number.isInteger(claims.iat)||claims.iat>now+60||claims.exp-claims.iat>7200||typeof claims.sub!=='string'||!claims.sub||claims.sub.length>255)return null;
  const jwk=(await getGoogleKeys()).find(k=>k.kid===header.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256')&&(!k.use||k.use==='sig'));
  if(!jwk)return null;
  try{const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
   return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,un64(s),enc.encode(h+'.'+p))?claims.sub:null;
  }catch{return null}
 }
 async function teacherLogin(d,env){
  if(!sessionConfigured(env)||typeof env.GOOGLE_CLIENT_ID!=='string'||!env.GOOGLE_CLIENT_ID.endsWith('.apps.googleusercontent.com'))return err('Teacher sign-in not configured',503);
  let sub;try{sub=await verifyGoogleCredential(d.credential,env.GOOGLE_CLIENT_ID)}catch{return err('Google verification unavailable',503)}
  if(!sub)return err('Google credential invalid',401);
  return json(await signTeacherSession(sub,sessionSecret(env)));
 }
 async function authorizeCreation(d,env){
  if(!sessionConfigured(env))return err('Teacher sign-in not configured',503);
  const subject=await teacherIdentity(d.teacherToken,sessionSecret(env));
  if(!subject)return err('Teacher sign-in required',401);
  const budget=await roomInternal(env,'teacher-budget:'+subject,'teacher-budget',{});
  return budget.ok?planBlocked(env,subject):budget;
 }

const CODE_ALPHABET='23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_TTL=20*60*1000;
export function normalizeLessonCode(value){if(typeof value!=='string'||value.length>32)return '';const v=value.toUpperCase().replace(/[\s-]/g,'');return /^[2-9A-HJ-NP-Z]{12}$/.test(v)?v:''}
function newLessonCode(){return Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>CODE_ALPHABET[n&31]).join('')}
function codeStub(env,code){return env.ROOMS.get(env.ROOMS.idFromName('lesson-code:'+code))}
async function roomInternal(env,id,action,data){return env.ROOMS.get(env.ROOMS.idFromName(id)).fetch('https://room.internal/'+action,{method:'POST',body:JSON.stringify(data)})}
const lastingTools=(env,extra={})=>({
 inside:(id,action,data)=>roomInternal(env,id,action,data),
 codeInside:async(code,action,data)=>codeStub(env,code).fetch('https://room.internal/'+action,{method:'POST',body:JSON.stringify(action==='code-store'?{...data,revoke:await hash(data.revoke)}:data)}),
 make:{secret:random,code:newLessonCode},...extra});
// The code finds the board; Google, a device key or the teacher's own decision opens it.
async function lastingJoin(d,env){
 const code=normalizeLessonCode(d.code);if(!code)return err('Code invalid',403);
 let person;
 if(d.credential!==undefined){
  let sub;try{sub=await verifyGoogleCredential(d.credential,env.GOOGLE_CLIENT_ID)}catch{return err('Google verification unavailable',503)}
  if(!sub)return err('Google credential invalid',401);
  // Verified just above, so the same payload can be read for the name.
  const claims=JSON.parse(new TextDecoder().decode(un64(d.credential.split('.')[1])));
  person={sub:await hash('google:'+sub),name:cleanName(claims.name),email:claims.email_verified===true&&typeof claims.email==='string'?claims.email.slice(0,100):''};
 }else if(d.name!==undefined){person={name:cleanName(d.name)};if(!person.name)return err('Invalid name');}
 return codeStub(env,code).fetch('https://room.internal/code-enter',{method:'POST',body:JSON.stringify({lasting:true,person,key:valid(d.key)?d.key:undefined})});
}
async function codeRequest(d,env){
 if(d.action==='code-create'){
  if(!Array.isArray(d.rooms)||d.rooms.length<1||d.rooms.length>40||new Set(d.rooms.map(r=>r?.room)).size!==d.rooms.length||!d.rooms.every(r=>valid(r?.room)&&valid(r?.token)&&valid(r?.invite)))return err('Invalid room list');
  // Access is chosen by the owner at creation, never by the joining browser.
  const openView=d.openView===true&&d.rooms.length===1;
  const entries=[];for(const r of d.rooms){const check=await roomInternal(env,r.room,'code-check',{token:r.token,invite:r.invite});if(!check.ok)return err('Room access not confirmed',403);const data=await check.json();entries.push({room:r.room,invite:r.invite,expires:data.expires});}
  for(let i=0;i<4;i++){const code=newLessonCode(),revoke=random(),expires=Math.min(Date.now()+CODE_TTL,...entries.map(r=>r.expires));if(expires<=Date.now())return err('Room unavailable',410);
   const response=await codeStub(env,code).fetch('https://room.internal/code-store',{method:'POST',body:JSON.stringify({entries,expires,openView,revoke:await hash(revoke)})});
   if(response.status===409)continue;if(!response.ok)return err('Code unavailable',503);return json({code,revoke,expires,openView,rooms:entries.length},201);
  }return err('Code unavailable',503);
 }
 const code=normalizeLessonCode(d.code);if(!code)return err('Code invalid',403);
 if(d.action==='code-revoke'&&!valid(d.revoke))return err('Code invalid',403);
 return codeStub(env,code).fetch('https://room.internal/'+(d.action==='code-revoke'?'code-remove':'code-enter'),{method:'POST',body:JSON.stringify(d.action==='code-revoke'?{revoke:d.revoke}:{})});
}

// Permanent, owner-managed board publications are independent of live-room TTLs.
// The encrypted locator routes a reader to the owner's account without exposing
// the Google subject. A publication is a snapshot, not a collaborative session.
const SHARE_LIMIT=40, sharePrefix='drive-file:shared:', shareRawPrefix='share-raw:';
const shareLocatorOK=v=>typeof v==='string'&&/^[a-f0-9]{184}$/.test(v);
async function shareKey(env){
 const secret=env.DRIVE_TOKEN_KEY;
 if(typeof secret!=='string'||secret.length<24)throw Error('Publication key not configured');
 return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',enc.encode('mathboard-publication-v1:'+secret)),'AES-GCM',false,['encrypt','decrypt']);
}
async function shareLocator(subject,id,env){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const sealed=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(id)},await shareKey(env),enc.encode(subject)));
 return toHex(iv)+toHex(sealed);
}
async function readShareLocator(locator,id,env){
 try{if(!shareLocatorOK(locator)||!valid(id))return null;
  const bytes=hexBytes(locator),raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:enc.encode(id)},await shareKey(env),bytes.slice(12));
  const subject=new TextDecoder().decode(raw);return valid(subject)?subject:null;
 }catch{return null;}
}
const shareName=v=>typeof v==='string'&&v.trim()&&v.trim().length<=80?v.trim():'';
function shareSnapshot(raw){
 if(typeof raw!=='string'||size(raw)>MAX_SNAPSHOT)throw Error('Invalid board size');
 validateBoard(raw);
 // A page still closed for pupils stays closed here too: its content never leaves the lesson.
 const d=JSON.parse(veil(raw)),imgs=Object.create(null);
 for(const o of d.pages.flat())if(o.type==='img'&&typeof o.iid==='string'&&Object.hasOwn(d.imgs||{},o.iid))imgs[o.iid]=d.imgs[o.iid];
 // Never transfer lesson metadata, private lesson notes, or unreferenced images.
 const appearance={};for(const key of ['theme','bg','cell','unit','sx','sy','gridX','gridY'])if(typeof d.boardAppearance?.[key]==='string'||Number.isFinite(d.boardAppearance?.[key]))appearance[key]=d.boardAppearance[key];
 const result=JSON.stringify({pi:0,pages:d.pages,imgs,boardAppearance:appearance});
 validateBoard(result);if(size(result)>MAX_SNAPSHOT)throw Error('Invalid board size');return result;
}
async function publicationRequest(d,env){
 if(!sessionConfigured(env)||!driveConfigured(env))return err('Permanent boards not configured',503);
 if(d.action==='share-read'){
  const subject=await readShareLocator(d.locator,d.id,env);
  return subject?roomInternal(env,'drive-account:'+subject,'share-read',{id:d.id,locator:d.locator}):err('Board unavailable',404);
 }
 const subject=await teacherIdentity(d.teacherToken,sessionSecret(env));
 if(!subject)return err('Teacher sign-in required',401);
 const action=d.action;
 if(action==='share-list')return roomInternal(env,'drive-account:'+subject,action,{});
 if(action==='share-create'){
  const name=shareName(d.name);if(!name)return err('Invalid board name');
  let raw;try{raw=shareSnapshot(d.raw)}catch{return err('Invalid board snapshot');}
  const id=random(),locator=await shareLocator(subject,id,env);
  return roomInternal(env,'drive-account:'+subject,action,{id,locator,name,raw});
 }
 if(!valid(d.id))return err('Invalid board identifier');
 if(action==='share-update'){
  const name=shareName(d.name);if(!name||!Number.isSafeInteger(d.revision)||d.revision<1)return err('Invalid board update');
  let raw;try{raw=shareSnapshot(d.raw)}catch{return err('Invalid board snapshot');}
  return roomInternal(env,'drive-account:'+subject,action,{id:d.id,name,raw,revision:d.revision});
 }
 if(action==='share-state'&&typeof d.enabled==='boolean')return roomInternal(env,'drive-account:'+subject,action,{id:d.id,enabled:d.enabled});
 if(action==='share-delete'&&d.confirm==='DELETE_BOARD')return roomInternal(env,'drive-account:'+subject,action,{id:d.id});
 return err('Invalid publication request');
}
async function publicationStorage(storage,action,d){
 if(action==='share-list'){
  const rows=await storage.list({prefix:sharePrefix,limit:SHARE_LIMIT+1});return json({boards:[...rows.values()]});
 }
 const key=sharePrefix+d.id,rawKey=shareRawPrefix+d.id,old=await storage.get(key);
 if(action==='share-read'){
  if(!old||old.enabled!==true||old.locator!==d.locator)return err('Board unavailable',404);
  const raw=await storage.get(rawKey);return typeof raw==='string'?json({name:old.name,raw,revision:old.revision}):err('Board unavailable',404);
 }
 // Management is reachable only from the authenticated owner route. Prevent
 // stale teacher sessions from recreating boards after account deletion.
 if(!await storage.get('drive-grant'))return err('Google account reconnect required',401);
 if(action==='share-create'){
  if(old)return err('Board identifier conflict',409);
  if((await storage.list({prefix:sharePrefix,limit:SHARE_LIMIT})).size>=SHARE_LIMIT)return err('Permanent board limit',429);
  const meta={id:d.id,locator:d.locator,name:d.name,enabled:true,revision:1,updatedAt:Date.now()};
  await storage.put({[key]:meta,[rawKey]:d.raw});return json(meta,201);
 }
 if(!old)return err('Board unavailable',404);
 if(action==='share-update'){
  if(old.revision!==d.revision)return err('Board version changed',409);
  const meta={...old,name:d.name,revision:old.revision+1,updatedAt:Date.now()};
  await storage.put({[key]:meta,[rawKey]:d.raw});return json(meta);
 }
 if(action==='share-state'){
  const meta={...old,enabled:d.enabled,updatedAt:Date.now()};await storage.put(key,meta);return json(meta);
 }
 if(action==='share-delete'){
  await storage.delete([key,rawKey]);return json({deleted:true,id:d.id});
 }
 return err('Invalid publication request');
}
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const err=(message,status=400)=>json({error:message},status);
async function smallJSON(req){
 if(req.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()!=='application/json')throw Error('JSON required');
 const declared=req.headers.get('content-length');if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_REQUEST))throw Error('Body too large');
 if(!req.body)throw Error('Body required');
 const reader=req.body.getReader();let chunks=[],n=0;
 while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>MAX_REQUEST){await reader.cancel();throw Error('Body too large')}chunks.push(value)}
 const bytes=new Uint8Array(n);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
 const d=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!d||typeof d!=='object'||Array.isArray(d))throw Error('Invalid JSON');return d;
}
function validateBoard(raw){
 const d=JSON.parse(raw);
 if(!d||!Array.isArray(d.pages)||d.pages.length<1||d.pages.length>100||!d.pages.every(Array.isArray)||!Number.isInteger(d.pi)||d.pi<0||d.pi>=d.pages.length)throw Error('Invalid pages');
 const ids=new Set();let count=0;
 for(const page of d.pages)for(const ob of page){if(!ob||typeof ob.type!=='string'||!Number.isSafeInteger(ob._id)||ob._id<1||ids.has(ob._id)||++count>10000)throw Error('Invalid object');ids.add(ob._id)}
 const stack=[[d,0]];
 while(stack.length){const [v,depth]=stack.pop();if(depth>80)throw Error('Too deep');if(typeof v==='number'&&!Number.isFinite(v))throw Error('Non-finite number');if(!v||typeof v!=='object')continue;for(const k of Object.keys(v)){if(['__proto__','constructor','prototype'].includes(k))throw Error('Unsafe key');if(k==='$id'&&!ids.has(v[k]))throw Error('Invalid reference');stack.push([v[k],depth+1])}}
}

// Legacy guest sessions retain edit access; new invitations start read-only.
const roleOf=m=>m.role==='guest'?'editor':m.role;
// A view belongs to the private room, never to a board revision or its history.
function presentationRect(v){
 if(!v||typeof v!=='object'||Array.isArray(v))return null;
 const {x,y,w,h}=v;
 if(![x,y,w,h].every(Number.isFinite)||Math.abs(x)>1e7||Math.abs(y)>1e7||w<1||h<1||w>1e6||h>1e6)return null;
 return {x,y,w,h};
}
// A per-student exception belongs only to this demonstration. Entering a new one pauses editing.
function presentationScope(s){
 return s.mode==='demo'?'room':s.video?.name||'';
}
// Everybody on a shared board sees the teacher's page and the part of it that the teacher sees. Tasks are done apart.
function sharedView(s){
 return boardDemonstration(s)||(s.kind||'standard')==='standard';
}
function mayWrite(s,m){
 return m.role==='owner'||(roleOf(m)==='editor'&&(!boardDemonstration(s)||
  (!!m.writeDuring&&m.writeDuring===presentationScope(s))));
}
// Ends every exception of a demonstration, also for the pupils who are away now.
function endExceptions(s){
 for(const person of s.people||[])delete person.writeDuring;
 for(const m of s.members){delete m.writeDuring;if(mayWrite(s,m))delete m.requested;}
}
function personalLabel(m){return {myLabel:m.label,myAlias:m.alias||'',requested:!!m.requested,hand:!!m.hand}}
function wantsEdit(s,m){return m.role!=='pending'&&!!m.requested&&!mayWrite(s,m)}
function policy(s,m){
 const demo=boardDemonstration(s);
 return {role:roleOf(m),mode:demo?'demo':'edit',canEdit:mayWrite(s,m),roam:!s.roamOff,locks:s.locks||[],poll:pollView(s,m),...(s.permanent?{replay:s.replay!==undefined,...handedView(s,m)}:{}),
  ...callPolicy(s,m),
  ...(m.role==='owner'?{pendingCount:s.members.filter(x=>x.role==='pending'||wantsEdit(s,x)).length,editRequestCount:s.members.filter(x=>wantsEdit(s,x)).length,meetingActive:!!s.video&&!s.video.stopping,
   hands:s.members.filter(x=>x.hand).sort((a,b)=>a.hand-b.hand).map(x=>({id:x.id,label:x.label,alias:x.alias||''}))}:personalLabel(m)),
  presenterPage:Number.isInteger(s.presenterPage)?s.presenterPage:0,...(sharedView(s)?{presenterView:s.presenterView||null,presenterBy:s.presenterBy||'',together:true}:{})};
}
// Pupils join a lasting board again for every lesson: reuse the numbers instead of counting forever.
function freeNumber(s){const used=new Set(s.members.map(m=>m.label));let n=1;while(used.has('Учасник '+n))n++;return n}
function objectMap(raw){const map=new Map();if(raw)JSON.parse(raw).pages.forEach((page,i)=>page.forEach(o=>map.set(o._id,{page:i,o})));return map}
function stable(v){if(Array.isArray(v))return '['+v.map(stable).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';return JSON.stringify(v)}
function protectedIds(raw,locks){const objects=objectMap(raw),ids=new Set(locks),pending=[...ids];while(pending.length){const id=pending.pop(),o=objects.get(id)?.o;if(!o)continue;const stack=[o];while(stack.length){const v=stack.pop();if(!v||typeof v!=='object')continue;for(const [k,val] of Object.entries(v)){if(['$id','graphId','mb86PlaneId'].includes(k)&&Number.isSafeInteger(val)&&objects.has(val)&&!ids.has(val)){ids.add(val);pending.push(val)}if(val&&typeof val==='object')stack.push(val)}}}return ids}
function locksIntact(before,after,locks){if(!locks.length||before===after)return true;const a=objectMap(before),b=objectMap(after),ai=JSON.parse(before).imgs||{},bi=JSON.parse(after).imgs||{};for(const id of protectedIds(before,locks)){const x=a.get(id),y=b.get(id);if(!x||!y||x.page!==y.page||JSON.stringify(x.o)!==JSON.stringify(y.o)&&stable(x.o)!==stable(y.o))return false;if(x.o.type==='img'&&ai[x.o.iid]!==bi[x.o.iid])return false}return true}
// Conservative three-way merge. Never trust a client-provided base snapshot.
const size=v=>new TextEncoder().encode(v).length;
const same=(a,b)=>stable(a)===stable(b);
function changes(base,side){const a=objectMap(base),b=objectMap(side),out=new Set();for(const id of new Set([...a.keys(),...b.keys()]))if(!same(a.get(id),b.get(id)))out.add(id);return out}
function related(raw,ids){const map=objectMap(raw),out=new Set(ids),groups=new Set(),todo=[...ids];while(todo.length){const o=map.get(todo.pop())?.o;if(!o)continue;if(o.boardGroup)groups.add(o.boardGroup);const stack=[o];while(stack.length){const v=stack.pop();if(!v||typeof v!=='object')continue;for(const [k,val] of Object.entries(v)){if((k==='$id'||k==='graphId'||k==='mb86PlaneId')&&map.has(val)&&!out.has(val)){out.add(val);todo.push(val)}if(val&&typeof val==='object')stack.push(val)}}}return {ids:out,groups}}
// Pages added at the end by one side only are a change of that side. Any other difference in pages is a conflict.
function alignPages(b,l,r){
 const n=b.pages.length,longer=l.pages.length>n?l:r,other=longer===l?r:l;
 if(l.pages.length===n&&r.pages.length===n)return true;
 if(longer.pages.length<n||other.pages.length!==n)return false;
 const home=new Map();longer.pages.forEach((page,i)=>page.forEach(o=>home.set(o._id,i)));
 if(b.pages.some((page,i)=>page.some(o=>home.has(o._id)&&home.get(o._id)!==i)))return false;
 while(b.pages.length<longer.pages.length){b.pages.push([]);other.pages.push([])}
 return true;
}
// The teacher may put a past lesson away or bring it back while somebody writes on another page. The same step is taken in
// the base and in this side's copy, so it is no conflict. A page that this side has changed as well is never dropped: that is a conflict, null.
function followPages(b,l,r){
 const at=(page,d)=>{const ids=new Set(page.map(o=>o._id));return d.pages.findIndex(p=>p.some(o=>ids.has(o._id)))},plan=d=>d.lessonV4?.pages;
 const kept=()=>b.pages.every((page,i)=>!page.length||at(page,r)===i);
 if(b.pages.length<=r.pages.length&&b.pages.every((page,i)=>!page.length||[i,-1].includes(at(page,r))))return false;
 if([b,l,r].some(d=>!Array.isArray(plan(d))||plan(d).length!==d.pages.length)||b.pages.length!==l.pages.length||!b.pages.every((page,i)=>!page.length||at(page,l)===i))return false;
 for(let i=b.pages.length-1;i>=0;i--)if(b.pages[i].length&&at(b.pages[i],r)<0){
  if(!same(b.pages[i],l.pages[i]))return null;
  for(const d of [b,l]){d.pages.splice(i,1);plan(d).splice(i,1)}
 }
 r.pages.forEach((page,i)=>{if(page.length&&i<=b.pages.length&&at(page,b)<0&&b.pages.length<r.pages.length&&at(page,l)<0)for(const d of [b,l]){d.pages.splice(i,0,structuredClone(page));plan(d).splice(i,0,structuredClone(plan(r)[i]))}});
 return b.pages.length===r.pages.length&&kept()||null;
}
export function mergeBoards(base,local,remote){
 const b=JSON.parse(base),l=JSON.parse(local),r=JSON.parse(remote);
 const followed=followPages(b,l,r);if(followed===null)return null;
 if(followed){base=JSON.stringify(b);local=JSON.stringify(l)}
 if(!alignPages(b,l,r))return null;
 const meta=d=>Object.fromEntries(Object.entries(d).filter(([k])=>k!=='pages'&&k!=='pi'&&k!=='imgs'));
 // The lesson plan may change on one side, or in the same way on both.
 if(!same(meta(l),meta(r))&&!same(meta(b),meta(l))&&!same(meta(b),meta(r)))return null;
 const plan=same(meta(b),meta(r))?meta(l):meta(r);
 // Photos are added under new keys. Only one key with two different photos is a conflict.
 const photos={...r.imgs};for(const [id,v] of Object.entries(l.imgs||{})){if(photos[id]!==undefined&&photos[id]!==v)return null;photos[id]=v}
 const bm=objectMap(base),lm=objectMap(local),rm=objectMap(remote),lc=changes(base,local),rc=changes(base,remote);
 // A move, insertion between existing objects or layer reorder is not an independent edit.
 for(const side of [l,r])for(let i=0;i<b.pages.length;i++){const ids=side.pages[i].map(o=>o._id),old=b.pages[i].map(o=>o._id),idSet=new Set(ids);if(!same(ids.filter(id=>bm.has(id)),old.filter(id=>idSet.has(id))))return null;let added=false;for(const id of ids){if(!bm.has(id))added=true;else if(added)return null}}
 for(const id of lc)if(rc.has(id)&&!same(lm.get(id),rm.get(id)))return null;
 const onlyL=new Set([...lc].filter(id=>!rc.has(id))),onlyR=new Set([...rc].filter(id=>!lc.has(id)));
 // Explicit references and known numeric links, plus grouped objects, are conservative conflict boundaries.
 for(const left of [base,local])for(const right of [base,remote]){const a=related(left,onlyL),z=related(right,onlyR);if([...onlyL].some(id=>z.ids.has(id))||[...onlyR].some(id=>a.ids.has(id))||[...a.groups].some(g=>z.groups.has(g)))return null}
 for(let i=0;i<r.pages.length;i++){r.pages[i]=r.pages[i].filter(o=>!onlyL.has(o._id)||lm.has(o._id)).map(o=>onlyL.has(o._id)?lm.get(o._id).o:o);for(const o of l.pages[i])if(onlyL.has(o._id)&&!rm.has(o._id))r.pages[i].push(o)}
 if(b.imgs||l.imgs||r.imgs){r.imgs={};for(const o of r.pages.flat())if(o.type==='img'&&photos[o.iid]!==undefined)r.imgs[o.iid]=photos[o.iid]}
 const raw=JSON.stringify({pi:r.pi,pages:r.pages,...plan,...(r.imgs?{imgs:r.imgs}:{})});try{validateBoard(raw)}catch{return null}return tooLarge(raw)?null:raw;
}
// Task status is a revision marker, not a grade or an archived snapshot.
function taskProgress(s,b){
 if(!['group','individual'].includes(s.kind))return null;
 const revision=b?.revision||0, submission=s.submission||null;
 const state=submission?(submission.returnedAt?'returned':submission.revision===revision?'submitted':'changed'):revision>1?'edited':'initial';
 return {state,revision,updatedAt:b?.at||null,submission};
}
export default {async fetch(req,env){
 // Telegram is not a browser and has no origin; it proves itself with a secret header.
 if(new URL(req.url).pathname==='/api/telegram'){try{return await remindWebhook(req,env)}catch{return new Response('',{status:503})}}
 const origin=req.headers.get('Origin'),allowed=String(env.ALLOWED_ORIGIN||'').split(',').map(s=>s.trim()).filter(s=>/^https:\/\/[^/]+$/.test(s));
 if(!origin||!allowed.includes(origin))return err('Origin not allowed',403);
 const cors={'Access-Control-Allow-Origin':origin,'Vary':'Origin','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, X-Requested-With','Access-Control-Max-Age':'600','Cache-Control':'no-store'};
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(req.method==='GET'&&req.headers.get('Upgrade')?.toLowerCase()==='websocket'){
  const u=new URL(req.url),m=u.pathname.match(/^\/api\/rooms\/ws\/([a-f0-9]{64})$/);
  if(!m||u.search)return err('Invalid socket path');
  return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(new Request('https://room.internal/socket',{headers:req.headers}));
 }
 let res;
 try{
  const packed=req.method==='POST'&&new URL(req.url).pathname.match(/^\/api\/rooms\/board\/([a-f0-9]{64})$/);
  const photo=req.method==='POST'&&new URL(req.url).pathname.match(/^\/api\/rooms\/photo\/([a-f0-9]{64})$/);
  // Boards and photos are large. They go to the room unread, because the outer Worker has very little processor time.
  if(packed){
   if(Number(req.headers.get('content-length')||0)>MAX_PACKED)throw Error('Body too large');
   const body=await req.arrayBuffer();if(!body.byteLength||body.byteLength>MAX_PACKED)throw Error('Body too large');
   res=await env.ROOMS.get(env.ROOMS.idFromName(packed[1])).fetch('https://room.internal/packed',{method:'POST',body});
  }else if(photo)res=await homeworkPhoto(req,env,photo[1]);
  else if(req.method!=='POST')res=err('Method not allowed',405);
  else if(new URL(req.url).pathname!=='/api/rooms')res=err('Not found',404);
  else {
   const d=await smallJSON(req);
   if(env.LIVEKIT_MODE==='cloud'&&String(d.action).startsWith('video-')&&origin!==cloudVideoOrigin(env))
    return new Response(JSON.stringify({error:'Video origin not allowed'}),{status:403,headers:{...cors,'Content-Type':'application/json'}});
   if(!['board-write','create-task','share-create','share-update'].includes(d.action)&&JSON.stringify(d).length>(d.action==='code-create'?14000:['teacher-login','google-login','lasting-join'].includes(d.action)?9000:CALL_SDP_ACTIONS.includes(d.action)?300000:d.action==='video-direct'?40000:d.action==='video-start'?6000:HOMEWORK_ACTIONS.includes(d.action)?homeworkBodyLimit(d.action):REMIND_ACTIONS.includes(d.action)?remindBodyLimit(d.action):CARD_ACTIONS.includes(d.action)?cardsBodyLimit(d.action):2048))throw Error('Body too large');
   // Ordinary checks are local. An explicit production probe takes no user data.
   if(d.action==='video-availability')res=json(await videoAvailability(env,
    origin==='https://mathboard.pp.ua'&&d.verify===true&&Object.keys(d).length===2));
   else if(HOMEWORK_ACTIONS.includes(d.action)){
    const denied=d.action==='homework-create'?await authorizeCreation(d,env):null;
    res=denied||await homeworkRequest(d,env,sessionConfigured(env)?await teacherIdentity(d.teacherToken,sessionSecret(env)):null,{take:planTake,give:planGive});
   }else if(PLAN_ACTIONS.includes(d.action)){
    res=await planRequest(d,env,sessionConfigured(env)?await teacherIdentity(d.teacherToken,sessionSecret(env)):null);
   }else if(REMIND_ACTIONS.includes(d.action)){
    res=await remindRequest(d,env,sessionConfigured(env)?await teacherIdentity(d.teacherToken,sessionSecret(env)):null,new URL('/api/telegram',req.url).href);
   }else if(CARD_ACTIONS.includes(d.action)){
    res=await cardsRequest(d,sessionConfigured(env)?await teacherIdentity(d.teacherToken,sessionSecret(env)):null,(id,action,data={})=>roomInternal(env,id,action,data));
   }else if(LASTING_ACTIONS.includes(d.action)){
    res=d.action==='lasting-join'?await lastingJoin(d,env):await lastingRequest(d,sessionConfigured(env)?await teacherIdentity(d.teacherToken,sessionSecret(env)):null,lastingTools(env,{authorize:async subject=>await authorizeCreation(d,env)||planBoard(env,subject)}));
   }else if(['share-create','share-list','share-read','share-update','share-state','share-delete'].includes(d.action))res=await publicationRequest(d,env);
   else if(d.action==='google-login'){
    if(req.headers.get('X-Requested-With')!=='MathBoard')res=err('Invalid authorization request',403);
    else if(!sessionConfigured(env)||!driveConfigured(env))res=err('Google unified sign-in not configured',503);
    else {try{
     const {sub,name,grant}=await unifiedGoogleGrant(env,d.code,origin,verifyGoogleCredential);
     const signed=await signTeacherSession(sub,sessionSecret(env));
     if(d.teacherToken&&await teacherIdentity(d.teacherToken,sessionSecret(env))!==signed.subject)throw Error('Google account mismatch');
     const stored=await roomInternal(env,'drive-account:'+signed.subject,'drive-unified-store',{subject:signed.subject,grant});
     if(!stored.ok)res=err('Offline Drive permission missing',stored.status);
     else {const t=await stored.json();res=json({...signed,displayName:name,accessToken:t.accessToken,expiresIn:t.expiresIn,scopes:t.scopes});}
    }catch(e){const reason=['invalid_grant','invalid_client','redirect_uri_mismatch','unauthorized_client','invalid_scope','access_denied','invalid_request','token_missing_access','google_timeout','google_network','google_redirect','drive_scope_missing','identity_missing','identity_invalid','identity_unavailable'].includes(e?.reason)?e.reason:'authorization_failed';res=json({error:'Google authorization failed',reason},['google_timeout','google_network','identity_unavailable'].includes(reason)?503:401);}}
   }else if(d.action==='google-drive-access'){
    if(!sessionConfigured(env)||!driveConfigured(env))res=err('Google unified sign-in not configured',503);
    else {const subject=await teacherIdentity(d.teacherToken,sessionSecret(env));res=subject?await roomInternal(env,'drive-account:'+subject,'drive-access',{subject}):err('Teacher sign-in required',401);}
   }else if(d.action==='account-delete'){
    if(req.headers.get('X-Requested-With')!=='MathBoard'||d.confirm!=='DELETE_ACCOUNT_DATA')res=err('Deletion confirmation required',403);
    else if(!sessionConfigured(env)||!driveConfigured(env))res=err('Google unified sign-in not configured',503);
    else{const subject=await teacherIdentity(d.teacherToken,sessionSecret(env));if(!subject)res=err('Teacher sign-in required',401);else{res=await roomInternal(env,'drive-account:'+subject,'drive-delete-account',{subject});if(res.ok&&!await homeworkWipe(env,subject))res=err('Homework deletion not confirmed',503);if(res.ok&&!await lastingWipe(subject,lastingTools(env)))res=err('Board deletion not confirmed',503);if(res.ok&&!await remindWipe(env,subject))res=err('Reminder deletion not confirmed',503);if(res.ok&&!await cardsWipe(subject,(id,action,data={})=>roomInternal(env,id,action,data)))res=err('Card progress deletion not confirmed',503);if(res.ok&&!await planWipe(env,subject))res=err('Plan deletion not confirmed',503);}}
   }else if(d.action==='teacher-login')res=await teacherLogin(d,env);
   else if(['code-create','code-join','code-revoke'].includes(d.action))res=await codeRequest(d,env);
   else if(d.action==='create'||d.action==='create-task'){
    const denied=await authorizeCreation(d,env);
    if(denied)res=denied;
    else if(d.action==='create-task'&&(!['group','individual'].includes(d.kind)||typeof d.raw!=='string'||size(d.raw)>MAX_SNAPSHOT))res=err('Invalid task',400);
    else {const id=random();res=await env.ROOMS.get(env.ROOMS.idFromName(id)).fetch('https://room.internal/create',{method:'POST',body:JSON.stringify({id,teacher:await teacherIdentity(d.teacherToken,sessionSecret(env)),...(d.action==='create-task'?{kind:d.kind,raw:d.raw}:d.mode==='demo'?{mode:'demo'}:{})})})}
   }else if(!valid(d.room)||!['join','status','alias-set','edit-request','hand-set','leave','close','rotate','board-read','board-write','image-read',...REPLAY_ACTIONS,...ARCHIVE_ACTIONS,...POLL_ACTIONS,...WORK_ACTIONS,'work-photo-read','work-photo-delete','socket-ticket','role-set','pending-reject','person-remove','person-match','exercise-list','mode-set','roam-set','lock-set','history-list','history-restore','page-set','task-submit','task-return','feedback-list','feedback-add','feedback-reply','feedback-resolve','feedback-delete','video-state','video-start','video-stop','video-admit','video-token','video-direct','video-ask',...CALL_ACTIONS].includes(d.action))res=err('Invalid room request');
   else res=await env.ROOMS.get(env.ROOMS.idFromName(d.room)).fetch('https://room.internal/'+d.action,{method:'POST',body:JSON.stringify({token:d.token,...(d.action==='board-read'?{known:d.known,packed:d.packed===true}:d.action==='image-read'?{ref:d.ref}:PHOTO_ACTIONS.includes(d.action)?{photo:d.photo}:REPLAY_ACTIONS.includes(d.action)?{id:d.id,part:d.part}:ARCHIVE_ACTIONS.includes(d.action)?{id:d.id,base:d.base,pages:d.pages,packed:d.packed===true}:WORK_ACTIONS.includes(d.action)?{key:d.key,id:d.id}:POLL_ACTIONS.includes(d.action)?{id:d.id,size:d.size,answer:d.answer,right:d.right}:d.action==='board-write'?{base:d.base,raw:d.raw,merge:d.merge===true,packed:d.packed===true,presenterPage:d.presenterPage,view:d.view}:d.action==='alias-set'||d.action==='edit-request'?{id:d.id,alias:d.alias,requested:d.requested}:d.action==='role-set'?{id:d.id,role:d.role,writeNow:d.writeNow===true}:['pending-reject','person-remove'].includes(d.action)?{id:d.id}:d.action==='person-match'?{pairs:d.pairs}:d.action==='hand-set'?{id:d.id,raised:d.raised}:d.action==='mode-set'?{mode:d.mode}:d.action==='roam-set'?{allowed:d.allowed}:d.action==='lock-set'?{id:d.id,locked:d.locked,base:d.base}:d.action==='history-restore'?{base:d.base,revision:d.revision,packed:d.packed===true}:d.action==='page-set'?{base:d.base,page:d.page,view:d.view,by:d.by}:['task-submit','task-return'].includes(d.action)?{base:d.base}:d.action==='feedback-add'?{base:d.base,id:d.id,text:d.text}:d.action==='feedback-reply'?{thread:d.thread,text:d.text}:d.action==='feedback-resolve'?{thread:d.thread,resolved:d.resolved}:d.action==='feedback-delete'?{thread:d.thread}:d.action==='video-admit'?{id:d.id,allowed:d.allowed,generation:d.generation}:['video-stop','video-token','video-ask'].includes(d.action)?{generation:d.generation}:CALL_ACTIONS.includes(d.action)?callFields(d.action,d):d.action==='video-direct'?directFields(d):d.action==='video-start'?{provider:d.provider,direct:d.direct,admit:d.admit}:d.action==='video-state'?{attempt:d.attempt,received:d.received}:{})})});
   if(WORK_ACTIONS.includes(d.action)&&res.ok)res=await handedFollow(env,await res.json(),(id,action,data)=>roomInternal(env,id,action,data));
   // A lasting link is also kept in the teacher's list, so it is replaced there and not by the room.
   if(d.action==='rotate'&&res.ok){const answer=await res.json();res=answer.lasting?await lastingRenew(answer.lasting.subject,answer.lasting.sid,lastingTools(env)):json(answer);}
  }
 }catch{res=err('Request failed',400)}
 const headers=new Headers(res.headers);for(const [k,v] of Object.entries(cors))headers.set(k,v);return new Response(res.body,{status:res.status,headers});
}};
// A line on its way to the board. Only known fields with sane values are passed on.
const INK_TYPES=['pen','marker','eraser','line','arrow'];
function inkPiece(d){
 if(!Number.isSafeInteger(d.n)||d.n<1||!Number.isInteger(d.page)||d.page<0||d.page>=100||!INK_TYPES.includes(d.t))return null;
 if(typeof d.color!=='string'||!/^#[0-9a-f]{6}$/i.test(d.color)||!Number.isFinite(d.size)||d.size<=0||d.size>400)return null;
 if(!Number.isInteger(d.from)||d.from<0||d.from>1e5||!Array.isArray(d.p)||d.p.length>400||d.p.length%2||!d.p.every(v=>Number.isSafeInteger(v)&&Math.abs(v)<=4e8))return null;
 return {n:d.n,page:d.page,t:d.t,color:d.color,size:d.size,from:d.from,p:d.p,...(d.dash===true?{dash:true}:{}),...(d.infinite===true?{infinite:true}:{}),...(d.end===true?{end:true}:{})};
}
// Text while it is being typed. Styles come as runs: a length and the look of that part.
function inkLook(v){
 if(!v||typeof v!=='object')return null;
 const out={};
 if(typeof v.color==='string'&&/^#[0-9a-f]{6}$/i.test(v.color))out.color=v.color;
 if(Number.isFinite(v.fs)&&v.fs>=6&&v.fs<=400)out.fs=v.fs;
 if(typeof v.ff==='string'&&/^px [\w "',-]{1,80}$/.test(v.ff))out.ff=v.ff;
 for(const k of ['b','i','u','s'])if(v[k])out[k]=1;
 return out;
}
function inkText(d){
 const at=v=>Number.isFinite(v)&&Math.abs(v)<=1e7,look=inkLook(d.look);
 if(!Number.isInteger(d.page)||d.page<0||d.page>=100||!at(d.x)||!at(d.y)||typeof d.text!=='string'||!look?.color||!look.fs)return null;
 const runs=d.runs;
 if(runs!==undefined&&(!Array.isArray(runs)||runs.length>60||!runs.every(r=>Array.isArray(r)&&Number.isInteger(r[0])&&r[0]>0&&r[0]<=4096)))return null;
 return {n:d.n,page:d.page,x:d.x,y:d.y,text:d.text,look,...(runs?{runs:runs.map(r=>[r[0],inkLook(r[1])])}:{}),
  ...(Number.isFinite(d.width)&&d.width>0&&d.width<=1e6?{width:d.width}:{}),...(Number.isSafeInteger(d.edits)?{edits:d.edits}:{}),...(d.end===true?{end:true}:{})};
}
// The point of a trigonometric circle while it is being dragged: which circle and its angle.
function inkTurn(d){
 if(!Number.isInteger(d.page)||d.page<0||d.page>=100||!Number.isSafeInteger(d.item)||d.item<1||!Number.isInteger(d.deg)||d.deg<0||d.deg>=360)return null;
 return {n:d.n,page:d.page,item:d.item,deg:d.deg};
}
export class Room {
 constructor(ctx,env){this.ctx=ctx;this.env=env;this.storage=ctx.storage;this.replays=new ReplayStore(ctx.storage,{squeeze,expand});this.boards=new BoardStore(ctx.storage,()=>this.replays.photos(),()=>archivePhotos(ctx.storage));this.requestBudget=new Map();this.codeBudget={at:0,count:0}}
 async saveBoard(board,raw,s,member,now,kind,puts={}){
  await this.boards.spill(puts);
  const old=board.revision&&s.permanent?await this.boards.content(board):null,gone=[];
  const next=await this.boards.next(board,raw,member,now,kind);
  // The course of the lesson is an addition: whatever happens to it, the board itself is saved.
  if(old!==null&&ReplayStore.watched(s,now)){
   const prior=structuredClone(s.replay),extra={};
   try{
    const teacher=s.members.some(m=>m.role==='owner'&&(m===member||now-m.seen<LIVE));
    gone.push(...await this.replays.record(s,{from:board.revision,to:next.board.revision,before:veil(old),after:veil(raw),now,teacher},extra));
    Object.assign(puts,extra);
   }catch{if(prior===undefined)delete s.replay;else s.replay=prior}
  }
  await this.storage.put({...puts,...next.puts,room:s});next.done();
  for(const row of gone)await this.replays.erase(row);
  return next.board;
 }
 // A lesson is read in parts, so the plan of the teacher is remembered for a few minutes.
 async allReplays(s,now){
  if(!(this.replayPlan?.until>now))this.replayPlan={until:now+300000,all:await planReplay(this.env,s.lasting.subject)};
  return this.replayPlan.all;
 }
 // Best-effort per-member HTTP token bucket. No durable writes for counters.
 // Instance eviction resets it; edge-level protection is still required before public use.
 allowMember(id,now,members){
  if(this.requestBudget.size>=LIMIT){const active=new Set(members.map(m=>m.id));for(const k of this.requestBudget.keys())if(!active.has(k))this.requestBudget.delete(k)}
  const prev=this.requestBudget.get(id)||{tokens:80,at:now};const tokens=Math.min(80,prev.tokens+Math.max(0,now-prev.at)*.01);
  this.requestBudget.set(id,{tokens:Math.max(0,tokens-(tokens>=1?1:0)),at:now});return tokens>=1;
 }
 sockets(){return this.ctx.getWebSockets?.()||[]}
 // Every pupil asks for the same version, so it is prepared once.
 veiled(raw){if(this.veil?.raw!==raw)this.veil={raw,out:veil(raw)};return this.veil.out}
 // What the teacher does on a closed page, or on one the room does not know yet, is not shown live.
 async concealed(page){const board=await this.boards.read();return !!board.closed?.length&&(page>=board.pages||board.closed.includes(page))}
 broadcast(data,exclude,ownerAlias=''){
  const raw=JSON.stringify(data),privateCursor=ownerAlias&&JSON.stringify({...data,alias:ownerAlias});
  for(const ws of this.sockets())if(ws!==exclude)try{
   ws.send(privateCursor&&ws.deserializeAttachment()?.owner===true?privateCursor:raw);
  }catch{}
 }
 // Where a pupil is looking is told to the teacher alone.
 sendPlace(a,to){
  const place=JSON.stringify({type:'place',id:a.id,...(a.place?{label:a.label,alias:a.alias,...a.place}:{gone:true})});
  for(const ws of to?[to]:this.sockets())try{if(ws.deserializeAttachment()?.owner===true)ws.send(place)}catch{}
 }
 // Everyone receives their own view of a vote, so a class of phones answers without extra requests.
 sendPoll(s,ownerOnly){
  for(const ws of this.sockets())try{
   const m=s.members.find(x=>x.id===ws.deserializeAttachment()?.id);
   if(m&&(!ownerOnly||m.role==='owner'))ws.send(JSON.stringify({type:'poll',poll:pollView(s,m)}));
  }catch{}
 }
 closeSockets(id){for(const ws of this.sockets()){const a=ws.deserializeAttachment();if(!id||a?.id===id){try{ws.close(1008,'Room disconnected')}catch{}}}}
 async socket(req){return this.ctx.blockConcurrencyWhile(async()=>{
  const protocols=(req.headers.get('Sec-WebSocket-Protocol')||'').split(',').map(x=>x.trim());
  const ticket=protocols.find(x=>/^ticket\.[a-f0-9]{64}$/.test(x))?.slice(7);
  if(!ticket||!protocols.includes('mb-room-v1')||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return err('Invalid socket request',403);
  const s=await this.storage.get('room'),now=Date.now();if(!s||now>=s.expires)return err('Room unavailable',410);
  const h=await hash(ticket),m=s.members.find(x=>x.ticket===h&&x.ticketUntil>now&&(x.role==='owner'||now-x.seen<600000));
  if(!m)return err('Socket ticket invalid',403);
  delete m.ticket;delete m.ticketUntil;m.seen=now;await this.storage.put('room',s);
  this.closeSockets(m.id);
  if(this.sockets().filter(ws=>ws.readyState===1).length>=LIMIT)return err('Socket limit',409);
  const [client,server]=Object.values(new WebSocketPair());this.ctx.acceptWebSocket(server);
  server.serializeAttachment({id:m.id,label:m.label,alias:m.alias||'',owner:m.role==='owner',expires:s.expires,last:0});
  const board=await this.boards.read();server.send(JSON.stringify({type:'ready',id:m.id,revision:board?.revision||0,ink:true,inkText:true,inkTurn:true,place:true}));
  if(m.role==='owner')for(const ws of this.sockets()){const other=ws.deserializeAttachment();if(ws.readyState===1&&other?.place)this.sendPlace(other,server)}
  return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':'mb-room-v1'}});
 })}
 async webSocketMessage(ws,message){return this.ctx.blockConcurrencyWhile(async()=>{
  const a=ws.deserializeAttachment(),now=Date.now();if(ws.readyState!==1)return;if(!a||now>=a.expires){ws.close(1008,'Room expired');return}
  if(typeof message!=='string'||message.length>(message.startsWith('{"type":"ink')?4096:256)){ws.close(1008,'Invalid message');return}
  let d;try{d=JSON.parse(message)}catch{return}if(!d||typeof d!=='object')return;
  if(d.type==='ping'){if(now-(a.ping||0)<5000)return;a.ping=now;ws.serializeAttachment(a);ws.send('{"type":"pong"}');return}
  // Live motion is transient. Only the settled view is saved by page-set.
  if(d.type==='presenter-view'){
   if(!a.owner||now-(a.viewAt||0)<125||!Number.isSafeInteger(d.revision)||d.revision<1||!Number.isInteger(d.page))return;
   const view=presentationRect(d.view);if(!view)return;
   a.viewAt=now;ws.serializeAttachment(a);
   const s=await this.storage.get('room');
   if(!s||!sharedView(s)||(s.presenterPage||0)!==d.page||!s.members.some(m=>m.id===a.id&&m.role==='owner'))return;
   this.broadcast({type:'presenter-view',page:d.page,revision:d.revision,view},ws);
   return;
  }
  // The page and the visible part of it on a pupil's screen. Only the last one is kept, with the socket itself.
  if(d.type==='place'){
   const tokens=Math.min(5,(a.places??5)+Math.max(0,now-(a.placeAt||now))*.001);if(a.owner||tokens<1)return;
   a.places=tokens-1;a.placeAt=now;
   const view=d.follow===true?null:presentationRect(d.view);
   if(d.follow===true)a.place={follow:true};
   else if(view&&Number.isInteger(d.page)&&d.page>=0&&d.page<100)a.place={page:d.page,view};
   else return;
   const member=(await this.storage.get('room'))?.members.find(m=>m.id===a.id);
   if(!member||member.role==='pending')return;
   ws.serializeAttachment(a);this.sendPlace(a);return;
  }
  // A line being written is passed on and never stored; board-write saves it once it is finished.
  if(['ink','ink-text','ink-turn','ink-cancel','ink-saved'].includes(d.type)){
   const tokens=Math.min(40,(a.ink??40)+Math.max(0,now-(a.inkAt||now))*.02);if(tokens<1)return;
   a.ink=tokens-1;a.inkAt=now;ws.serializeAttachment(a);
   if(!Number.isSafeInteger(d.n)||d.n<1)return;
   if(d.type==='ink-cancel'){this.broadcast({type:'ink-cancel',id:a.id,n:d.n},ws);return}
   if(d.type==='ink-saved'){if(Number.isSafeInteger(d.revision)&&d.revision>=0)this.broadcast({type:'ink-saved',id:a.id,n:d.n,revision:d.revision},ws);return}
   const piece=d.type==='ink'?inkPiece(d):d.type==='ink-turn'?inkTurn(d):inkText(d);if(!piece)return;
   const s=await this.storage.get('room'),m=s?.members.find(x=>x.id===a.id);
   if(!m||m.role==='pending'||!mayWrite(s,m))return;
   if(a.owner&&await this.concealed(piece.page))return;
   // The tip of the line moves the cursor too, so writing costs no extra messages.
   this.broadcast({type:d.type,id:a.id,...piece,...(a.owner?{owner:true}:{}),...(d.cursor===true?{label:a.label}:{})},ws,d.cursor===true?a.alias:'');
   return;
  }
  // The teacher's video: which one, its time and whether it plays. Passed on and never stored.
  if(d.type==='video'){
   if(!a.owner||d.close!==true&&now-(a.videoAt||0)<100||![d.item,d.n].every(v=>Number.isSafeInteger(v)&&v>0)||!Number.isInteger(d.page)||d.page<0||d.page>=100||typeof d.v!=='string'||!/^[\w-]{11}$/.test(d.v))return;
   const about={type:'video',item:d.item,n:d.n,page:d.page,v:d.v};
   if(d.close!==true&&!(Number.isFinite(d.at)&&d.at>=0&&d.at<=1e6))return;
   if(await this.concealed(d.page))return;
   if(d.close!==true){a.videoAt=now;ws.serializeAttachment(a)}
   this.broadcast(d.close===true?{...about,close:true}:{...about,at:d.at,play:d.play===true},ws);return;
  }
  if(d.type!=='cursor'||now-a.last<100)return;
  const validPage=Number.isInteger(d.page)&&d.page>=0&&d.page<100;
  if(d.hide!==true&&(!validPage||!Number.isSafeInteger(d.revision)||d.revision<0||!Number.isFinite(d.x)||!Number.isFinite(d.y)||Math.abs(d.x)>1e7||Math.abs(d.y)>1e7))return;
  a.last=now;ws.serializeAttachment(a);
  if(d.hide===true||a.owner&&await this.concealed(d.page))this.broadcast({type:'cursor-hide',id:a.id},ws);
  else this.broadcast({type:'cursor',id:a.id,label:a.label,page:d.page,revision:d.revision,x:d.x,y:d.y},ws,a.alias);
 })}
 webSocketClose(ws){const a=ws.deserializeAttachment();if(a&&!this.sockets().some(other=>other!==ws&&other.readyState===1&&other.deserializeAttachment()?.id===a.id)){this.broadcast({type:'cursor-hide',id:a.id},ws);this.broadcast({type:'ink-cancel',id:a.id,n:0},ws);if(a.place)this.sendPlace({id:a.id})}try{ws.close()}catch{}}
 webSocketError(ws){this.webSocketClose(ws)}
 async alarm(){
  if(await remindAlarm(this.storage,this.env,fn=>this.ctx.blockConcurrencyWhile(fn)))return;
  // Results of mock exams leave outside of the lock. A failed one stays marked as unsent for the next alarm.
  const results=await this.ctx.blockConcurrencyWhile(()=>homeworkAlarm(this.storage));
  if(results){
   const sent=[];let failed=false;
   for(const r of results)try{if((await homeworkPush(this.env,r.data)).status>=500)throw Error('Result not stored');sent.push(r.work)}catch{failed=true}
   if(results.length)await this.ctx.blockConcurrencyWhile(async()=>{await homeworkSent(this.storage,sent);if(failed)await this.storage.setAlarm(Date.now()+30000)});
   return;
  }
  await this.ctx.blockConcurrencyWhile(async()=>{const budget=await this.storage.get('teacher-budget');if(budget){if(Date.now()<budget.until){await this.storage.setAlarm(budget.until);return}await this.storage.deleteAll();await this.storage.deleteAlarm();return}const code=await this.storage.get('lesson-code');if(code){if(Date.now()<code.expires){await this.storage.setAlarm(code.expires);return}await this.storage.deleteAll();await this.storage.deleteAlarm();return}const s=await this.storage.get('room');
  // The only alarm of a lasting board ends a video call that somebody forgot to stop.
  if(s?.permanent){if(s.video){try{await closeVideo(this.storage,s,this.env);this.broadcast({type:'policy'})}catch{await this.storage.setAlarm(Date.now()+30000)}}return}
  if(s&&Date.now()<s.expires){await this.storage.setAlarm(s.expires);return}if(s?.video){try{await closeVideo(this.storage,s,this.env)}catch{await this.storage.setAlarm(Date.now()+30000);return}}this.closeSockets();await this.storage.deleteAll();await this.storage.deleteAlarm()})}
 
 async lessonCode(action,d){
  return this.ctx.blockConcurrencyWhile(async()=>{
   const now=Date.now(),stored=await this.storage.get('lesson-code');
   if(action==='code-store'){
    if(stored)return d.permanent===true&&stored.permanent&&stored.entries[0].room===d.entries?.[0]?.room?json({created:true}):err('Code collision',409);
    const permanent=d.permanent===true&&d.expires===PERMANENT;
    if(!Array.isArray(d.entries)||!d.entries.length||d.entries.length>40||!valid(d.revoke)||!Number.isFinite(d.expires)||d.expires<=now||!permanent&&d.expires>now+CODE_TTL)return err('Invalid code');
    if(!permanent)await this.storage.setAlarm(d.expires);await this.storage.put('lesson-code',{entries:d.entries,expires:d.expires,...(permanent?{permanent}:{}),revoke:d.revoke,openView:d.openView===true&&d.entries.length===1,next:0});return json({created:true},201);
   }
   if(!stored||now>=stored.expires)return err('Code invalid or expired',403);
   if(action==='code-remove'){
    if(!valid(d.revoke)||await hash(d.revoke)!==stored.revoke)return err('Access denied',403);
    await this.storage.deleteAll();await this.storage.deleteAlarm();return json({revoked:true});
   }
   // Cap bursts for a known code. Public deployment also needs edge-level IP/rate protection.
   if(now-this.codeBudget.at>=60000)this.codeBudget={at:now,count:0};
   if(this.codeBudget.count>=80)return err('Too many requests',429);this.codeBudget.count++;
   for(let i=0;i<stored.entries.length;i++){
    const index=(stored.next+i)%stored.entries.length,r=stored.entries[index];
    if(now>=r.expires)continue;
    if(stored.permanent){const answer=await roomInternal(this.env,r.room,'lasting-enter',{token:r.invite,person:d.person,key:d.key});return [403,410].includes(answer.status)?err('Code invalid',403):answer;}
    if(d.lasting)return err('Code invalid',403);
    const response=await roomInternal(this.env,r.room,stored.openView?'join':'join-code',{token:r.invite});
    if(response.ok){stored.next=(index+1)%stored.entries.length;await this.storage.put('lesson-code',stored);return response}
    if(![403,409,410].includes(response.status))return err('Join unavailable',503);
   }
   return err('No available room',409);
  });
 }

 // Requests of a trial call reach the media service outside of the lock, see callAction.
 async call(action,d){
  const answer=await callAction(action,d,trialConfig(this.env),fn=>this.ctx.blockConcurrencyWhile(async()=>{
   const now=Date.now(),s=await this.storage.get('room');
   if(!s||now>=s.expires)return {error:'Room unavailable',status:410};
   const h=valid(d.token)&&await hash(d.token),member=h&&s.members.find(m=>m.auth===h);
   if(!member||member.role==='pending')return {error:'Access denied',status:403};
   if(action!=='video-leave'&&!this.allowMember(member.id,now,s.members))return {error:'Too many requests',status:429};
   member.seen=now;
   return fn(s,member,{now,save:()=>this.storage.put('room',s),tell:()=>this.broadcast({type:'call'})});
  }));
  return answer.error?err(answer.error,answer.status):json(answer);
 }
 async fetch(req){let action=new URL(req.url).pathname.slice(1),d;if(action==='socket')return this.socket(req);
  if(action==='packed'){
   try{d=JSON.parse(await expand(new Uint8Array(await req.arrayBuffer()),MAX_BOARD*3))}catch{return err('Request failed')}
   if(!d||!['board-write','image-put','work-photo-put'].includes(d.action))return err('Invalid room request');
   action=d.action;
  }else d=await req.json();
  if(CALL_ACTIONS.includes(action))return this.call(action,d);
  if(action.startsWith('remind-'))return this.ctx.blockConcurrencyWhile(()=>remindStorage(this.storage,action,d));
  if(action.startsWith('cards-')&&action!=='cards-member')return this.ctx.blockConcurrencyWhile(()=>cardsStorage(this.storage,action,d,id=>this.allowMember(id,Date.now(),[{id}])));
  if(action.startsWith('limit-'))return this.ctx.blockConcurrencyWhile(()=>limitStorage(this.storage,action,d));
  if(action.startsWith('homework-'))return this.ctx.blockConcurrencyWhile(()=>homeworkStorage(this.storage,action,d,id=>this.allowMember(id,Date.now(),[{id}])));if(['share-create','share-list','share-read','share-update','share-state','share-delete'].includes(action))return this.ctx.blockConcurrencyWhile(()=>publicationStorage(this.storage,action,d));if(['drive-unified-store','drive-access','drive-delete-account'].includes(action))return this.ctx.blockConcurrencyWhile(()=>driveAccount(this.storage,this.env,action,d,verifyGoogleCredential));if(action==='teacher-budget')return this.ctx.blockConcurrencyWhile(async()=>{const now=Date.now();let b=await this.storage.get('teacher-budget');if(!b||now>=b.until)b={until:now+TEACHER_WINDOW,count:0};if(b.count>=TEACHER_LIMIT)return err('Teacher creation limit',429);b.count++;await this.storage.put('teacher-budget',b);await this.storage.setAlarm(b.until);return json({allowed:true});});if(['code-store','code-enter','code-remove'].includes(action))return this.lessonCode(action,d);if(action.startsWith('lasting-row-'))return this.ctx.blockConcurrencyWhile(()=>lastingStorage(this.storage,action,d));return this.ctx.blockConcurrencyWhile(async()=>{
  const now=Date.now();let s=await this.storage.get('room');
  if(action==='create'){
   if(s)return err('Room exists',409);
   if(d.kind!==undefined){if(!['group','individual'].includes(d.kind)||typeof d.raw!=='string'||size(d.raw)>MAX_SNAPSHOT)return err('Invalid task');try{validateBoard(d.raw)}catch{return err('Invalid lesson')}}
   const owner=random(),invite=random();s={kind:d.kind||'standard',id:d.id,...(d.teacher?{teacher:d.teacher}:{}),expires:now+TTL,invite:await hash(invite),seq:1,mode:!d.kind&&d.mode==='demo'?'demo':'edit',locks:[],members:[{id:random(),auth:await hash(owner),label:'Власник',role:'owner',seen:now}]};
   await this.storage.setAlarm(s.expires);
   if(d.kind){const puts={},raw=await this.boards.shared(d.raw,puts);await this.saveBoard({revision:0},raw,s,s.members[0],now,'edit',puts);}
   else await this.storage.put('room',s);return json({room:s.id,token:owner,invite,role:'owner',kind:s.kind,mode:s.mode,expires:s.expires},201);
  }
  // Internal only: create the lasting room once, later calls just confirm its current invitation.
  if(action==='lasting-store'){
   const invite=await hash(d.invite);
   if(s){
    if(!s.permanent||s.lasting.subject!==d.subject)return err('Room exists',409);
    if(s.invite!==invite){s.invite=invite;await this.storage.put('room',s);}
    return json({ready:true});
   }
   // Writing together is the point of this board, so a call does not turn it into a demonstration.
   s={kind:'standard',id:d.id,permanent:true,lasting:{subject:d.subject,sid:d.sid},expires:PERMANENT,invite,seq:1,mode:'edit',modeSelected:true,locks:[],members:[{id:random(),auth:await hash(d.token),label:'Власник',role:'owner',seen:now}]};
   await this.saveBoard({revision:0},BLANK_BOARD,s,s.members[0],now,'edit');
   return json({ready:true},201);
  }
  if(!s||now>=s.expires)return err('Room unavailable',410);
  if(!valid(d.token))return err('Invalid access token',403);
  const h=await hash(d.token);
  // Remove inactive guests; owner remains until expiry/close. An expired guest can rejoin.
  for(const m of s.members)if(m.role!=='owner'&&now-m.seen>=600000&&!s.video?.members?.[m.id]?.allowed)this.closeSockets(m.id);s.members=s.members.filter(m=>m.role==='owner'||now-m.seen<10*60*1000||s.video?.members?.[m.id]?.allowed);
  if(action==='lasting-enter'){
   if(!s.permanent||h!==s.invite)return err('Invitation invalid',403);
   const found=await lastingPerson(s,d,now,{random,hash});
   if(!found)return json({error:'Sign in required',room:s.id},401);
   if(found.full)return err('Too many people',429);
   const {person,key}=found;
   // A reload must not leave a second request or an abandoned seat of the same person.
   s.members=s.members.filter(m=>m.person!==person.id||m.role!=='pending'&&(now-m.seen<LIVE||s.video?.members?.[m.id]));
   if(s.members.length>=LIMIT)return err('Room full',409);
   const token=random(),role=person.approved?person.role:'pending',label='Учасник '+freeNumber(s);
   const entered={id:random(),auth:await hash(token),person:person.id,alias:person.name,label,role,seen:now,...(person.writeDuring?{writeDuring:person.writeDuring}:{})};s.members.push(entered);
   if(person.approved&&s.video&&!s.video.stopping&&role!=='owner')admit(s.video,entered);
   await this.storage.put('room',s);this.broadcast({type:'policy'});
   return json({room:s.id,token,key,role,myLabel:label,myAlias:person.name,kind:'standard',permanent:true,expires:s.expires});
  }
  // The invitation of a lasting board is not a pass.
  if(s.permanent&&['join','join-code'].includes(action))return err('Sign in required',403);
  if(action==='join'||action==='join-code'){
   if(h!==s.invite)return err('Invitation invalid',403);
   if(s.members.length>=(s.kind==='individual'?2:LIMIT))return err('Room full',409);
   const token=random(),role=action==='join-code'?'pending':'viewer',label='Учасник '+s.seq++;s.members.push({id:random(),auth:await hash(token),label,role,seen:now});await this.storage.put('room',s);this.broadcast({type:'policy'});return json({room:s.id,token,role,myLabel:label,kind:s.kind||'standard',expires:s.expires});
  }
  const member=s.members.find(m=>m.auth===h);if(!member)return err('Access denied',403);
  if(!['leave','close'].includes(action)&&!this.allowMember(member.id,now,s.members))return json({error:'Too many requests'},429);
  if(action==='alias-set'||action==='edit-request'){
   // A pupil names themselves, and the teacher may rename a pupil. Never replace the stable number.
   const byOwner=member.role==='owner',named=byOwner&&action==='alias-set'?s.members.find(m=>m.id===d.id&&m.role!=='owner'&&m.role!=='pending'):member;
   if(byOwner&&action!=='alias-set')return err('Participants only',403);
   if(!named)return err('Invalid participant',400);
   if(typeof d.alias!=='string'||d.alias.length>64)return err('Invalid alias',400);
   const alias=d.alias.normalize('NFC').trim().replace(/ +/gu,' ');
   if(alias.length>24||alias&&!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’ʼ'–-]*$/u.test(alias))return err('Invalid alias',400);
   if(action==='edit-request'){
    if(member.role==='pending'||typeof d.requested!=='boolean')return err('Join first',403);
    if(d.requested&&mayWrite(s,member))return err('Already editing',409);
    member.requested=d.requested;
   }
   const person=named.person&&s.people?.find(p=>p.id===named.person);
   if(person&&action==='alias-set'){if(!person.approved||!alias)return err('Invalid alias',400);person.name=alias;}
   // On a lasting board one person may be here from two devices.
   const same=s.members.filter(m=>m===named||action==='alias-set'&&named.person&&m.person===named.person).filter(m=>alias!==(m.alias||''));
   for(const m of same)m.alias=alias;
   member.seen=now;
   await this.storage.put('room',s);
   // Keep server-assigned cursor identities current without a storage read per movement.
   if(same.length)for(const ws of this.sockets()){
    const attached=ws.deserializeAttachment();
    if(same.some(m=>m.id===attached?.id)){ws.serializeAttachment({...attached,alias});if(attached.place)this.sendPlace({...attached,alias})}
   }
   this.broadcast({type:'policy'});
   return json(byOwner?{id:named.id,alias}:personalLabel(member));
  }
  if(member.role==='pending'&&!['status','leave'].includes(action))return err('Approval required',423);
  if(member.role==='pending'&&action==='status'){member.seen=now;await this.storage.put('room',s);return json({room:s.id,kind:s.kind,expires:s.expires,role:'pending',canEdit:false,...personalLabel(member),members:[]});}
  if(['video-state','video-start','video-stop','video-admit','video-token','video-direct','video-ask'].includes(action)){
   const before=boardDemonstration(s),teacher=s.lasting?.subject||s.teacher;
   // The minutes of the server are asked about only before a call. What has begun goes on.
   const tight=action==='video-start'&&member.role==='owner'&&!s.video&&d.provider!=='cloudflare'&&teacher?await planCall(this.env,teacher):null;
   member.seen=now;await this.storage.put('room',s);
   const response=await videoAction(this.storage,s,member,action,d,this.env,now,
    m=>({canEdit:mayWrite(s,m),requested:wantsEdit(s,m),online:now-m.seen<LIVE}),tight&&await tight.json());
   // Every open panel follows the call at once, and every board its invitation.
   if(action!=='video-state')this.broadcast({type:'call'});
   if(response.ok&&action==='video-start'&&s.permanent)await this.storage.setAlarm(now+TTL);
   if(response.ok&&before!==boardDemonstration(s)){
    if(!boardDemonstration(s)){
     endExceptions(s);
     await this.storage.put('room',s);
    }
   }
   if(response.ok&&['video-start','video-stop','video-admit','video-ask'].includes(action))this.broadcast({type:'policy'});
   return response;
  }
  // A pupil raises or lowers their own hand; the teacher can only lower one.
  if(action==='hand-set'){
   if(typeof d.raised!=='boolean')return err('Invalid hand',400);
   const owner=member.role==='owner',target=owner?s.members.find(m=>m.id===d.id):member;
   if(owner&&d.raised)return err('Participants only',403);
   if(!target)return err('Participant unavailable',409);
   if(!!target.hand!==d.raised){if(d.raised)target.hand=now;else delete target.hand;}
   member.seen=now;await this.storage.put('room',s);this.broadcast({type:'policy'});return json(policy(s,member));
  }
  if(POLL_ACTIONS.includes(action)){
   const done=pollChange(s,member,action,d,now);if(done instanceof Response)return done;
   member.seen=now;await this.storage.put('room',s);this.sendPoll(s,done.silent);return json({poll:pollView(s,member,now)});
  }
  // Internal only: whose flash cards these are. The browser gets just the key of its own progress.
  if(action==='cards-member'){
   if(!s.permanent)return err('Not a lasting board',409);
   if(member.role==='owner'||!member.person)return err('Participants only',403);
   return json({...s.lasting,person:member.person,name:member.alias||member.label});
  }
  // Homework done: the pupil hands it in, the teacher marks it as seen.
  if(WORK_ACTIONS.includes(action)){
   const done=handedChange(s,member,action,d,action==='work-submit'?await this.boards.content(await this.boards.read()):'',now,random,action==='work-submit'&&member.person?await tasksWrong(this.storage,member.person):undefined);if(done.error)return done.error;
   member.seen=now;await this.storage.put('room',s);this.broadcast({type:'policy'});
   return json({...policy(s,member),...(done.push?{push:done.push}:{})});
  }
  if(PHOTO_ACTIONS.includes(action)){
   const done=await workPhoto(this.storage,s,member,action,d,action==='work-photo-put'?await this.boards.content(await this.boards.read()):'',now,random);if(done.answer)return done.answer;
   this.broadcast({type:'policy'});return json({...policy(s,member),...done.change});
  }
  if(action==='code-check'){if(member.role!=='owner'||!valid(d.invite)||await hash(d.invite)!==s.invite)return err('Access denied',403);return json({expires:s.expires});}
  if(action==='pending-reject'){if(member.role!=='owner')return err('Owner only',403);const target=s.members.find(m=>m.id===d.id&&m.role==='pending');if(!target)return err('Request unavailable',409);if(target.person)s.people=s.people.filter(p=>p.id!==target.person);s.members=s.members.filter(m=>m!==target&&!(target.person&&m.person===target.person));await this.storage.put('room',s);this.broadcast({type:'policy'});return json({removed:true});}
  if(action==='exercise-list')return member.role==='owner'&&s.permanent?exerciseList(this.storage,s):err('Owner only',403);
  if(action==='person-match'){
   if(member.role!=='owner'||!s.permanent)return err('Owner only',403);
   if(!lastingMatch(s,d.pairs))return err('Invalid pupils');
   await this.storage.put('room',s);return json({matched:true});
  }
  // Takes the board away from one person on all their devices. A new visit needs the teacher's consent again.
  if(action==='person-remove'){
   if(member.role!=='owner'||!s.permanent)return err('Owner only',403);
   if(!s.people?.some(p=>p.id===d.id))return err('Participant unavailable',409);
   s.people=s.people.filter(p=>p.id!==d.id);delete s.poll?.answers[d.id];const photos=handedForget(s,d.id);await this.storage.put('room',s);await exercisesForget(this.storage,d.id);for(const key of photos)await this.storage.delete(key);
   for(const m of s.members.filter(m=>m.person===d.id)){
    if(s.video?.members?.[m.id]){try{await leaveVideo(this.storage,s,m,this.env)}catch{/* The meeting is already marked as stopping, so nobody keeps the call. */}}
    this.closeSockets(m.id);s.members=s.members.filter(x=>x!==m);
   }
   await this.storage.put('room',s);this.broadcast({type:'policy'});return json({removed:true});
  }
  if(action==='socket-ticket'){const ticket=random();member.ticket=await hash(ticket);member.ticketUntil=now+30000;member.seen=now;await this.storage.put('room',s);return json({ticket});}
  // Feedback belongs to the room, not to the lesson or its revision history.
  if(['feedback-list','feedback-add','feedback-reply','feedback-resolve','feedback-delete'].includes(action)){
   const board=await this.boards.read(), threads=await this.storage.get('feedback')||[];
   if(!board.revision)return err('No published lesson',409);
   const owner=member.role==='owner',hidden=owner||!board.closed?.length&&!board.hides?new Set():hiddenFrom(await this.boards.content(board));
   const result=()=>json({revision:board.revision,threads:threads.filter(t=>!hidden.has(t.objectId))});
   if(action==='feedback-list')return result();
   if(action==='feedback-reply'){if(!owner&&!(roleOf(member)==='editor'&&policy(s,member).canEdit))return err('Editor only',403);}
   else if(!owner)return err('Owner only',403);
   const text=typeof d.text==='string'?d.text.trim():'';
   if(['feedback-add','feedback-reply'].includes(action)&&(!text||text.length>400||/[\u0000-\u0008\u000B-\u001F\u007F]/.test(text)))return err('Invalid feedback text',400);
   if(action==='feedback-add'){
    if(!Number.isSafeInteger(d.base)||d.base!==board.revision)return err('Revision conflict',409);
    if(!Number.isSafeInteger(d.id))return err('Invalid object');
    const target=objectMap(await this.boards.content(board)).get(d.id);if(!target)return err('Invalid object');
    if(threads.length>=24)return err('Feedback limit',409);
    threads.push({id:random(),objectId:d.id,page:target.page,objectType:target.o.type,revision:board.revision,text,by:member.label,at:now,resolved:false,replies:[]});
   }else{
    if(!valid(d.thread))return err('Invalid feedback');const i=threads.findIndex(t=>t.id===d.thread&&!hidden.has(t.objectId));if(i<0)return err('Feedback unavailable',409);const thread=threads[i];
    if(action==='feedback-reply'){if(thread.resolved||thread.replies.length>=8)return err('Feedback closed or full',409);thread.replies.push({text,by:member.label,at:now});}
    else if(action==='feedback-resolve'){if(typeof d.resolved!=='boolean')return err('Invalid status');thread.resolved=d.resolved;}
    else threads.splice(i,1);
   }
   if(size(JSON.stringify(threads))>96*1024)return err('Feedback storage limit',409);
   await this.storage.put('feedback',threads);this.broadcast({type:'feedback'});return result();
  }
  if(action==='task-submit'||action==='task-return'){
   if(!['group','individual'].includes(s.kind))return err('Not a task room',409);
   if(action==='task-submit'&&(roleOf(member)!=='editor'||!policy(s,member).canEdit))return err('Editor only',403);
   if(action==='task-return'&&member.role!=='owner')return err('Owner only',403);
   const board=await this.boards.read();if(!board.revision||!Number.isSafeInteger(d.base)||d.base!==board.revision)return err('Revision conflict',409);
   if(action==='task-submit'){
    if(!(s.submission?.revision===board.revision&&!s.submission.returnedAt))s.submission={revision:board.revision,at:now,by:member.label};
   }else{
    if(!s.submission)return err('No submission',409);
    if(!s.submission.returnedAt)s.submission={...s.submission,returnedAt:now};
   }
   member.seen=now;await this.storage.put('room',s);this.broadcast({type:'policy'});return json({progress:taskProgress(s,board)});
  }
  if(action==='page-set'){
   if(member.role!=='owner')return err('Owner only',403);
   if(!sharedView(s))return err('Not in demonstration mode',409);
   const board=await this.boards.read();if(!board.revision||d.base!==board.revision)return err('Revision conflict',409);
   if(!Number.isInteger(d.page)||d.page<0||d.page>=board.pages)return err('Invalid page');
   const view=presentationRect(d.view);
   if(d.view!==undefined&&!view)return err('Invalid presentation view');
   if(s.presenterPage!==d.page||view&&JSON.stringify(view)!==JSON.stringify(s.presenterView)){
    s.presenterPage=d.page;s.presenterView=view;s.presenterBy=/^[a-z0-9]{1,24}$/.test(d.by)?d.by:'';member.seen=now;
    await this.storage.put('room',s);this.broadcast({type:'policy'});
   }
   return json(policy(s,member));
  }
  if(['role-set','mode-set','roam-set','lock-set'].includes(action)){
   if(member.role!=='owner')return err('Owner only',403);
   if(action==='role-set'){
    const target=s.members.find(m=>m.id===d.id&&m.role!=='owner');if(!target||!['editor','viewer'].includes(d.role))return err('Invalid role');
    // Letting somebody in to the lesson by name covers its video too.
    const waited=target.role==='pending';target.role=d.role;delete target.requested;if(target.person)lastingDecide(s,target,d.role);
    if(waited&&s.video&&!s.video.stopping)admit(s.video,target);
    if(d.role==='editor'&&d.writeNow===true&&boardDemonstration(s))target.writeDuring=presentationScope(s);
    else delete target.writeDuring;
    if(target.person)lastingWriting(s,target);
   }else if(action==='mode-set'){
    if(!['edit','demo'].includes(d.mode))return err('Invalid mode');
    // The same choice once more only withdraws the exceptions; the lesson stays at its place.
    const changed=s.mode!==d.mode;s.mode=d.mode;s.modeSelected=true;endExceptions(s);
    if(changed){delete s.presenterView;if(d.mode==='demo')s.presenterPage=0;}
   }else if(action==='roam-set'){
    if(typeof d.allowed!=='boolean')return err('Invalid permission');
    if(d.allowed)delete s.roamOff;else s.roamOff=true;
   }else{
    const board=await this.boards.read();if(!board.revision||d.base!==board.revision)return err('Revision conflict',409);
    if(!Number.isSafeInteger(d.id)||typeof d.locked!=='boolean'||!objectMap(await this.boards.content(board)).has(d.id))return err('Invalid object');
    const locks=new Set(s.locks||[]);if(d.locked){if(locks.size>=100&&!locks.has(d.id))return err('Lock limit',409);locks.add(d.id)}else locks.delete(d.id);s.locks=[...locks];
   }
   member.seen=now;await this.storage.put('room',s);this.broadcast({type:'policy'});return json(policy(s,member));
  }
  const seen=raw=>member.role==='owner'||raw===null?raw:this.veiled(raw);
  const answer=raw=>{const own=seen(raw);return d.packed===true||own===null?own:this.boards.whole(own)};
  if(action==='history-list'||action==='history-restore'){
   if(member.role!=='owner')return err('Owner only',403);
   const board=await this.boards.read();if(!board.revision)return err('No published lesson',409);
   if(action==='history-list')return json({revision:board.revision,entries:[...board.history||[],board].map(({revision,at,by,kind})=>({revision,at:at||null,by:by||'Попередня версія',kind:kind||'edit'})).reverse()});
   if(d.base!==board.revision)return err('Revision conflict',409);
   const prior=(board.history||[]).find(x=>x.revision===d.revision);if(!prior)return err('Version unavailable',409);
   const raw=await this.boards.content(board,prior.revision);if((s.locks||[]).length){const map=objectMap(raw);s.locks=s.locks.filter(id=>map.has(id));}delete s.presenterView;s.presenterPage=Math.min(s.presenterPage||0,prior.pages-1);member.seen=now;const next=await this.saveBoard(board,raw,s,member,now,'restore');this.broadcast({type:'revision',revision:next.revision});return json({revision:next.revision,raw:await answer(raw),...policy(s,member)});
  }
  // Past lessons: put away from the board and brought back. The board and the archive change in one write.
  if(ARCHIVE_ACTIONS.includes(action)){
   if(member.role!=='owner')return err('Owner only',403);
   if(!s.permanent)return err('Not a lasting board',409);
   if(!['archive-put','archive-restore'].includes(action))return archiveRead(this.storage,action,d);
   const board=await this.boards.read();if(!board.revision||d.base!==board.revision)return err('Revision conflict',409);
   const done=await(action==='archive-put'?archivePut:archiveRestore)(this.storage,s,d,await this.boards.content(board),{now,random,revision:board.revision});if(done.error)return done.error;
   if(tooLarge(done.raw))return err('Lesson too large',413);
   try{validateBoard(done.raw)}catch{return err('Linked pages',422)}
   done.settle();member.seen=now;
   const next=await this.saveBoard(board,done.raw,s,member,now,'archive',done.puts);if(done.gone)await this.storage.delete(done.gone);
   this.broadcast({type:'revision',revision:next.revision});return json({revision:next.revision,raw:await answer(done.raw),...(done.page===undefined?{}:{page:done.page}),...policy(s,member)});
  }
  if(action==='image-read'){const data=await this.boards.image(d.ref);return data?json({data}):err('Image unavailable',404);}
  if(REPLAY_ACTIONS.includes(action)){
   const every=await this.replays.list(s),whole=every.length<2||await this.allReplays(s,now);
   if(action==='replay-list')return json(whole?{lessons:every}:{lessons:every.slice(0,1),...(member.role==='owner'?{kept:every.length-1}:{})});
   if(!Number.isSafeInteger(d.id))return err('Invalid lesson');
   if(!whole&&d.id!==every[0].id)return err('Lesson unavailable',404);
   if(action==='replay-delete'){
    if(member.role!=='owner')return err('Owner only',403);
    if(!await this.replays.remove(s,d.id))return err('Lesson unavailable',404);
    this.broadcast({type:'policy'});return json({deleted:true});
   }
   if(d.part!==undefined&&(!Number.isSafeInteger(d.part)||d.part<0))return err('Invalid lesson');
   const lesson=await this.replays.read(s,d.id,d.part||0);
   return lesson?json(lesson):err('Lesson unavailable',404);
  }
  if(action==='image-put'){
   if(!policy(s,member).canEdit)return err('Read only',423);
   const saved=await this.boards.putImage(d.data,now);
   return saved.status===200?json({ref:saved.ref}):saved.status===413?err('Image storage full',413):err('Invalid image');
  }
  if(action==='board-read'||action==='board-write'){
   const board=await this.boards.read();
   member.seen=now;
   if(action==='board-read'){
    if(now-(member.persistedSeen||0)>30000){member.persistedSeen=now;await this.storage.put('room',s)}
    return json({...policy(s,member),progress:taskProgress(s,board),revision:board.revision,store:{board:MAX_BOARD,image:MAX_IMAGE},raw:d.known===board.revision?undefined:await answer(await this.boards.content(board))});
   }
   if(!policy(s,member).canEdit)return err('Read only',423);
   if(board.revision===0&&member.role!=='owner')return err('Owner must publish first',403);
   if(!Number.isSafeInteger(d.base)||d.base<0||d.base>board.revision)return err('Invalid revision');
   if(d.base!==board.revision&&d.merge!==true)return json({error:'Revision conflict',revision:board.revision},409);
   if(typeof d.raw!=='string'||tooLarge(d.raw))return err('Lesson too large',413);
   try{validateBoard(d.raw)}catch{return err('Invalid lesson',400)}
   const puts={},sent=await this.boards.shared(d.raw,puts),missing=await this.boards.missing(sent,puts);
   if(this.boards.overfull(puts))return err('Image storage full',413);
   if(missing.length)return json({error:'Images missing',missing},424);
   const current=await this.boards.content(board);
   let raw=sent,merged=false;
   let base=current;
   if(d.base!==board.revision){if(d.base<(board.mergeFloor||0))return err('Revision conflict',409);const prior=(board.history||[]).find(x=>x.revision===d.base);if(!prior)return err('Revision conflict',409);base=await this.boards.content(board,prior.revision);}
   if(member.role!=='owner'){raw=unveil(sent,base);if(raw===null)return err('Closed page',423);if(raw!==sent&&tooLarge(raw))return err('Lesson too large',413);try{validateBoard(raw)}catch{return err('Closed page',423)}}
   if(d.base!==board.revision){
    if(s.permanent){
     raw=await archiveLate(this.storage,d.base,base,raw,{merge:mergeBoards,intact:(a,b,locks)=>{if(member.role==='owner')return true;const answered=new Set(exercisesAnswered(a,b));return locksIntact(a,b,[...locks,...lockedObjects(a).filter(id=>!answered.has(id))])}});
     if(raw===null)return err('Revision conflict',409);
    }
    raw=mergeBoards(base,raw,current);if(raw===null)return err('Revision conflict',409);merged=true;}
   if(member.role!=='owner'){const answered=new Set(exercisesAnswered(current,raw));if(!locksIntact(current,raw,[...(s.locks||[]),...lockedObjects(current).filter(id=>!answered.has(id))]))return err('Locked object',423)}
   if(member.role==='owner'&&(s.locks||[]).length){const map=objectMap(raw);s.locks=s.locks.filter(id=>map.has(id));}
   if(raw===current)return json({revision:board.revision,...(merged?{raw:await answer(raw),merged}: {})});
   if(member.role!=='owner')handedEdited(s,member,current,raw,now);
   // An addition too: the board is saved whatever happens to it.
   if(s.permanent)try{Object.assign(puts,await exercisesNoted(this.storage,member,current,raw,now),await tasksNoted(this.storage,member,current,raw,now))}catch{/* The warm-up does without this answer. */}
   const pageCount=JSON.parse(raw).pages.length;
   // Keep the teacher's opening page outside the shared lesson snapshot.
   if(!board.revision&&member.role==='owner'&&sharedView(s)&&Number.isInteger(d.presenterPage)&&d.presenterPage>=0&&d.presenterPage<pageCount){
    s.presenterPage=d.presenterPage;s.presenterView=presentationRect(d.view);
   }
   if(s.presenterPage>=pageCount)delete s.presenterView;
   s.presenterPage=Math.min(s.presenterPage||0,pageCount-1);
   const next=await this.saveBoard(board,raw,s,member,now,merged?'merge':'edit',puts);
   this.broadcast({type:'revision',revision:next.revision});return json({revision:next.revision,...(merged?{raw:await answer(raw),merged}:{})});
  }
  if(action==='close'||action==='rotate'){
   if(member.role!=='owner')return err('Owner only',403);
   // Leaving a lesson must never erase a lasting board. Only its deletion from the teacher's list does.
   if(s.permanent&&action==='close'&&d.lasting!==true)return err('Lasting board',409);
   if(s.permanent&&action==='rotate')return json({lasting:s.lasting});
   if(action==='close'){if(s.video){try{await closeVideo(this.storage,s,this.env)}catch{return err('Video closure not confirmed',503)}}this.closeSockets();await this.storage.deleteAll();await this.storage.deleteAlarm();return json({closed:true})}
   const invite=random();s.invite=await hash(invite);member.seen=now;await this.storage.put('room',s);return json({invite});
  }
  if(action==='leave'){
   if(member.role==='owner')return err('Owner must close room',409);
   if(s.video?.members?.[member.id]){try{await leaveVideo(this.storage,s,member,this.env)}catch{return err('Video access removal not confirmed',503)}}this.closeSockets(member.id);s.members=s.members.filter(m=>m!==member);await this.storage.put('room',s);return json({left:true});
  }
  if(action!=='status')return err('Unknown action');
  member.seen=now;await this.storage.put('room',s);
  return json({room:s.id,kind:s.kind||'standard',expires:s.expires,...policy(s,member),progress:taskProgress(s,await this.boards.read()),...(s.permanent&&member.role==='owner'?lastingPeople(s,mayWrite):{}),
   members:s.members.map(m=>({id:m.id,label:m.label,role:roleOf(m),online:now-m.seen<LIVE,me:m===member,
    ...(member.role==='owner'?{alias:m.alias||'',canEdit:mayWrite(s,m),requested:wantsEdit(s,m),...(m.person?{person:m.person}:{}),...lastingRow(s,m)}:{})}))});
 })}
}
