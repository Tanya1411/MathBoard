import {realtimeConfig,startCall,endCall,endCallFor,callUsage,callView} from './cloudflare-video.mjs';
import {isDirect,directView,directAction,toRelay,liveGuests} from './direct-video.mjs';
import {planSpend} from './limits.mjs';
const enc=new TextEncoder();
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const part=value=>b64(enc.encode(JSON.stringify(value)));
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const err=(error,status)=>json({error},status);
// Only the main site or a dedicated, isolated video preview may use a Cloud project.
// In particular, the ordinary board preview shares the room API, not video access.
export function cloudVideoOrigin(env){
 const origins=String(env.ALLOWED_ORIGIN||'').split(',').map(x=>x.trim());
 if(origins.includes('https://mathboard.pp.ua'))return 'https://mathboard.pp.ua';
 if(origins.length===1&&/^https:\/\/(?:(?:[a-z0-9-]+\.)?mathboard-livekit-preview\.pages\.dev|mathboard-livekit-preview\.[a-z0-9-]+\.workers\.dev)$/.test(origins[0]))return origins[0];
 return null;
}
export function livekitConfig(env,cleanup=false){
 try{
  const {LIVEKIT_ENABLED,LIVEKIT_MODE,LIVEKIT_URL,LIVEKIT_API_KEY:key,LIVEKIT_API_SECRET:secret,ALLOWED_ORIGIN}=env||{};
  if((!cleanup&&LIVEKIT_ENABLED!=='true')||typeof key!=='string'||!key||/\s/.test(key)||
     typeof secret!=='string'||secret.length<24||/\s/.test(secret)||typeof LIVEKIT_URL!=='string')return null;
  const url=new URL(LIVEKIT_URL);
  if(LIVEKIT_MODE==='cloud'){
   if(!cloudVideoOrigin(env)||!/^wss:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.livekit\.cloud$/.test(url.origin)||
      (LIVEKIT_URL!==url.origin&&LIVEKIT_URL!==url.origin+'/'))return null;
   return {url:url.origin,key,secret,cloud:true};
  }
  const origin=new URL(ALLOWED_ORIGIN);
  if(LIVEKIT_MODE!=='local-test'||!['http:','https:'].includes(origin.protocol)||
     origin.hostname!=='127.0.0.1'||origin.origin!==ALLOWED_ORIGIN||
     url.protocol!=='ws:'||url.hostname!=='127.0.0.1'||!url.port||url.origin!==LIVEKIT_URL)return null;
  return {url:url.origin,key,secret,cloud:false};
 }catch{return null}
}
export async function signLivekit(config,subject,grant,now=Date.now(),name){
 const ts=Math.floor(now/1000);
 const body=part({alg:'HS256',typ:'JWT'})+'.'+part({iss:config.key,sub:subject,nbf:ts-2,exp:ts+90,video:grant,...(name?{name}:{})});
 const key=await crypto.subtle.importKey('raw',enc.encode(config.secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return body+'.'+b64(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(body))));
}
const id=()=>crypto.randomUUID();
// Whom the teacher has let in: those on the board when the lesson began, and later everyone by name.
export function admit(video,member){
 if(!video.members[member.id]?.allowed)video.members[member.id]={identity:id(),allowed:true};
 if(video.asked)delete video.asked[member.id];
}
const guest=m=>m.role!=='owner'&&m.role!=='pending';
// What a board outside of the video panel needs: a pupil the invitation, the teacher those who knock.
export function callPolicy(room,member){
 const video=room.video&&!room.video.stopping?room.video:null;
 if(member.role==='owner')return {callAsks:video?room.members.filter(m=>guest(m)&&video.asked?.[m.id]).map(m=>({id:m.id,label:m.label,alias:m.alias||'',generation:video.name})):[]};
 return {call:video?{id:video.name,allowed:allowed(video,member),asked:!!video.asked?.[member.id]}:null};
}
const allowed=(video,member)=>!!video?.members?.[member.id]?.allowed&&!video.stopping;
async function service(config,method,grant,body,signal=AbortSignal.timeout(10000)){
 const token=await signLivekit(config,'mathboard-service',grant);
 // Workers with the current compatibility date reject redirect mode "error".
 // Manual mode never follows a redirect. Reject all 3xx before reading any body.
 const res=await fetch(config.url.replace(/^ws/,'http')+'/twirp/livekit.RoomService/'+method,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'manual',signal});
 if(!res.ok){
  // A missing room is already closed; accept only an explicit provider
  // not-found response, not an arbitrary error or failed network request.
  if(method==='DeleteRoom'&&res.status===404&&(await res.json().catch(()=>null))?.code==='not_found')return {};
  if(res.status===429)throw Object.assign(Error('LiveKit limit'),{limited:true});
  throw Error('LiveKit operation not confirmed');
 }
 return res.json();
}
// Only the explicit production check reaches RoomService. Filter by a fresh
// non-meeting name. Cache only status, never a response, JWT or shared I/O.
const readiness=new WeakMap();
export async function videoAvailability(env,verify=false){
 const config=livekitConfig(env);
 if(!verify||!config?.cloud||cloudVideoOrigin(env)!=='https://mathboard.pp.ua')return {configured:!!config};
 const cached=readiness.get(env);
 if(cached?.until>Date.now())return {configured:true,verified:cached.verified};
 const entry={until:Date.now()+6000,verified:null};
 readiness.set(env,entry);
 try{
  const result=await service(config,'ListRooms',{roomList:true},{names:['mb-check-'+id()]},AbortSignal.timeout(5000));
  entry.verified=!!result&&typeof result==='object'&&!Array.isArray(result)&&
   (result.rooms===undefined||Array.isArray(result.rooms))&&!result.error;
 }catch{entry.verified=false}
 entry.until=Date.now()+(entry.verified?60000:10000);
 return {configured:true,verified:entry.verified};
}
// An existing meeting must never be signed or cleaned up against a different project.
const matches=(video,config)=>!!config&&(!video||(video.cloudUrl||null)===(config.cloud?config.url:null));
async function revoke(config,video,row,signal){
 if(!row.issued)return;
 // A cutoff just beyond the current second covers tokens refreshed immediately before removal.
 await service(config,'RemoveParticipant',{roomAdmin:true,room:video.name},
  {room:video.name,identity:row.identity,revoke_token_ts:Math.floor(Date.now()/1000)+5},signal);
}
const trial=video=>video?.provider==='cloudflare';
// The trial service is chosen by the presence of its keys, and a call stays with the application it began in.
export function trialConfig(env,video){
 const config=realtimeConfig(env,cloudVideoOrigin(env));
 return config&&(!trial(video)||video.appId===config.appId)?config:null;
}
export async function closeVideo(storage,room,env){
 const video=room.video;if(!video)return;
 video.stopping=true;await storage.put('room',room);
 if(trial(video)){
  const config=trialConfig(env,video);if(!config)throw Error('Call configuration unavailable');
  try{await endCall(video,config)}finally{await storage.put('room',room)}
  room.lastCall=callUsage(video,Date.now());
  return forgetVideo(storage,room);
 }
 const config=livekitConfig(env,true);
 if(!matches(video,config))throw Error('LiveKit configuration unavailable');
 // Bound all provider calls to a single deadline inside the Durable Object lock.
 const signal=AbortSignal.timeout(12000);
 if(config.cloud){
  // DeleteRoom alone does not revoke cached Cloud tokens. Also revoke absent users.
  const pending=Object.values(video.members).filter(row=>row.issued);
  let failed=false;
  while(pending.length){
   const batch=await Promise.allSettled(pending.splice(0,5).map(row=>revoke(config,video,row,signal)));
   if(batch.some(r=>r.status==='rejected'))failed=true;
  }
  if(failed)throw Error('LiveKit revocation not confirmed');
 }
 // The local test server runs with auto_create disabled. A direct call may never have needed a room there.
 if(!video.direct||video.created)await service(config,'DeleteRoom',{roomCreate:true},{room:video.name},signal);
 if(video.ms)room.spent=(room.spent||0)+video.ms;
 await forgetVideo(storage,room);
 const teacher=room.lasting?.subject||room.teacher;
 if(room.spent&&teacher&&await planSpend(env,teacher,room.spent)){delete room.spent;await storage.put('room',room)}
}
// Every open panel asks about the call every ten seconds, and that is what the minutes on the server are counted by.
function meter(video,member,now){
 const row=video?.members?.[member.id];if(!row?.issued)return;
 if(row.at)video.ms=(video.ms||0)+Math.max(0,Math.min(now-row.at,90000));row.at=now;
}
async function forgetVideo(storage,room){
 delete room.video;
 if(!boardDemonstration(room))delete room.presenterView;
 await storage.put('room',room);
}
export async function leaveVideo(storage,room,member,env){
 const video=room.video,row=video?.members?.[member.id];if(!row)return;
 if(trial(video)){
  if(member.role==='owner'||video.stopping)return closeVideo(storage,room,env);
  try{
   const config=trialConfig(env,video);if(!config)throw Error('Call configuration unavailable');
   await endCallFor(video,member.id,config);
  }catch(e){video.stopping=true;throw e}
  finally{await storage.put('room',room)}
  return;
 }
 if(!video.cloudUrl||member.role==='owner'||video.stopping)return closeVideo(storage,room,env);
 const config=livekitConfig(env,true);
 row.allowed=false;await storage.put('room',room);
 try{
  if(!matches(video,config))throw Error('Wrong LiveKit project');
  await revoke(config,video,row);
 }catch(e){
  video.stopping=true;await storage.put('room',room);throw e;
 }
 delete video.members[member.id];await storage.put('room',room);
}
// A regular meeting presents the board until it ends. A teacher's explicit
// mode choice takes precedence, and assignment rooms keep their own policy.
export function boardDemonstration(room){
 return room.mode==='demo'||!!(room.video&&!room.modeSelected&&(room.kind||'standard')==='standard');
}
export async function videoAction(storage,room,member,action,d,env,now,boardAccess,tight=null){
 meter(room.video,member,now);
 const candidate=livekitConfig(env),owner=member.role==='owner';
 const other=trialConfig(env,room.video),current=()=>trial(room.video);
 // Both change when a call starts or ends, and the answer describes the room after that.
 const own=()=>!current()&&matches(room.video,candidate)?candidate:null,chosen=()=>current()?other:own();
 const config=chosen();
 const cloud=!!(current()||room.video?.cloudUrl||config?.cloud);
 if(cloud&&['video-admit','video-token','video-stop'].includes(action)&&
    (!room.video||d.generation!==room.video.name))return err('Video meeting changed',409);
 const state=()=>json({configured:!!chosen(),cloud,boardDemo:boardDemonstration(room),canShareScreen:!!chosen()&&(owner||allowed(room.video,member)),
  ...(own()?.cloud?{cloudUrl:candidate.url}:{}),
  ...(current()?{provider:'cloudflare',...callView(room.video,member,room,d,now),...(owner?{usage:callUsage(room.video,now)}:{})}:
   room.video?directView(room,member,d,now):owner?{trial:!!other&&!room.video,...(room.lastCall&&other?{lastCall:room.lastCall}:{})}:{}),active:!!room.video&&!room.video.stopping,stopping:!!room.video?.stopping,allowed:!!chosen()&&allowed(room.video,member),asked:!!room.video?.asked?.[member.id],owner,
  // Only the owner may link a video tile to the board member. Names are never used as keys.
  ...(owner?{members:room.members.filter(m=>m.role!=='owner'&&m.role!=='pending').map(m=>{
   const admitted=allowed(room.video,m);
   return {id:m.id,label:m.alias?m.alias+' · '+m.label:m.label,number:m.label,alias:m.alias||'',
    ...boardAccess?.(m),allowed:admitted,asks:!!room.video?.asked?.[m.id],...(admitted?{videoIdentity:room.video.members[m.id].identity}:{})};
  })}:{}),
  generation:room.video?.name||''});
 if(action==='video-state'){
  const answer=state();
  if(room.video)await storage.put('room',room);
  return answer;
 }
 // The teacher's page names those whom it has shown on the start button. Nobody else gets in unasked.
 const letIn=()=>{for(const m of room.members)if(guest(m)&&Array.isArray(d.admit)&&d.admit.includes(m.id))admit(room.video,m)};
 if(action==='video-start'&&d.provider==='cloudflare'){
  if(!owner)return err('Owner only',403);
  if(!other)return err('Video not configured',503);
  if(room.video)return err('Video already started or stopping',409);
  delete room.lastCall;room.video=startCall(other,member.id,now);letIn();
  await storage.put('room',room);return state();
 }
 if(!config&&action!=='video-stop')return err('Video not configured',503);
 if(!['video-token','video-direct','video-ask'].includes(action)&&!owner)return err('Owner only',403);
 try{
  if(action==='video-start'){
   if(room.video)return err('Video already started or stopping',409);
   // Without minutes only two browsers can talk, directly.
   if(tight&&(!config.cloud||d.direct!==true||room.members.filter(m=>guest(m)&&Array.isArray(d.admit)&&d.admit.includes(m.id)).length>1))return json(tight,402);
   const name='mb-video-'+id(),direct=config.cloud&&d.direct===true;
   // Between two people no room at LiveKit is needed, so such a call works with a used up quota as well.
   if(!direct)await service(config,'CreateRoom',{roomCreate:true},{name,max_participants:32,empty_timeout:300,departure_timeout:20});
   room.video={name,...(direct?{direct}:{}),...(tight?{tight}:{}),...(config.cloud?{cloudUrl:config.url}:{}),members:{[member.id]:{identity:id(),allowed:true}}};letIn();
   await storage.put('room',room);return state();
  }
  if(action==='video-stop'){
   await closeVideo(storage,room,env);return state();
  }
  const video=room.video;
  if(!video||video.stopping)return err('Video not active',409);
  if(action==='video-ask'){
   if(!guest(member)||d.generation!==video.name)return err('Video meeting changed',409);
   if(!allowed(video,member)){(video.asked||={})[member.id]=now;await storage.put('room',room);}
   return state();
  }
  if(action==='video-direct'){
   const answer=directAction(room,member,d,now);
   if(answer.error)return json({error:answer.error,...(owner&&answer.plan?{plan:answer.plan}:{})},answer.status);
   await storage.put('room',room);return json(answer);
  }
  if(action==='video-admit'){
   const target=room.members.find(m=>m.id===d.id&&m.role!=='owner'&&m.role!=='pending');
   if(!target||typeof d.allowed!=='boolean')return err('Invalid participant',400);
   const previous=video.members[target.id];
   if(d.allowed){
    if(video.tight&&!previous?.allowed&&liveGuests(room,now).some(id=>id!==target.id))return json(video.tight,402);
    admit(video,target);
   }else if(video.asked?.[target.id]){
    delete video.asked[target.id];
   }else if(previous?.allowed){
    await leaveVideo(storage,room,target,env);return state();
   }
   await storage.put('room',room);return state();
  }
  if(action==='video-token'){
   if(current())return err('Video meeting changed',409);
   if(!allowed(video,member))return err('Video admission required',403);
   const row=video.members[member.id],{identity}=row;
   // A page of an older version asks for LiveKit at once. Then the other side has to follow it there.
   if(video.tight)return json(owner?video.tight:{error:'Plan restricted'},402);
   if(isDirect(video)){toRelay(video,'page');await storage.put('room',room)}
   if(video.direct&&!video.created){
    video.created=true;await storage.put('room',room);
    await service(config,'CreateRoom',{roomCreate:true},{name:video.name,max_participants:32,empty_timeout:300,departure_timeout:20});
   }
   if(config.cloud&&!row.issued){row.issued=true;row.at=now;await storage.put('room',room);}
   const token=await signLivekit(config,identity,{roomJoin:true,room:video.name,canSubscribe:true,canPublish:true,canPublishSources:['camera','microphone','screen_share'],canPublishData:false,canUpdateOwnMetadata:false},now,member.label);
   return json({url:config.url,token,generation:video.name});
  }
  return err('Unknown video action',400);
 }catch(e){
  if(e.limited)return err('LiveKit limit reached',429);
  return err('Video provider unavailable or action not confirmed',503);
 }
}
