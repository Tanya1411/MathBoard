// Trial calls through Cloudflare Realtime, next to the LiveKit ones and under the same rules of admission.
// The service only forwards media: who is in a call and who may see whom is decided here.
// Browsers never receive session identifiers of the service, their own ones included.
import {createRealtimeApi} from './realtime-api.mjs';
export const CALL_ACTIONS=['video-connect','video-publish','video-ready','video-mic','video-unpublish','video-subscribe','video-answer','video-leave'];
export const CALL_SDP_ACTIONS=['video-publish','video-unpublish','video-answer'];
// A tab that was closed without leaving stops asking for the state of the call.
const GONE=75000,MAX_IDS=48;
const random=()=>crypto.randomUUID();
const text=v=>typeof v==='string'&&v.length>0&&v.length<=128;
// Two secrets of the Worker switch the trial on; without them nobody sees it.
export function realtimeConfig(env,origin){
 const {REALTIME_APP_ID:appId,REALTIME_APP_SECRET:appSecret,REALTIME_TEST_TRANSPORT:fixture}=env||{};
 if(!/^[A-Za-z0-9_-]{8,128}$/.test(appId||'')||!/^\S{24,}$/.test(appSecret||''))return null;
 const local=typeof fixture==='function'&&/^https:\/\/127\.0\.0\.1:\d+$/.test(env.ALLOWED_ORIGIN||'');
 if(!local&&origin!=='https://mathboard.pp.ua')return null;
 return {appId,api:createRealtimeApi({appId,appSecret,transport:local?fixture:(url,init)=>fetch(url,init)})};
}
export const callFields=(action,d)=>({generation:d.generation,attempt:d.attempt,...({
 'video-publish':{fresh:d.fresh===true,description:d.description,tracks:d.tracks},
 'video-ready':{ids:d.ids},'video-mic':{on:d.on},
 'video-unpublish':{id:d.id,description:d.description},
 'video-subscribe':{fresh:d.fresh===true,ids:d.ids},
 'video-answer':{description:d.description},'video-leave':{received:d.received}}[action])});
export const startCall=(config,ownerId,now)=>({name:'mb-call-'+random(),provider:'cloudflare',appId:config.appId,started:now,retired:[],people:[],
 members:{[ownerId]:{identity:random(),allowed:true}}});

// What the service still holds for one person: a sending and a receiving session.
function held(row){
 const all=[];
 if(row.out?.tracks.length)all.push({session:row.out.session,mids:row.out.tracks.map(t=>t.mid)});
 if(row.in?.mids.length)all.push({session:row.in.session,mids:row.in.mids});
 return all;
}
function hangUp(video,row){
 video.retired.push(...held(row));
 row.received=(row.received||0)+(row.current||0);
 delete row.out;delete row.in;delete row.attempt;delete row.current;delete row.mic;
}
// Returns what is still not confirmed as closed.
async function close(api,sessions){
 const left=await Promise.all(sessions.map(async ({session,mids})=>{
  try{return {session,mids:await api.forceClose(session,mids)}}catch{return {session,mids}}
 }));
 return left.filter(s=>s.mids.length);
}
export async function endCallFor(video,memberId,config){
 const row=video.members[memberId];if(!row)return;
 row.allowed=false;hangUp(video,row);
 video.left=(video.left||0)+(row.received||0);
 delete video.members[memberId];
 video.retired=await close(config.api,video.retired);
 if(video.retired.length)throw Error('Call closure not confirmed');
}
export async function endCall(video,config){
 for(const row of Object.values(video.members)){row.allowed=false;hangUp(video,row);}
 video.retired=await close(config.api,video.retired);
 if(video.retired.length)throw Error('Call closure not confirmed');
}
export function callUsage(video,now){
 return {minutes:Math.max(0,Math.round((now-video.started)/60000)),people:video.people.length,
  bytes:Object.values(video.members).reduce((n,r)=>n+(r.received||0)+(r.current||0),video.left||0)};
}
// Received traffic is what the service charges for. Browsers count it, so a value is only plausible, never trusted.
function count(row,d,now){
 const n=d.received;
 if(Number.isSafeInteger(n)&&n>=(row.current||0)&&n<=(now-row.since)*2500+5e6)row.current=n;
}
export function callView(video,member,room,d,now){
 const row=video.members[member.id];
 if(!row?.allowed)return {};
 if(text(d.attempt)){
  if(row.attempt!==d.attempt)return {replaced:true};
  row.seen=now;count(row,d,now);
 }
 return {people:room.members.flatMap(m=>{
  const r=video.members[m.id];
  if(m.id===member.id||!r?.allowed||!r.attempt||now-r.seen>GONE)return [];
  return [{id:r.identity,name:m.label,mic:r.mic===true,tracks:(r.out?.tracks||[]).filter(t=>t.ready).map(t=>({id:t.id,kind:t.kind}))}];
 })};
}

