// Room-level orchestration prototype. The calling Durable Object MUST serialize
// every call (including leave/expiry) and supply an authenticated roster member.
// No production route invokes this module yet.
import {startRealtime,admitRealtime,bindRealtimeSession,registerRealtimeTrack,realtimeSubscription,stopRealtime,revokeRealtime} from './realtime-policy.mjs';
const bad=message=>{throw Error(message)};
function active(room,member,generation){
 const s=room.realtime;
 if(!s||s.stopping||s.uncertain||s.generation!==generation)bad('Inactive realtime generation');
 if(!room.members.some(m=>m.id===member.id&&m.role!=='pending'))bad('Room membership required');
 const row=s.members.find(m=>m.id===member.id);
 if(!row)bad('Admission required');
 return {s,row};
}
const save=(storage,room)=>storage.put('room',room);
function requireOwner(room,member){
 if(member.role!=='owner'||!room.members.some(m=>m.id===member.id&&m.role==='owner'))bad('Owner only');
}
export async function beginRoomRealtime(storage,room,member){
 requireOwner(room,member);
 if(room.realtime)bad('Previous generation not cleared');
 room.realtime={...startRealtime(member.id,crypto.randomUUID()),uncertain:false,allocations:[],pending:[]};
 await save(storage,room);
 return room.realtime.generation;
}
export async function admitRoomRealtime(storage,room,member,generation,targetId){
 requireOwner(room,member);
 const {s}=active(room,member,generation);
 const t=room.members.find(m=>m.id===targetId);
 admitRealtime(s,generation,member.id,t?.role==='guest'?{...t,role:'editor'}:t);
 await save(storage,room);
}
async function mutate(storage,room,s,operation){
 // A crash or ambiguous reply must not silently permit new media operations.
 // Set the persisted uncertainty latch before each network mutation.
 s.uncertain=true;await save(storage,room);
 try{
  const output=await operation();
  s.uncertain=false;await save(storage,room);
  return output;
 }catch{
  s.stopping=true;await save(storage,room);
  bad('Realtime operation unconfirmed');
 }
}
function available(s,row){
 if(s.uncertain||s.pending.includes(row.id))bad('Negotiation pending');
}
export async function connectRoomRealtime(storage,room,member,generation,api){
 const {s,row}=active(room,member,generation);available(s,row);
 if(row.session)bad('Session already exists');
 return mutate(storage,room,s,async()=>{
  bindRealtimeSession(s,generation,member.id,await api.createSession());
  return {sessionReady:true}; // Never returns provider credentials or raw session ID.
 });
}
function addAllocation(s,session,mid){
 if(!s.allocations.some(t=>t.session===session&&t.mid===mid))s.allocations.push({session,mid});
}
export async function publishRoomRealtime(storage,room,member,generation,description,tracks,api){
 const {s,row}=active(room,member,generation);available(s,row);
 if(!row.session)bad('Session required');
 if(!Array.isArray(tracks)||!tracks.length||tracks.length>2||tracks.some(t=>!['audio','video'].includes(t.kind)||typeof t.mid!=='string')||new Set(tracks.map(t=>t.kind)).size!==tracks.length||tracks.some(t=>row.tracks.some(old=>old.kind===t.kind)))bad('Invalid publication');
 const requested=tracks.map(t=>({kind:t.kind,mid:t.mid,trackName:crypto.randomUUID()}));
 return mutate(storage,room,s,async()=>{
  const r=await api.publish(row.session,description,requested);
  for(const t of r.tracks.filter(t=>t.confirmed))addAllocation(s,row.session,t.mid);
  if(r.tracks.length!==requested.length||r.tracks.some(t=>!t.confirmed))bad('Publication unconfirmed');
  for(const t of requested)registerRealtimeTrack(s,generation,member.id,t);
  // The local answer still needs to be applied in the browser. Wait for explicit acknowledgement.
  s.pending.push(row.id);
  return {sessionDescription:r.sessionDescription};
 });
}
export async function confirmRoomPublication(storage,room,member,generation){
 const {s,row}=active(room,member,generation);
 if(s.uncertain||!s.pending.includes(row.id)||row.needsAnswer)bad('No publication acknowledgement expected');
 s.pending=s.pending.filter(id=>id!==row.id);await save(storage,room);
}
export async function subscribeRoomRealtime(storage,room,member,generation,publisherId,kind,api){
 const {s,row}=active(room,member,generation);available(s,row);
 const plan=realtimeSubscription(s,generation,member.id,publisherId,kind);
 const pub=s.members.find(m=>m.id===publisherId);
 if(s.pending.includes(pub.id))bad('Publisher negotiation pending');
 const key=publisherId+':'+kind;
 if(row.subscriptions?.includes(key))bad('Duplicate subscription');
 return mutate(storage,room,s,async()=>{
  const r=await api.subscribe(plan.receiverSession,[plan.track]);
  for(const t of r.tracks.filter(t=>t.confirmed))addAllocation(s,row.session,t.mid);
  if(r.tracks.length!==1||!r.tracks[0].confirmed)bad('Subscription unconfirmed');
  row.subscriptions=[...(row.subscriptions||[]),key];row.needsAnswer=true;s.pending.push(row.id);
  return {sessionDescription:r.sessionDescription,mid:r.tracks[0].mid};
 });
}
export async function answerRoomRealtime(storage,room,member,generation,description,api){
 const {s,row}=active(room,member,generation);
 if(s.uncertain||!row.needsAnswer||!s.pending.includes(row.id))bad('No offer pending');
 return mutate(storage,room,s,async()=>{
  await api.answer(row.session,description);
  row.needsAnswer=false;s.pending=s.pending.filter(id=>id!==row.id);
  return {accepted:true};
 });
}
// Call on board leave/expiry as well as explicit owner stop or revocation.
// Uncertain operations are never taken as evidence of successful closure.
export async function cleanupRoomRealtime(storage,room,api){
 const s=room.realtime;if(!s)return true;
 s.stopping=true;await save(storage,room);
 for(const session of [...new Set(s.allocations.map(a=>a.session))]){
  const mids=s.allocations.filter(a=>a.session===session).map(a=>a.mid);
  try{
   const result=await api.forceClose(session,mids);
   s.allocations=s.allocations.filter(a=>a.session!==session||!result.closed.includes(a.mid));
   await save(storage,room);
  }catch{/* leave allocations pending for retry */}
 }
 if(s.uncertain||s.allocations.length)return false;
 delete room.realtime;await save(storage,room);return true;
}
export async function stopRoomRealtime(storage,room,member,generation,api,targetId){
 requireOwner(room,member);
 const s=room.realtime;
 if(!s||s.generation!==generation)bad('Inactive realtime generation');
 if(!s.stopping){
  if(targetId===undefined)stopRealtime(s,generation,member.id);
  else revokeRealtime(s,generation,member.id,targetId);
 }
 return cleanupRoomRealtime(storage,room,api);
}
