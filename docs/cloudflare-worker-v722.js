// MathBoard v722 — Cloudflare Dashboard single-file deployment.
// Built from preview worker and Drive modules; preserve existing ROOMS binding and secrets.
const {driveConfigured,driveAccount,unifiedGoogleGrant}=(()=>{
// Offline Google Drive access for shared boards. Only the owning account may authorize it.
// Refresh credentials never leave this module's Durable Object and are encrypted at rest.
const SCOPE='https://www.googleapis.com/auth/drive.file';
const API='https://www.googleapis.com/drive/v3/files',UPLOAD='https://www.googleapis.com/upload/drive/v3/files';
const TOKEN='https://oauth2.googleapis.com/token';
const enc=new TextEncoder(),dec=new TextDecoder();
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/../g)||[],v=>parseInt(v,16));
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{8,200}$/.test(v);
const roomId=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const out=(d,status=200)=>Response.json(d,{status,headers:{'Cache-Control':'no-store'}});
const driveConfigured=env=>typeof env.GOOGLE_CLIENT_ID==='string'&&env.GOOGLE_CLIENT_ID.endsWith('.apps.googleusercontent.com')&&typeof env.GOOGLE_OAUTH_CLIENT_SECRET==='string'&&env.GOOGLE_OAUTH_CLIENT_SECRET.length>=12&&typeof env.DRIVE_TOKEN_KEY==='string'&&env.DRIVE_TOKEN_KEY.length>=32;
async function key(env){return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',enc.encode('mathboard-drive-v1:'+env.DRIVE_TOKEN_KEY)),'AES-GCM',false,['encrypt','decrypt'])}
async function seal(value,subject,env){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(subject)},await key(env),enc.encode(value));return {iv:hex(iv),data:hex(data)}}
async function open(value,subject,env){return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(value.iv),additionalData:enc.encode(subject)},await key(env),unhex(value.data)))}
// Older Workers compatibility dates reject redirect:"error" before issuing a request.
// Manual mode is supported there too; explicitly fail closed without forwarding credentials.
async function request(url,opts={}){let r;try{r=await fetch(url,{...opts,redirect:'manual',signal:AbortSignal.timeout(12000)})}catch(e){throw Object.assign(Error('Google request failed'),{reason:e.name==='TimeoutError'||e.name==='AbortError'?'google_timeout':'google_network'})}if(r.status>=300&&r.status<400)throw Object.assign(Error('Unexpected Google redirect'),{reason:'google_redirect'});return r}
async function grant(env,params){const r=await request(TOKEN,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_OAUTH_CLIENT_SECRET,...params})});if(!r.ok){let d={};try{d=await r.json()}catch{}const reason=['invalid_grant','invalid_client','redirect_uri_mismatch','unauthorized_client','invalid_scope','access_denied','invalid_request'].includes(d.error)?d.error:'token_http_'+r.status;throw Object.assign(Error('Google authorization unavailable'),{reason,reconnect:d.error==='invalid_grant'||d.error==='invalid_client'})}const d=await r.json();if(typeof d.access_token!=='string'||!d.access_token)throw Object.assign(Error('Google authorization unavailable'),{reason:'token_missing_access'});return d}
async function account(access){const r=await request('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+access}});if(!r.ok)throw Object.assign(Error('Google account unavailable'),{reason:'userinfo_http_'+r.status});const d=await r.json();if(typeof d.sub!=='string'||!d.sub)throw Object.assign(Error('Google account unavailable'),{reason:'userinfo_missing_sub'});return hex(await crypto.subtle.digest('SHA-256',enc.encode('google:'+d.sub)))}
async function api(access,url,opts={}){const h=new Headers(opts.headers||{});h.set('Authorization','Bearer '+access);return request(url,{...opts,headers:h})}
async function jsonOK(r){if(!r.ok)throw Object.assign(Error('Google Drive request failed'),{status:r.status,reconnect:r.status===401});return r.json()}
async function newId(access){const d=await jsonOK(await api(access,API+'/generateIds?count=1&space=drive&type=files'));if(!validId(d.ids?.[0]))throw Error('Google Drive ID unavailable');return d.ids[0]}
async function fileInfo(access,id){const r=await api(access,API+'/'+encodeURIComponent(id)+'?fields=id,trashed,mimeType,appProperties,version');if(r.status===404)return null;return jsonOK(r)}
async function folder(storage,access,name,tag,parent){const k='drive-folder:'+tag;let id=await storage.get(k);if(!validId(id)){id=await newId(access);await storage.put(k,id)}let f=await fileInfo(access,id);if(!f){const meta={id,name,mimeType:'application/vnd.google-apps.folder',appProperties:{mmcoMathBoard:'shared-folder-v1',category:tag},...(parent?{parents:[parent]}:{})};const r=await api(access,API+'?fields=id&ignoreDefaultVisibility=true',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(meta)});if(!r.ok&&r.status!==409)await jsonOK(r);f=await fileInfo(access,id)}if(!f||f.trashed||f.mimeType!=='application/vnd.google-apps.folder'||f.appProperties?.category!==tag||f.appProperties?.mmcoMathBoard!=='shared-folder-v1')throw Error('MathBoard folder unavailable');return id}
const categories={standard:['shared','Спільні дошки'],group:['group','Групові завдання'],individual:['individual','Індивідуальні завдання']};
function multipart(meta,raw){const boundary='mb_'+hex(crypto.getRandomValues(new Uint8Array(16)));return {headers:{'Content-Type':'multipart/related; boundary='+boundary},body:'--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(meta)+'\r\n--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+raw+'\r\n--'+boundary+'--\r\n'}}
async function sync(storage,access,d){
 if(!roomId(d.room)||!Number.isSafeInteger(d.revision)||d.revision<1||typeof d.raw!=='string'||enc.encode(d.raw).length>512*1024||typeof d.label!=='string'||d.label.length>80||!Object.hasOwn(categories,d.kind))throw Error('Invalid board');
 const k='drive-file:'+d.room;let record=await storage.get(k);
 if(!record){const root=await folder(storage,access,'MathBoard','root'),[tag,name]=categories[d.kind],parent=await folder(storage,access,name,tag,root);record={id:await newId(access),parent,revision:0};await storage.put(k,record)}
 const f=await fileInfo(access,record.id);
 if(f&&(f.trashed||f.appProperties?.mmcoMathBoard!=='shared-board-v1'||f.appProperties?.room!==d.room||f.mimeType!=='application/json'))throw Error('Drive file unavailable');
 // Do not silently overwrite a file changed directly on Drive. A user can keep that edited copy.
 if(f&&record.version&&String(f.version)!==record.version&&f.appProperties?.revision!==String(d.revision))throw Error('Drive file changed outside MathBoard');
 if(f&&Number(f.appProperties?.revision)>=d.revision){record.revision=Number(f.appProperties.revision);record.version=String(f.version);await storage.put(k,record);return {id:record.id,revision:record.revision}}
 const properties={mmcoMathBoard:'shared-board-v1',room:d.room,revision:String(d.revision)};
 const meta=f?{appProperties:properties}:{id:record.id,name:'MathBoard — '+d.label+'.json',mimeType:'application/json',parents:[record.parent],appProperties:properties};
 const url=UPLOAD+(f?'/'+encodeURIComponent(record.id):'')+'?uploadType=multipart&fields=id,version'+(f?'':'&ignoreDefaultVisibility=true');
 const result=await jsonOK(await api(access,url,{method:f?'PATCH':'POST',...multipart(meta,d.raw)}));
 if(result.id!==record.id||!result.version)throw Error('Drive write not confirmed');record.revision=d.revision;record.version=String(result.version);await storage.put(k,record);return {id:record.id,revision:record.revision}
}
// A single Google code authorizes the same verified account for MathBoard and Drive.
async function unifiedGoogleGrant(env,code,origin,verifyIdentity){
 if(!driveConfigured(env)||typeof code!=='string'||!code||code.length>4096||!String(env.ALLOWED_ORIGIN||'').split(',').map(x=>x.trim()).includes(origin))throw Error('Invalid authorization');
 const g=await grant(env,{grant_type:'authorization_code',code,redirect_uri:origin});
 if(!String(g.scope||'').split(/\s+/).includes(SCOPE)||typeof g.id_token!=='string')throw Error('Google Drive permission missing');
 const sub=await verifyIdentity(g.id_token,env.GOOGLE_CLIENT_ID);if(!sub)throw Error('Google identity invalid');
 const p=JSON.parse(dec.decode(Uint8Array.from(atob(g.id_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))));
 return {sub,name:typeof p.given_name==='string'?p.given_name.slice(0,60):typeof p.name==='string'?p.name.slice(0,60):'',grant:g};
}
async function driveAccount(storage,env,action,d,verifyIdentity){
 if(!driveConfigured(env))return out({error:'Drive not configured'},503);
 if(!roomId(d.subject))return out({error:'Invalid account'},403);
 try{
 const saved=await storage.get('drive-grant');
 if(action==='drive-state')return out({configured:true,connected:!!saved&&!saved.reconnect});
 // Internal-only: the public Worker verifies Google identity before passing this grant.
 if(action==='drive-unified-store'){
  const g=d.grant;if(!g||typeof g.access_token!=='string'||!String(g.scope||'').split(/\s+/).includes(SCOPE)||!Number.isFinite(Number(g.expires_in))||Number(g.expires_in)<=60)return out({error:'Invalid Drive grant'},400);
  if(g.refresh_token){await storage.put('drive-grant',{secret:await seal(g.refresh_token,d.subject,env),reconnect:false});}
  else if(!saved||saved.reconnect)return out({error:'Offline Drive permission missing'},409);
  return out({configured:true,connected:true,accessToken:g.access_token,expiresIn:Number(g.expires_in)});
 }
 if(action==='drive-connect'){
  if(typeof d.code!=='string'||!d.code||d.code.length>4096||typeof d.origin!=='string'||!String(env.ALLOWED_ORIGIN||'').split(',').map(x=>x.trim()).includes(d.origin))return out({error:'Invalid authorization'},400);
  const g=await grant(env,{grant_type:'authorization_code',code:d.code,redirect_uri:d.origin});
  if(!String(g.scope||'').split(/\s+/).includes(SCOPE))return out({error:'Google Drive permission missing'},403);let subject=null;if(typeof g.id_token==='string'&&verifyIdentity){const sub=await verifyIdentity(g.id_token,env.GOOGLE_CLIENT_ID);if(!sub)return out({error:'Google account verification failed'},403);subject=hex(await crypto.subtle.digest('SHA-256',enc.encode('google:'+sub)));}else subject=await account(g.access_token);if(subject!==d.subject)return out({error:'Google account mismatch'},403);
  if(!g.refresh_token&&!saved)return out({error:'Offline Drive permission missing'},409);
  if(!g.refresh_token&&saved.reconnect)return out({error:'Offline Drive permission missing'},409);
  if(g.refresh_token){let secret;try{secret=await seal(g.refresh_token,d.subject,env)}catch{throw Object.assign(Error('Drive encryption failed'),{reason:'grant_encryption'})}try{await storage.put('drive-grant',{secret,reconnect:false})}catch{throw Object.assign(Error('Drive storage failed'),{reason:'grant_storage'})}}
  return out({configured:true,connected:true});
 }
 if(!saved||saved.reconnect)return out({error:'Drive reconnect required'},409);
 let access,expiresIn;
 try{const g=await grant(env,{grant_type:'refresh_token',refresh_token:await open(saved.secret,d.subject,env)});access=g.access_token;expiresIn=Number(g.expires_in);if(g.refresh_token){saved.secret=await seal(g.refresh_token,d.subject,env);await storage.put('drive-grant',saved)}}catch(e){if(e.reconnect){saved.reconnect=true;await storage.put('drive-grant',saved)}throw e}
 if(action==='drive-access'){if(!Number.isFinite(expiresIn)||expiresIn<=60)return out({error:'Invalid Drive token lifetime'},503);return out({accessToken:access,expiresIn});}
 if(action==='drive-sync')return out(await sync(storage,access,d));
 if(action==='drive-trash'){
  if(!roomId(d.room))return out({error:'Invalid room'},400);
  const k='drive-file:'+d.room,record=await storage.get(k);if(record){const f=await fileInfo(access,record.id);if(f&&!f.trashed){if(f.appProperties?.room!==d.room||f.appProperties?.mmcoMathBoard!=='shared-board-v1')throw Error('Drive file unavailable');await jsonOK(await api(access,API+'/'+encodeURIComponent(record.id)+'?fields=id,trashed',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:true})}))}await storage.delete(k)}return out({trashed:true})
 }
 return out({error:'Invalid Drive action'},400);
 }catch(e){if(action==='drive-connect'){const reason=e.reason|| (e.name==='TimeoutError'||e.name==='AbortError'?'google_timeout':'connection_unconfirmed');return out({error:'Drive authorization failed',reason},503)}return out({error:e.reconnect?'Drive reconnect required':'Google Drive operation not confirmed'},e.reconnect?409:503)}
}