const fail=(error,status=409)=>({error,status});
// "enter" runs a function on the stored room under the lock of the room. Requests to the service stay
// outside of it: they take a moment, and everybody's writing on the board would wait for them.
export async function callAction(action,d,config,enter){
 const check=(room,member)=>{
  const video=room.video,row=video?.members[member.id];
  if(video?.provider!=='cloudflare'||video.stopping||video.name!==d.generation)return fail('Video meeting changed');
  if(!row?.allowed)return fail('Video admission required',403);
  if(!config||video.appId!==config.appId)return fail('Video not configured',503);
  if(action!=='video-connect'&&(!text(d.attempt)||row.attempt!==d.attempt))return fail('Joined elsewhere');
  return {video,row};
 };
 const step=fn=>enter(async(room,member,tools)=>{const c=check(room,member);return c.error?c:fn(c.video,c.row,room,member,tools)});
 // The call can end or the person can be removed while the service answers. Then nothing may stay open.
 const drop=async sessions=>{
  const left=await close(config.api,sessions);
  if(left.length)await enter(async(room,_,tools)=>{if(room.video?.provider==='cloudflare'){room.video.retired.push(...left);await tools.save()}return {}});
 };
 const sweep=async found=>{
  if(!found.length)return;
  const left=await close(config.api,found),same=new Set(found.map(s=>s.session));
  await enter(async(room,_,tools)=>{
   if(room.video?.provider==='cloudflare'){room.video.retired=[...room.video.retired.filter(s=>!same.has(s.session)),...left];await tools.save()}
   return {};
  });
 };
 if(action==='video-connect'){
  const r=await step(async(video,row,room,member,tools)=>{
   hangUp(video,row);Object.assign(row,{attempt:random(),seen:tools.now,since:tools.now,current:0});if(!video.people.includes(member.id))video.people.push(member.id);
   await tools.save();tools.tell();return {attempt:row.attempt,old:video.retired};
  });
  if(r.error)return r;
  await sweep(r.old);return {attempt:r.attempt};
 }
 if(action==='video-leave')return step(async(video,row,room,member,tools)=>{
  count(row,d,tools.now);hangUp(video,row);
  await tools.save();tools.tell();return {old:video.retired};
 }).then(async r=>{if(r.error)return r;await sweep(r.old);return {left:true}});
 if(action==='video-mic')return step(async(video,row,room,member,tools)=>{
  if(typeof d.on!=='boolean')return fail('Invalid state',400);
  row.mic=d.on;await tools.save();tools.tell();return {on:d.on};
 });
 if(action==='video-ready')return step(async(video,row,room,member,tools)=>{
  if(!Array.isArray(d.ids)||!row.out)return fail('Invalid track',400);
  for(const t of row.out.tracks)if(d.ids.includes(t.id))t.ready=true;
  await tools.save();tools.tell();return {ready:true};
 });
 if(action==='video-publish'){
  const plan=await step(async(video,row,room,member)=>{
   const kinds=member.role==='owner'?['audio','video','screen']:['audio','video'],tracks=d.tracks;
   if(!Array.isArray(tracks)||!tracks.length||tracks.length>3||tracks.some(t=>!kinds.includes(t?.kind)||!text(t.mid))||
    new Set(tracks.map(t=>t.kind)).size!==tracks.length)return fail('Invalid publication',400);
   if(!d.fresh&&(!row.out||row.out.tracks.some(old=>tracks.some(t=>t.kind===old.kind))))return fail('Already published');
   return {session:d.fresh?null:row.out.session};
  });
  if(plan.error)return plan;
  const wanted=d.tracks.map(t=>({kind:t.kind,mid:t.mid,trackName:random()}));
  let session=plan.session,answer;
  try{
   session||=await config.api.createSession();
   answer=await config.api.publish(session,d.description,wanted);
   if(answer.tracks.some(t=>!t.confirmed))throw Error('Partial publication');
  }catch{
   if(session)await drop([{session,mids:wanted.map(t=>t.mid)}]);
   return fail('Media service did not confirm',503);
  }
  const layered=/\r?\na=simulcast:/.test(answer.description.sdp);
  const done=await step(async(video,row,room,member,tools)=>{
   if(plan.session&&row.out?.session!==plan.session)return fail('Connection replaced');
   if(!plan.session){if(row.out?.tracks.length)video.retired.push({session:row.out.session,mids:row.out.tracks.map(t=>t.mid)});row.out={session,tracks:[]};}
   row.out.tracks.push(...wanted.map(t=>({id:t.trackName,kind:t.kind,mid:t.mid,...(layered&&t.kind==='video'?{layered}:{})})));
   await tools.save();return {old:plan.session?[]:video.retired};
  });
  if(done.error){await drop([{session,mids:wanted.map(t=>t.mid)}]);return done;}
  await sweep(done.old);
  return {description:answer.description,tracks:wanted.map(t=>({id:t.trackName,mid:t.mid}))};
 }
 if(action==='video-unpublish'){
  const plan=await step(async(video,row,room,member,tools)=>{
   const track=row.out?.tracks.find(t=>t.id===d.id);if(!track)return fail('Unknown track');
   row.out.tracks=row.out.tracks.filter(t=>t!==track);
   await tools.save();tools.tell();return {session:row.out.session,mid:track.mid};
  });
  if(plan.error)return plan;
  try{return {description:await config.api.unpublish(plan.session,plan.mid,d.description)}}
  catch{await drop([{session:plan.session,mids:[plan.mid]}]);return fail('Media service did not confirm',503)}
 }
 if(action==='video-subscribe'){
  const plan=await step(async(video,row)=>{
   if(!Array.isArray(d.ids)||!d.ids.length||d.ids.length>MAX_IDS)return fail('Invalid subscription',400);
   if(!d.fresh&&!row.in)return fail('Connection required');
   const tracks=Object.values(video.members).filter(r=>r!==row&&r.allowed&&r.out).flatMap(r=>r.out.tracks.filter(t=>t.ready&&d.ids.includes(t.id))
    .map(t=>({sessionId:r.out.session,trackName:t.id,layered:t.layered})));
   return {session:d.fresh?null:row.in.session,tracks};
  });
  if(plan.error)return plan;
  if(!plan.tracks.length)return {description:null,tracks:[]};
  let session=plan.session,offer;
  try{session||=await config.api.createSession();offer=await config.api.subscribe(session,plan.tracks)}
  catch{return fail('Media service did not confirm',503)}
  const got=offer.tracks.filter(t=>t.confirmed),mids=got.map(t=>t.mid);
  if(!got.length)return {description:null,tracks:[]};
  const done=await step(async(video,row,room,member,tools)=>{
   if(plan.session&&row.in?.session!==plan.session)return fail('Connection replaced');
   if(!plan.session){if(row.in?.mids.length)video.retired.push(row.in);row.in={session,mids:[]};}
   row.in.mids.push(...mids);await tools.save();return {old:plan.session?[]:video.retired};
  });
  if(done.error){await drop([{session,mids}]);return done;}
  await sweep(done.old);
  return {description:offer.description,tracks:got.map(t=>({id:t.trackName,mid:t.mid}))};
 }
 if(action==='video-answer'){
  const plan=await step(async(video,row)=>row.in?{session:row.in.session}:fail('No offer pending'));
  if(plan.error)return plan;
  try{await config.api.answer(plan.session,d.description);return {accepted:true}}catch{return fail('Media service did not confirm',503)}
 }
 return fail('Unknown video action',400);
}
