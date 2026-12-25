"""A one-to-one call straight between two real boards, and its move to LiveKit. The real Worker code runs in memory."""
import itertools
import json
import os
import re
import subprocess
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
    ctx.add_init_script("if(location.origin!=='null'&&!sessionStorage.getItem('mb310-room-session'))sessionStorage.setItem('mb310-room-session'," + json.dumps(json.dumps(session)) + ")")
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
    # Playwright does not show the requested protocols to the mock; repeat the ticket as the first message.
    page.add_init_script("""{const Native=window.WebSocket;window.WebSocket=class extends Native{constructor(url,protocols){super(url);
      const ticket=[protocols].flat().find(p=>p?.startsWith('ticket.'));if(ticket)this.addEventListener('open',()=>super.send(ticket))}}}""")
    page.add_init_script(LIVEKIT + script)
    page.goto(f"{base}/board.html?mbWorkspace={room['room'][:32]}&mbOnlineRoom={room['room']}", wait_until="domcontentloaded")
    page.wait_for_function("window.mb19?.selectTool&&document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')", timeout=20000)
    page.wait_for_timeout(700)
    return page


PANEL = "#mb-livekit-panel"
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
   async setCameraEnabled(v){on.camera=v},async setMicrophoneEnabled(v){on.mic=v},async setScreenShareEnabled(v){if(!v)livekit.screen=null},async publishTrack(t,o){livekit.screen=o.source+':'+t.readyState}}}
  on(){return this}async connect(){this.state='connected';livekit.joined++}async disconnect(){this.state='disconnected';livekit.left++}}
 window.LivekitClient={Room,RoomEvent:{}};}"""
SCREEN = """()=>{Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>{
  const c=document.createElement('canvas');c.width=1280;c.height=720;const x=c.getContext('2d');let n=0;
  setInterval(()=>{x.fillStyle=n++%2?'#3955cc':'#309575';x.fillRect(0,0,1280,720)},100);return window.shared=c.captureStream(10)}})}"""
IN_CALL = "document.querySelector('#mb-livekit-panel [data-status]').textContent==='Ви у відеозустрічі.'"


def asked():
    return call(action="fixture-livekit")["asked"]


def lesson(browser, script=""):
    room = call(action="create", teacherToken="fixture")
    owner = {"room": room["room"], "token": room["token"]}
    call(action="board-write", base=0, raw=json.dumps({"pi": 0, "pages": [[]]}), **owner)
    guest = call(action="join", room=room["room"], token=room["invite"])
    teacher, pupil = member(browser, room, room["token"], "owner", script=script), member(browser, room, guest["token"], "viewer", script=script)
    t, p = opened(teacher), opened(pupil)
    t.locator("[data-start]").click()
    t.locator("[data-members] button").click()
    expect(p.locator("[data-join]")).to_be_visible(timeout=4000)
    for panel in (t, p):
        panel.locator("[data-join]").click()
        expect(panel.locator("[data-camera]")).to_be_visible(timeout=15000)
    return room, teacher, pupil, t, p


def switch(panel, name, on=True):
    panel.locator(f"[data-{name}]").click()
    expect(panel.locator(f"[data-{name}]")).to_have_attribute("aria-pressed", "true" if on else "false", timeout=10000)


errors = []
# The page can break its own connection and note when the call is back.
KEEP = "{const N=RTCPeerConnection;window.peers=[];window.RTCPeerConnection=class extends N{constructor(o){super(o);peers.push(this)}}}"
try:
    asked()
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
                                     **({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))
        room, teacher, pupil, t, p = lesson(browser, KEEP)
        for one, other, panel in ((teacher, pupil, t), (pupil, teacher, p)):
            assert panel.locator("[data-local] video").count() == 0, "a camera without a click"
            switch(panel, "camera")
            other.wait_for_function(PLAYS, timeout=20000)
            switch(panel, "mic")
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
        expect(p.locator("[data-share]")).to_be_hidden()
        switch(t, "share")
        pupil.wait_for_function("document.querySelector('#mb-livekit-panel [data-screen] video')?.videoWidth>0", timeout=10000)
        assert pupil.evaluate(VIDEO) == 2
        print("PASS camera and microphone off and on, screen next to the camera", flush=True)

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
        q = opened(late)
        t.locator("[data-members] button", has_text="Допустити").click()
        q.locator("[data-join]").click(timeout=5000)
        for page in (late, teacher, pupil):
            page.wait_for_function("livekit.joined===1", timeout=10000)
            page.wait_for_function(IN_CALL, timeout=5000)
        assert teacher.evaluate("[livekit.on.camera,livekit.on.mic,livekit.screen]") == [True, True, "screen_share:live"]
        assert pupil.evaluate("[livekit.on.camera,livekit.on.mic,livekit.screen]") == [True, True, None]
        assert late.evaluate("[livekit.on.camera,livekit.on.mic]") == [None, None]
        assert teacher.evaluate("peers.every(p=>p.connectionState==='closed')")
        assert asked() == ["CreateRoom"]
        t.locator("[data-end]").click()
        teacher.locator("#mb-action-dialog[open] .mb-action-primary").click()
        expect(t.locator("[data-start]")).to_be_visible(timeout=10000)
        assert "DeleteRoom" in asked()
        print("PASS a group moves to LiveKit with cameras, microphones and the screen", flush=True)
        for page in (teacher, pupil, late):
            page.context.close()

        # A removed pupil: the teacher's browser itself ends the connection.
        room, teacher, pupil, t, p = lesson(browser, KEEP)
        switch(t, "camera")
        pupil.wait_for_function(PLAYS, timeout=20000)
        t.locator("[data-members] button").click()
        teacher.locator("#mb-action-dialog[open] .mb-action-primary").click()
        expect(p.locator("[data-leave]")).to_be_hidden(timeout=5000)
        expect(t.locator(".mb-lk-tile")).to_have_count(1, timeout=5000)
        assert teacher.evaluate("peers.every(p=>p.connectionState==='closed')")
        t.locator("[data-end]").click()
        teacher.locator("#mb-action-dialog[open] .mb-action-primary").click()
        expect(t.locator("[data-start]")).to_be_visible(timeout=10000)
        assert asked() == [], "nothing to close at LiveKit"
        print("PASS a removed pupil is cut off, the call ends without LiveKit", flush=True)
        for page in (teacher, pupil):
            page.context.close()

        # Networks that let no direct connection through: no addresses are ever found.
        room, teacher, pupil, t, p = lesson(browser, "{const N=RTCPeerConnection;window.RTCPeerConnection=class extends N{constructor(o){super({...o,iceTransportPolicy:'relay'})}}}")
        switch(p, "mic")
        for page in (teacher, pupil):
            page.wait_for_function("livekit.joined===1", timeout=40000)
        pupil.wait_for_function("livekit.on.mic===true", timeout=5000)
        assert asked() == ["CreateRoom"]
        print("PASS without a direct connection the call goes to LiveKit by itself", flush=True)
        assert not errors, errors
        browser.close()
finally:
    api.kill()
