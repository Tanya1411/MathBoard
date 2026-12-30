// One-to-one calls go straight between two browsers and cost no minutes of LiveKit.
// The room only introduces the two: it keeps the last offer and answer until the call ends.
// A failed connection, a third person or a page of an older version moves the call to LiveKit for good.
const GONE=35000,ALIVE=15000;
const text=v=>typeof v==='string'&&v.length>0&&v.length<=64;
const sdp=v=>typeof v==='string'&&v.length<=30000&&/^v=0\r?\n/.test(v);
export const isDirect=video=>!!video?.direct&&!video.relay;
export const directFields=d=>({generation:d.generation,op:d.op,attempt:d.attempt,to:d.to,id:d.id,sdp:d.sdp,why:d.why});
const others=(video,member,now)=>Object.entries(video.members).filter(([id,r])=>id!==member.id&&r.allowed&&r.attempt&&now-r.seen<GONE);
export const liveGuests=(room,now)=>others(room.video,{},now).map(([id])=>id).filter(id=>room.members.some(m=>m.id===id&&m.role!=='owner'));
const none=video=>({error:'Plan restricted',status:402,plan:video.tight.plan});
function forget(row){delete row.attempt;delete row.seen;delete row.offer;delete row.answer}
export function toRelay(video,why){video.relay=true;video.relayWhy=why;for(const row of Object.values(video.members))forget(row)}
export function directView(room,member,d,now){
 const {video}=room;if(!isDirect(video))return {direct:false,...(video.relayWhy?{relayWhy:video.relayWhy}:{})};
 const row=video.members[member.id];
 if(!row?.allowed)return {direct:true};
 if(text(d.attempt)){if(row.attempt!==d.attempt)return {direct:true,replaced:true};row.seen=now;}
 const mine=signal=>signal&&row.attempt&&signal.to===row.attempt?{id:signal.id,sdp:signal.sdp}:undefined;
 return {direct:true,people:others(video,member,now).map(([id,r])=>{
  const m=room.members.find(x=>x.id===id);
  return {id:r.identity,name:m?.label||'Учасник',owner:m?.role==='owner',attempt:r.attempt,offer:mine(r.offer),answer:mine(r.answer)};
 })};
}
// Returns what to answer, or an error with its status.
export function directAction(room,member,d,now){
 const {video}=room,row=video?.members?.[member.id];
 if(!video||video.stopping||video.name!==d.generation)return {error:'Video meeting changed',status:409};
 if(!row?.allowed)return {error:'Video admission required',status:403};
 if(!isDirect(video))return {relay:true};
 if(d.op==='join'){
  if(others(video,member,now).length>1){if(video.tight)return none(video);toRelay(video,'group');return {relay:true}}
  forget(row);row.attempt=crypto.randomUUID();row.seen=now;return {attempt:row.attempt};
 }
 if(!text(d.attempt)||row.attempt!==d.attempt)return {error:'Joined elsewhere',status:409};
 row.seen=now;
 if(d.op==='leave'){forget(row);return {left:true}}
 if(d.op==='offer'||d.op==='answer'){
  if(!text(d.to)||!text(d.id)||!sdp(d.sdp))return {error:'Invalid media description',status:400};
  row[d.op]={to:d.to,id:d.id,sdp:d.sdp};return {sent:true};
 }
 if(d.op==='relay'){
  // Somebody who has just closed the page cannot be reached either, and one person needs no server.
  if(!others(video,member,now).some(([,r])=>now-r.seen<ALIVE))return {relay:false};
  if(video.tight)return none(video);
  // The teacher is told the kinds of routes that were tried, never an address.
  toRelay(video,'network'+(typeof d.why==='string'&&/^[a-z/, -]{1,60}$/.test(d.why)?':'+d.why:''));return {relay:true};
 }
 return {error:'Unknown video action',status:400};
}
