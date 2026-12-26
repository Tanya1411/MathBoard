"""Record a real two-browser call on the real board: picture of both sides and the sound of each person."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import RLock, Thread
import json
import shutil
import subprocess
import sys
import tempfile
from speech import write_speech
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
# Synthetic credentials of the isolated loopback server from tests/livekit-loopback.yaml.
SCRIPT = """
import {readFileSync} from 'node:fs';
import {videoAction} from './room-worker/livekit.mjs';
const {room,role,action,fields}=JSON.parse(readFileSync(0,'utf8'));
const env={LIVEKIT_MODE:'local-test',LIVEKIT_ENABLED:'true',LIVEKIT_URL:'ws://127.0.0.1:7880',
 ALLOWED_ORIGIN:'http://127.0.0.1:9000',LIVEKIT_API_KEY:'mb-local-test',LIVEKIT_API_SECRET:'synthetic-loopback-only-secret-123456789'};
const res=await videoAction({put:async()=>{}},room,room.members.find(m=>m.id==='test-'+role),action,fields,env,Date.now());
console.log(JSON.stringify({room,status:res.status,data:await res.json()}));
"""
state = {"members": [{"id": "test-owner", "role": "owner", "label": "Учитель"}, {"id": "test-guest", "role": "viewer", "label": "Учасник 1"}]}
lock = RLock()


def request(role, action, fields=None):
    global state
    with lock:
        result = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", SCRIPT], cwd=ROOT, text=True, timeout=20,
                            input=json.dumps({"room": state, "role": role, "action": action, "fields": fields or {}})))
        state = result["room"]
    if result["status"] != 200:
        raise RuntimeError(result["data"].get("error", "Local provider operation failed"))
    return result["data"]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT / "public")))
Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
work = Path(tempfile.mkdtemp())
PEAK = """async url=>{const v=document.createElement('video');v.src=URL.createObjectURL(await (await fetch(url)).blob());v.muted=true;
 await new Promise((ok,no)=>{v.onloadeddata=ok;v.onerror=()=>no(Error('file does not play'))});
 v.currentTime=3;await new Promise(ok=>v.onseeked=ok);
 const d=await new OfflineAudioContext(1,48000,48000).decodeAudioData(await (await fetch(url)).arrayBuffer());
 let peak=0;for(const x of d.getChannelData(0).subarray(24000))peak=Math.max(peak,Math.abs(x));
 // Both cameras stand in the lower right corner; the test camera is a green picture.
 const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const g=c.getContext('2d');g.drawImage(v,0,0);
 const green=x=>{const p=g.getImageData(c.width-x,c.height-40,1,1).data;return p[1]>90&&p[0]<60&&p[2]<60};
 return {peak,cameras:[60,310].filter(green).length}}"""

# The noise filter of the recording removes everything that is not a voice, the usual test beep too.
voice = Path(tempfile.mkdtemp()) / "voice.wav"
write_speech(voice)

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chromium", args=["--use-fake-device-for-media-stream", f"--use-file-for-fake-audio-capture={voice}", "--autoplay-policy=no-user-gesture-required"])
    pages, errors = [], []
    for role in ["owner", "guest"]:
        ctx = browser.new_context(service_workers="block", locale="uk-UA", viewport={"width": 1366, "height": 768}, permissions=["camera", "microphone"])
        ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith((base + "/", "blob:")) else r.abort())
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.expose_function("fixtureRequest", lambda action, fields=None, role=role: request(role, action, fields))
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        page.wait_for_function("typeof window.mb19?.selectTool==='function' && !!window.mbLessonRecorder")
        page.evaluate("()=>{window.mbRoomVideo={available:()=>true,request:(action,fields={})=>window.fixtureRequest(action,fields)}}")
        # The board loads this file itself inside a room; here there is no room server.
        page.add_script_tag(url=base + "/livekit-video.js")
        page.evaluate("window.mbLivekitPanel.open()")
        pages.append(page)
    owner, guest = pages
    panel, other = [x.locator("#mb-livekit-panel") for x in pages]
    panel.locator("[data-start]").click()
    expect(panel.locator("[data-camera]")).to_have_attribute("aria-pressed", "true", timeout=30000)
    panel.locator("[data-members] button", has_text="Впустити").or_(panel.locator("[data-members] button", has_text="Прибрати")).wait_for()
    if panel.locator("[data-members] button", has_text="Впустити").count():
        panel.locator("[data-members] button").click()
    other.locator("[data-refresh]").click()
    other.locator("[data-join]").click(timeout=15000)
    for x in [panel, other]:
        for name in ("camera", "mic"):
            expect(x.locator(f"[data-{name}]")).to_have_attribute("aria-pressed", "true", timeout=30000)
        x.locator("[data-mic]").click()
        expect(x.locator("[data-mic]")).to_have_attribute("aria-pressed", "false", timeout=15000)
    owner.wait_for_function("[...document.querySelectorAll('#mb-livekit-panel .mb-lk-tile:not([data-local]) video')].some(v=>v.videoWidth>0)", timeout=25000)
    button = owner.locator("#mb-recorder")

    def mic(x, on):
        control = x.locator("[data-mic]")
        if (control.get_attribute("aria-pressed") == "true") != on:
            control.click()
            expect(control).to_have_attribute("aria-pressed", str(on).lower(), timeout=15000)

    def record(name):
        owner.wait_for_timeout(800)
        button.click()
        expect(button).to_contain_text("Стоп")
        owner.wait_for_timeout(4000)
        with owner.expect_download() as got:
            button.click()
        file = work / (name + Path(got.value.suggested_filename).suffix)
        got.value.save_as(file)
        if SHOTS:
            shutil.copy(file, SHOTS / file.name)
        owner.route("**/under-test", lambda r: r.fulfill(path=str(file), content_type="video/" + file.suffix[1:]))
        try:
            return owner.evaluate(PEAK, base + "/under-test")
        finally:
            owner.unroute("**/under-test")

    result = {}
    for name, teacher, pupil in [("silent", False, False), ("pupil", False, True), ("teacher", True, False)]:
        mic(panel, teacher)
        mic(other, pupil)
        result[name] = record(name)
    print(result)
    assert all(x["cameras"] == 2 for x in result.values()), result
    assert result["silent"]["peak"] < 0.01, result
    assert all(result[k]["peak"] > 0.03 for k in ["pupil", "teacher"]), result
    # Recording must not disturb the call.
    expect(panel.locator("[data-camera]")).to_have_attribute("aria-pressed", "true")
    expect(other.locator(".mb-lk-tile")).to_have_count(2)
    assert not errors, errors
    browser.close()
shutil.rmtree(work, ignore_errors=True)
print("PASS a real two-browser call is recorded: each person is heard, muted microphones are not")
