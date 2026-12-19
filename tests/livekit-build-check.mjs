// Disposable branch only. No student data, real device access, recordings, or artifacts.
import {videoAction, livekitConfig, closeVideo} from '../room-worker/livekit.mjs';
import {resolve} from 'node:path';
const env={LIVEKIT_MODE:'cloud',LIVEKIT_ENABLED:'true',ALLOWED_ORIGIN:'https://mathboard-livekit-preview.pages.dev'};
const keys=['LIVEKIT_URL','LIVEKIT_API_KEY','LIVEKIT_API_SECRET'];
for(const key of keys){
 env[key]=process.env[key];
 delete process.env[key];
}
const dry=keys.every(key=>!env[key]);
const room={members:[{id:'a',role:'owner',label:'Host'},{id:'b',role:'viewer',label:'Guest'}]};
const storage={put:async()=>{}};
let stage='setup',browser;
const pages=[];
async function request(person,action,fields={}){
 const res=await videoAction(storage,room,person,action,fields,env,Date.now());
 if(!res.ok)throw Error('Operation not confirmed');
 return res.json();
}
const click=(page,selector)=>page.locator('#mb-livekit-panel '+selector).click({timeout:5500});
const shown=(page,selector)=>page.locator('#mb-livekit-panel '+selector).waitFor({state:'visible',timeout:11000});
async function check(){
 if(!dry&&!livekitConfig(env))throw Error('Incomplete configuration');
 const {chromium}=await import('playwright');
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
 for(const person of room.members){
  const context=await browser.newContext({permissions:['camera','microphone'],serviceWorkers:'block'});
  const page=await context.newPage();
  pages.push(page);
  await page.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.href==='https://mathboard-test.invalid/')return r.fulfill({contentType:'text/html',body:'<button id="mb-livekit-open">Video</button><canvas id="board"></canvas>'});
   if(!dry&&url.protocol==='https:'&&url.hostname.endsWith('.livekit.cloud'))return r.continue();
   return r.abort();
  });
  await page.goto('https://mathboard-test.invalid/',{timeout:5000});
  await page.evaluate(()=>{
   const Base=window.RTCPeerConnection;
   window.pcs=[];
   window.RTCPeerConnection=class extends Base {
    constructor(...args){super(...args);pcs.push(this)}
   };
  });
  await page.addScriptTag({path:resolve('public/vendor/livekit-client.umd.js')});
  await page.exposeFunction('mbTest',async (action,fields)=>{
   if(dry)return {configured:false,owner:person.role==='owner',members:[]};
   return request(person,action,fields);
  });
  await page.evaluate(()=>{
   window.mbDialogs={confirm:async()=>true};
   window.mbRoomVideo={available:()=>true,request:window.mbTest};
  });
  await page.addScriptTag({path:resolve('public/livekit-video.js')});
  await page.evaluate(()=>window.mbLivekitPanel.open());
  await shown(page,'[data-status]');
 }
 if(dry){
  console.log('PASS dry run with two isolated panels. No credentials or provider requests.');
  return;
 }
 const [host,guest]=pages;
 stage='room creation';
 await click(host,'[data-start]');
 await shown(host,'[data-join]');
 stage='admission';
 const denied=await videoAction(storage,room,room.members[1],'video-token',{generation:room.video.name},env,Date.now());
 if(denied.status!==403)throw Error();
 await click(host,'[data-admissions] summary');
 await click(host,'[data-members] button');
 await click(guest,'[data-refresh]');
 for(const page of pages){
  stage=page===host?'host connection':'guest connection';
  await click(page,'[data-join]');
  await shown(page,'[data-camera]');
  if(await page.locator('#mb-livekit-panel video,#mb-livekit-panel audio').count())throw Error();
 }
 stage='two visible participants';
 for(const page of pages)await page.waitForFunction(()=>document.querySelectorAll('.mb-lk-tile').length===2,null,{timeout:6500});
 console.log('PASS admission, two connections and devices off by default');
 for(const [sender,receiver] of [[host,guest],[guest,host]]){
  stage=sender===host?'host video':'guest video';
  await click(sender,'[data-camera]');
  await sender.waitForFunction(()=>document.querySelector('[data-camera]').getAttribute('aria-pressed')==='true',null,{timeout:8500});
  stage+=' frames';
  await receiver.waitForFunction(()=>[...document.querySelectorAll('#mb-livekit-panel .mb-lk-tile video')].some(v=>v.parentElement.querySelector('span').textContent!=='Ви'&&v.readyState>=2&&v.videoWidth>0),null,{timeout:14500});
  stage=sender===host?'host audio':'guest audio';
  await click(sender,'[data-mic]');
  await receiver.waitForFunction(()=>[...document.querySelectorAll('#mb-livekit-panel audio')].some(a=>a.srcObject?.getAudioTracks().some(t=>t.readyState==='live')),null,{timeout:8500});
 }
 console.log('PASS decoded video and remote audio tracks in both directions');
 stage='guest removal';
 await click(host,'[data-members] button');
 await guest.locator('#mb-livekit-panel [data-leave]').waitFor({state:'hidden',timeout:9500});
 if(room.video.members.b||!room.video.members.a)throw Error();
 console.log('PASS guest removed while owner stays');
 stage='end meeting';
 await click(host,'[data-end]');
 await shown(host,'[data-start]');
 if(room.video)throw Error();
 console.log('PASS meeting closed by MathBoard');
}
try{await check()}catch{
 console.error('Check failed during '+stage);
 for(const page of pages){
  const stats=await page.evaluate(async()=>{
   const p=document.querySelector('#mb-livekit-panel'),cam=p?.querySelector('[data-camera]');
   return {secure:isSecureContext,front:document.visibilityState,peers:p?.querySelectorAll('.mb-lk-tile').length,
    accessWarning:p?.querySelector('[data-status]')?.textContent.includes('доступ до камери'),camera:cam?.getAttribute('aria-pressed'),
    tracks:[...document.querySelectorAll('video')].map(v=>[v.muted,v.paused,v.readyState,v.videoWidth,v.videoHeight]),
    rtc:await Promise.all((window.pcs||[]).map(async c=>[c.connectionState,[...await c.getStats()].map(x=>x[1]).filter(x=>['outbound-rtp','inbound-rtp'].includes(x.type)).map(x=>[x.kind,x.bytesReceived,x.bytesSent,x.framesDecoded])]))};
  }).catch(()=>null);
  console.error('Media stats',JSON.stringify(stats));
 }
 process.exitCode=1;
}finally{
 if(room.video){
  try{await closeVideo(storage,room,env);console.log('Cleanup confirmed')}
  catch{console.error('Check room cleanup in LiveKit');process.exitCode=1}
 }
 if(browser)await browser.close();
}
