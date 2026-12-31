"""A trial call through Cloudflare Realtime on two real boards: the real Worker code and pages, real WebRTC media.
Only the media service itself is replaced, by tests/realtime-relay.html in the same browser."""
import itertools
import json
import os
import re
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from video_door import enter_quietly
from room_api import request_json

ROOT = Path(__file__).resolve().parents[1]
API = "https://rooms.fixture.invalid"
SHOTS = os.environ.get("MB_SHOTS")


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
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
    return r.continue_() if url.startswith((base, "blob:")) else r.abort()


def member(browser, room, token, role, touch=False):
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
    # The test tone beeps for 0.1 s twice a second, while the board looks at the level every 0.4 s and may meet only silence.
    # A voice lasts longer, so the last sound is held for a second here.
    page.add_init_script("""{const proto=RTCRtpReceiver.prototype,real=proto.getSynchronizationSources,heard=new WeakMap();
      proto.getSynchronizationSources=function(){
        let h=heard.get(this);if(!h){heard.set(this,h={at:-1e9,level:0});setInterval(()=>{const v=real.call(this)[0]?.audioLevel||0;if(v>.01){h.at=performance.now();h.level=v}},15)}
        return real.call(this).map(x=>({timestamp:x.timestamp,source:x.source,rtpTimestamp:x.rtpTimestamp,audioLevel:performance.now()-h.at<1000?Math.max(h.level,x.audioLevel||0):x.audioLevel}))}}""")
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


