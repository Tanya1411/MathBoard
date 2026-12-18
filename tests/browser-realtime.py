"""Synthetic browser regression: Realtime panel uses existing layout and explicit media actions.
No SFU network traffic, real devices or user credentials."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
fixture="""
window.calls=[]; window.captures=0; window.tracks=[];
window.mbRoomVideo={available:()=>true, async request(action,fields={}){
 calls.push(action);
 if(action==='realtime-state')return {...window.testState};
 if(action==='realtime-start'){testState.active=true;testState.allowed=true;return {...testState};}
 if(action==='realtime-connect')return {sessionReady:true};
 if(action==='realtime-publish')return {sessionDescription:{type:'answer',sdp:'v=0\\r\\n'}};
 if(action==='realtime-published')return {};
 if(action==='realtime-disconnect'||action==='realtime-stop'){testState.active=false;testState.allowed=false;return {...testState};}
 throw Error('unexpected '+action);
}};
window.testState={provider:'realtime',configured:true,active:false,owner:true,allowed:false,generation:'fixture',members:[],publications:[]};
window.RTCPeerConnection=class {
 constructor(){this.iceGatheringState='complete';this.connectionState='new';this.count=0;}
 addTransceiver(){return {mid:String(this.count++),sender:{replaceTrack:async()=>{}}};}
 async createOffer(){return {type:'offer',sdp:'v=0\\r\\n'}}
 async setLocalDescription(d){this.localDescription=d}
 async setRemoteDescription(){}
 close(){this.connectionState='closed'}
};
Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{async getUserMedia(c){
 captures++;
 let stream;
 if(c.audio){window.fixtureAudio??=new AudioContext();stream=fixtureAudio.createMediaStreamDestination().stream;}
 else {const canvas=document.createElement('canvas');canvas.width=16;canvas.height=16;stream=canvas.captureStream(1);}
 tracks.push(...stream.getTracks());return stream;
}}});
"""

# The server exchange is emulated locally, but these are native Chromium
# RTCPeerConnections transferring real encoded synthetic video packets.
# No ICE/STUN/TURN service, Cloudflare account or camera is used.
loopback_fixture=r"""
async () => {
  const sources=[],timers=[],received=[],played=[],calls=[];
  let sender=null,peer=null,reverse=null,errors=[];
  const receiver=new RTCPeerConnection({iceServers:[]});
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const synthetic=()=>{
    const canvas=document.createElement('canvas');
    canvas.width=96;canvas.height=64;document.body.append(canvas);
    const ctx=canvas.getContext('2d');let n=0;
    const draw=()=>{ctx.fillStyle=n++%2?'#654db5':'#ffbb44';ctx.fillRect(0,0,96,64);ctx.fillStyle='#fff';ctx.fillRect(n%80,16,12,12);};
    draw();const stream=canvas.captureStream(12);timers.push(setInterval(draw,80));
    sources.push(...stream.getTracks());return stream;
  };
  const play=track=>{
    const video=document.createElement('video');video.muted=true;video.autoplay=true;video.playsInline=true;
    video.srcObject=new MediaStream([track]);document.body.append(video);played.push(video);
    video.play().catch(()=>{});
  };
  receiver.ontrack=e=>play(e.track);
  const gather=async pc=>{
    if(pc.iceGatheringState==='complete')return;
    await new Promise((resolve,reject)=>{
      const done=error=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',change);error?reject(error):resolve()};
      const change=()=>{if(pc.iceGatheringState==='complete')done()};
      const timer=setTimeout(()=>done(Error('Loopback ICE timeout')),12000);
      pc.addEventListener('icegatheringstatechange',change);change();
    });
  };
  const sdp=pc=>({type:pc.localDescription.type,sdp:pc.localDescription.sdp});
  const request=async(action,fields)=>{
    assert(fields.generation==='actual-loopback','Wrong generation');
    calls.push(action);
    switch(action){
      case 'realtime-connect':return {sessionReady:true};
      case 'realtime-publish':
        assert(fields.tracks.length===1&&fields.tracks[0].kind==='video','Expected one video track');
        await receiver.setRemoteDescription(fields.description);
        await receiver.setLocalDescription(await receiver.createAnswer());
        await gather(receiver);
        return {sessionDescription:sdp(receiver)};
      case 'realtime-published':return {};
      case 'realtime-subscribe':
        assert(fields.id==='fixture-remote'&&fields.kind==='video','Unexpected subscription');
        reverse=receiver.addTransceiver(synthetic().getVideoTracks()[0],{direction:'sendonly'});
        await receiver.setLocalDescription(await receiver.createOffer());
        await gather(receiver);
        return {sessionDescription:sdp(receiver),mid:reverse.mid};
      case 'realtime-answer':
        await receiver.setRemoteDescription(fields.description);
        return {accepted:true};
      case 'realtime-disconnect':
        receiver.close();return {};
      default:throw Error('Unexpected loopback request: '+action);
    }
  };
  function NativePeer(options){sender=new RTCPeerConnection(options);return sender}
  peer=window.mbRealtimePeer.create({
    request,generation:'actual-loopback',Peer:NativePeer,
    capture:async options=>{assert(options.video&&!options.audio,'Camera-only synthetic source expected');return synthetic();},
    onTrack:(track,id,kind)=>{received.push({id,kind});play(track)},
    onError:message=>errors.push(message)
  });
  const frames=async pc=>{
    const stats=await pc.getStats();let n=0;
    for(const r of stats.values())if(r.type==='inbound-rtp'&&(r.kind||r.mediaType)==='video'&&r.bytesReceived>0)n+=r.framesDecoded||0;
    return n;
  };
  window.loopback={
    peer,calls,errors,received,sources,
    senderFrames:()=>frames(sender),receiverFrames:()=>frames(receiver),
    async cleanup(){
      await peer.disconnect();
      receiver.close();
      for(const timer of timers)clearInterval(timer);
      for(const track of sources)track.stop();
      for(const video of played){video.srcObject=null;video.remove()}
    },
    states:()=>[sender.connectionState,receiver.connectionState],
  };
  await peer.join();
  assert(sources.length===0,'Join unexpectedly captured media');
  assert(await peer.toggle('video'),'Test source did not start');
}
"""

with sync_playwright() as p:
    kwargs={"headless":True,"args":["--no-sandbox"]}
    if os.environ.get("CHROMIUM_PATH"): kwargs["executable_path"]=os.environ["CHROMIUM_PATH"]
    browser=p.chromium.launch(**kwargs)
    for width,height in [(360,640),(390,844),(768,1024),(1024,768),(1280,720)]:
        page=browser.new_page(viewport={"width":width,"height":height})
        page.route("http://127.0.0.1:8777/**",lambda route:route.fulfill(status=200,content_type="text/html",body="<html><head></head><body><div class='bar'><div class='top'><button id='mb-livekit-open'>Video</button></div></div></body></html>"))
        page.goto("http://127.0.0.1:8777/")
        page.evaluate(fixture)
        page.add_script_tag(path=str(root/"public/realtime-peer.js"))
        page.add_script_tag(path=str(root/"public/livekit-video.js"))
        page.evaluate("mbLivekitPanel.open()")
        panel=page.locator("#mb-livekit-panel")
        panel.locator("[data-start]").click()
        panel.locator("[data-join]").click()
        panel.locator("[data-camera]").wait_for(state="visible")
        assert page.evaluate("captures")==0
        assert "realtime-connect" in page.evaluate("calls")
        panel.locator("[data-camera]").click()
        page.wait_for_function("document.querySelector('[data-camera]').getAttribute('aria-pressed')==='true'")
        assert page.evaluate("captures")==1
        panel.locator("[data-camera]").click()
        page.wait_for_function("document.querySelector('[data-camera]').getAttribute('aria-pressed')==='false'")
        assert page.evaluate("tracks.every(t=>t.readyState==='ended')")
        panel.locator("[data-camera]").click()
        page.wait_for_function("document.querySelector('[data-camera]').getAttribute('aria-pressed')==='true'")
        assert page.evaluate("captures")==2
        panel.locator("[data-mic]").click()
        page.wait_for_function("document.querySelector('[data-mic]').getAttribute('aria-pressed')==='true'")
        assert page.evaluate("captures")==3
        rect=panel.bounding_box();assert rect["x"]>=0 and rect["x"]+rect["width"]<=width and rect["y"]+rect["height"]<=height
        panel.locator("[data-close]").click()
        panel.wait_for(state="detached")
        page.wait_for_function("calls.includes('realtime-disconnect')")
        assert page.evaluate("tracks.every(t=>t.readyState==='ended')")
        assert not page.evaluate("calls.some(x=>x.startsWith('video-'))")
        page.close()
    # Separate page: unlike the UI fixture above, do not replace RTCPeerConnection.
    page=browser.new_page(viewport={"width":800,"height":600})
    page.route("**/*",lambda route:route.fulfill(status=200,content_type="text/html",body="<html><head></head><body></body></html>") if route.request.url=="http://127.0.0.1:8777/" else route.abort())
    page.goto("http://127.0.0.1:8777/")
    page.add_script_tag(path=str(root/"public/realtime-peer.js"))
    try:
        page.evaluate(loopback_fixture)
        page.wait_for_function("async () => (await loopback.receiverFrames())>=3",timeout=25000)
        assert page.evaluate("loopback.states().every(s=>s==='connected')"),page.evaluate("loopback.states()")
        assert page.evaluate("loopback.peer.camera")
        assert not page.evaluate("loopback.peer.mic")
        # Subscribe in the opposite direction using the SFU-offer negotiation shape.
        page.evaluate("loopback.peer.sync([{id:'fixture-remote',kind:'video'}])")
        page.wait_for_function("async () => (await loopback.senderFrames())>=3",timeout=25000)
        assert page.evaluate("loopback.received.length===1 && loopback.received[0].kind==='video' && loopback.received[0].id==='fixture-remote'")
        assert page.evaluate("loopback.calls.filter(x=>x==='realtime-answer').length===1")
        assert page.evaluate("loopback.errors.length===0"),page.evaluate("loopback.errors")
        print("PASS Realtime native loopback: encoded video frames in both directions",flush=True)
    finally:
        page.evaluate("async () => {if(window.loopback)await loopback.cleanup()}")
    assert page.evaluate("loopback.sources.every(t=>t.readyState==='ended')")
    assert page.evaluate("loopback.states().every(s=>s==='closed')")
    print("PASS Realtime native loopback: captures and peer connections closed",flush=True)
    page.close()
    browser.close()
print("PASS Realtime panel: desktop/tablet/mobile, no capture on join, explicit camera and microphone, stop on close, test-only provider")
