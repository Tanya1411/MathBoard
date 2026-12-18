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
    browser.close()
print("PASS Realtime panel: desktop/tablet/mobile, no capture on join, explicit camera and microphone, stop on close, test-only provider")
