// Offline Google Drive access for shared boards. Only the owning account may authorize it.
// Refresh credentials never leave this module's Durable Object and are encrypted at rest.
const SCOPE='https://www.googleapis.com/auth/drive.file';
const scopeList=s=>typeof s==='string'?s.split(/\s+/).filter(Boolean):[];
const API='https://www.googleapis.com/drive/v3/files',UPLOAD='https://www.googleapis.com/upload/drive/v3/files';
const TOKEN='https://oauth2.googleapis.com/token';
const enc=new TextEncoder(),dec=new TextDecoder();
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/../g)||[],v=>parseInt(v,16));
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{8,200}$/.test(v);
const roomId=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const out=(d,status=200)=>Response.json(d,{status,headers:{'Cache-Control':'no-store'}});
export const driveConfigured=env=>typeof env.GOOGLE_CLIENT_ID==='string'&&env.GOOGLE_CLIENT_ID.endsWith('.apps.googleusercontent.com')&&typeof env.GOOGLE_OAUTH_CLIENT_SECRET==='string'&&env.GOOGLE_OAUTH_CLIENT_SECRET.length>=12&&typeof env.DRIVE_TOKEN_KEY==='string'&&env.DRIVE_TOKEN_KEY.length>=32;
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
export async function unifiedGoogleGrant(env,code,origin,verifyIdentity){
 if(!driveConfigured(env)||typeof code!=='string'||!code||code.length>4096||!String(env.ALLOWED_ORIGIN||'').split(',').map(x=>x.trim()).includes(origin))throw Error('Invalid authorization');
 const g=await grant(env,{grant_type:'authorization_code',code,redirect_uri:origin});
 if(!scopeList(g.scope).includes(SCOPE))throw Object.assign(Error('Google Drive permission missing'),{reason:'drive_scope_missing'});
 if(typeof g.id_token!=='string')throw Object.assign(Error('Google identity missing'),{reason:'identity_missing'});
 let sub;try{sub=await verifyIdentity(g.id_token,env.GOOGLE_CLIENT_ID)}catch{throw Object.assign(Error('Google identity verification unavailable'),{reason:'identity_unavailable'})}if(!sub)throw Object.assign(Error('Google identity invalid'),{reason:'identity_invalid'});
 const p=JSON.parse(dec.decode(Uint8Array.from(atob(g.id_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))));
 return {sub,name:typeof p.given_name==='string'?p.given_name.slice(0,60):typeof p.name==='string'?p.name.slice(0,60):'',grant:g};
}
export async function driveAccount(storage,env,action,d,verifyIdentity){
 if(!driveConfigured(env))return out({error:'Drive not configured'},503);
 if(!roomId(d.subject))return out({error:'Invalid account'},403);
 try{
 const saved=await storage.get('drive-grant');
 // Only the authenticated account's dedicated Durable Object can be erased.
 if(action==='drive-delete-account'){
  const linked=await storage.list({prefix:'drive-file:',limit:1});
  if(linked.size)return out({error:'Close permanent boards first'},409);
  if(saved){
   const secret=await open(saved.secret,d.subject,env);
   const revoked=await request('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:secret})});
   if(!revoked.ok){let d={};try{d=await revoked.json()}catch{}if(revoked.status!==400||d.error!=='invalid_token')return out({error:'Google revocation not confirmed'},503);}
  }
  await storage.deleteAll();
  return out({deleted:true,googleRevoked:!!saved});
 }
 if(action==='drive-state')return out({configured:true,connected:!!saved&&!saved.reconnect});
 // Internal-only: the public Worker verifies Google identity before passing this grant.
 if(action==='drive-unified-store'){
  const g=d.grant;if(!g||typeof g.access_token!=='string'||!String(g.scope||'').split(/\s+/).includes(SCOPE)||!Number.isFinite(Number(g.expires_in))||Number(g.expires_in)<=60)return out({error:'Invalid Drive grant'},400);
  if(g.refresh_token){await storage.put('drive-grant',{secret:await seal(g.refresh_token,d.subject,env),reconnect:false,scopes:scopeList(g.scope)});}
  else if(!saved||saved.reconnect)return out({error:'Offline Drive permission missing'},409);
  return out({configured:true,connected:true,accessToken:g.access_token,expiresIn:Number(g.expires_in),scopes:scopeList(g.scope)});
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
 let access,expiresIn,scopes;
 try{const g=await grant(env,{grant_type:'refresh_token',refresh_token:await open(saved.secret,d.subject,env)});access=g.access_token;expiresIn=Number(g.expires_in);scopes=typeof g.scope==='string'?scopeList(g.scope):(Array.isArray(saved.scopes)?saved.scopes:[SCOPE]);if(g.refresh_token||typeof g.scope==='string'){if(g.refresh_token)saved.secret=await seal(g.refresh_token,d.subject,env);saved.scopes=scopes;await storage.put('drive-grant',saved)}}catch(e){if(e.reconnect){saved.reconnect=true;await storage.put('drive-grant',saved)}throw e}
 if(action==='drive-access'){if(!Number.isFinite(expiresIn)||expiresIn<=60)return out({error:'Invalid Drive token lifetime'},503);return out({accessToken:access,expiresIn,scopes});}
 if(action==='drive-sync')return out(await sync(storage,access,d));
 if(action==='drive-trash'){
  if(!roomId(d.room))return out({error:'Invalid room'},400);
  const k='drive-file:'+d.room,record=await storage.get(k);if(record){const f=await fileInfo(access,record.id);if(f&&!f.trashed){if(f.appProperties?.room!==d.room||f.appProperties?.mmcoMathBoard!=='shared-board-v1')throw Error('Drive file unavailable');await jsonOK(await api(access,API+'/'+encodeURIComponent(record.id)+'?fields=id,trashed',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:true})}))}await storage.delete(k)}return out({trashed:true})
 }
 return out({error:'Invalid Drive action'},400);
 }catch(e){if(action==='drive-connect'){const reason=e.reason|| (e.name==='TimeoutError'||e.name==='AbortError'?'google_timeout':'connection_unconfirmed');return out({error:'Drive authorization failed',reason},503)}return out({error:e.reconnect?'Drive reconnect required':'Google Drive operation not confirmed'},e.reconnect?409:503)}
}
