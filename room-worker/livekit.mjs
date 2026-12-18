// Self-hosted LiveKit loopback test only. Never contact a Cloud project.
const enc=new TextEncoder();
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const part=value=>b64(enc.encode(JSON.stringify(value)));
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const err=(error,status)=>json({error},status);
export function livekitConfig(env,cleanup=false){
 try{
  const {LIVEKIT_ENABLED,LIVEKIT_MODE,LIVEKIT_URL,LIVEKIT_API_KEY,LIVEKIT_API_SECRET,ALLOWED_ORIGIN}=env||{};
  const url=new URL(LIVEKIT_URL), origin=new URL(ALLOWED_ORIGIN);
  // Only an isolated loopback test instance can use this implementation.
  // An ordinary hosted Worker or site cannot enable it by setting a URL.
  if(LIVEKIT_MODE!=='local-test'||(!cleanup&&LIVEKIT_ENABLED!=='true')||
     !['http:','https:'].includes(origin.protocol)||origin.hostname!=='127.0.0.1'||origin.origin!==ALLOWED_ORIGIN||
     url.protocol!=='ws:'||url.hostname!=='127.0.0.1'||!url.port||url.origin!==LIVEKIT_URL||
     typeof LIVEKIT_API_KEY!=='string'||!LIVEKIT_API_KEY||typeof LIVEKIT_API_SECRET!=='string'||LIVEKIT_API_SECRET.length<24)return null;
  return {url:url.origin,key:LIVEKIT_API_KEY,secret:LIVEKIT_API_SECRET};
 }catch{return null}
}
export async function signLivekit(config,subject,grant,now=Date.now(),name){
 const ts=Math.floor(now/1000);
 const body=part({alg:'HS256',typ:'JWT'})+'.'+part({iss:config.key,sub:subject,nbf:ts-2,exp:ts+90,video:grant,...(name?{name}:{})});
 const key=await crypto.subtle.importKey('raw',enc.encode(config.secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return body+'.'+b64(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(body))));
}
const id=()=>crypto.randomUUID();
const allowed=(video,member)=>!!video?.members?.[member.id]?.allowed&&!video.stopping;
async function service(config,method,grant,body){
 const token=await signLivekit(config,'mathboard-service',grant);
 const res=await fetch(config.url.replace(/^ws:/,'http:')+'/twirp/livekit.RoomService/'+method,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!res.ok){
  // A missing room is already closed; accept only an explicit provider
  // not-found response, not an arbitrary error or failed network request.
  if(method==='DeleteRoom'&&res.status===404&&(await res.json().catch(()=>null))?.code==='not_found')return {};
  throw Error('LiveKit operation not confirmed');
 }
 return res.json();
}
export async function closeVideo(storage,room,env){
 const video=room.video;if(!video)return;
 const config=livekitConfig(env,true);if(!config)throw Error('LiveKit configuration unavailable');
 // Block new credentials before touching the provider. Retain state on failure to permit retries.
 video.stopping=true;await storage.put('room',room);
 // Open-source LiveKit does not revoke cached tokens on participant removal.
 // Shut down the entire generation instead; auto_create must be disabled
 // in the loopback server config so an old token cannot recreate this room.
 await service(config,'DeleteRoom',{roomCreate:true},{room:video.name});
 delete room.video;await storage.put('room',room);
}
export async function leaveVideo(storage,room,member,env){
 const video=room.video,row=video?.members?.[member.id];if(!row)return;
 await closeVideo(storage,room,env);
}
export async function videoAction(storage,room,member,action,d,env,now){
 const config=livekitConfig(env),owner=member.role==='owner';
 const state=()=>json({configured:!!config,active:!!room.video&&!room.video.stopping,stopping:!!room.video?.stopping,allowed:!!config&&allowed(room.video,member),owner,
  ...(owner?{members:room.members.filter(m=>m.role!=='owner'&&m.role!=='pending').map(m=>({id:m.id,label:m.label,allowed:allowed(room.video,m)}))}:{}),
  generation:room.video?.name||''});
 if(action==='video-state')return state();
 if(!config&&action!=='video-stop')return err('Video not configured',503);
 if(action!=='video-token'&&!owner)return err('Owner only',403);
 try{
  if(action==='video-start'){
   if(room.video)return err('Video already started or stopping',409);
   const name='mb-video-'+id();
   await service(config,'CreateRoom',{roomCreate:true},{name,max_participants:32,empty_timeout:300,departure_timeout:20});
   room.video={name,members:{[member.id]:{identity:id(),allowed:true}}};
   await storage.put('room',room);return state();
  }
  if(action==='video-stop'){
   await closeVideo(storage,room,env);return state();
  }
  const video=room.video;
  if(!video||video.stopping)return err('Video not active',409);
  if(action==='video-admit'){
   const target=room.members.find(m=>m.id===d.id&&m.role!=='owner'&&m.role!=='pending');
   if(!target||typeof d.allowed!=='boolean')return err('Invalid participant',400);
   const previous=video.members[target.id];
   if(d.allowed){
    if(!previous||!previous.allowed)video.members[target.id]={identity:id(),allowed:true};
   }else if(previous?.allowed){
    await closeVideo(storage,room,env);return state();
   }
   await storage.put('room',room);return state();
  }
  if(action==='video-token'){
   if(!allowed(video,member))return err('Video admission required',403);
   const {identity}=video.members[member.id];
   const token=await signLivekit(config,identity,{roomJoin:true,room:video.name,canSubscribe:true,canPublish:true,canPublishSources:['camera','microphone'],canPublishData:false,canUpdateOwnMetadata:false},now,member.label);
   return json({url:config.url,token,generation:video.name});
  }
  return err('Unknown video action',400);
 }catch{return err('Video provider unavailable or action not confirmed',503)}
}
