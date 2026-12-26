// Media of a trial call through Cloudflare Realtime. The room server passes every exchange on:
// this page never sees the keys or the sessions of the service. Joining asks for no camera or microphone.
(()=>{'use strict';
const CAMERA={width:{ideal:640},height:{ideal:360},frameRate:{ideal:24,max:24}};
// Two sizes of the camera picture. A weak connection of one pupil gets the small one, the others keep the large.
const LAYERS=[{rid:'a',maxBitrate:450000},{rid:'b',scaleResolutionDownBy:2,maxBitrate:130000}];
const RETRY=[0,1000,2000,4000,8000,15000];
const wait=ms=>new Promise(done=>setTimeout(done,ms));
const capture=kind=>kind==='screen'?navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:15,max:15}},audio:false}):
 kind==='video'?window.mbCamera?window.mbCamera.open({video:CAMERA}):navigator.mediaDevices.getUserMedia({video:CAMERA}):
 navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
function create({request,generation,onTrack=()=>{},onEnd=()=>{},onLocal=()=>{},onChange=()=>{},onSpeaking=()=>{},onLost=()=>{}}){
 let attempt=null,closed=false,mic=false,past=0,speakTimer=null,pullTimer=null;
 const local=new Map(),wanted=new Map(),got=new Map(),byMid=new Map();
 const call=async(action,fields={})=>{
  const data=await request(action,{generation,attempt,...fields});
  if(closed&&action!=='video-leave')throw Error('Відеозустріч завершена.');
  return data;
 };
 // One connection sends, the other receives, so that a fault of one does not touch the other.
 // Exchanges of a connection go strictly one after another: the service refuses overlapping ones.
 const side=name=>({name,pc:null,fresh:true,tail:Promise.resolve(),repairing:false,timer:null});
 const out=side('out'),into=side('in');
 const queue=(s,fn)=>{const p=s.tail.then(()=>{if(closed)throw Error('Відеозустріч завершена.');return fn()});s.tail=p.catch(()=>{});return p};
 function drop(s){
  clearTimeout(s.timer);
  if(s.pc){past+=s.seen||0;s.seen=0;s.pc.onconnectionstatechange=s.pc.ontrack=null;s.pc.close();}
  s.pc=null;s.fresh=true;
 }
 function open(s){
  if(s.pc)return s.pc;
  const pc=s.pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}],bundlePolicy:'max-bundle'});
  pc.onconnectionstatechange=()=>{
   if(closed||s.pc!==pc)return;
   clearTimeout(s.timer);
   if(pc.connectionState==='failed')repair(s);
   // A short break heals by itself more often than not.
   else if(pc.connectionState==='disconnected')s.timer=setTimeout(()=>repair(s),5000);
  };
  pc.ontrack=e=>{const id=byMid.get(e.transceiver.mid),about=wanted.get(id);if(about&&s.pc===pc){got.set(id,{mid:e.transceiver.mid,track:e.track});onTrack(e.track,about)}};
  return pc;
 }
 const until=(pc,event,ready,ms,strict)=>new Promise((resolve,reject)=>{
  const end=ok=>{clearTimeout(timer);pc.removeEventListener(event,look);ok||!strict?resolve():reject(Error('Немає з’єднання з відеосервісом.'))};
  const look=()=>{const r=ready();if(r!==undefined)end(r)};
  const timer=setTimeout(()=>end(false),ms);pc.addEventListener(event,look);look();
 });
 const connected=pc=>until(pc,'connectionstatechange',()=>pc.connectionState==='connected'?true:['failed','closed'].includes(pc.connectionState)?false:undefined,15000,true);
 async function describe(pc,type){
  await pc.setLocalDescription(type==='offer'?await pc.createOffer():await pc.createAnswer());
  // The service sits at a public address, so a slow address lookup is not worth waiting for.
  await until(pc,'icegatheringstatechange',()=>pc.iceGatheringState==='complete'||undefined,2500,false);
  return {type:pc.localDescription.type,sdp:pc.localDescription.sdp};
 }
 function add(pc,item){
  const {track,kind}=item;
  const sendEncodings=kind==='video'?LAYERS.map(l=>({...l})):[{maxBitrate:kind==='screen'?2000000:40000}];
  try{item.trx=pc.addTransceiver(track,{direction:'sendonly',sendEncodings})}
  catch{item.trx=pc.addTransceiver(track,{direction:'sendonly'})}
 }
 async function publish(items){
  const pc=open(out);for(const item of items)add(pc,item);
  const description=await describe(pc,'offer');
  const data=await call('video-publish',{fresh:out.fresh,description,tracks:items.map(i=>({kind:i.kind,mid:i.trx.mid}))});
  out.fresh=false;
  for(const item of items)item.id=data.tracks.find(t=>t.mid===item.trx.mid)?.id;
  await pc.setRemoteDescription(data.description);await connected(pc);
  await call('video-ready',{ids:items.map(i=>i.id)});
 }
 async function pull(){
  clearTimeout(pullTimer);
  const ids=[...wanted.keys()].filter(id=>!got.has(id)).slice(0,48);if(!ids.length)return;
  const pc=open(into),data=await call('video-subscribe',{fresh:into.fresh,ids});
  if(data.description){
   into.fresh=false;
   for(const t of data.tracks){byMid.set(t.mid,t.id);got.set(t.id,{mid:t.mid})}
   await pc.setRemoteDescription(data.description);
   await call('video-answer',{description:await describe(pc,'answer')});await connected(pc);
  }
  // A track that has only just started may not be ready to be passed on yet.
  if(ids.some(id=>wanted.has(id)&&!got.has(id)))pullTimer=setTimeout(()=>queue(into,pull).catch(()=>repair(into)),1500);
 }
 function forgetRemote(){for(const id of got.keys())onEnd(id);got.clear();byMid.clear();}
 // Builds a connection anew with everything that was in it. The call itself goes on meanwhile.
 async function repair(s){
  if(closed||s.repairing||!attempt)return;
  s.repairing=true;onChange();
  try{
   for(const [i,ms] of RETRY.entries()){
    await wait(ms);if(closed)return;
    try{
     await queue(s,async()=>{
      drop(s);
      if(s===into){forgetRemote();await pull()}
      else{const items=[...local.values()].filter(x=>x.track.readyState==='live');if(items.length)await publish(items)}
     });
     return;
    }catch(e){if(closed)return;if(i===RETRY.length-1||e?.code===403){onLost('Відеозв’язок перервався. Увійдіть ще раз, щоб повернутися.');return}}
   }
  }finally{s.repairing=false;onChange()}
 }
 async function start(kind){
  const stream=await capture(kind),track=stream.getTracks()[0];
  if(closed||local.has(kind)&&local.get(kind).track.readyState==='live'){track.stop();return}
  if(kind==='screen')try{track.contentHint='detail'}catch{}
  const item={kind,track};
  // The browser has its own button for ending a screen share, and a camera can be unplugged.
  track.onended=()=>{if(local.get(kind)===item)stop(kind).catch(()=>{})};
  local.set(kind,item);onLocal(track,kind);
  try{await queue(out,()=>publish([item]))}
  catch{
   if(closed)return;
   await repair(out);
   if(!closed&&!item.id){local.delete(kind);track.stop();onLocal(null,kind,track);throw Error('Не вдалося передати '+(kind==='audio'?'звук':kind==='video'?'відео':'екран')+'. Перевірте мережу й повторіть.')}
  }
 }
 async function stop(kind){
  const item=local.get(kind);if(!item)return;
  local.delete(kind);item.track.onended=null;item.track.stop();onLocal(null,kind,item.track);
  if(kind==='audio')mic=false;
  onChange();
  await queue(out,async()=>{
   if(!item.id||!item.trx||out.fresh)return;
   const pc=out.pc;item.trx.stop();
   const data=await call('video-unpublish',{id:item.id,description:await describe(pc,'offer')});
   await pc.setRemoteDescription(data.description);
  }).catch(()=>repair(out));
 }
 async function setMic(on){
  let item=local.get('audio');
  if(on&&item?.track.readyState!=='live'){
   if(item)await stop('audio');
   await start('audio');item=local.get('audio');if(!item)return;
  }
  // Silence instead of a closed track: the service forgets a track without packets in half a minute.
  if(item)item.track.enabled=on;
  mic=on;onChange();
  await call('video-mic',{on});
 }
 // Another background: the same published line goes on with another picture.
 async function swap(track){
  const item=local.get('video');if(!item||item.track===track)return;
  item.track.onended=null;track.onended=()=>{if(local.get('video')===item)stop('video').catch(()=>{})};
  item.track=track;onLocal(track,'video');await item.trx?.sender.replaceTrack(track).catch(()=>{});
 }
 function sync(people){
  const now=new Map((people||[]).flatMap(p=>p.tracks.map(t=>[t.id,{id:t.id,kind:t.kind,person:p.id}])));
  for(const id of [...wanted.keys()])if(!now.has(id)){wanted.delete(id);got.delete(id);onEnd(id)}
  for(const [id,about] of now)if(!wanted.has(id))wanted.set(id,about);
  if([...wanted.keys()].some(id=>!got.has(id)))queue(into,pull).catch(()=>repair(into));
 }
 async function received(){
  for(const s of [out,into])if(s.pc)try{
   let transport=0,media=0;
   for(const r of (await s.pc.getStats()).values()){
    if(r.type==='transport')transport+=r.bytesReceived||0;
    else if(r.type==='inbound-rtp')media+=(r.bytesReceived||0)+(r.headerBytesReceived||0);
   }
   s.seen=Math.max(s.seen||0,transport||media);
  }catch{}
  return past+(out.seen||0)+(into.seen||0);
 }
 function shut(){
  closed=true;clearInterval(speakTimer);clearTimeout(pullTimer);
  for(const {track} of local.values()){track.onended=null;track.stop()}
  local.clear();drop(out);drop(into);
 }
 return {
  async join(){
   attempt=(await call('video-connect')).attempt;
   speakTimer=setInterval(()=>{
    const now=new Set();
    for(const r of into.pc?.getReceivers?.()||[])if(r.track?.kind==='audio'&&(r.getSynchronizationSources?.()[0]?.audioLevel||0)>.01)
     for(const [id,g] of got)if(g.track===r.track&&wanted.has(id))now.add(wanted.get(id).person);
    onSpeaking(now);
   },400);
  },
  async leave(){
   if(closed)return;
   const bytes=await Promise.race([received(),wait(300).then(()=>past+(out.seen||0)+(into.seen||0))]);
   shut();if(attempt)await call('video-leave',{received:bytes}).catch(()=>{});
  },
  // Devices go off at once, even when the server does not answer.
  silence(){for(const {track} of local.values()){track.enabled=false;if(track.kind==='video')track.stop()}},
  sync,received,setMic,swap,setCamera:on=>on?start('video'):stop('video'),setScreen:on=>on?start('screen'):stop('screen'),
  reports:()=>into.pc?[into.pc.getStats()]:[],
  get attempt(){return attempt},get mic(){return mic},get camera(){return local.has('video')},get screen(){return local.has('screen')},
  get state(){return closed||!attempt?'disconnected':out.repairing||into.repairing?'reconnecting':'connected'}
 };
}
window.mbRealtimePeer=Object.freeze({create});
})();
