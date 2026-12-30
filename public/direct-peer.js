// A call of two people straight between their browsers. The board server passes one offer and one answer.
// The connection has three fixed lines from the start, so switching a camera or a screen needs no new exchange.
(()=>{'use strict';
const LINES=['audio','video','screen'],LIMIT={audio:48000,video:2000000,screen:2500000};
// A browser's own words about its routes tell early that a direct connection is unlikely: its router gives every
// server another port, and there is no common IPv6. It still gets a try, only a shorter one.
const rows=(sdp,type)=>[...(sdp||'').matchAll(/^a=candidate:\S+ \d+ udp \d+ (\S+) (\d+) typ (\S+)(?: raddr (\S+) rport (\d+))?/gim)].filter(m=>m[3]===type);
function strict(sdp){
 const ports=new Map();
 for(const [,,port,,from,base] of rows(sdp,'srflx'))if(Number(base)){const key=from+' '+base;if(ports.has(key)&&ports.get(key)!==port)return true;ports.set(key,port)}
 return false;
}
const wide=sdp=>rows(sdp,'host').some(m=>/^[23][0-9a-f]{3}:/i.test(m[1]));
const unlikely=(a,b)=>(strict(a)||strict(b))&&!(wide(a)&&wide(b));
// The most that is asked for. The browser lowers the picture by itself when the network or the device cannot keep up.
const HD={video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}}};
const wait=ms=>new Promise(done=>setTimeout(done,ms));
const capture=kind=>kind==='screen'?navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:15,max:15}},audio:false}):
 kind==='video'?window.mbCamera?window.mbCamera.open(HD):navigator.mediaDevices.getUserMedia(HD):
 navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
