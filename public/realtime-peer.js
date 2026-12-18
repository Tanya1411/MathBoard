// Local Realtime browser transport prototype. No microphone/camera request on join.
// The authenticated room bridge handles every SFU operation.
(()=>{'use strict';
function create({request,generation,Peer=globalThis.RTCPeerConnection,capture=c=>navigator.mediaDevices.getUserMedia(c),onTrack=()=>{},onLocal=()=>{},onError=()=>{}}){
 if(location.hostname!=='127.0.0.1'||typeof Peer!=='function')throw Error('Тестовий транспорт недоступний.');
 const pc=new Peer({iceServers:[]});let closed=false,connected=false,tail=Promise.resolve(),remoteCount=0,cancelGather=null;
 const sources=new Map(),subscriptions=new Set(),remote=new Map(),waiting=new Map();
 const call=(action,fields={})=>request(action,{generation,...fields});
 const live=()=>{if(closed)throw Error('Відеозустріч завершена.');};
 const serialized=fn=>{const p=tail.then(()=>{live();return fn()});tail=p.catch(()=>{});return p};
 const check=async p=>{const v=await p;live();return v};
 const stop=()=>{if(closed)return;closed=true;connected=false;cancelGather?.();for(const v of sources.values())v.track?.stop();sources.clear();pc.close();};
 const disconnect=()=>{if(closed)return Promise.resolve();stop();return call('realtime-disconnect').catch(()=>{});};
 function deliver(mid,track){const p=remote.get(mid);if(p)onTrack(track,p.id,p.kind);else waiting.set(mid,track);}
 pc.ontrack=e=>{if(!closed)deliver(e.transceiver.mid,e.track);};
 pc.onconnectionstatechange=()=>{if(!closed&&['failed','closed'].includes(pc.connectionState)){disconnect();onError('Відеоз’єднання втрачено.');}};
 async function gather(){
  live();if(pc.iceGatheringState==='complete')return;
  // Full-candidate SDP is required here: the room bridge has no trickle-ICE route.
  await new Promise((resolve,reject)=>{
   let timer,finished=false;
   const finish=error=>{if(finished)return;finished=true;clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',change);cancelGather=null;if(error)reject(error);else resolve();};
   const change=()=>{if(pc.iceGatheringState==='complete')finish();};
   cancelGather=()=>finish(Error('Відеозустріч завершена.'));
   pc.addEventListener('icegatheringstatechange',change);
   timer=setTimeout(()=>finish(Error('Не завершено збір мережевих кандидатів.')),12000);change();
  });live();
 }
 async function description(type){const d=type==='offer'?await pc.createOffer():await pc.createAnswer();await check(pc.setLocalDescription(d));await gather();return {type:pc.localDescription.type,sdp:pc.localDescription.sdp};}
 function toggle(kind){return serialized(async()=>{
  const old=sources.get(kind);
  if(old?.track){old.track.stop();old.track=null;await check(old.sender.replaceTrack(null));onLocal(null,kind);return false;}
  const stream=await capture(kind==='video'?{video:true,audio:false}:{audio:true,video:false});
  const track=stream.getTracks().find(t=>t.kind===kind);for(const t of stream.getTracks())if(t!==track)t.stop();
  if(closed||!track){track?.stop();throw Error('Доступ до пристрою не підтверджено.');}
  try{
   if(old){await check(old.sender.replaceTrack(track));old.track=track;}
   else{
    const trx=pc.addTransceiver(track,{direction:'sendonly'});sources.set(kind,{track,sender:trx.sender});const offer=await description('offer');
    const data=await check(call('realtime-publish',{description:offer,tracks:[{kind,mid:trx.mid}]}));
    await check(pc.setRemoteDescription(data.sessionDescription));await check(call('realtime-published'));
   }
   onLocal(track,kind);return true;
  }catch(e){track.stop();await disconnect();onError('Не вдалося підключити медіапотік.');throw e;}
 });}
 async function sync(publications){return serialized(async()=>{
  for(const p of publications||[]){
   if(!p||!['audio','video'].includes(p.kind)||typeof p.id!=='string')continue;
   const k=p.id+':'+p.kind;if(subscriptions.has(k))continue;
   if(remoteCount>=62)break;
   const data=await check(call('realtime-subscribe',{id:p.id,kind:p.kind}));
   remote.set(data.mid,p);const t=waiting.get(data.mid);if(t){waiting.delete(data.mid);onTrack(t,p.id,p.kind);}
   await check(pc.setRemoteDescription(data.sessionDescription));
   const answer=await description('answer');await check(call('realtime-answer',{description:answer}));subscriptions.add(k);remoteCount++;
  }
 }).catch(async e=>{if(!closed){await disconnect();onError('Не вдалося отримати відеопотік.');}throw e});}
 return {async join(){try{const result=await check(call('realtime-connect'));if(result?.sessionReady!==true)throw Error('Не підтверджено сеанс відеозв’язку.');connected=true;}catch(e){stop();throw e}},get state(){return connected?'connected':'disconnected'},get camera(){return !!sources.get('video')?.track},get mic(){return !!sources.get('audio')?.track},toggle,sync,disconnect};
}
window.mbRealtimePeer=Object.freeze({create});
})();
