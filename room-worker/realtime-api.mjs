// Server-side adapter of the Cloudflare Realtime SFU Connection API. The secret never leaves the Worker.
// Every call either returns confirmed results or throws: an ambiguous answer is never taken for success.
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
const unique=(items,key)=>{if(new Set(items.map(key)).size!==items.length)throw Error('Duplicate media track');return items};
export function createRealtimeApi({appId,appSecret,transport}){
 id(appId);
 if(typeof appSecret!=='string'||!appSecret||typeof transport!=='function')throw Error('Realtime not configured');
 const path=(session,suffix)=>'/sessions/'+id(session)+suffix;
 async function request(method,path,body){
  let response,result;
  try{
   // Workers reject redirect mode "error". Manual mode never follows one, and a 3xx is not ok.
   response=await transport(BASE+appId+path,{method,headers:{Authorization:'Bearer '+appSecret,'Content-Type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(9000),...(body===undefined?{}:{body:JSON.stringify(body)})});
   if(response.ok)result=await response.json();
  }catch{throw Error('Realtime request unconfirmed')}
  if(!response.ok)throw Object.assign(Error('Realtime request refused'),{gone:response.status===404||response.status===410});
  if(!result||typeof result!=='object'||Array.isArray(result)||result.errorCode)throw Error('Realtime response unconfirmed');
  return result;
 }
 return Object.freeze({
  async createSession(){return id((await request('POST','/sessions/new')).sessionId)},
  // The answer may cover only a part of the tracks, so the caller checks "confirmed" of each.
  async publish(session,description,tracks){
   const entries=unique(unique(list(tracks,3).map(t=>({location:'local',mid:id(t.mid),trackName:id(t.trackName)})),t=>t.mid),t=>t.trackName);
   const r=await request('POST',path(session,'/tracks/new'),{sessionDescription:sdp(description,'offer'),tracks:entries});
   return {description:sdp(r.sessionDescription,'answer'),tracks:results(r.tracks,entries,(row,e)=>row.mid===e.mid)};
  },
  // Without a single confirmed track the service has nothing to offer, which is not an error.
  async subscribe(session,tracks){
   const entries=unique(list(tracks).map(t=>({location:'remote',sessionId:id(t.sessionId),trackName:id(t.trackName),
    // Two sizes of the camera picture: the service moves a weak connection to the smaller one.
    ...(t.layered?{simulcast:{preferredRid:'a',priorityOrdering:'asciibetical',ridNotAvailable:'asciibetical'}}:{})})),t=>t.sessionId+':'+t.trackName);
   if(entries.some(t=>t.sessionId===session))throw Error('Self subscription');
   const r=await request('POST',path(session,'/tracks/new'),{tracks:entries});
   const rows=results(r.tracks,entries,(row,e)=>row.sessionId===e.sessionId);
   return {description:rows.some(t=>t.confirmed)?sdp(r.sessionDescription,'offer'):null,tracks:rows};
  },
  async answer(session,description){
   await request('PUT',path(session,'/renegotiate'),{sessionDescription:sdp(description,'answer')});
  },
  // The browser removes its own track: an ordinary exchange, after which the media line can be reused.
  async unpublish(session,mid,description){
   const r=await request('PUT',path(session,'/tracks/close'),{tracks:[{mid:id(mid)}],sessionDescription:sdp(description,'offer'),force:false});
   return sdp(r.sessionDescription,'answer');
  },
  // Stops media without the browser. Returns the tracks whose end is not confirmed.
  async forceClose(session,mids){
   const wanted=[...new Set(list(mids,256).map(id))];let r;
   try{r=await request('PUT',path(session,'/tracks/close'),{tracks:wanted.map(mid=>({mid})),force:true})}
   catch(e){if(e.gone)return [];throw e}
   const rows=Array.isArray(r.tracks)?r.tracks:[];
   return wanted.filter(mid=>{
    const own=rows.filter(t=>t?.mid===mid);
    return own.length!==1||own[0].errorCode&&own[0].errorCode!=='close_track_error';
   });
  }
 });
}
function results(rows,entries,same){
 if(!Array.isArray(rows))throw Error('Realtime track results unconfirmed');
 return entries.map(entry=>{
  const matched=rows.filter(r=>r?.trackName===entry.trackName&&same(r,entry)),row=matched[0];
  return matched.length!==1||row.errorCode||!validId(row.mid)?{...entry,confirmed:false}:{...entry,mid:row.mid,confirmed:true};
 });
}