return {driveConfigured,driveAccount,unifiedGoogleGrant};
})();
// MathBoard room service. Google ID tokens accepted only at teacher-login; Drive refresh credentials are server-side only.
const driveRequired=env=>env?.DRIVE_REQUIRED==='true';
const driveCall=(env,subject,action,data={})=>roomInternal(env,'drive-account:'+subject,action,{...data,subject});
const MAX_BOARD=512*1024, MAX_REQUEST=MAX_BOARD*6+4096;
const TTL=4*60*60*1000, LIVE=90_000, LIMIT=32;
// Finite JSON sentinel; permanent records never schedule expiration alarms.
const PERMANENT=253402300799000;
const SAVED_BOARD_LIMIT=200, SAVED_BOARD_PAGE=16;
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
   const r=await fetch('https://www.googleapis.com/oauth2/v3/certs',{redirect:'manual',signal:AbortSignal.timeout(5000)});
   if(!r.ok)throw Error('Google keys unavailable');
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
  return budget.ok?null:budget;
 }

const CODE_ALPHABET='23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_TTL=20*60*1000;
export function normalizeLessonCode(value){if(typeof value!=='string'||value.length>32)return '';const v=value.toUpperCase().replace(/[\s-]/g,'');return /^[2-9A-HJ-NP-Z]{12}$/.test(v)?v:''}
function newLessonCode(){return Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>CODE_ALPHABET[n&31]).join('')}
function permanentInviteCode(invite){let n=BigInt('0x'+invite.slice(0,15)),code='';for(let i=0;i<12;i++){code=CODE_ALPHABET[Number(n&31n)]+code;n>>=5n}return code}
async function permanentCodeCleanup(invite){return {code:permanentInviteCode(invite),revoke:await hash('permanent-code-revoke:'+invite)}}
function codeStub(env,code){return env.ROOMS.get(env.ROOMS.idFromName('lesson-code:'+code))}
async function roomInternal(env,id,action,data){return env.ROOMS.get(env.ROOMS.idFromName(id)).fetch('https://room.internal/'+action,{method:'POST',body:JSON.stringify(data)})}
async function codeRequest(d,env){
 if(d.action==='code-create'){
  if(!Array.isArray(d.rooms)||d.rooms.length<1||d.rooms.length>40||new Set(d.rooms.map(r=>r?.room)).size!==d.rooms.length||!d.rooms.every(r=>valid(r?.room)&&valid(r?.token)&&valid(r?.invite)))return err('Invalid room list');
  const entries=[];for(const r of d.rooms){const check=await roomInternal(env,r.room,'code-check',{token:r.token,invite:r.invite});if(!check.ok)return err('Room access not confirmed',403);const data=await check.json();entries.push({room:r.room,invite:r.invite,expires:data.expires,permanent:data.permanent===true});}
  const permanent=entries.length===1&&entries[0].permanent; if(permanent){const invite=entries[0].invite,{code,revoke}=await permanentCodeCleanup(invite);const response=await codeStub(env,code).fetch('https://room.internal/code-store',{method:'POST',body:JSON.stringify({entries,expires:PERMANENT,permanent:true,revoke:await hash(revoke)})});if(!response.ok)return err('Code unavailable',503);return json({code,revoke,expires:PERMANENT,permanent:true,rooms:1},201)}
  for(let i=0;i<4;i++){const code=newLessonCode(),revoke=random(),expires=Math.min(Date.now()+CODE_TTL,...entries.map(r=>r.expires));if(expires<=Date.now())return err('Room unavailable',410);
   const response=await codeStub(env,code).fetch('https://room.internal/code-store',{method:'POST',body:JSON.stringify({entries,expires,revoke:await hash(revoke)})});
   if(response.status===409)continue;if(!response.ok)return err('Code unavailable',503);return json({code,revoke,expires,rooms:entries.length},201);
  }return err('Code unavailable',503);
 }
 const code=normalizeLessonCode(d.code);if(!code)return err('Code invalid',403);
 if(d.action==='code-revoke'&&!valid(d.revoke))return err('Code invalid',403);
 return codeStub(env,code).fetch('https://room.internal/'+(d.action==='code-revoke'?'code-remove':'code-enter'),{method:'POST',body:JSON.stringify(d.action==='code-revoke'?{revoke:d.revoke}:{})});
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
const policy=(s,m)=>({role:roleOf(m),mode:s.mode||'edit',permanent:s.permanent===true,access:s.access||'view',driveBacked:s.driveBacked===true,driveRevision:s.driveRevision||0,drivePending:s.drivePending===true,canEdit:m.role==='owner'||(roleOf(m)==='editor'&&s.mode!=='demo'),locks:s.locks||[],presenterPage:Number.isInteger(s.presenterPage)?s.presenterPage:0});
function objectMap(raw){const map=new Map();if(raw)JSON.parse(raw).pages.forEach((page,i)=>page.forEach(o=>map.set(o._id,{page:i,o})));return map}
function stable(v){if(Array.isArray(v))return '['+v.map(stable).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';return JSON.stringify(v)}
function protectedIds(raw,locks){const objects=objectMap(raw),ids=new Set(locks),pending=[...ids];while(pending.length){const id=pending.pop(),o=objects.get(id)?.o;if(!o)continue;const stack=[o];while(stack.length){const v=stack.pop();if(!v||typeof v!=='object')continue;for(const [k,val] of Object.entries(v)){if(['$id','graphId','mb86PlaneId'].includes(k)&&Number.isSafeInteger(val)&&objects.has(val)&&!ids.has(val)){ids.add(val);pending.push(val)}if(val&&typeof val==='object')stack.push(val)}}}return ids}
function locksIntact(before,after,locks){if(!locks.length)return true;const a=objectMap(before),b=objectMap(after),ai=JSON.parse(before).imgs||{},bi=JSON.parse(after).imgs||{};for(const id of protectedIds(before,locks)){const x=a.get(id),y=b.get(id);if(!x||!y||x.page!==y.page||stable(x.o)!==stable(y.o))return false;if(x.o.type==='img'&&ai[x.o.iid]!==bi[x.o.iid])return false}return true}
// Conservative three-way merge. Never trust a client-provided base snapshot.
const size=v=>new TextEncoder().encode(v).length;
const same=(a,b)=>stable(a)===stable(b);
function changes(base,side){const a=objectMap(base),b=objectMap(side),out=new Set();for(const id of new Set([...a.keys(),...b.keys()]))if(!same(a.get(id),b.get(id)))out.add(id);return out}
function related(raw,ids){const map=objectMap(raw),out=new Set(ids),groups=new Set(),todo=[...ids];while(todo.length){const o=map.get(todo.pop())?.o;if(!o)continue;if(o.boardGroup)groups.add(o.boardGroup);const stack=[o];while(stack.length){const v=stack.pop();if(!v||typeof v!=='object')continue;for(const [k,val] of Object.entries(v)){if((k==='$id'||k==='graphId'||k==='mb86PlaneId')&&map.has(val)&&!out.has(val)){out.add(val);todo.push(val)}if(val&&typeof val==='object')stack.push(val)}}}return {ids:out,groups}}
export function mergeBoards(base,local,remote){
 const b=JSON.parse(base),l=JSON.parse(local),r=JSON.parse(remote);
 if(b.pages.length!==l.pages.length||b.pages.length!==r.pages.length)return null;
 const meta=d=>Object.fromEntries(Object.entries(d).filter(([k])=>k!=='pages'&&k!=='pi'));
 if(!same(meta(b),meta(l))||!same(meta(b),meta(r)))return null;
 const bm=objectMap(base),lm=objectMap(local),rm=objectMap(remote),lc=changes(base,local),rc=changes(base,remote);
 // A move, insertion between existing objects or layer reorder is not an independent edit.
 for(const side of [l,r])for(let i=0;i<b.pages.length;i++){const ids=side.pages[i].map(o=>o._id),old=b.pages[i].map(o=>o._id),idSet=new Set(ids);if(!same(ids.filter(id=>bm.has(id)),old.filter(id=>idSet.has(id))))return null;let added=false;for(const id of ids){if(!bm.has(id))added=true;else if(added)return null}}
 for(const id of lc)if(rc.has(id)&&!same(lm.get(id),rm.get(id)))return null;
 const onlyL=new Set([...lc].filter(id=>!rc.has(id))),onlyR=new Set([...rc].filter(id=>!lc.has(id)));
 // Explicit references and known numeric links, plus grouped objects, are conservative conflict boundaries.
 for(const left of [base,local])for(const right of [base,remote]){const a=related(left,onlyL),z=related(right,onlyR);if([...onlyL].some(id=>z.ids.has(id))||[...onlyR].some(id=>a.ids.has(id))||[...a.groups].some(g=>z.groups.has(g)))return null}
 for(let i=0;i<r.pages.length;i++){r.pages[i]=r.pages[i].filter(o=>!onlyL.has(o._id)||lm.has(o._id)).map(o=>onlyL.has(o._id)?lm.get(o._id).o:o);for(const o of l.pages[i])if(onlyL.has(o._id)&&!rm.has(o._id))r.pages[i].push(o)}
 const raw=JSON.stringify(r);try{validateBoard(raw)}catch{return null}return size(raw)<=MAX_BOARD?raw:null;
}
// Task status is a revision marker, not a grade or an archived snapshot.
function taskProgress(s,b){
 if(!['group','individual'].includes(s.kind))return null;
 const revision=b?.revision||0, submission=s.submission||null;
 const state=submission?(submission.returnedAt?'returned':submission.revision===revision?'submitted':'changed'):revision>1?'edited':'initial';
 return {state,revision,updatedAt:b?.at||null,submission};
}
const HISTORY_COUNT=10,HISTORY_BYTES=600*1024;
function nextBoard(board,raw,member,now,kind){const history=[...(board.history||[])];if(board.raw)history.push({revision:board.revision,raw:board.raw,at:board.at||null,by:board.by||'Попередня версія',kind:board.kind||'edit'});let bytes=history.reduce((n,x)=>n+size(x.raw),0);while(history.length>HISTORY_COUNT||bytes>HISTORY_BYTES){bytes-=size(history.shift().raw)}return {revision:board.revision+1,raw,at:now,by:member.label,kind,history,mergeFloor:kind==='restore'?board.revision+1:(board.mergeFloor||0)}}
export default {async fetch(req,env){
 const origin=req.headers.get('Origin'),allowed=String(env.ALLOWED_ORIGIN||'').split(',').map(s=>s.trim()).filter(Boolean);
 if(!origin||!allowed.includes(origin)||!/^https:\/\/[^/]+$/.test(origin))return err('Origin not allowed',403);
 const cors={'Access-Control-Allow-Origin':origin,'Vary':'Origin','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, X-Requested-With','Access-Control-Max-Age':'600','Cache-Control':'no-store'};
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(req.method==='GET'&&req.headers.get('Upgrade')?.toLowerCase()==='websocket'){
  const u=new URL(req.url),m=u.pathname.match(/^\/api\/rooms\/ws\/([a-f0-9]{64})$/);
  if(!m||u.search)return err('Invalid socket path');
  return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(new Request('https://room.internal/socket',{headers:req.headers}));
 }
 let res;
 try{
  if(req.method!=='POST')res=err('Method not allowed',405);
  else if(new URL(req.url).pathname!=='/api/rooms')res=err('Not found',404);
  else {
   const d=await smallJSON(req);
   if(!['board-write','create-task'].includes(d.action)&&!(d.action==='create'&&d.permanent===true)&&JSON.stringify(d).length>(d.action==='code-create'?14000:['teacher-login','drive-connect','google-login'].includes(d.action)?9000:2048))throw Error('Body too large');
   if(d.action==='google-login'){
    if(req.headers.get('X-Requested-With')!=='MathBoard')res=err('Invalid authorization request',403);
    else if(!sessionConfigured(env)||!driveConfigured(env))res=err('Google unified sign-in not configured',503);
    else {try{
     const {sub,name,grant}=await unifiedGoogleGrant(env,d.code,origin,verifyGoogleCredential);
     const signed=await signTeacherSession(sub,sessionSecret(env));
     const stored=await roomInternal(env,'drive-account:'+signed.subject,'drive-unified-store',{subject:signed.subject,grant});
     if(!stored.ok)res=err('Offline Drive permission missing',stored.status);
     else {const t=await stored.json();res=json({...signed,displayName:name,accessToken:t.accessToken,expiresIn:t.expiresIn});}
    }catch{res=err('Google authorization failed',401);}}
   }else if(d.action==='google-drive-access'){
    if(!sessionConfigured(env)||!driveConfigured(env))res=err('Google unified sign-in not configured',503);
    else {const subject=await teacherIdentity(d.teacherToken,sessionSecret(env));res=subject?await roomInternal(env,'drive-account:'+subject,'drive-access',{subject}):err('Teacher sign-in required',401);}
   }else if(d.action==='teacher-login')res=await teacherLogin(d,env);
   else if(['code-create','code-join','code-revoke'].includes(d.action))res=await codeRequest(d,env);
   else if(['drive-state','drive-connect'].includes(d.action)){
    if(!sessionConfigured(env))res=err('Teacher sign-in not configured',503);else{const subject=await teacherIdentity(d.teacherToken,sessionSecret(env));if(!subject)res=err('Teacher sign-in required',401);else if(!driveConfigured(env))res=d.action==='drive-state'?json({configured:false,connected:false}):err('Drive not configured',503);else res=await driveCall(env,subject,d.action,d.action==='drive-connect'?{code:d.code,origin}:{})}
   }else if(d.action==='teacher-boards'){
     const subject=await teacherIdentity(d.teacherToken,sessionSecret(env));if(!sessionConfigured(env))res=err('Teacher sign-in not configured',503);else if(!subject)res=err('Teacher sign-in required',401);else{const cursor=d.cursor??'';if(cursor!==''&&!valid(cursor)){res=err('Invalid board cursor');}else{const pageSize=d.pageSize??SAVED_BOARD_PAGE;if(!Number.isInteger(pageSize)||pageSize<1||pageSize>SAVED_BOARD_PAGE){res=err('Invalid board page');}else{const idx=await roomInternal(env,'teacher-boards:'+subject,'owner-index-list',{cursor,pageSize});if(!idx.ok)throw Error('Board index unavailable');const {rooms,nextCursor,total}=await idx.json();const boards=[];for(const item of rooms){const info=await roomInternal(env,item.room,'owner-info',{token:item.token});if(info.ok)boards.push(await info.json());else if([403,410].includes(info.status))await roomInternal(env,'teacher-boards:'+subject,'owner-index-remove',{room:item.room});else throw Error('Board index unavailable');}res=json({boards,nextCursor,total,limit:SAVED_BOARD_LIMIT});}}}
    }else if(d.action==='create'||d.action==='create-task'){
    const denied=await authorizeCreation(d,env);
    if(denied)res=denied;
    else if(d.action==='create-task'&&(!['group','individual'].includes(d.kind)||typeof d.raw!=='string'||size(d.raw)>MAX_BOARD))res=err('Invalid task',400);
    else {const id=random(),permanent=d.permanent===true,driveBacked=permanent&&driveRequired(env);const subject=permanent?await teacherIdentity(d.teacherToken,sessionSecret(env)):null;if(permanent&&(!subject||typeof d.label!=='string'||!d.label.trim()||d.label.length>80||typeof d.raw!=='string'||size(d.raw)>MAX_BOARD)){res=err('Invalid permanent board');}else if(driveBacked&&!driveConfigured(env)){res=err('Drive not configured',503)}else if(driveBacked&&!(await (await driveCall(env,subject,'drive-state')).json()).connected){res=err('Drive reconnect required',409)}else{res=await roomInternal(env,id,'create',{id,...(d.action==='create-task'?{kind:d.kind,raw:d.raw}:{}),...(permanent?{permanent:true,driveBacked,raw:d.raw,label:d.label.trim(),subject,lessonId:typeof d.lessonId==='string'?d.lessonId.slice(0,80):id,lessonName:typeof d.lessonName==='string'?d.lessonName.slice(0,80):d.label.trim()}: {})});if(permanent&&res.ok){const created=await res.clone().json();const idx=await roomInternal(env,'teacher-boards:'+subject,'owner-index-add',{room:id,token:created.token});if(!idx.ok){await roomInternal(env,id,'close',{token:created.token});res=err('Permanent board limit',409)}}}}
   }else if(!valid(d.room)||!['join','status','leave','close','rotate','board-read','board-write','socket-ticket','role-set','pending-reject','mode-set','access-set','lock-set','history-list','history-restore','page-set','task-submit','task-return','feedback-list','feedback-add','feedback-reply','feedback-resolve','feedback-delete'].includes(d.action))res=err('Invalid room request');
   else res=await env.ROOMS.get(env.ROOMS.idFromName(d.room)).fetch('https://room.internal/'+d.action,{method:'POST',body:JSON.stringify({token:d.token,...(d.action==='board-read'?{known:d.known}:d.action==='board-write'?{base:d.base,raw:d.raw,merge:d.merge===true}:d.action==='role-set'?{id:d.id,role:d.role}:d.action==='pending-reject'?{id:d.id}:d.action==='mode-set'?{mode:d.mode}:d.action==='access-set'?{access:d.access}:d.action==='lock-set'?{id:d.id,locked:d.locked,base:d.base}:d.action==='history-restore'?{base:d.base,revision:d.revision}:d.action==='page-set'?{base:d.base,page:d.page}:['task-submit','task-return'].includes(d.action)?{base:d.base}:d.action==='feedback-add'?{base:d.base,id:d.id,text:d.text}:d.action==='feedback-reply'?{thread:d.thread,text:d.text}:d.action==='feedback-resolve'?{thread:d.thread,resolved:d.resolved}:d.action==='feedback-delete'?{thread:d.thread}:{})})});
   if(['close','rotate'].includes(d.action)&&res.ok){const result=await res.clone().json();if(result.cleanup){const {code,revoke}=result.cleanup;delete result.cleanup;try{await codeStub(env,code).fetch('https://room.internal/code-remove',{method:'POST',body:JSON.stringify({revoke})})}catch{}res=json(result,res.status)}}
  }
 }catch{res=err('Request failed',400)}
 const headers=new Headers(res.headers);for(const [k,v] of Object.entries(cors))headers.set(k,v);return new Response(res.body,{status:res.status,headers});
}};
export class Room {
 constructor(ctx,env){this.ctx=ctx;this.env=env;this.storage=ctx.storage;this.requestBudget=new Map();this.codeBudget={at:0,count:0}}
 // Best-effort per-member HTTP token bucket. No durable writes for counters.
 // Instance eviction resets it; edge-level protection is still required before public use.
 allowMember(id,now,members){
  if(this.requestBudget.size>=LIMIT){const active=new Set(members.map(m=>m.id));for(const k of this.requestBudget.keys())if(!active.has(k))this.requestBudget.delete(k)}
  const prev=this.requestBudget.get(id)||{tokens:80,at:now};const tokens=Math.min(80,prev.tokens+Math.max(0,now-prev.at)*.01);
  this.requestBudget.set(id,{tokens:Math.max(0,tokens-(tokens>=1?1:0)),at:now});return tokens>=1;
 }
 sockets(){return this.ctx.getWebSockets?.()||[]}
 broadcast(data,exclude){const raw=JSON.stringify(data);for(const ws of this.sockets())if(ws!==exclude)try{ws.send(raw)}catch{}}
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
  server.serializeAttachment({id:m.id,label:m.label,expires:s.expires,last:0});
  const board=await this.storage.get('board');server.send(JSON.stringify({type:'ready',id:m.id,revision:board?.revision||0}));
  return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':'mb-room-v1'}});
 })}
 async webSocketMessage(ws,message){return this.ctx.blockConcurrencyWhile(async()=>{
  const a=ws.deserializeAttachment(),now=Date.now();if(ws.readyState!==1)return;if(!a||now>=a.expires){ws.close(1008,'Room expired');return}
  if(typeof message!=='string'||message.length>256){ws.close(1008,'Invalid message');return}
  let d;try{d=JSON.parse(message)}catch{return}if(!d||typeof d!=='object')return;
  if(d.type==='ping'){if(now-(a.ping||0)<5000)return;a.ping=now;ws.serializeAttachment(a);ws.send('{"type":"pong"}');return}
  if(d.type!=='cursor'||now-a.last<100)return;
  const validPage=Number.isInteger(d.page)&&d.page>=0&&d.page<100;
  if(d.hide!==true&&(!validPage||!Number.isSafeInteger(d.revision)||d.revision<0||!Number.isFinite(d.x)||!Number.isFinite(d.y)||Math.abs(d.x)>1e7||Math.abs(d.y)>1e7))return;
  a.last=now;ws.serializeAttachment(a);
  this.broadcast(d.hide===true?{type:'cursor-hide',id:a.id}:{type:'cursor',id:a.id,label:a.label,page:d.page,revision:d.revision,x:d.x,y:d.y},ws);
 })}
 webSocketClose(ws){const a=ws.deserializeAttachment();if(a&&!this.sockets().some(other=>other!==ws&&other.readyState===1&&other.deserializeAttachment()?.id===a.id))this.broadcast({type:'cursor-hide',id:a.id},ws);try{ws.close()}catch{}}
 webSocketError(ws){this.webSocketClose(ws)}
 async alarm(){await this.ctx.blockConcurrencyWhile(async()=>{const budget=await this.storage.get('teacher-budget');if(budget){if(Date.now()<budget.until){await this.storage.setAlarm(budget.until);return}await this.storage.deleteAll();await this.storage.deleteAlarm();return}const code=await this.storage.get('lesson-code');if(code){if(code.permanent){await this.storage.deleteAlarm();return}if(Date.now()<code.expires){await this.storage.setAlarm(code.expires);return}await this.storage.deleteAll();await this.storage.deleteAlarm();return}const s=await this.storage.get('room');if(s?.permanent){if(s.driveBacked){await this.flushDrive(s);return}await this.storage.deleteAlarm();return}if(s&&Date.now()<s.expires){await this.storage.setAlarm(s.expires);return}this.closeSockets();await this.storage.deleteAll();await this.storage.deleteAlarm()})}
 
 async lessonCode(action,d){
  return this.ctx.blockConcurrencyWhile(async()=>{
   const now=Date.now(),stored=await this.storage.get('lesson-code');
   if(action==='code-store'){
    if(stored){if(d.permanent===true&&stored.permanent&&stored.revoke===d.revoke&&stored.entries[0]?.room===d.entries?.[0]?.room)return json({created:true},200);return err('Code collision',409)}
    if(!Array.isArray(d.entries)||!d.entries.length||d.entries.length>40||!valid(d.revoke)||!Number.isFinite(d.expires)||d.expires<=now||(d.permanent===true?d.expires!==PERMANENT||d.entries.length!==1||!d.entries[0].permanent:d.expires>now+CODE_TTL))return err('Invalid code');
    if(!d.permanent)await this.storage.setAlarm(d.expires);await this.storage.put('lesson-code',{entries:d.entries,expires:d.expires,permanent:d.permanent===true,revoke:d.revoke,next:0});return json({created:true},201);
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
    const response=await roomInternal(this.env,r.room,'join-code',{token:r.invite});
    if(response.ok){stored.next=(index+1)%stored.entries.length;await this.storage.put('lesson-code',stored);return response}
    if(![403,409,410].includes(response.status))return err('Join unavailable',503);
   }
   return err('No available room',409);
  });
 }

 async queueDrive(s){if(!s.driveBacked)return;s.drivePending=true;await this.storage.put('room',s);const when=await this.storage.getAlarm();if(when===null||when===undefined)await this.storage.setAlarm(Date.now()+10000)}
 async flushDrive(s){const board=await this.storage.get('board');if(!board||!s.driveBacked){await this.storage.deleteAlarm();return}if(!s.drivePending&&s.driveRevision===board.revision){await this.storage.deleteAlarm();return}try{const r=await driveCall(this.env,s.subject,'drive-sync',{room:s.id,kind:s.kind,label:s.label,revision:board.revision,raw:board.raw});if(!r.ok)throw Error('Drive not confirmed');const d=await r.json();if(!d.id||d.revision!==board.revision)throw Error('Drive not confirmed');s.driveFile=d.id;s.driveRevision=d.revision;s.drivePending=false;s.driveRetry=0;await this.storage.put('room',s);await this.storage.deleteAlarm();this.broadcast({type:'policy'});}catch{s.drivePending=true;s.driveRetry=Math.min(6,(s.driveRetry||0)+1);await this.storage.put('room',s);await this.storage.setAlarm(Date.now()+Math.min(300000,10000*2**s.driveRetry));}}
 async fetch(req){const action=new URL(req.url).pathname.slice(1);if(action==='socket')return this.socket(req);const d=await req.json();if(['drive-state','drive-connect','drive-sync','drive-trash','drive-unified-store','drive-access'].includes(action))return this.ctx.blockConcurrencyWhile(()=>driveAccount(this.storage,this.env,action,d,verifyGoogleCredential));if(['owner-index-add','owner-index-list','owner-index-remove'].includes(action))return this.ctx.blockConcurrencyWhile(async()=>{let rooms=await this.storage.get('owner-index')||[];if(action==='owner-index-list'){const cursor=d.cursor||'',pageSize=d.pageSize||SAVED_BOARD_PAGE;const sorted=rooms.slice().sort((a,b)=>a.room<b.room?-1:a.room>b.room?1:0);const remaining=sorted.filter(r=>r.room>cursor),page=remaining.slice(0,pageSize);return json({rooms:page,nextCursor:remaining.length>page.length?page.at(-1).room:null,total:rooms.length})}if(!valid(d.room))return err('Invalid room');if(action==='owner-index-add'){if(!valid(d.token)||rooms.length>=SAVED_BOARD_LIMIT)return err('Board limit',409);if(!rooms.some(r=>r.room===d.room))rooms.push({room:d.room,token:d.token});}else rooms=rooms.filter(r=>r.room!==d.room);await this.storage.put('owner-index',rooms);return json({ok:true})});if(action==='teacher-budget')return this.ctx.blockConcurrencyWhile(async()=>{const now=Date.now();let b=await this.storage.get('teacher-budget');if(!b||now>=b.until)b={until:now+TEACHER_WINDOW,count:0};if(b.count>=TEACHER_LIMIT)return err('Teacher creation limit',429);b.count++;await this.storage.put('teacher-budget',b);await this.storage.setAlarm(b.until);return json({allowed:true});});if(['code-store','code-enter','code-remove'].includes(action))return this.lessonCode(action,d);return this.ctx.blockConcurrencyWhile(async()=>{
  const now=Date.now();let s=await this.storage.get('room');
  if(action==='create'){
   if(s)return err('Room exists',409);
   if(d.kind!==undefined){if(!['group','individual'].includes(d.kind)||typeof d.raw!=='string'||size(d.raw)>MAX_BOARD)return err('Invalid task');try{validateBoard(d.raw)}catch{return err('Invalid lesson')}}
   const permanent=d.permanent===true;if(permanent){if(!valid(d.subject)||typeof d.label!=='string'||!d.label.trim()||d.label.length>80||typeof d.raw!=='string'||size(d.raw)>MAX_BOARD)return err('Invalid permanent board');try{validateBoard(d.raw)}catch{return err('Invalid lesson')}}
   const owner=random(),invite=permanent?await hash('permanent-invite:'+owner+':0'):random();s={kind:d.kind||'standard',id:d.id,expires:permanent?PERMANENT:now+TTL,permanent,driveBacked:d.driveBacked===true,access:'view',...(permanent?{subject:d.subject,label:d.label,lessonId:d.lessonId||d.id,lessonName:d.lessonName||d.label,inviteVersion:0}:{}),invite:await hash(invite),seq:1,mode:'edit',locks:[],members:[{id:random(),auth:await hash(owner),label:'Власник',role:'owner',seen:now}]};
   if(!permanent)await this.storage.setAlarm(s.expires);
   if(d.kind||permanent){const board=nextBoard({revision:0,raw:null},d.raw,s.members[0],now,'edit');if(s.driveBacked){const r=await driveCall(this.env,s.subject,'drive-sync',{room:s.id,kind:s.kind,label:s.label,revision:board.revision,raw:board.raw});if(!r.ok)return err('Initial Drive save not confirmed',503);const data=await r.json();if(!data.id||data.revision!==board.revision)return err('Initial Drive save not confirmed',503);s.driveFile=data.id;s.driveRevision=data.revision;s.drivePending=false;}await this.storage.put({board,room:s});}
   else await this.storage.put('room',s);return json({room:s.id,token:owner,invite,role:'owner',kind:s.kind,expires:s.expires,permanent,access:s.access,...(permanent?{label:s.label,driveBacked:s.driveBacked,driveRevision:s.driveRevision||0}:{})},201);
  }
  if(!s||now>=s.expires)return err('Room unavailable',410);
  if(!valid(d.token))return err('Invalid access token',403);
  const h=await hash(d.token);
  // Remove inactive guests; owner remains until expiry/close. An expired guest can rejoin.
  for(const m of s.members)if(m.role!=='owner'&&now-m.seen>=600000)this.closeSockets(m.id);s.members=s.members.filter(m=>m.role==='owner'||now-m.seen<10*60*1000);
  if(action==='join'||action==='join-code'){
   if(h!==s.invite||s.permanent&&s.access==='closed')return err('Invitation invalid',403);
   if(s.members.length>=(s.kind==='individual'?2:LIMIT))return err('Room full',409);
   const token=random(),role=s.permanent?(s.access==='edit'?'editor':'viewer'):action==='join-code'?'pending':'viewer';s.members.push({id:random(),auth:await hash(token),label:'Учасник '+s.seq++,role,seen:now});await this.storage.put('room',s);this.broadcast({type:'policy'});return json({room:s.id,token,role,kind:s.kind||'standard',expires:s.expires,permanent:s.permanent===true,access:s.access||'view'});
  }
  const member=s.members.find(m=>m.auth===h);if(!member)return err('Access denied',403);
  if(!['leave','close'].includes(action)&&!this.allowMember(member.id,now,s.members))return json({error:'Too many requests'},429);
  if(member.role==='pending'&&!['status','leave'].includes(action))return err('Approval required',423);
  if(member.role==='pending'&&action==='status'){member.seen=now;await this.storage.put('room',s);return json({room:s.id,kind:s.kind,expires:s.expires,role:'pending',canEdit:false,members:[]});}
  if(action==='code-check'){if(member.role!=='owner'||!valid(d.invite)||await hash(d.invite)!==s.invite)return err('Access denied',403);return json({expires:s.expires,permanent:s.permanent===true});}
   if(action==='owner-info'){if(member.role!=='owner'||!s.permanent)return err('Owner only',403);return json({room:s.id,token:d.token,invite:await hash('permanent-invite:'+d.token+':'+s.inviteVersion),role:'owner',kind:s.kind,expires:s.expires,permanent:true,access:s.access,driveBacked:s.driveBacked===true,driveRevision:s.driveRevision||0,drivePending:s.drivePending===true,label:s.label,lessonId:s.lessonId||s.id,lessonName:s.lessonName||s.label});}
   if(action==='access-set'){if(member.role!=='owner'||!s.permanent)return err('Owner only',403);if(!['view','edit','closed'].includes(d.access))return err('Invalid access');s.access=d.access;if(d.access==='closed'){for(const m of s.members)if(m.role!=='owner')this.closeSockets(m.id);s.members=s.members.filter(m=>m.role==='owner');}else for(const m of s.members)if(m.role!=='owner')m.role=d.access==='edit'?'editor':'viewer';if(d.access==='edit')s.mode='edit';member.seen=now;await this.storage.put('room',s);this.broadcast({type:'policy'});return json(policy(s,member));}
  if(action==='pending-reject'){if(member.role!=='owner')return err('Owner only',403);const target=s.members.find(m=>m.id===d.id&&m.role==='pending');if(!target)return err('Request unavailable',409);s.members=s.members.filter(m=>m!==target);await this.storage.put('room',s);this.broadcast({type:'policy'});return json({removed:true});}
  if(action==='socket-ticket'){const ticket=random();member.ticket=await hash(ticket);member.ticketUntil=now+30000;member.seen=now;await this.storage.put('room',s);return json({ticket});}
  // Feedback belongs to the room, not to the lesson or its revision history.
  if(['feedback-list','feedback-add','feedback-reply','feedback-resolve','feedback-delete'].includes(action)){
   const board=await this.storage.get('board'), threads=await this.storage.get('feedback')||[];
   if(!board)return err('No published lesson',409);
   const result=()=>json({revision:board.revision,threads});
   if(action==='feedback-list')return result();
   const owner=member.role==='owner';
   if(action==='feedback-reply'){if(!owner&&!(roleOf(member)==='editor'&&policy(s,member).canEdit))return err('Editor only',403);}
   else if(!owner)return err('Owner only',403);
   const text=typeof d.text==='string'?d.text.trim():'';
   if(['feedback-add','feedback-reply'].includes(action)&&(!text||text.length>400||/[\u0000-\u0008\u000B-\u001F\u007F]/.test(text)))return err('Invalid feedback text',400);
   if(action==='feedback-add'){
    if(!Number.isSafeInteger(d.base)||d.base!==board.revision)return err('Revision conflict',409);
    if(!Number.isSafeInteger(d.id))return err('Invalid object');
    const target=objectMap(board.raw).get(d.id);if(!target)return err('Invalid object');
    if(threads.length>=24)return err('Feedback limit',409);
    threads.push({id:random(),objectId:d.id,page:target.page,objectType:target.o.type,revision:board.revision,text,by:member.label,at:now,resolved:false,replies:[]});
   }else{
    if(!valid(d.thread))return err('Invalid feedback');const i=threads.findIndex(t=>t.id===d.thread);if(i<0)return err('Feedback unavailable',409);const thread=threads[i];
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
   const board=await this.storage.get('board');if(!board||!Number.isSafeInteger(d.base)||d.base!==board.revision)return err('Revision conflict',409);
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
   if(s.mode!=='demo')return err('Not in demonstration mode',409);
   const board=await this.storage.get('board');if(!board||d.base!==board.revision)return err('Revision conflict',409);
   if(!Number.isInteger(d.page)||d.page<0||d.page>=JSON.parse(board.raw).pages.length)return err('Invalid page');
   if(s.presenterPage!==d.page){s.presenterPage=d.page;member.seen=now;await this.storage.put('room',s);this.broadcast({type:'policy'});}
   return json(policy(s,member));
  }
  if(['role-set','mode-set','lock-set'].includes(action)){
   if(member.role!=='owner')return err('Owner only',403);
   if(action==='role-set'){
    const target=s.members.find(m=>m.id===d.id&&m.role!=='owner');if(!target||!['editor','viewer'].includes(d.role))return err('Invalid role');target.role=d.role;
   }else if(action==='mode-set'){
    if(!['edit','demo'].includes(d.mode))return err('Invalid mode');s.mode=d.mode;if(d.mode==='demo')s.presenterPage=0;
   }else{
    const board=await this.storage.get('board');if(!board||d.base!==board.revision)return err('Revision conflict',409);
    if(!Number.isSafeInteger(d.id)||typeof d.locked!=='boolean'||!objectMap(board.raw).has(d.id))return err('Invalid object');
    const locks=new Set(s.locks||[]);if(d.locked){if(locks.size>=100&&!locks.has(d.id))return err('Lock limit',409);locks.add(d.id)}else locks.delete(d.id);s.locks=[...locks];
   }
   member.seen=now;await this.storage.put('room',s);this.broadcast({type:'policy'});return json(policy(s,member));
  }
  if(action==='history-list'||action==='history-restore'){
   if(member.role!=='owner')return err('Owner only',403);
   const board=await this.storage.get('board');if(!board)return err('No published lesson',409);
   if(action==='history-list')return json({revision:board.revision,entries:[...board.history||[],board].map(({revision,at,by,kind})=>({revision,at:at||null,by:by||'Попередня версія',kind:kind||'edit'})).reverse()});
   if(d.base!==board.revision)return err('Revision conflict',409);
   const prior=(board.history||[]).find(x=>x.revision===d.revision);if(!prior)return err('Version unavailable',409);
   const next=nextBoard(board,prior.raw,member,now,'restore');if((s.locks||[]).length){const map=objectMap(next.raw);s.locks=s.locks.filter(id=>map.has(id));}s.presenterPage=Math.min(s.presenterPage||0,JSON.parse(next.raw).pages.length-1);member.seen=now;if(s.driveBacked)s.drivePending=true;await this.storage.put({board:next,room:s});await this.queueDrive(s);this.broadcast({type:'revision',revision:next.revision});return json({revision:next.revision,raw:next.raw,...policy(s,member)});
  }
  if(action==='board-read'||action==='board-write'){
   const board=await this.storage.get('board')||{revision:0,raw:null};
   member.seen=now;
   if(action==='board-read'){
    if(now-(member.persistedSeen||0)>30000){member.persistedSeen=now;await this.storage.put('room',s)}
    return json({...policy(s,member),progress:taskProgress(s,board),revision:board.revision,raw:d.known===board.revision?undefined:board.raw});
   }
   if(!policy(s,member).canEdit)return err('Read only',423);
   if(board.revision===0&&member.role!=='owner')return err('Owner must publish first',403);
   if(!Number.isSafeInteger(d.base)||d.base<0||d.base>board.revision)return err('Invalid revision');
   if(d.base!==board.revision&&d.merge!==true)return json({error:'Revision conflict',revision:board.revision},409);
   if(typeof d.raw!=='string'||size(d.raw)>MAX_BOARD)return err('Lesson too large',413);
   try{validateBoard(d.raw)}catch{return err('Invalid lesson',400)}
   let raw=d.raw,merged=false;
   if(d.base!==board.revision){if(d.base<(board.mergeFloor||0))return err('Revision conflict',409);const prior=(board.history||[]).find(x=>x.revision===d.base);if(!prior||!board.raw)return err('Revision conflict',409);raw=mergeBoards(prior.raw,d.raw,board.raw);if(raw===null)return err('Revision conflict',409);merged=true;}
   if(member.role!=='owner'&&!locksIntact(board.raw,raw,s.locks||[]))return err('Locked object',423);
   if(member.role==='owner'&&(s.locks||[]).length){const map=objectMap(raw);s.locks=s.locks.filter(id=>map.has(id));}
   if(raw===board.raw)return json({revision:board.revision,...(merged?{raw,merged}: {})});
   const next=nextBoard(board,raw,member,now,merged?'merge':'edit');s.presenterPage=Math.min(s.presenterPage||0,JSON.parse(raw).pages.length-1);
   if(s.driveBacked)s.drivePending=true;await this.storage.put({board:next,room:s});await this.queueDrive(s);
   this.broadcast({type:'revision',revision:next.revision});return json({revision:next.revision,...(merged?{raw,merged}:{})});
  }
  if(action==='close'||action==='rotate'){
   if(member.role!=='owner')return err('Owner only',403);
   const cleanup=s.permanent?await permanentCodeCleanup(await hash('permanent-invite:'+d.token+':'+s.inviteVersion)):null;
   if(action==='close'){if(s.driveBacked){const r=await driveCall(this.env,s.subject,'drive-trash',{room:s.id});if(!r.ok)return err('Drive deletion not confirmed',503)}this.closeSockets();await this.storage.deleteAll();await this.storage.deleteAlarm();if(s.permanent&&s.subject){await roomInternal(this.env,'teacher-boards:'+s.subject,'owner-index-remove',{room:s.id});}return json({closed:true,...(cleanup?{cleanup}:{})})}
   const invite=s.permanent?await hash('permanent-invite:'+d.token+':'+(++s.inviteVersion)):random();s.invite=await hash(invite);member.seen=now;await this.storage.put('room',s);return json({invite,...(cleanup?{cleanup}:{})});
  }
  if(action==='leave'){
   if(member.role==='owner')return err('Owner must close room',409);
   this.closeSockets(member.id);s.members=s.members.filter(m=>m!==member);await this.storage.put('room',s);return json({left:true});
  }
  if(action!=='status')return err('Unknown action');
  member.seen=now;await this.storage.put('room',s);
  return json({room:s.id,kind:s.kind||'standard',expires:s.expires,...policy(s,member),progress:taskProgress(s,await this.storage.get('board')),members:s.members.map(m=>({id:m.id,label:m.label,role:roleOf(m),online:now-m.seen<LIVE,me:m===member}))});
 })}
}