errors = []
try:
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required",
                                           "--disable-features=WebRtcHideLocalIpsWithMdns"],
                                     **({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))
        room = call(action="create", teacherToken="fixture")
        owner = {"room": room["room"], "token": room["token"]}
        call(action="board-write", base=0, raw=json.dumps({"pi": 0, "pages": [[]]}), **owner)
        guest = call(action="join", room=room["room"], token=room["invite"])

        # Without the two keys on the server nothing about the trial is visible.
        teacher = member(browser, room, room["token"], "owner")
        t = opened(teacher)
        expect(t.locator("[data-status]")).not_to_have_text("Перевірка доступу…")
        expect(t.locator("[data-trial]")).to_be_hidden()
        relay = browser.new_context().new_page()
        relay.goto(call(action="fixture-realtime")["relay"])
        teacher.bring_to_front()
        t.locator("[data-refresh]").click()
        expect(t.locator("[data-trial]")).to_be_visible()
        shot(teacher, "pochatok")

        pupil = member(browser, room, guest["token"], "viewer")
        p = opened(pupil)
        expect(p.locator("[data-trial]")).to_be_hidden()
        t.locator("[data-trial]").click()
        # The teacher is in with both devices at once; here they are switched off again for the steps below.
        for name in ("camera", "mic"):
            expect(t.locator(f"[data-{name}]")).to_have_attribute("aria-pressed", "true", timeout=15000)
            t.locator(f"[data-{name}]").click()
            expect(t.locator(f"[data-{name}]")).to_have_attribute("aria-pressed", "false", timeout=10000)
        # The server tells the pupil at once, without waiting for the regular check.
        expect(p.locator("[data-join]")).to_be_visible(timeout=4000)
        expect(p.locator("[data-carrier]")).to_contain_text("Cloudflare")
        enter_quietly(p)
        expect(p.locator("[data-camera]")).to_be_visible(timeout=15000)
        for panel in (t, p):
            assert panel.locator("video:not([data-self])").count() == 0
            for name in ("camera", "mic"):
                expect(panel.locator(f"[data-{name}]")).to_have_attribute("aria-pressed", "false")
        for panel in (t, p):
            expect(panel.locator(".mb-lk-tile")).to_have_count(2)
        print("PASS trial is offered to the teacher only, joining without devices touches none", flush=True)

        for one, other, panel in ((teacher, pupil, t), (pupil, teacher, p)):
            panel.locator("[data-camera]").click()
            expect(panel.locator("[data-camera]")).to_have_attribute("aria-pressed", "true", timeout=20000)
            other.wait_for_function(PLAYS, timeout=20000)
            panel.locator("[data-mic]").click()
            expect(panel.locator("[data-mic]")).to_have_attribute("aria-pressed", "true", timeout=20000)
            other.wait_for_function("mbLivekitPanel.callAudio().tracks.length===1", timeout=20000)
            assert other.evaluate(HEARS), "silence"
        # Every frame is checked, because expect() looks only once a second.
        pupil.wait_for_function("!!document.querySelector('#mb-livekit-panel .mb-lk-tile:not([data-local])[data-speaking]')", timeout=5000)
        expect(t.locator("[data-quality]")).to_contain_text("Затримка", timeout=12000)
        expect(p.locator("[data-quality]")).to_be_hidden()
        print("PASS picture and sound both ways, quality line:", t.locator("[data-quality]").inner_text(), flush=True)
        shot(teacher, "zustrich")

        # A camera that is switched off and on again returns, and the other side drops the old picture.
        t.locator("[data-camera]").click()
        pupil.wait_for_function("document.querySelectorAll('#mb-livekit-panel .mb-lk-tile:not([data-local]) video').length===0", timeout=6000)
        t.locator("[data-camera]").click()
        pupil.wait_for_function(PLAYS, timeout=20000)
        t.locator("[data-mic]").click()
        expect(p.locator(".mb-lk-tile:not([data-local])")).to_have_attribute("data-muted", "", timeout=5000)
        # The stand-in decodes and encodes sound again, so the last of it can arrive late. After that there is silence.
        heard = [pupil.evaluate(HEARS) for _ in range(3)]
        assert not any(heard[1:]), "a muted microphone is heard"
        t.locator("[data-mic]").click()
        expect(p.locator(".mb-lk-tile:not([data-local])")).not_to_have_attribute("data-muted", "", timeout=5000)
        assert pupil.evaluate(HEARS)
        print("PASS camera off and on, microphone muted and heard again", flush=True)

        teacher.evaluate("""()=>{Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>{
          const c=document.createElement('canvas');c.width=1280;c.height=720;const x=c.getContext('2d');let n=0;
          setInterval(()=>{x.fillStyle=n++%2?'#3955cc':'#309575';x.fillRect(0,0,1280,720)},100);return window.shared=c.captureStream(10)}})}""")
        expect(p.locator("[data-share]")).to_be_visible()
        t.locator("[data-share]").click()
        pupil.wait_for_function("document.querySelector('#mb-livekit-panel [data-screen] video')?.videoWidth>0", timeout=20000)
        assert pupil.evaluate(VIDEO) == 2
        # The browser's own "Stop sharing" button.
        teacher.evaluate("()=>{const t=window.shared.getTracks()[0];t.stop();t.dispatchEvent(new Event('ended'))}")
        expect(t.locator("[data-share]")).to_have_attribute("aria-pressed", "false")
        pupil.wait_for_function("!document.querySelector('#mb-livekit-panel [data-screen] video')", timeout=6000)
        print("PASS screen next to the camera, ended from the browser", flush=True)

        # Every connection to the media service dies. Both sides rebuild the call on their own.
        for page in (teacher, pupil):
            # One side can be back before the test looks at it, so each page notes its own repair.
            page.evaluate("""()=>{const s=document.querySelector('#mb-livekit-panel [data-status]');window.repaired=0;
              new MutationObserver(()=>{if(s.textContent.includes('Відновлюємо'))window.repaired=1;else if(window.repaired===1&&s.textContent==='Ви у відеозустрічі.')window.repaired=2}).observe(s,{childList:true,characterData:true,subtree:true})}""")
        relay.evaluate("breakAll()")
        for page in (teacher, pupil):
            page.wait_for_function("window.repaired===2", timeout=60000)
            page.wait_for_function("!document.querySelector('#mb-livekit-panel [data-status]').textContent.includes('Відновлюємо')", timeout=60000)
            page.wait_for_function(PLAYS, timeout=30000)
            # Sound can return several seconds after the picture. It has to return, on both sides.
            assert any(page.evaluate(HEARS) for _ in range(6)), "no sound after the repair"
        print("PASS a lost connection is restored with both cameras and sound", flush=True)

        t.locator("[data-refresh]").click()
        expect(t.locator("[data-report]")).to_contain_text("учасників 2")
        used = t.locator("[data-report]").inner_text()
        assert not used.endswith(" 0,000 ГБ"), used
        # Nothing a page receives names a session of the service.
        secret = call(action="video-state", **owner)
        assert "relay-" not in json.dumps(secret) and "fixture-secret" not in json.dumps(secret)

        # Removing the pupil stops the media for both and leaves the teacher in the call.
        t.locator("[data-members] button").click()
        expect(p.locator("[data-leave]")).to_be_hidden(timeout=5000)
        assert p.locator("video:not([data-self]),audio").count() == 0
        expect(t.locator(".mb-lk-tile")).to_have_count(1, timeout=5000)
        assert relay.evaluate("flowing()") == 0
        refused = exchange({"action": "video-connect", "room": room["room"], "token": guest["token"], "generation": secret["generation"]})
        assert refused["status"] == 403, refused
        t.locator("[data-members] button").click()
        enter_quietly(p, timeout=5000)
        pupil.wait_for_function(PLAYS, timeout=20000)
        t.locator("[data-leave]").click()
        teacher.locator("#mb-action-dialog[open] .mb-action-primary").click()
        expect(t.locator("[data-trial]")).to_be_visible(timeout=10000)
        expect(t.locator("[data-report]")).to_contain_text(re.compile(r"Остання пробна зустріч: \d+ хв, учасників 2"))
        expect(p.locator("[data-leave]")).to_be_hidden(timeout=5000)
        shot(teacher, "pidsumok")
        print("PASS removal, a new admission, the end for all and the report:", t.locator("[data-report]").inner_text(), flush=True)
        assert not errors, errors
        browser.close()
finally:
    api.kill()
    server.shutdown()
