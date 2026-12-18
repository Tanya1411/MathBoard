// Test-only HTTP bridge for the room Durable Object. Production cannot enable
// this by setting a flag: a synthetic transport function is also required.
import {createRealtimeApi} from './realtime-api.mjs';
import {beginRoomRealtime,admitRoomRealtime,connectRoomRealtime,publishRoomRealtime,confirmRoomPublication,subscribeRoomRealtime,answerRoomRealtime,stopRoomRealtime,cleanupRoomRealtime} from './realtime-room.mjs';
export const REALTIME_ACTIONS=['realtime-state','realtime-start','realtime-admit','realtime-connect','realtime-publish','realtime-published','realtime-subscribe','realtime-answer','realtime-stop','realtime-revoke','realtime-disconnect'];
export function realtimeTestApi(env){
 try{
  if(env.REALTIME_MODE!=='local-test'||!/^https:\/\/127\.0\.0\.1:[0-9]+$/.test(env.ALLOWED_ORIGIN)||typeof env.REALTIME_TEST_TRANSPORT!=='function')return null;
  return createRealtimeApi({appId:'synthetic-app',appSecret:'synthetic-secret',transport:env.REALTIME_TEST_TRANSPORT});
 }catch{return null}
}
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
export function realtimeFields(action,d){
 const generation=d.generation;
 switch(action){
  case 'realtime-admit':case 'realtime-revoke':return {generation,id:d.id};
  case 'realtime-publish':return {generation,description:d.description,tracks:d.tracks};
  case 'realtime-subscribe':return {generation,id:d.id,kind:d.kind};
  case 'realtime-answer':return {generation,description:d.description};
  default:return {generation};
 }
}
function state(room,member,api){
 const s=room.realtime,owner=member.role==='owner',admitted=!!s?.members.some(m=>m.id===member.id);
 return {provider:'realtime',configured:!!api,owner,active:!!s&&!s.stopping&&!s.uncertain,stopping:!!s&&(s.stopping||s.uncertain),allowed:!!api&&admitted&&!s?.stopping&&!s?.uncertain,
  generation:admitted||owner?s?.generation||'':'',
  ...(owner?{members:room.members.filter(m=>!['owner','pending'].includes(m.role)).map(m=>({id:m.id,label:m.label,allowed:!!s?.members.some(a=>a.id===m.id)}))}:{}),
  publications:!!api&&admitted&&s&&!s.stopping&&!s.uncertain?s.members.filter(m=>m.id!==member.id&&!s.pending.includes(m.id)).flatMap(m=>m.tracks.map(t=>({id:m.id,kind:t.kind}))):[]};
}
export async function realtimeRoomAction(storage,room,member,action,d,env){
 const api=realtimeTestApi(env);
 if(action==='realtime-state')return json(state(room,member,api));
 if(!api)return json({error:'Realtime not configured'},503);
 if(['realtime-start','realtime-admit','realtime-stop','realtime-revoke'].includes(action)&&member.role!=='owner')return json({error:'Owner only'},403);
 try{
  switch(action){
   case 'realtime-start':if(room.video)throw Error('Existing video session');await beginRoomRealtime(storage,room,member);break;
   case 'realtime-admit':await admitRoomRealtime(storage,room,member,d.generation,d.id);break;
   case 'realtime-connect':return json(await connectRoomRealtime(storage,room,member,d.generation,api));
   case 'realtime-publish':return json(await publishRoomRealtime(storage,room,member,d.generation,d.description,d.tracks,api));
   case 'realtime-published':await confirmRoomPublication(storage,room,member,d.generation);break;
   case 'realtime-subscribe':return json(await subscribeRoomRealtime(storage,room,member,d.generation,d.id,d.kind,api));
   case 'realtime-answer':return json(await answerRoomRealtime(storage,room,member,d.generation,d.description,api));
   case 'realtime-disconnect':
    if(!room.realtime||room.realtime.generation!==d.generation||!room.realtime.members.some(m=>m.id===member.id))return json({error:'Admission required'},403);
    if(!await cleanupRealtimeRoom(storage,room,env))return json({error:'Media closure not confirmed'},503);
    break;
   case 'realtime-stop':case 'realtime-revoke':
    if(action==='realtime-revoke'&&typeof d.id!=='string')throw Error('Participant required');
    if(!await stopRoomRealtime(storage,room,member,d.generation,api,action==='realtime-revoke'?d.id:undefined))return json({error:'Media closure not confirmed'},503);
    break;
   default:return json({error:'Invalid Realtime action'},400);
  }
  return json(state(room,member,api));
 }catch{return json({error:'Realtime action rejected or unconfirmed'},409)}
}
export async function cleanupRealtimeRoom(storage,room,env){
 if(!room.realtime)return true;
 const api=realtimeTestApi(env);
 if(!api){
  room.realtime.stopping=true;await storage.put('room',room);return false;
 }
 return cleanupRoomRealtime(storage,room,api);
}
