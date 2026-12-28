"""End-to-end local WebRTC transport exercise; no Cloud account or real devices."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread, RLock
import json
import mimetypes
import re
import subprocess
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
# The browser uses the real SDK and the real MathBoard provider code.
# All credentials are synthetic and only valid on this isolated loopback SFU.
SIGNAL = 'ws://127.0.0.1:7880'
room_state = {'members':[
    {'id':'test-owner','role':'owner','label':'Учитель'},
    {'id':'test-guest','role':'viewer','label':'Учасник 1'}
]}
lock = RLock()
SCRIPT = """
import {readFileSync} from 'node:fs';
import {videoAction} from './room-worker/livekit.mjs';
const {room,role,action,fields}=JSON.parse(readFileSync(0,'utf8'));
const member=room.members.find(m=>m.id==='test-'+role);
const env={LIVEKIT_MODE:'local-test',LIVEKIT_ENABLED:'true',LIVEKIT_URL:'ws://127.0.0.1:7880',
 ALLOWED_ORIGIN:'http://127.0.0.1:9000',LIVEKIT_API_KEY:'mb-local-test',LIVEKIT_API_SECRET:'synthetic-loopback-only-secret-123456789'};
const res=await videoAction({put:async()=>{}},room,member,action,fields,env,Date.now());
console.log(JSON.stringify({room,status:res.status,data:await res.json()}));
"""
def backend(role,action,fields=None):
    global room_state
    with lock:
        result=json.loads(subprocess.check_output(
            ['node','--input-type=module','-e',SCRIPT],cwd=ROOT,text=True,
            input=json.dumps({'room':room_state,'role':role,'action':action,'fields':fields or {}}),
            timeout=20))
        room_state=result['room']
        return result['status'],result['data']

def request(role,action,fields):
    status,data=backend(role,action,fields)
    if status!=200:
        raise RuntimeError(data.get('error','Local provider operation failed'))
    return data

class FixtureHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        file=ROOT/'public'/self.path.lstrip('/').split('?')[0]
        if '..' not in self.path and file.is_file():
            self.send_response(200)
            self.send_header('Content-Type',mimetypes.guess_type(file.name)[0] or 'application/octet-stream')
            self.end_headers()
            self.wfile.write(file.read_bytes())
            return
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
            page.expose_function('fixtureRequest',lambda action,fields=None,role=role:request(role,action,fields))
            page.evaluate("""()=>{
               window.mbDialogs={confirm:async()=>true};
               window.mbRoomVideo={available:()=>true,request:(action,fields={})=>window.fixtureRequest(action,fields)};
            }""")
            page.add_script_tag(path=str(ROOT/'public/livekit-video.js'))
            page.evaluate('window.mbLivekitPanel.open()')
            pages.append(page)
        owner,guest=pages
        panels=[page.locator('#mb-livekit-panel') for page in pages]
        expect(panels[0].locator('[data-start]')).to_be_visible()
        panels[0].locator('[data-start]').click()
        # One tap brings the teacher in with both devices. They are switched off again for the steps below.
        for name in ['camera','mic']:
            expect(panels[0].locator('[data-'+name+']')).to_have_attribute('aria-pressed','true',timeout=30000)
            panels[0].locator('[data-'+name+']').click()
            expect(panels[0].locator('[data-'+name+']')).to_have_attribute('aria-pressed','false',timeout=15000)
        first_generation=room_state['video']['name']
        panels[1].locator('[data-refresh]').click()
        # The start itself invites the pupil who is already on the board.
        assert panels[0].locator('[data-admissions]').evaluate('el=>el.open')
        expect(panels[0].locator('[data-members] button')).to_have_text('Прибрати з відео')
        # The pupil's door: both devices are switched off before coming in.
        expect(panels[1].locator('[data-join]')).to_have_text('Приєднатися до відеоуроку',timeout=15000)
        for name in ['camera','mic']:
            panels[1].locator('[data-'+name+']').click()
        panels[1].locator('[data-join]').click(timeout=15000)
        for panel in panels:
            try:
                expect(panel.locator('[data-camera]')).to_be_visible(timeout=30000)
            except AssertionError:
                print('PANEL STATUS:',panel.locator('[data-status]').inner_text(),flush=True)
                raise
            expect(panel.locator('[data-camera]')).to_have_attribute('aria-pressed','false')
            expect(panel.locator('[data-mic]')).to_have_attribute('aria-pressed','false')
        # Entering without camera and sound opened neither on the pupil's side.
        assert panels[1].locator('[data-local] video').count()==0
        # Both participants have joined the same actual local SFU room.
        for panel in panels:
            expect(panel.locator('.mb-lk-tile')).to_have_count(2,timeout=15000)
        # Synthetic camera and microphone: the receiving browser must obtain
        # a decoded video frame and a live remote audio MediaStreamTrack.
        panels[0].locator('[data-camera]').click()
        expect(panels[0].locator('[data-camera]')).to_have_attribute('aria-pressed','true',timeout=15000)
        guest.wait_for_function("""()=>[...document.querySelectorAll('#mb-livekit-panel video')].some(v=>v.readyState>=2&&v.videoWidth>0)""",timeout=25000)
        # A background replaces the plain camera of LiveKit, survives switching off and on, and can be taken away.
        colour='''want=>{const v=document.querySelector('#mb-livekit-panel .mb-lk-tile:not([data-local]) video:not([hidden])');if(!v?.videoWidth)return want==='none'&&!v;
          const c=document.createElement('canvas');c.width=c.height=1;const x=c.getContext('2d');x.drawImage(v,0,0,1,1);const [r,g,b]=x.getImageData(0,0,1,1).data;
          return want==='room'?g>r*1.5&&g>b*1.5:want==='violet'&&b>g*1.2&&b>60}'''
        guest.wait_for_function(colour,arg='room',timeout=15000)
        panels[0].locator('[data-background] summary').click()
        panels[0].locator('[data-choice=violet]').click()
        guest.wait_for_function(colour,arg='violet',timeout=60000)
        panels[0].locator('[data-camera]').click()
        guest.wait_for_function(colour,arg='none',timeout=15000)
        panels[0].locator('[data-camera]').click()
        guest.wait_for_function(colour,arg='violet',timeout=30000)
        panels[0].locator('[data-choice=none]').click()
        guest.wait_for_function(colour,arg='room',timeout=15000)
        expect(panels[0].locator('[data-camera]')).to_have_attribute('aria-pressed','true')
        print('PASS camera background over LiveKit: chosen, switched off and on, removed',flush=True)
        panels[0].locator('[data-mic]').click()
        expect(panels[0].locator('[data-mic]')).to_have_attribute('aria-pressed','true',timeout=15000)
        guest.wait_for_function("""()=>[...document.querySelectorAll('#mb-livekit-panel audio')].some(a=>a.srcObject?.getAudioTracks().some(t=>t.readyState==='live'))""",timeout=20000)
        # Verify the opposite direction as well.
        panels[1].locator('[data-camera]').click()
        expect(panels[1].locator('[data-camera]')).to_have_attribute('aria-pressed','true',timeout=15000)
        owner.wait_for_function("""()=>[...document.querySelectorAll('#mb-livekit-panel video')].some(v=>!v.muted&&v.readyState>=2&&v.videoWidth>0)""",timeout=25000)
        # A synthetic canvas replaces the browser chooser. The SDK publishes the
        # real screen-share source to the local SFU alongside the synthetic camera.
        owner.evaluate("""()=>{
          Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>{
            const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;
            const ctx=canvas.getContext('2d');
            window.frame=0;
            window.paint=setInterval(()=>{ctx.fillStyle=++frame%2?'#3955cc':'#309575';ctx.fillRect(0,0,640,360)},100);
            return canvas.captureStream(10);
          }});
        }""")
        expect(panels[1].locator('[data-share]')).to_be_visible()
        panels[0].locator('[data-share]').click()
        expect(panels[0].locator('[data-share]')).to_have_attribute('aria-pressed','true',timeout=15000)
        guest.wait_for_function("""()=>document.querySelector('#mb-livekit-panel [data-screen] video')?.videoWidth>0""",timeout=25000)
        expect(panels[1].locator('[data-tiles] video')).to_have_count(2,timeout=15000)
        panels[0].locator('[data-share]').click()
        expect(panels[1].locator('[data-screen] video')).to_have_count(0,timeout=15000)
        # The pupil's token lets the server take the pupil's screen as well.
        guest.evaluate('''()=>{
          Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>{
            const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;
            const ctx=canvas.getContext('2d');let n=0;
            window.paint=setInterval(()=>{ctx.fillStyle=++n%2?'#3955cc':'#309575';ctx.fillRect(0,0,640,360)},100);
            return canvas.captureStream(10);
          }});
        }''')
        panels[1].locator('[data-share]').click()
        owner.wait_for_function("()=>document.querySelector('#mb-livekit-screen video')?.videoWidth>0",timeout=25000)
        panels[1].locator('[data-share]').click()
        expect(owner.locator('#mb-livekit-screen')).to_have_count(0,timeout=15000)
        guest.evaluate('clearInterval(window.paint)')
        owner.evaluate('clearInterval(window.paint)')
        expect(panels[0].locator('[data-camera]')).to_have_attribute('aria-pressed','true')
        print('PASS synthetic screen decoded alongside camera on isolated LiveKit',flush=True)
        panels[0].locator('[data-camera]').click()
        expect(panels[0].locator('[data-camera]')).to_have_attribute('aria-pressed','false',timeout=15000)
        panels[0].locator('[data-mic]').click()
        expect(panels[0].locator('[data-mic]')).to_have_attribute('aria-pressed','false',timeout=15000)
        # Collapse is visual only; it must not stop the live call.
        panels[1].locator('[data-collapse]').click()
        expect(panels[1].locator('.mb-lk-body')).to_be_hidden()
        guest.evaluate('window.mbLivekitPanel.open()')
        expect(panels[1].locator('[data-camera]')).to_have_attribute('aria-pressed','true')
        # Cached tokens in open-source LiveKit must not recreate the closed room.
        status,old=backend('guest','video-token')
        assert status==200
        panels[0].locator('[data-members] button').click()
        expect(panels[0].locator('[data-start]')).to_be_visible(timeout=15000)
        expect(panels[0].locator('[data-leave]')).to_be_hidden(timeout=15000)
        expect(panels[1].locator('[data-leave]')).to_be_hidden(timeout=15000)
        assert panels[1].locator('video:not([data-self]),audio').count()==0
        assert backend('guest','video-token')[0]==409
        replay=guest.evaluate("""async ({url,token})=>{
            const r=new LivekitClient.Room();
            try{
              await r.connect(url,token,{maxRetries:0,websocketTimeout:5000});
              return false;
            }catch{return true;}
            finally{await r.disconnect();}
        }""",{'url':old['url'],'token':old['token']})
        assert replay,'Closed generation could be re-created with a previously issued token'
        panels[0].locator('[data-start]').click()
        expect(panels[0].locator('[data-camera]')).to_have_attribute('aria-pressed','true',timeout=30000)
        assert room_state['video']['name']!=first_generation
        assert backend('guest','video-token')[1]['token']!=old['token']
        panels[0].locator('[data-leave]').click()
        expect(panels[0].locator('[data-start]')).to_be_visible(timeout=15000)
        assert not errors,errors
        for context in contexts:
            context.close()
        browser.close()
    print('PASS self-hosted LiveKit: actual MathBoard authorization, two browsers, decoded video both ways, remote audio, whole-room revocation, rejected stale token and fresh room')
finally:
    http.shutdown()
    http.server_close()
