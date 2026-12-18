"""End-to-end local WebRTC transport exercise; no Cloud account or real devices."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import json
import re
import subprocess
import urllib.request
import uuid
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
# Hard-coded loopback is intentionally only in this test. The production panel
# still requires an HTTPS LiveKit Cloud project and authenticated room access.
SIGNAL = 'ws://127.0.0.1:7880'
ROOM_SERVICE = 'http://127.0.0.1:7880/twirp/livekit.RoomService/'
ROOM = 'mathboard-test-' + uuid.uuid4().hex
SCRIPT = """
import {signLivekit} from './room-worker/livekit.mjs';
const room=process.argv[1], config={key:'devkey',secret:'secret'};
const grant={room,roomJoin:true,canPublish:true,canSubscribe:true,canPublishSources:['camera','microphone'],canPublishData:false,canUpdateOwnMetadata:false};
console.log(JSON.stringify({
 owner:await signLivekit(config,'test-owner',grant,Date.now(),'Учитель'),
 guest:await signLivekit(config,'test-guest',grant,Date.now(),'Учасник 1'),
 admin:await signLivekit(config,'test-admin',{roomCreate:true})
}));
"""
# Test-only development key, used solely against the loopback service.
def tokens():
    return json.loads(subprocess.check_output(
        ['node','--input-type=module','-e',SCRIPT,ROOM], cwd=ROOT, text=True))

def delete_room(token):
    req = urllib.request.Request(
        ROOM_SERVICE + 'DeleteRoom',
        data=json.dumps({'room':ROOM}).encode(),
        headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'},
        method='POST')
    with urllib.request.urlopen(req,timeout=10) as res:
        assert res.status == 200

class FixtureHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type','text/html; charset=utf-8')
        self.end_headers()
        self.wfile.write(b'<main><button id="mb-livekit-open">Video</button><canvas id="board"></canvas></main>')
    def log_message(self,*args):
        pass

http = ThreadingHTTPServer(('127.0.0.1',0),FixtureHandler)
Thread(target=http.serve_forever,daemon=True).start()
origin = 'http://127.0.0.1:' + str(http.server_port)
errors=[]
def scrub(value):
    value=re.sub(r'(?i)(access_token|token)=([^\s\x27\x22]+)',r'\1=[redacted]',str(value))
    return re.sub(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+','[test-token]',value)
try:
    media_tokens = tokens()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True,args=[
            '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
            '--autoplay-policy=no-user-gesture-required'
        ])
        contexts = [browser.new_context(viewport={'width':1366,'height':900},permissions=['camera','microphone']) for _ in range(2)]
        pages=[]
        for context, role in zip(contexts,['owner','guest']):
            page=context.new_page()
            page.on('pageerror',lambda e:errors.append(scrub(e)))
            page.on('console', lambda m: print('BROWSER',m.type,scrub(m.text),flush=True) if m.type in ('error','warning') else None)
            page.on('requestfailed',lambda req:print('REQUEST FAILED',req.url.split('?')[0],req.failure,flush=True))
            # No unrelated external HTTP requests are permitted from either test page.
            page.route('**/*',lambda route:route.continue_() if route.request.url.startswith('http://127.0.0.1:') else route.abort())
            # Native loopback sockets are untouched; reject any other WebSocket before it connects.
            page.route_web_socket(re.compile(r'^(?!ws://127\.0\.0\.1:7880/).*'),lambda ws:ws.close(code=1008,reason='Loopback only'))
            page.goto(origin)
            page.add_script_tag(path=str(ROOT/'public/vendor/livekit-client.umd.js'))
            page.expose_function('fixtureEnd',lambda:delete_room(tokens()['admin']))
            page.evaluate("""({role,token,room,signal})=>{
               const real=window.LivekitClient;
               // Keep all real SDK behavior; only translate the development URL.
               // SDK v2.25 creates connect as an instance field in CoreRoom.
               // Wrap it AFTER super(), not as a prototype method.
               class LocalRoom extends real.Room {
                 constructor(...args){
                   super(...args);
                   const original=this.connect;
                   this.connect=async (url,t,opts)=>{
                     if(url!=='wss://fixture.livekit.cloud')throw Error('Unexpected provider');
                     try{return await original.call(this,signal,t,opts)}catch(e){console.error('TEST SDK connect error:',e.name,e.message);throw e}
                   };
                 }
               }
               window.LivekitClient={...real,Room:LocalRoom};
               if(window.LivekitClient.Room!==LocalRoom)throw Error('Loopback adapter not installed');
               let active=true;
               window.mbDialogs={confirm:async()=>true};
               window.mbRoomVideo={available:()=>true,async request(action){
                 if(action==='video-token')return {url:'wss://fixture.livekit.cloud',token,generation:room};
                 if(action==='video-stop'){await window.fixtureEnd();active=false;}
                 return {configured:true,active,allowed:active,owner:role==='owner',generation:active?room:'',members:[]};
               }};
            }""",{'role':role,'token':media_tokens[role],'room':ROOM,'signal':SIGNAL})
            page.add_script_tag(path=str(ROOT/'public/livekit-video.js'))
            page.evaluate('window.mbLivekitPanel.open()')
            pages.append(page)
        owner,guest=pages
        panels=[page.locator('#mb-livekit-panel') for page in pages]
        for panel in panels:
            panel.locator('[data-join]').click(timeout=15000)
            try:
                expect(panel.locator('[data-camera]')).to_be_visible(timeout=30000)
            except AssertionError:
                print('PANEL STATUS:',panel.locator('[data-status]').inner_text(),flush=True)
                raise
            expect(panel.locator('[data-camera]')).to_have_attribute('aria-pressed','false')
            expect(panel.locator('[data-mic]')).to_have_attribute('aria-pressed','false')
            assert panel.locator('video,audio').count()==0
        # Both participants have joined the same actual local SFU room.
        for panel in panels:
            expect(panel.locator('.mb-lk-tile')).to_have_count(2,timeout=15000)
        # Synthetic camera and microphone: the receiving browser must obtain
        # a decoded video frame and a live remote audio MediaStreamTrack.
        panels[0].locator('[data-camera]').click()
        expect(panels[0].locator('[data-camera]')).to_have_attribute('aria-pressed','true',timeout=15000)
        guest.wait_for_function("""()=>[...document.querySelectorAll('#mb-livekit-panel video')].some(v=>v.readyState>=2&&v.videoWidth>0)""",timeout=25000)
        panels[0].locator('[data-mic]').click()
        expect(panels[0].locator('[data-mic]')).to_have_attribute('aria-pressed','true',timeout=15000)
        guest.wait_for_function("""()=>[...document.querySelectorAll('#mb-livekit-panel audio')].some(a=>a.srcObject?.getAudioTracks().some(t=>t.readyState==='live'))""",timeout=20000)
        # Verify the opposite direction as well.
        panels[1].locator('[data-camera]').click()
        expect(panels[1].locator('[data-camera]')).to_have_attribute('aria-pressed','true',timeout=15000)
        owner.wait_for_function("""()=>[...document.querySelectorAll('#mb-livekit-panel video')].some(v=>!v.muted&&v.readyState>=2&&v.videoWidth>0)""",timeout=25000)
        panels[0].locator('[data-camera]').click()
        expect(panels[0].locator('[data-camera]')).to_have_attribute('aria-pressed','false',timeout=15000)
        panels[0].locator('[data-mic]').click()
        expect(panels[0].locator('[data-mic]')).to_have_attribute('aria-pressed','false',timeout=15000)
        # Collapse is visual only; it must not stop the live call.
        panels[1].locator('[data-collapse]').click()
        expect(panels[1].locator('.mb-lk-body')).to_be_hidden()
        guest.evaluate('window.mbLivekitPanel.open()')
        expect(panels[1].locator('[data-camera]')).to_have_attribute('aria-pressed','true')
        panels[0].locator('[data-end]').click()
        expect(panels[0].locator('[data-leave]')).to_be_hidden(timeout=15000)
        expect(panels[1].locator('[data-leave]')).to_be_hidden(timeout=15000)
        assert panels[1].locator('video,audio').count()==0
        assert not errors,errors
        for context in contexts:
            context.close()
        browser.close()
    print('PASS real LiveKit local SFU: two browsers, decoded video both ways, remote audio track, explicit toggles and server-end disconnect')
finally:
    http.shutdown()
    http.server_close()
