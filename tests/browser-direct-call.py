"""A one-to-one call straight between two real boards, and its move to LiveKit. The real Worker code runs in memory."""
import itertools
import json
import os
import re
import subprocess
import time
import mimetypes
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from room_api import request_json

ROOT = Path(__file__).resolve().parents[1]
API = "https://rooms.fixture.invalid"
SHOTS = os.environ.get("MB_SHOTS")


base = "https://mathboard.pp.ua"
api = subprocess.Popen(["node", str(ROOT / "tests/room-browser-api.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
sockets, keys, actions = {}, itertools.count(1), []


def exchange(data):
    api.stdin.write(json.dumps(data) + "\n")
    api.stdin.flush()
    result = json.loads(api.stdout.readline())
    for item in result.get("sockets", []):
        ws = sockets.get(item["socket"])
        if ws and item.get("closed"):
            sockets.pop(item["socket"])
            ws.close()
        elif ws:
            ws.send(item["data"])
    return result


def call(**data):
    result = exchange(data)
    assert result["status"] < 300, (data["action"], result)
    return result["body"]


def route(r):
    url = r.request.url
    if url.endswith("/rooms-config.js"):
        return r.fulfill(content_type="application/javascript", body="window.MB_ROOMS_CONFIG={endpoint:" + json.dumps(API) + "};")
    if url.startswith(API + "/api/rooms"):
        headers = {"Access-Control-Allow-Origin": base, "Access-Control-Allow-Methods": "POST,OPTIONS", "Access-Control-Allow-Headers": "content-type", "Content-Type": "application/json"}
        if r.request.method == "OPTIONS":
            return r.fulfill(status=204, headers=headers, body="")
        data = request_json(r.request)
        actions.append((data["action"], data))
        result = exchange(data)
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    if url.startswith(base):
        file = ROOT / "public" / url[len(base) + 1:].split("?")[0].split("#")[0]
        return r.fulfill(path=str(file), content_type=mimetypes.guess_type(file.name)[0]) if file.is_file() else r.fulfill(status=404, body="")
    return r.continue_() if url.startswith("blob:") else r.abort()


def member(browser, room, token, role, touch=False, script=""):
    ctx = browser.new_context(viewport={"width": 1180, "height": 820}, has_touch=touch, service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1, permissions=["camera", "microphone"])
    session = {"room": room["room"], "token": token, "role": role, "expires": room["expires"], "endpoint": API}
    if role == "owner":
        session["invite"] = room["invite"]
    if token:
        ctx.add_init_script("if(location.origin!=='null'&&!sessionStorage.getItem('mb310-room-session'))sessionStorage.setItem('mb310-room-session'," + json.dumps(json.dumps(session)) + ")")
    else:
        ctx.add_init_script("if(location.origin!=='null')sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({endpoint:" + json.dumps(API) + ",teacherToken:'fixture',expires:Date.now()+3600000}))")
    ctx.route("**/*", route)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))

    def connect(ws):
        key = next(keys)
        sockets[key] = ws

        def receive(data):
            if data.startswith("ticket."):
                return exchange({"action": "fixture-socket", "key": key, "room": room["room"], "ticket": data})
            exchange({"action": "fixture-socket", "key": key, "data": data})

        def gone(*_):
            if sockets.pop(key, None):
                exchange({"action": "fixture-socket", "key": key, "closed": True})

        ws.on_message(receive)
        ws.on_close(gone)

    page.route_web_socket(re.compile(r"^wss://rooms\.fixture\.invalid/"), connect)
    # Playwright for Python breaks other calls when a page closes its socket without a code, so one is always given.
    # Playwright does not show the requested protocols to the mock; repeat the ticket as the first message.
    page.add_init_script("""{const Native=window.WebSocket;window.WebSocket=class extends Native{constructor(url,protocols){super(url);
      const ticket=[protocols].flat().find(p=>p?.startsWith('ticket.'));if(ticket)this.addEventListener('open',()=>super.send(ticket))}
      close(code=1000,reason=''){super.close(code,reason)}}}""")
    page.add_init_script(LIVEKIT + script)
    if not token:
        # A signed-in teacher on the own board, outside any shared one.
        page.goto(f"{base}/board.html", wait_until="domcontentloaded")
        page.wait_for_function("window.mb19?.selectTool&&document.querySelector('#mb-livekit-open')", timeout=20000)
        page.wait_for_timeout(700)
        return page
    page.goto(f"{base}/board.html?mbWorkspace={room['room'][:32]}&mbOnlineRoom={room['room']}", wait_until="domcontentloaded")
    page.wait_for_function("window.mb19?.selectTool&&document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')", timeout=20000)
    page.wait_for_timeout(700)
    return page


PANEL = "#mb-livekit-panel"
BIG = "#mb-livekit-screen"
VIDEO = "document.querySelectorAll('#mb-livekit-panel [data-tiles] video').length"
PLAYS = """()=>{const v=document.querySelector('#mb-livekit-panel .mb-lk-tile:not([data-local]) video');return !!v&&v.readyState>=2&&v.videoWidth>0&&v.currentTime>0}"""
# One listening graph per track stays connected: a new one would first play old sound from the browser's buffer.
HEARS = """async()=>{const a=mbLivekitPanel.callAudio().tracks[0];if(!a||a.readyState!=='live')return false;
 const c=window.testAudio??=new AudioContext();await c.resume();
 if(window.ear?.track!==a){const n=c.createAnalyser(),g=c.createGain();g.gain.value=0;c.createMediaStreamSource(new MediaStream([a])).connect(n);n.fftSize=8192;n.connect(g);g.connect(c.destination);window.ear={track:a,n}}
 await new Promise(r=>setTimeout(r,900));
 let top=0;for(let i=0;i<35&&top<.01;i++){await new Promise(r=>setTimeout(r,40+i%3*10));const d=new Float32Array(ear.n.fftSize);ear.n.getFloatTimeDomainData(d);for(const x of d)top=Math.max(top,Math.abs(x))}
 return top>.01}"""


def opened(page):
    page.locator("#mb-livekit-open").click()
    panel = page.locator(PANEL)
    expect(panel).to_be_visible(timeout=15000)
    return panel


def shot(page, name):
    if SHOTS:
        page.screenshot(path=f"{SHOTS}/{name}.png")


# LiveKit itself is tested elsewhere. Here a double notes what the panel asks of it.
LIVEKIT = """{const on={};window.livekit={joined:0,left:0,on,screen:null};
 class Room{constructor(){this.state='disconnected';this.remoteParticipants=new Map();const p=this.localParticipant={identity:'me',trackPublications:new Map(),
   get isCameraEnabled(){return !!on.camera},get isMicrophoneEnabled(){return !!on.mic},get isScreenShareEnabled(){return !!livekit.screen},
   async setCameraEnabled(v){on.camera=v},async setMicrophoneEnabled(v){on.mic=v},async setScreenShareEnabled(v){if(!v)livekit.screen=null},
   async publishTrack(t,o){if(o.source==='screen_share')livekit.screen=o.source+':'+t.readyState;else{on[o.source==='camera'?'camera':'mic']=t.readyState==='live';(livekit.kept??=[]).push(t)}return {track:t}}}}
  on(){return this}async connect(){this.state='connected';livekit.joined++}async disconnect(){this.state='disconnected';livekit.left++}}
 window.LivekitClient={Room,RoomEvent:{}};}"""
SCREEN = """()=>{Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>{
  const c=document.createElement('canvas');c.width=1280;c.height=720;const x=c.getContext('2d');let n=0;
  setInterval(()=>{x.fillStyle=n++%2?'#3955cc':'#309575';x.fillRect(0,0,1280,720);x.fillStyle='#fff';x.font='90px sans-serif';x.fillText('x² − 5x + 6 = 0',340,380)},100);return window.shared=c.captureStream(10)}})}"""
IN_CALL = "document.querySelector('#mb-livekit-panel [data-status]').textContent==='Ви у відеозустрічі.'"


def asked():
    return call(action="fixture-livekit")["asked"]


DOOR = PANEL + "[data-door]"
# Counts every question about the camera and the microphone.
ASKS = """window.asks=[];{const m=navigator.mediaDevices,g=m.getUserMedia.bind(m);m.getUserMedia=c=>{asks.push([!!c.audio,!!c.video]);return g(c)}};"""


def lesson(browser, script=""):
    room = call(action="create", teacherToken="fixture")
    owner = {"room": room["room"], "token": room["token"]}
    call(action="board-write", base=0, raw=json.dumps({"pi": 0, "pages": [[]]}), **owner)
    guest = call(action="join", room=room["room"], token=room["invite"])
    teacher, pupil = member(browser, room, room["token"], "owner", script=script), member(browser, room, guest["token"], "viewer", script=ASKS + script)
    # One tap of the teacher, one tap of the pupil on the screen that opens by itself.
    t, p = opened(teacher), pupil.locator(PANEL)
    expect(t.locator("[data-entry]")).to_contain_text("Запрошені: Учасник 1")
    expect(pupil.locator(f"#mb-room-call,{PANEL}")).to_have_count(0)
    shot(teacher, "pochaty")
    t.locator("[data-start]").click()
    expect(t.locator("[data-camera]")).to_have_attribute("aria-pressed", "true", timeout=15000)
    invited = pupil.locator(DOOR + " [data-join]")
    expect(invited).to_be_enabled(timeout=8000)
    expect(p.locator("h2")).to_have_text("Учитель запрошує вас на відеоурок")
    size = pupil.viewport_size
    assert p.bounding_box() == {"x": 0, "y": 0, **size}, "the invitation covers the board"
    pupil.wait_for_timeout(500)
    assert pupil.evaluate("asks.length") == 0, "nothing of the pupil starts without a tap"
    expect(t.locator("[data-roster]")).to_contain_text("Ще не увійшов у відео")
    shot(pupil, "zaproshennia")
    invited.click()
    for panel in (t, p):
        for name in ("camera", "mic"):
            expect(panel.locator(f"[data-{name}]")).to_have_attribute("aria-pressed", "true", timeout=15000)
    expect(pupil.locator(f"#mb-room-call,{DOOR}")).to_have_count(0)
    return room, teacher, pupil, t, p


def end(page, panel):
    panel.locator("[data-leave]").click()
    page.locator("#mb-action-dialog[open] .mb-action-primary").click()
    expect(panel.locator("[data-start]")).to_be_visible(timeout=10000)


TRACKS = """{const m=navigator.mediaDevices,g=m.getUserMedia.bind(m);window.taken=[];m.getUserMedia=async c=>{const s=await g(c);taken.push(...s.getTracks());return s}}"""


def switch(panel, name, on=True):
    panel.locator(f"[data-{name}]").click()
    expect(panel.locator(f"[data-{name}]")).to_have_attribute("aria-pressed", "true" if on else "false", timeout=10000)


errors = []
# The page can break its own connection and note when the call is back.
# The fake camera is green and nobody is in it, so with a background the whole picture is that background.
COLOUR = """()=>{const v=document.querySelector('#mb-livekit-panel .mb-lk-tile:not([data-local]) video');if(!v?.videoWidth)return null;
 const c=document.createElement('canvas');c.width=c.height=8;const x=c.getContext('2d');x.drawImage(v,0,0,8,8);const d=x.getImageData(0,0,8,8).data;let r=0,g=0,b=0;
 for(let i=0;i<256;i+=4){r+=d[i];g+=d[i+1];b+=d[i+2]}return r+g+b<900?null:g>r*1.5&&g>b*1.5?'room':b>g*1.2?'violet':'other'}"""
# The figure in the middle of the fake picture is brighter than the rest. Its largest share over a while tells how close it is.
SHARE = """async()=>{const v=document.querySelector('#mb-livekit-panel .mb-lk-tile:not([data-local]) video'),c=document.createElement('canvas');c.width=c.height=64;
 const x=c.getContext('2d',{willReadFrequently:true});let top=0;for(let i=0;i<30;i++){await new Promise(r=>setTimeout(r,70));x.drawImage(v,0,0,64,64);const d=x.getImageData(0,0,64,64).data;let n=0;for(let j=1;j<d.length;j+=4)if(d[j]>190)n++;top=Math.max(top,n)}return top}"""
# Looks at every frame from the first one on: the room must not flash by.
WATCH = "()=>{window.shown=new Set();const f=(" + COLOUR + ");window.watch=setInterval(()=>{const c=f();if(c)shown.add(c)},40)}"
# A drawn face in front of the camera: it is found like a real one and belongs to nobody.
FACE = """{const m=navigator.mediaDevices,g=m.getUserMedia.bind(m);window.shows='face';
 m.getUserMedia=async want=>{const s=await g(want);if(!want.video)return s;
  const c=document.createElement('canvas');c.width=640;c.height=480;const x=c.getContext('2d');
  const oval=(a,b,r,s,f)=>{x.fillStyle=f;x.beginPath();x.ellipse(a,b,r,s,0,0,7);x.fill()},line=(w,f,go)=>{x.lineWidth=w;x.strokeStyle=f;x.beginPath();go();x.stroke()};
  setInterval(()=>{
   if(shows!=='face'){x.fillStyle='#c98078';x.fillRect(0,0,640,480);return}
   x.fillStyle='#8fa3b5';x.fillRect(0,0,640,480);oval(320,215,118,150,'#4a3326');x.fillStyle='#d9a588';x.fillRect(280,330,80,90);oval(320,450,170,70,'#3b5a80');oval(320,240,95,125,'#e8bb9d');
   for(const k of [-1,1]){const e=320+k*40;oval(e,220,20,10,'#fff');oval(e,220,9,9,'#4a2f1d');oval(e,220,4,4,'#111');line(7,'#4a3326',()=>{x.moveTo(320+k*18,196);x.quadraticCurveTo(320+k*42,184,320+k*62,198)});line(3,'#4a3326',()=>x.ellipse(e,220,21,11,0,Math.PI,0))}
   line(4,'#b98567',()=>{x.moveTo(312,225);x.lineTo(304,268);x.quadraticCurveTo(320,280,336,268)});oval(320,308,34,11,'#c98078');line(2,'#8a4a48',()=>{x.moveTo(287,308);x.quadraticCurveTo(320,313,353,308)});
  },50);
  for(const t of s.getVideoTracks()){s.removeTrack(t);t.stop()}s.addTrack(c.captureStream(20).getVideoTracks()[0]);return s}}"""
# The green of the lower lip and of the wall beside the head, as they are sent.
LIP = """()=>{const v=document.querySelector('#mb-livekit-panel [data-self]'),c=document.createElement('canvas');c.width=640;c.height=480;const x=c.getContext('2d');x.drawImage(v,0,0,640,480);
 const at=(a,b)=>x.getImageData(a,b,1,1).data[1];return [at(320,314),at(80,80)]}"""
KEEP = "{const N=RTCPeerConnection;window.peers=[];window.RTCPeerConnection=class extends N{constructor(o){super(o);peers.push(this)}}}"
try:
    asked()
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
                                     **({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))
        # Light make-up: it lies on the lips, leaves with the face, belongs to the teacher only and never stops the picture.
        room = call(action="create", teacherToken="fixture")
        call(action="board-write", base=0, raw=json.dumps({"pi": 0, "pages": [[]]}), room=room["room"], token=room["token"])
        guest = call(action="join", room=room["room"], token=room["invite"])
        teacher, pupil = member(browser, room, room["token"], "owner", script=FACE), member(browser, room, guest["token"], "viewer", script=FACE)
        t = opened(teacher)
        t.locator("[data-check]").click()
        teacher.wait_for_function("document.querySelector('[data-self]').videoWidth>0", timeout=15000)
        teacher.wait_for_timeout(500)
        lip, wall = teacher.evaluate(LIP)
        t.locator("[data-makeup='1']").click()
        expect(t.locator("[data-makeup='1']")).to_have_attribute("aria-pressed", "true", timeout=15000)
        teacher.wait_for_function(f"n=>({LIP})()[0]<n-9", arg=lip, timeout=60000)
        assert abs(teacher.evaluate(LIP)[1] - wall) < 6, "only the face is painted"
        shot(teacher, "meik")
        teacher.evaluate("shows='wall'")
        teacher.wait_for_function(f"()=>{{const [a,b]=({LIP})();return Math.abs(a-b)<4&&Math.abs(b-128)<8}}", timeout=15000)
        teacher.evaluate("shows='face'")
        t.locator("[data-choice=violet]").click()
        expect(t.locator("[data-choice=violet]")).to_have_attribute("aria-pressed", "true", timeout=60000)
        teacher.wait_for_function(f"n=>({LIP})()[0]<n-9", arg=lip, timeout=60000)
        t.locator("[data-choice=none]").click()
        expect(t.locator("[data-choice=none]")).to_have_attribute("aria-pressed", "true", timeout=60000)
        t.locator("[data-makeup='0']").click()
        expect(t.locator("[data-makeup='0']")).to_have_attribute("aria-pressed", "true", timeout=15000)
        teacher.wait_for_function("mbCamera.plain&&mbCamera.live", timeout=15000)
        teacher.context.route("**/face-landmarker.task", lambda r: r.abort())
        t.locator("[data-makeup='1']").click()
        expect(t.locator("[data-status]")).to_contain_text("Відео працює без нього", timeout=60000)
        # The regular check of the state must not wipe the explanation off.
        t.locator("[data-refresh]").click()
        teacher.wait_for_timeout(1500)
        expect(t.locator("[data-status]")).to_contain_text("Відео працює без нього")
        began = teacher.evaluate("document.querySelector('[data-self]').currentTime")
        teacher.wait_for_function("n=>document.querySelector('[data-self]').currentTime>n+.5", arg=began, timeout=15000)
        pupil.evaluate("localStorage.setItem('mb-camera-makeup','1')")
        p = opened(pupil)
        pupil.wait_for_function("window.mbCamera", timeout=15000)
        pupil.wait_for_timeout(500)
        assert pupil.evaluate("!mbCamera.makeup&&document.querySelector('[data-dress]').hidden"), "make-up is offered to the teacher only"
        teacher.context.close()
        pupil.context.close()
        print("PASS light make-up follows the teacher's face and never stops the picture", flush=True)

        # Before the lesson: the own picture, the loudness and a background. What is set there goes on into the call.
        room = call(action="create", teacherToken="fixture")
        call(action="board-write", base=0, raw=json.dumps({"pi": 0, "pages": [[]]}), room=room["room"], token=room["token"])
        guest = call(action="join", room=room["room"], token=room["invite"])
        teacher, pupil = member(browser, room, room["token"], "owner", script=KEEP + TRACKS), member(browser, room, guest["token"], "viewer", script=KEEP + TRACKS)
        t, p = opened(teacher), pupil.locator(PANEL)
        assert teacher.evaluate("taken.length") == 0, "the camera waits for a tap"
        t.locator("[data-check]").click()
        teacher.wait_for_function("document.querySelector('[data-self]').videoWidth>0", timeout=15000)
        teacher.wait_for_function("/scaleX\\(0\\.[2-9]|scaleX\\(1/.test(document.querySelector('[data-level] i').style.transform)", timeout=15000)
        assert teacher.evaluate("peers.length") == 0 and not [a for a, _ in actions if a == "video-start"], "nobody sees the check"
        # The kinder picture: lighter, and with the plain choice the camera's own picture again.
        light = """()=>{const v=document.querySelector('[data-self]'),c=document.createElement('canvas');c.width=c.height=4;const x=c.getContext('2d');x.drawImage(v,0,0,4,4);return x.getImageData(0,0,1,1).data[1]}"""
        usual = teacher.evaluate(light)
        t.locator("[data-look='2']").click()
        expect(t.locator("[data-look='2']")).to_have_attribute("aria-pressed", "true", timeout=15000)
        teacher.wait_for_function(f"n=>({light})()>n+8", arg=usual, timeout=15000)
        assert teacher.evaluate("!mbCamera.plain")
        t.locator("[data-look='0']").click()
        expect(t.locator("[data-look='0']")).to_have_attribute("aria-pressed", "true", timeout=15000)
        assert teacher.evaluate("mbCamera.plain&&mbCamera.live")
        t.locator("[data-choice=violet]").click()
        expect(t.locator("[data-choice=violet]")).to_have_attribute("aria-pressed", "true", timeout=60000)
        switch(t, "mic", False)
        shot(teacher, "perevirka")
        pupil.evaluate(WATCH)
        t.locator("[data-start]").click()
        expect(t.locator("[data-leave]")).to_be_visible(timeout=20000)
        pupil.locator(DOOR + " [data-join]").click()
        pupil.wait_for_function(PLAYS, timeout=20000)
        pupil.wait_for_function("shown.has('violet')", timeout=10000)
        assert pupil.evaluate("[...shown]") == ["violet"], "the room was seen"
        expect(t.locator("[data-mic]")).to_have_attribute("aria-pressed", "false")
        expect(t.locator("[data-camera]")).to_have_attribute("aria-pressed", "true")
        # Another background and none at all, without leaving the call. Camera off and on keeps the choice.
        t.locator("[data-background] summary").click()
        t.locator("[data-choice=none]").click()
        pupil.wait_for_function("shown.has('room')", timeout=15000)
        # Closer without a background. Farther than the camera sees is refused with a reason.
        whole = pupil.evaluate(SHARE)
        # A regular check of the call may replace a message at once, so every message is remembered.
        teacher.evaluate("()=>{const s=document.querySelector('#mb-livekit-panel [data-status]');window.said=[];new MutationObserver(l=>l.forEach(r=>r.addedNodes.forEach(n=>said.push(n.textContent)))).observe(s,{childList:true})}")
        for _ in range(3):
            teacher.evaluate("()=>{said.length=0}")
            t.locator("[data-zoom] [data-by='1']").click()
            teacher.wait_for_function("said.some(x=>x.includes('%'))", timeout=15000)
            teacher.wait_for_timeout(300)
        assert teacher.evaluate("mbCamera.zoom") == 1.7
        close = pupil.evaluate(SHARE)
        assert close > whole * 1.6, (whole, close)
        for _ in range(3):
            t.locator("[data-zoom] [data-by='-1']").click()
            teacher.wait_for_timeout(400)
        t.locator("[data-zoom] [data-by='-1']").click()
        teacher.wait_for_function("said.some(x=>x.includes('Камера далі не бачить'))", timeout=15000)
        assert teacher.evaluate("mbCamera.zoom") == 1
        assert pupil.evaluate(SHARE) < close / 1.4
        t.locator("[data-choice=violet]").click()
        expect(t.locator("[data-choice=violet]")).to_have_attribute("aria-pressed", "true", timeout=30000)
        pupil.wait_for_function("(" + COLOUR + ")()==='violet'", timeout=10000)
        switch(t, "camera", False)
        assert teacher.evaluate("taken.every(x=>x.kind!=='video'||x.readyState==='ended')"), "the camera light stays on"
        pupil.wait_for_function("document.querySelectorAll('#mb-livekit-panel .mb-lk-tile:not([data-local]) video').length===0", timeout=5000)
        pupil.evaluate("shown.clear()")
        switch(t, "camera")
        pupil.wait_for_function("shown.has('violet')", timeout=30000)
        assert pupil.evaluate("[...shown]") == ["violet"], "the room was seen after the camera came back"
        t.locator("[data-leave]").click()
        teacher.locator("#mb-action-dialog[open] .mb-action-primary").click()
        expect(p).to_have_count(0, timeout=10000)
        for page in (teacher, pupil):
            assert page.evaluate("taken.every(x=>x.readyState==='ended')"), "a device stays on after the end"
            page.context.close()
        print("PASS camera check, level of the microphone, backgrounds before and during the call, zoom, the room is never seen", flush=True)

        room, teacher, pupil, t, p = lesson(browser, KEEP)
        # An open text editor is saved and closed on the way to the video panel.
        teacher.evaluate("mb19.selectTool('text')")
        teacher.mouse.click(700, 420)
        teacher.wait_for_timeout(400)
        teacher.keyboard.type("Куля", delay=30)
        expect(teacher.locator("#mb19-txt-hud")).to_have_class("open")
        t.locator("[data-status]").click()
        expect(teacher.locator("#mb19-txt-hud")).not_to_have_class("open")
        teacher.evaluate("mb19.selectTool('select')")
        teacher.mouse.dblclick(715, 432)
        expect(teacher.locator("#txt")).to_have_value("Куля")
        teacher.locator("#mb-livekit-panel [data-status]").click()
        for one, other, panel in ((teacher, pupil, t), (pupil, teacher, p)):
            other.wait_for_function(PLAYS, timeout=20000)
            assert other.evaluate(HEARS), "silence"
        expect(t.locator("[data-quality]")).to_contain_text("Напряму", timeout=12000)
        print("PASS picture and sound straight between two boards:", t.locator("[data-quality]").inner_text(), flush=True)
        shot(teacher, "napriamu")

        switch(t, "camera", False)
        pupil.wait_for_function("document.querySelectorAll('#mb-livekit-panel .mb-lk-tile:not([data-local]) video').length===0", timeout=4000)
        switch(t, "camera")
        pupil.wait_for_function(PLAYS, timeout=10000)
        switch(t, "mic", False)
        expect(p.locator(".mb-lk-tile:not([data-local])")).to_have_attribute("data-muted", "", timeout=4000)
        heard = [pupil.evaluate(HEARS) for _ in range(2)]
        assert not heard[-1], "a muted microphone is heard"
        switch(t, "mic")
        assert pupil.evaluate(HEARS)
        teacher.evaluate(SCREEN)
        # The pupil shows a screen with one tap, and it opens large over the teacher's board.
        pupil.evaluate(SCREEN)
        expect(teacher.locator(BIG)).to_have_count(0)
        switch(p, "share")
        teacher.wait_for_function("document.querySelector('#mb-livekit-screen video')?.videoWidth===1280", timeout=10000)
        expect(teacher.locator(BIG + " [data-screen-name]")).to_have_text(re.compile("Екран: .*Учасник 1"))
        assert teacher.evaluate(VIDEO) == 2
        board, large = teacher.locator("#wrap").bounding_box(), teacher.locator(BIG).bounding_box()
        assert all(abs(board[k] - large[k]) <= 2 for k in board), (board, large)
        shot(teacher, "ekran-uchnia")
        shot(pupil, "uchen-pokazuie")
        teacher.locator(BIG + " [data-small]").click()
        expect(teacher.locator(BIG)).to_have_count(0)
        expect(t.locator("[data-screen] video")).to_be_visible()
        shot(teacher, "ekran-uchnia-malyi")
        t.locator("[data-enlarge]").click()
        expect(teacher.locator(BIG)).to_be_visible()
        # The browser's own "Stop sharing" button.
        pupil.evaluate("()=>{const t=window.shared.getTracks()[0];t.stop();t.dispatchEvent(new Event('ended'))}")
        expect(p.locator("[data-share]")).to_have_attribute("aria-pressed", "false")
        for place in (teacher.locator(BIG), t.locator("[data-screen] video")):
            expect(place).to_have_count(0, timeout=5000)
        # The teacher's screen comes first: the pupil's one stops and cannot begin until the teacher ends.
        teacher.wait_for_timeout(300)
        switch(p, "share")
        teacher.wait_for_function("document.querySelector('#mb-livekit-panel [data-screen] video')?.videoWidth>0", timeout=10000)
        switch(t, "share")
        expect(p.locator("[data-share]")).to_have_attribute("aria-pressed", "false", timeout=10000)
        assert pupil.evaluate("shared.getTracks()[0].readyState") == "ended"
        expect(teacher.locator(BIG)).to_have_count(0)
        p.locator("[data-share]").click()
        expect(p.locator("[data-status]")).to_contain_text("Зараз екран показує вчитель")
        expect(p.locator("[data-share]")).to_have_attribute("aria-pressed", "false")
        expect(pupil.locator(BIG)).to_have_count(0)
        expect(p.locator("[data-screen-name]")).to_have_text("Екран: Учитель")
        print("PASS the pupil shows a screen, large for the teacher, and gives way to the teacher's one", flush=True)
        pupil.wait_for_function("document.querySelector('#mb-livekit-panel [data-screen] video')?.videoWidth>0", timeout=10000)
        assert pupil.evaluate(VIDEO) == 2
        print("PASS camera and microphone off and on, screen next to the camera", flush=True)

        # The name of the pupil stands on the picture instead of the number, and the teacher may change it.
        name = t.locator(".mb-lk-tile:not([data-local]) .mb-lk-name")
        roster = t.locator("[data-roster] strong")
        if t.locator("[data-share]").get_attribute("aria-pressed") == "true":
            switch(t, "share", False)
        name.locator("[data-rename]").click()
        teacher.locator("#mb-action-dialog input").fill("Оля К.")
        teacher.locator("#mb-action-dialog .mb-action-primary").click()
        for place in (name, roster):
            expect(place).to_contain_text("Оля К.", timeout=5000)
            assert "Учасник" not in place.inner_text()
        expect(pupil.locator("[data-my-name]")).to_contain_text("Оля К.", timeout=8000)
        expect(p.locator(".mb-lk-tile:not([data-local]) .mb-lk-name")).to_contain_text("Учитель")
        shot(teacher, "imia")
        switch(t, "share")
        assert "Оля" not in name.inner_text() and "Учасник 1" in name.inner_text(), "names are not shown on a shared screen"
        print("PASS the pupil's name on the picture, renamed by the teacher", flush=True)

        # One browser loses its connection without a word. The two find each other again.
        before = teacher.evaluate("peers.length")
        pupil.evaluate("peers.at(-1).close()")
        teacher.wait_for_function("n=>peers.length>n&&peers.at(-1).connectionState==='connected'", arg=before, timeout=60000)
        for page in (teacher, pupil):
            page.wait_for_function(PLAYS, timeout=20000)
            page.wait_for_function(IN_CALL, timeout=5000)
        pupil.wait_for_function("document.querySelector('#mb-livekit-panel [data-screen] video')?.videoWidth>0", timeout=10000)
        assert teacher.evaluate("livekit.joined") == 0 and asked() == [], "a direct call must cost nothing at LiveKit"
        print("PASS a lost connection is restored directly, LiveKit was not used", flush=True)

        # A second pupil makes it a group. Everybody moves to LiveKit with the same devices.
        third = call(action="join", room=room["room"], token=room["invite"])
        late = member(browser, room, third["token"], "viewer")
        # Whoever comes later by the link is not let in unasked.
        q = late.locator(PANEL)
        late.locator(DOOR + " [data-join]").click(timeout=8000)
        expect(q.locator("[data-status]")).to_contain_text("Чекаємо, поки вчитель", timeout=10000)
        expect(late.locator(DOOR + "[data-waiting]")).to_have_count(1)
        expect(q.locator("[data-join]")).to_be_hidden()
        shot(late, "chekaie")
        assert late.evaluate("livekit.joined") == 0 and teacher.evaluate("livekit.joined") == 0
        knock = teacher.locator("#mb-room-call")
        expect(knock).to_contain_text("Учасник 2 просить увійти", timeout=5000)
        shot(teacher, "vpustyty")
        knock.locator("[data-call-hide]").click()
        expect(q.locator("[data-status]")).to_contain_text("поки не впустив", timeout=5000)
        expect(knock).to_have_count(0)
        q.locator("[data-join]").click()
        knock.locator("[data-call-enter]").click(timeout=8000)
        for page in (late, teacher, pupil):
            page.wait_for_function("livekit.joined===1", timeout=10000)
            page.wait_for_function(IN_CALL, timeout=5000)
        assert teacher.evaluate("[livekit.on.camera,livekit.on.mic,livekit.screen]") == [True, True, "screen_share:live"]
        assert pupil.evaluate("[livekit.on.camera,livekit.on.mic,livekit.screen]") == [True, True, None]
        late.wait_for_function("livekit.on.camera&&livekit.on.mic", timeout=5000)
        expect(t.locator("[data-roster]")).to_contain_text("Учасник 2")
        assert teacher.evaluate("peers.every(p=>p.connectionState==='closed')")
        assert asked() == ["CreateRoom"]
        end(teacher, t)
        for page in (pupil, late):
            # The teacher ends the lesson: everything goes off at the pupils' side as well.
            expect(page.locator(PANEL)).to_have_count(0, timeout=6000)
            assert page.evaluate("livekit.left") == 1
        assert "DeleteRoom" in asked()
        print("PASS a group moves to LiveKit with cameras, microphones and the screen", flush=True)
        for page in (teacher, pupil, late):
            page.context.close()

        # The door: a name, only the microphone, "not now" and back, and an end while the pupil still stands there.
        room = call(action="create", teacherToken="fixture")
        call(action="board-write", base=0, raw=json.dumps({"pi": 0, "pages": [[]]}), room=room["room"], token=room["token"])
        guest = call(action="join", room=room["room"], token=room["invite"])
        teacher = member(browser, room, room["token"], "owner")
        pupil = member(browser, room, guest["token"], "viewer", script=ASKS, touch=True)
        t, p = opened(teacher), pupil.locator(PANEL)
        t.locator("[data-start]").click()
        door = pupil.locator(DOOR)
        expect(door.locator("[data-join]")).to_be_enabled(timeout=8000)
        assert pupil.evaluate("document.activeElement.tagName") != "INPUT", "the keyboard of a phone must stay down"
        door.locator("[data-later]").click()
        expect(p).to_have_count(0)
        strip = pupil.locator("#mb-room-call")
        expect(strip).to_contain_text("Триває відеоурок", timeout=5000)
        pupil.wait_for_timeout(2500)
        expect(p).to_have_count(0)
        pupil.locator("#mb-livekit-open").click()
        expect(door.locator("[data-join]")).to_be_enabled(timeout=8000)
        door.locator("[data-camera]").click()
        expect(door.locator("[data-camera]")).to_have_attribute("aria-pressed", "false")
        expect(door.locator("[data-entry]")).to_have_text("Увійдете зі звуком, але без камери.")
        name = door.locator("[data-name] input")
        name.fill("<Оля>")
        door.locator("[data-join]").click()
        expect(door.locator("[data-status]")).to_contain_text("лише літери")
        assert pupil.evaluate("asks.length") == 0
        name.fill("Оля")
        door.locator("[data-join]").click()
        expect(p.locator("[data-mic]")).to_have_attribute("aria-pressed", "true", timeout=20000)
        expect(door).to_have_count(0)
        expect(p.locator("[data-camera]")).to_have_attribute("aria-pressed", "false")
        assert pupil.evaluate("asks.every(([sound,picture])=>sound&&!picture)"), pupil.evaluate("asks")
        expect(t.locator("[data-roster]")).to_contain_text("Оля", timeout=12000)
        end(teacher, t)
        expect(p).to_have_count(0, timeout=6000)
        t.locator("[data-start]").click()
        expect(door.locator("[data-join]")).to_be_enabled(timeout=12000)
        expect(name).to_have_value("Оля")
        expect(t.locator("[data-camera]")).to_have_attribute("aria-pressed", "true", timeout=20000)
        end(teacher, t)
        expect(p).to_have_count(0, timeout=12000)
        expect(strip).to_have_count(0)
        print("PASS the pupil's door: name, choice of devices, not now, end of the lesson", flush=True)
        for page in (teacher, pupil):
            page.context.close()

        # From the teacher's own board: the call panel is open as soon as the shared board is made.
        room = call(action="create", teacherToken="fixture")
        teacher = member(browser, room, None, "owner")
        teacher.locator("#mb-livekit-open").click()
        # An empty board shows nothing private, so one press is enough.
        t = teacher.locator(PANEL)
        expect(t.locator("[data-start]")).to_be_enabled(timeout=25000)
        assert "mbOnlineRoom" in teacher.url
        teacher.wait_for_timeout(2500)
        shot(teacher, "odrazu")
        if teacher.locator("#mb310-rooms[open]").count():
            teacher.locator("#mb310-rooms [data-dismiss]").click()
        t.locator("[data-start]").click()
        expect(t.locator("[data-camera]")).to_have_attribute("aria-pressed", "true", timeout=20000)
        end(teacher, t)
        t.locator("[data-close]").click()
        icon = teacher.locator("#mb-livekit-open")
        expect(icon).to_be_visible()
        teacher.reload(wait_until="domcontentloaded")
        expect(icon).to_be_visible(timeout=20000)
        teacher.wait_for_timeout(2500)
        expect(t).to_have_count(0)
        # The shared board is closed for everybody: the way to the next lesson stays.
        teacher.evaluate("document.querySelector('#mb311-sync-badge').click()")
        close = teacher.locator("#mb310-rooms [data-close]")
        expect(close).to_be_enabled()
        close.evaluate("b=>{for(let e=b.parentElement;e;e=e.parentElement)if(e.matches('details'))e.open=true}")
        close.click(timeout=8000)
        teacher.locator("#mb-action-dialog[open]").get_by_role("button", name="Підтвердити").click()
        expect(teacher.locator("#mb310-rooms [data-status]")).to_contain_text("Дошку закрито", timeout=8000)
        teacher.locator("#mb310-rooms [data-dismiss]").click()
        expect(icon).to_be_visible()
        icon.click()
        expect(t.locator("[data-start]")).to_be_enabled(timeout=25000)
        print("PASS one way from the own board to the call panel, the icon stays after the lesson", flush=True)
        teacher.context.close()

        # A removed pupil: the teacher's browser itself ends the connection.
        room, teacher, pupil, t, p = lesson(browser, KEEP)
        pupil.wait_for_function(PLAYS, timeout=20000)
        t.locator("[data-members] button").click()
        expect(p.locator("[data-leave]")).to_be_hidden(timeout=5000)
        expect(t.locator(".mb-lk-tile")).to_have_count(1, timeout=5000)
        assert teacher.evaluate("peers.every(p=>p.connectionState==='closed')")
        end(teacher, t)
        assert asked() == [], "nothing to close at LiveKit"
        print("PASS a removed pupil is cut off, the call ends without LiveKit", flush=True)
        for page in (teacher, pupil):
            page.context.close()

        # The end for everyone, and a question about devices that stays open for long.
        room, teacher, pupil, t, p = lesson(browser, KEEP + TRACKS + """window.slow=()=>{const m=navigator.mediaDevices,g=m.getUserMedia.bind(m);m.getUserMedia=async c=>{await new Promise(r=>setTimeout(r,2500));return g(c)}};""")
        pupil.wait_for_function(PLAYS, timeout=20000)
        assert pupil.evaluate("taken.some(t=>t.readyState==='live')")
        end(teacher, t)
        expect(p).to_have_count(0, timeout=6000)
        for page in (teacher, pupil):
            assert page.evaluate("taken.length>1&&taken.every(t=>t.readyState==='ended')"), "a device stays on after the end"
        expect(pupil.locator("#mb-room-call")).to_have_count(0)
        expect(pupil.locator("#mb-room-write-feedback")).to_contain_text("Учитель завершив")
        for page in (teacher, pupil):
            page.evaluate("slow()")
        t.locator("[data-start]").click()
        pupil.locator(DOOR + " [data-join]").click(timeout=12000)
        expect(p.locator("[data-camera]")).to_have_attribute("aria-pressed", "true", timeout=25000)
        for page in (teacher, pupil):
            page.wait_for_function(PLAYS, timeout=20000)
        assert asked() == []
        # A reload of the teacher keeps the lesson, a page closed for good ends it for the pupil too.
        teacher.reload(wait_until="domcontentloaded")
        teacher.wait_for_function("document.querySelector('#mb-livekit-open')", timeout=20000)
        t = opened(teacher)
        t.locator("[data-join]").click(timeout=10000)
        pupil.wait_for_function(PLAYS, timeout=40000)
        teacher.context.close()
        expect(p.locator(".mb-lk-tile")).to_have_count(1, timeout=50000)
        pupil.evaluate("{const n=Date.now;Date.now=()=>n()+130000}")
        expect(p).to_have_count(0, timeout=15000)
        assert pupil.evaluate("taken.every(t=>t.readyState==='ended')")
        print("PASS the teacher's end switches the pupil's devices off, a reload does not end the lesson", flush=True)
        pupil.context.close()

        # Networks that let no direct connection through: no addresses are ever found.
        began = time.monotonic()
        room, teacher, pupil, t, p = lesson(browser, "{const N=RTCPeerConnection;window.RTCPeerConnection=class extends N{constructor(o){super({...o,iceTransportPolicy:'relay'})}}}")
        for page in (teacher, pupil):
            page.wait_for_function("livekit.joined===1", timeout=40000)
            page.wait_for_function("livekit.on.mic===true&&livekit.on.camera===true", timeout=5000)
            assert page.evaluate("livekit.kept.length===2&&livekit.kept.every(t=>t.readyState==='live')"), "the devices go over without being opened again"
        assert time.monotonic() - began < 15, "nobody looks at an empty picture for long"
        assert asked() == ["CreateRoom"]
        print("PASS without a direct connection the call goes to LiveKit by itself", flush=True)
        assert not errors, errors
        browser.close()
finally:
    api.kill()