function create({request,generation,onTrack=()=>{},onEnd=()=>{},onMic=()=>{},onLocal=()=>{},onChange=()=>{},onSpeaking=()=>{},onLost=()=>{},ask=()=>{}}){
 let attempt=null,joined=false,other=null,deadline=null,closed=false,mic=false,link=null,tail=Promise.resolve(),restoring=false,failing=false,worked=false;
 const local=new Map();
 const call=(op,fields={})=>request('video-direct',{generation,op,attempt,...fields});
 const flags=()=>({mic,video:local.has('video'),screen:local.has('screen')});
 const tell=()=>{if(link?.channel.readyState==='open')link.channel.send(JSON.stringify(flags()))};
 const up=()=>link?.pc.connectionState==='connected';
 function drop(){
  const l=link;if(!l)return;
  link=null;clearTimeout(l.pause);clearInterval(l.speak);clearInterval(l.ask);
  l.pc.onconnectionstatechange=l.channel.onmessage=l.channel.onopen=null;
  for(const kind of l.shown)onEnd(kind);
  l.pc.close();onSpeaking(new Set());
 }
 // Tracks exist from the start, so what the other side really sends is said in a message.
 function show(l){
  if(link!==l||!l.said||!up())return;
  onMic(l.person.id,l.said.mic===true);
  for(const kind of LINES){
   const on=kind==='audio'||l.said[kind]===true;
   if(on&&!l.shown.has(kind)){l.shown.add(kind);onTrack(l.lines[kind].receiver.track,{id:kind,kind,person:l.person.id})}
   else if(!on&&l.shown.delete(kind))onEnd(kind);
  }
 }
 function open(person,offerer,id){
  drop();
  const pc=new RTCPeerConnection({iceServers:[{urls:['stun:stun.cloudflare.com:3478','stun:stun.l.google.com:19302']}],bundlePolicy:'max-bundle'});
  const l=link={pc,person,offerer,id,lines:{},shown:new Set(),said:null,channel:pc.createDataChannel('state',{negotiated:true,id:0})};
  l.channel.onopen=tell;
  l.channel.onmessage=e=>{try{const d=JSON.parse(String(e.data).slice(0,300));if(d&&typeof d==='object'){l.said=d;show(l)}}catch{}};
  limit();
  // The server says at once that something has changed. This is for a board without its live connection.
  l.ask=setInterval(()=>{if(!up())ask()},2500);
  l.speak=setInterval(()=>onSpeaking(new Set((l.lines.audio?.receiver.getSynchronizationSources?.()[0]?.audioLevel||0)>.01?[person.id]:[])),400);
  pc.onconnectionstatechange=()=>{
   if(link!==l)return;
   clearTimeout(l.pause);
   if(up()){clearTimeout(deadline);l.done=worked=true;restoring=false;onChange();show(l);tell()}
   else if(pc.connectionState==='failed')again(l);
   else if(pc.connectionState==='disconnected')l.pause=setTimeout(()=>again(l),5000);
  };
  return l;
 }
 async function fill(l){
  for(const kind of LINES){
   const {sender}=l.lines[kind],track=local.get(kind);
   if(track)await sender.replaceTrack(track);
   try{const p=sender.getParameters();if(p.encodings?.length){p.encodings[0].maxBitrate=LIMIT[kind];await sender.setParameters(p)}}catch{}
  }
 }
 async function describe(pc,description){
  await pc.setLocalDescription(description);
  // Everything travels in one message, so it waits for the public address, but not for servers that never answer.
  if(pc.iceGatheringState!=='complete')await Promise.race([wait(2000),new Promise(done=>{
   pc.addEventListener('icegatheringstatechange',()=>{if(pc.iceGatheringState==='complete')done()});
   pc.addEventListener('icecandidate',e=>{if(e.candidate?.type==='srflx')setTimeout(done,300)});
  })]);
  return pc.localDescription.sdp;
 }
 async function offer(person){
  const l=open(person,true,Math.random().toString(36).slice(2)+Date.now().toString(36));
  for(const kind of LINES)l.lines[kind]=l.pc.addTransceiver(kind==='audio'?'audio':'video',{direction:'sendrecv'});
  await fill(l);
  const sdp=await describe(l.pc,await l.pc.createOffer());
  if(link===l)await call('offer',{to:person.attempt,id:l.id,sdp});
 }
 async function answer(person){
  const l=open(person,false,person.offer.id);
  await l.pc.setRemoteDescription({type:'offer',sdp:person.offer.sdp});
  l.pc.getTransceivers().slice(0,3).forEach((t,i)=>{t.direction='sendrecv';l.lines[LINES[i]]=t});
  await fill(l);
  const sdp=await describe(l.pc,await l.pc.createAnswer());
  if(link===l){await call('answer',{to:person.attempt,id:l.id,sdp});hurry(l)}
 }
 const limit=(ms=20000)=>{clearTimeout(deadline);deadline=setTimeout(late,ms)};
 // Both sides know each other's routes now. What works at all works at once, and nobody should look at an empty
 // picture for long. The side that called hears of the answer later, so the other one leaves the decision to it.
 function hurry(l){
  if(link!==l||l.done||worked)return;
  limit((unlikely(l.pc.localDescription?.sdp,l.pc.remoteDescription?.sdp)?1500:4000)+(l.offerer?0:1500));
 }
 function late(){
  const l=link;
  if(l&&!l.spared&&!up()&&['connected','completed'].includes(l.pc.iceConnectionState)){l.spared=true;limit(4000);return}
  fail();
 }
 // A connection that worked before gets one more chance. The side that called calls again. The other one
 // enters anew, which makes both start from the beginning even when only one of them has noticed the break.
 function again(l){
  if(link!==l||closed||l.over)return;
  if(!l.done)return fail();
  l.over=true;restoring=true;onChange();limit();
  if(l.offerer)queue(()=>link===l&&offer(l.person));
  else queue(async()=>{
   if(link!==l)return;
   drop();attempt=null;
   for(;;){
    try{const r=await call('join');attempt=r.attempt||'relay';break}
    catch(e){if(closed||[403,409].includes(e?.code))throw e;await wait(2000)}
   }
   ask();
  });
 }
 async function fail(){
  if(failing||closed)return;
  clearTimeout(deadline);failing=true;restoring=true;onChange();
  // Only the kinds of addresses that both sides had, for example «host,srflx / host».
  const kinds=sdp=>[...new Set([...(sdp||'').matchAll(/ typ ([a-z]+)/g)].map(m=>m[1]))].sort().join(',')||'none';
  const why=kinds(link?.pc.localDescription?.sdp)+' / '+kinds(link?.pc.remoteDescription?.sdp);
  try{
   for(let i=0;i<20&&!closed&&other&&!up();i++){
    try{if((await call('relay',{why})).relay){ask();return}}catch(e){
     // Nothing is left on the server this month, so there is no other way than the direct one.
     if(e?.code===402){if(!closed&&other&&!up())onLost(e.plan?'Не вдалося з’єднатися напряму, а хвилини відео через сервер цього місяця закінчилися. Спробуйте іншу мережу або Google Meet.':'Не вдалося з’єднатися напряму. Спробуйте іншу мережу або скажіть учителю.');return}
     if([403,409].includes(e?.code)){ask();return}}
    await wait(3000);
   }
   if(!closed&&other&&!up())onLost('Відеозв’язок перервався. Увійдіть ще раз, щоб повернутися.');
  }finally{failing=false}
 }
 const queue=fn=>{const p=tail.then(()=>closed?undefined:fn());tail=p.catch(()=>{});return p.catch(()=>{if(other&&!closed)fail()})};
 function sync(people){return queue(async()=>{
  other=people?.find(p=>p.attempt)||null;
  if(!attempt)return;
  if(!other){drop();clearTimeout(deadline);if(restoring){restoring=false;onChange()}return}
  if(link&&link.person.attempt!==other.attempt)drop();
  if(attempt<other.attempt){
   if(!link)await offer(other);
   else if(!link.answered&&other.answer?.id===link.id){link.answered=true;await link.pc.setRemoteDescription({type:'answer',sdp:other.answer.sdp});hurry(link)}
  }else if(other.offer&&other.offer.id!==link?.id)await answer(other);
 })}
 async function put(kind,track){
  if(track)local.set(kind,track);else local.delete(kind);
  await link?.lines[kind]?.sender.replaceTrack(track).catch(()=>{});tell();
 }
 async function start(kind){
  const track=(await capture(kind)).getTracks()[0];
  if(closed){track.stop();return}
  if(kind==='screen')try{track.contentHint='detail'}catch{}
  track.onended=()=>{if(local.get(kind)===track){if(kind==='audio')mic=false;stop(kind)}};
  onLocal(track,kind);await put(kind,track);
 }
 async function stop(kind){
  const track=local.get(kind);if(!track)return;
  track.onended=null;track.stop();onLocal(null,kind);await put(kind,null);onChange();
 }
 // Another background: the same line goes on with another picture.
 async function swap(track){
  const old=local.get('video');if(!old||old===track)return;
  old.onended=null;track.onended=()=>{if(local.get('video')===track)stop('video')};
  onLocal(track,'video');await put('video',track);
 }
 return {
  // Answers false when the call has moved to LiveKit in the meantime.
  async join(){const r=await call('join');if(r.relay)return false;attempt=r.attempt;joined=true;return true},
  async leave(){
   if(closed)return;
   closed=true;clearTimeout(deadline);for(const t of local.values()){t.onended=null;t.stop()}local.clear();drop();
   if(attempt)await call('leave').catch(()=>{});
  },
  // The devices go over to LiveKit as they are: opening them again costs time, and the browser would ask for the screen.
  handOver(){
   const kept={mic:mic?local.get('audio'):null,camera:local.get('video')||null,screen:local.get('screen')||null};
   for(const [kind,track] of [...local])if(kind!=='audio'||mic){track.onended=null;local.delete(kind)}
   return kept;
  },
  silence(){for(const t of local.values())t.enabled=false},
  sync,
  async setMic(on){
   if(on&&local.get('audio')?.readyState!=='live')await start('audio');
   if(local.has('audio'))local.get('audio').enabled=on;
   mic=on&&local.has('audio');tell();onChange();
  },
  swap,setCamera:on=>on?start('video'):stop('video'),setScreen:on=>on?start('screen'):stop('screen'),
  received:async()=>undefined,reports:()=>up()?[link.pc.getStats()]:[],
  get attempt(){return attempt},get mic(){return mic},get camera(){return local.has('video')},get screen(){return local.has('screen')},
  get state(){return closed||!joined?'disconnected':restoring?'reconnecting':'connected'}
 };
}
window.mbDirectPeer=Object.freeze({create});
})();
