// Cloudflare Realtime admission/track registry prototype. No network I/O.
// Call only from the authenticated room Durable Object, never from browser input.
// Persist each mutation before sending any provider request.
const fail=(message)=>{throw new Error(message)};
const identifier=(v)=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const check=(v)=>{if(!identifier(v))fail('Invalid identifier');return v};
const find=(state,id)=>state.members.find(m=>m.id===id);
function current(state,generation){
 if(state.generation!==generation||state.stopping)fail('Inactive generation');
}
function admitted(state,generation,id){
 current(state,generation);
 const member=find(state,id);
 if(!member)fail('Admission required');
 return member;
}
function owner(state,generation,id){
 const member=admitted(state,generation,id);
 if(member.id!==state.owner)fail('Owner only');
}
export function startRealtime(ownerId,generation){
 return {owner:check(ownerId),generation:check(generation),stopping:false,members:[{id:ownerId,session:null,tracks:[]} ]};
}
// target must be resolved by the host room's authenticated roster, not by an SFU ID.
export function admitRealtime(state,generation,ownerId,target){
 owner(state,generation,ownerId);
 if(!target||!['editor','viewer'].includes(target.role))fail('Eligible room member required');
 check(target.id);
 if(!find(state,target.id)){
  if(state.members.length>=32)fail('Room capacity reached');
  state.members.push({id:target.id,session:null,tracks:[]});
 }
}
// session is obtained from a successful server-side SFU session creation response.
export function bindRealtimeSession(state,generation,id,session){
 const m=admitted(state,generation,id);
 check(session);
 if(m.session||state.members.some(a=>a.session===session))fail('Session already bound');
 m.session=session;
}
// track names and mids must be issued/confirmed on the server, not supplied unchecked by a client.
export function registerRealtimeTrack(state,generation,id,track){
 const m=admitted(state,generation,id);
 if(!m.session)fail('Session required');
 if(!track||!['audio','video'].includes(track.kind))fail('Only camera and microphone allowed');
 check(track.trackName);check(track.mid);
 if(m.tracks.some(t=>t.kind===track.kind||t.trackName===track.trackName||t.mid===track.mid))fail('Duplicate track');
 m.tracks.push({kind:track.kind,trackName:track.trackName,mid:track.mid});
}
// Resolve remote track names only from the current room registry, never arbitrary session/track pairs.
export function realtimeSubscription(state,generation,subscriberId,publisherId,kind){
 const subscriber=admitted(state,generation,subscriberId),publisher=admitted(state,generation,publisherId);
 if(subscriber===publisher||!subscriber.session||!publisher.session)fail('Invalid subscription');
 const track=publisher.tracks.find(t=>t.kind===kind);
 if(!track)fail('Unknown track');
 return {receiverSession:subscriber.session,track:{location:'remote',sessionId:publisher.session,trackName:track.trackName}};
}
// Fail closed: no further admission, publication or subscription until cleanup is confirmed.
// A future provider adapter must close every publisher AND receiver subscription, including late responses.
export function stopRealtime(state,generation,ownerId){
 owner(state,generation,ownerId);
 state.stopping=true;
}
export function revokeRealtime(state,generation,ownerId,targetId){
 owner(state,generation,ownerId);
 if(targetId===ownerId||!find(state,targetId))fail('Invalid participant');
 state.stopping=true;
}
