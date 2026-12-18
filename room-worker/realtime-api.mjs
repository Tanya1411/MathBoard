// Server-side Connection API adapter, not wired into the deployed Worker.
// The room must serialize negotiation, authorize every operation, and retain pending cleanup.
const BASE='https://rtc.live.cloudflare.com/v1/apps/';
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
function id(v){if(!validId(v))throw Error('Invalid Realtime identifier');return v}
function sdp(v,type){
 if(v?.type!==type||typeof v.sdp!=='string'||v.sdp.length>262144||!/^v=0\r?\n/.test(v.sdp))throw Error('Invalid media description');
 if(/(?:^|\r?\n)m=application\b/i.test(v.sdp))throw Error('Data channels disabled');
 return {type,sdp:v.sdp};
}
function list(items,max=64){
 if(!Array.isArray(items)||items.length<1||items.length>max)throw Error('Invalid track list');
 return items;
}
function distinct(items,key){
 if(new Set(items.map(x=>x[key])).size!==items.length)throw Error('Duplicate media track');
 return items;
}
// Explicit dependency injection: tests pass a fake fetch; this module alone cannot contact the service.
export function createRealtimeApi({appId,appSecret,transport}){
 id(appId);
 if(typeof appSecret!=='string'||!appSecret||typeof transport!=='function')throw Error('Realtime not configured');
 const sessionPath=(session,suffix='')=>'/sessions/'+id(session)+suffix;
 async function request(method,path,body){
  let response,result;
  try{
   response=await transport(BASE+appId+path,{method,headers:{Authorization:'Bearer '+appSecret,'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(10000),...(body===undefined?{}:{body:JSON.stringify(body)})});
   if(!response.ok)throw Error();
   result=await response.json();
  }catch{throw Error('Realtime request unconfirmed')}
  if(!result||typeof result!=='object'||Array.isArray(result)||result.errorCode)throw Error('Realtime response unconfirmed');
  return result;
 }
 return Object.freeze({
  async createSession(){
   const r=await request('POST','/sessions/new');
   return id(r.sessionId);
  },
  async publish(session,description,tracks){
   const entries=distinct(list(tracks,2).map(t=>({location:'local',mid:id(t.mid),trackName:id(t.trackName)})),'mid');
   if(new Set(entries.map(t=>t.trackName)).size!==entries.length)throw Error('Duplicate media track');
   const r=await request('POST',sessionPath(session,'/tracks/new'),{sessionDescription:sdp(description,'offer'),tracks:entries});
   // Return the mapping even for partial allocations; caller must persist all successful MIDs
   // and complete negotiation or block the generation for cleanup.
   return {sessionDescription:sdp(r.sessionDescription,'answer'),tracks:validateResults(r.tracks,entries,'local')};
  },
  async subscribe(session,tracks){
   const entries=list(tracks).map(t=>({location:'remote',sessionId:id(t.sessionId),trackName:id(t.trackName)}));
   if(new Set(entries.map(t=>t.sessionId+':'+t.trackName)).size!==entries.length)throw Error('Duplicate subscription');
   if(entries.some(t=>t.sessionId===session))throw Error('Self subscription');
   const r=await request('POST',sessionPath(session,'/tracks/new'),{tracks:entries});
   const result=validateResults(r.tracks,entries,'remote');
   return {sessionDescription:sdp(r.sessionDescription,'offer'),requiresImmediateRenegotiation:true,tracks:result};
  },
  async answer(session,description){
   await request('PUT',sessionPath(session,'/renegotiate'),{sessionDescription:sdp(description,'answer')});
  },
  async forceClose(session,mids){
   const entries=distinct(list(mids).map(mid=>({mid:id(mid)})),'mid');
   const r=await request('PUT',sessionPath(session,'/tracks/close'),{tracks:entries,force:true});
   const received=Array.isArray(r.tracks)?r.tracks:[];
   const closed=[],pending=[];
   for(const {mid} of entries){
    const rows=received.filter(t=>t?.mid===mid);
    const row=rows[0];
    if(r.requiresImmediateRenegotiation!==true&&rows.length===1&&(!row.errorCode||row.errorCode==='close_track_error'))closed.push(mid);
    else pending.push(mid);
   }
   return {closed,pending};
  }
 });
}
function validateResults(rows,entries,location){
 if(!Array.isArray(rows))throw Error('Realtime track results unconfirmed');
 return entries.map(entry=>{
  const matched=rows.filter(r=>r?.trackName===entry.trackName&&(location==='local'?r.mid===entry.mid:r.sessionId===entry.sessionId));
  const row=matched[0];
  if(matched.length!==1||row.errorCode||!validId(row.mid))return {...entry,confirmed:false};
  return {...entry,mid:row.mid,confirmed:true};
 });
}
