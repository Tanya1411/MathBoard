"""Lesson recording: one click, a real playable file on disk, recovery after a crash, limits for pupils."""
import array
import json
import random
import shutil
import subprocess
import sys
import tempfile
import threading
import wave
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from speech import write_speech

ROOT = Path(__file__).resolve().parents[1] / "public"
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
work = Path(tempfile.mkdtemp())


def board(ctx, path="/board.html"):
    page = ctx.new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.goto(base + path, wait_until="domcontentloaded")
    page.wait_for_function("typeof window.mb19?.selectTool==='function' && !!window.mbLessonRecorder")
    return page


def context(browser, **options):
    ctx = browser.new_context(service_workers="block", locale="uk-UA", accept_downloads=True, **options)
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith((base + "/", "blob:")) else r.abort())
    return ctx


# Reads the file the way a player does: size, length and the sound level.
PLAY = """async url => {
  const v=document.createElement('video');
  // The test server cannot serve parts of a file, and without them a seek shows the first picture.
  v.src=URL.createObjectURL(await (await fetch(url)).blob());v.muted=true;
  await new Promise((ok,no)=>{v.onloadeddata=ok;v.onerror=()=>no(Error('file does not play: '+v.error?.message))});
  const d=await new OfflineAudioContext(1,48000,48000).decodeAudioData(await (await fetch(url)).arrayBuffer());
  // The whole decoded sound gives the length: the player's own figure grows while the parts of the file are still loading.
  const sound=d.getChannelData(0);let peak=0;for(const x of sound)peak=Math.max(peak,Math.abs(x));
  // The background in the last two seconds: the middle one of the quarter-second levels, so a single click does not decide it.
  const levels=[];for(let i=Math.max(0,sound.length-96000);i+12000<=sound.length;i+=12000)levels.push(Math.sqrt(sound.subarray(i,i+12000).reduce((a,x)=>a+x*x,0)/12000));
  const level=levels.sort((a,b)=>a-b)[levels.length>>1]||0;
  v.currentTime=4;await new Promise(ok=>v.onseeked=ok);
  const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const g=c.getContext('2d');
  // A busy machine can report the seek before the picture is there, and then nothing is drawn: the canvas stays transparent.
  // A black picture in the file is opaque, so it is not waited for and still fails the checks.
  window.pictureWaits=0;
  for(const end=performance.now()+10000;;window.pictureWaits++){
    g.drawImage(v,0,0);if(g.getImageData(2,2,1,1).data[3]||performance.now()>end)break;
    await new Promise(ok=>setTimeout(ok,50));
  }
  const light=(x,y)=>{const d=g.getImageData(x,y,1,1).data;return d[0]+d[1]+d[2]};
  const corners=[light(2,2),light(c.width-3,2),light(2,c.height-3),light(c.width-3,c.height-3)];
  let darkest=765;const all=g.getImageData(0,0,c.width,c.height).data;for(let i=0;i<all.length;i+=4)darkest=Math.min(darkest,all[i]+all[i+1]+all[i+2]);
  return {corners,darkest,w:v.videoWidth,h:v.videoHeight,duration:d.duration,peak,level};
}"""


def inspect(page, file):
    name = "**/recording-under-test"
    page.route(name, lambda r: r.fulfill(path=str(file), content_type="video/mp4" if file.suffix == ".mp4" else "video/webm"))
    try:
        return page.evaluate(PLAY, base + "/recording-under-test")
    finally:
        page.unroute(name)


voice = work / "voice.wav"
write_speech(voice)


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chromium", args=["--screen-info={1366x768}", "--use-fake-device-for-media-stream", f"--use-file-for-fake-audio-capture={voice}"])
    ctx = context(browser, viewport={"width": 1366, "height": 768}, permissions=["microphone"])
    # Capturing the tab would show the browser's bar and shrink the board, so it must never be asked for.
    ctx.add_init_script("MediaDevices.prototype.getDisplayMedia=()=>{window.captured=true;return Promise.reject(new Error('no'))}")
    page = board(ctx)
    button = page.locator("#mb-recorder")
    expect(button).to_be_visible()
    expect(button).to_have_text("Запис")
    page.wait_for_timeout(1500)  # the page is still laying itself out
    size = page.evaluate("[innerWidth,innerHeight,document.getElementById('c').width,document.getElementById('c').height]")

    button.click()
    expect(button).to_contain_text("Стоп 00:0")
    # The board on the screen stays exactly as it was.
    now = page.evaluate("[innerWidth,innerHeight,document.getElementById('c').width,document.getElementById('c').height]")
    assert now == size, (size, now)
    expect(page.locator("#mb-recorder-note")).to_have_count(0)
    page.wait_for_timeout(2500)
    if SHOTS:
        page.screenshot(path=str(SHOTS / "zapys.png"))
    page.evaluate("mb19.selectTool('line')")
    page.mouse.move(300, 300)
    page.mouse.down()
    page.mouse.move(700, 450, steps=6)
    page.mouse.up()
    # Resizing the window used to corrupt the video.
    page.set_viewport_size({"width": 1000, "height": 900})
    page.wait_for_timeout(2500)
    with page.expect_download() as got:
        button.click()
    download = got.value
    assert download.suggested_filename.startswith("Урок 20"), download.suggested_filename
    file = work / ("lesson" + Path(download.suggested_filename).suffix)
    download.save_as(file)
    info = inspect(page, file)
    # A usual video size, and the board's paper reaches every corner: no bands in a player.
    assert (info["w"], info["h"]) == (1920, 1080), info
    assert min(info["corners"]) > 500, info
    assert info["darkest"] < 250, ("the drawn line is missing", info)
    # The noise filter lets the voice through.
    assert info["level"] > 0.01, ("microphone is missing", info)
    if file.suffix == ".mp4":
        assert 4 < info["duration"] < 12, info
    if shutil.which("ffmpeg"):
        check = subprocess.run(["ffmpeg", "-v", "error", "-i", str(file), "-f", "null", "-"], capture_output=True, text=True)
        # The null output complains about uneven frame times, which are normal here; damaged frames are not.
        damaged = [x for x in check.stderr.splitlines() if "[null @" not in x and "Last message" not in x]
        assert check.returncode == 0 and not damaged, damaged[:5]
    expect(page.locator("#mb-recorder-note")).to_contain_text("збережено")
    expect(button).to_have_text("Запис")
    with page.expect_download():
        page.locator("#mb-recorder-note button", has_text="Зберегти ще раз").click()
    assert not page.evaluate("!!window.captured")
    if SHOTS:
        shutil.copy(file, SHOTS / file.name)
    print("PASS one click records a playable file with sound, also when the window is resized", json.dumps(info))

    # An answer only the teacher sees stays on the teacher's screen and out of the video; the task beside it is recorded.
    line = lambda n, y, color, **more: {"_id": n, "type": "pen", "color": color, "size": 24, "pts": [{"x": 200 + i * 20, "y": y} for i in range(16)], **more}
    lesson = {"pi": 0, "pages": [[line(1, 200, "#e0a0a0"), line(2, 320, "#000000", teacherOnly="k")]]}
    assert page.evaluate("raw=>mb78CloudBoard.load(raw)", json.dumps(lesson)) is not False
    page.mouse.move(5, 5)
    page.wait_for_timeout(500)
    on_screen = """()=>{const c=document.getElementById('c'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let m=765;
      for(let i=0;i<d.length;i+=4)if(d[i+3]>250)m=Math.min(m,d[i]+d[i+1]+d[i+2]);return m}"""
    assert page.evaluate(on_screen) < 60, "the teacher sees the answer"
    button.click()
    expect(button).to_contain_text("Стоп")
    page.wait_for_timeout(3000)
    assert page.evaluate(on_screen) < 60, "also during the recording"
    with page.expect_download() as got:
        button.click()
    file = work / ("answer" + Path(got.value.suggested_filename).suffix)
    got.value.save_as(file)
    info = inspect(page, file)
    assert 350 < info["darkest"] < 620, ("the task is in the video and the answer is not", info)
    page.evaluate("mb78CloudBoard.load(JSON.stringify({pi:0,pages:[[]]}))")
    print("PASS an answer only the teacher sees is not in the video")

    # The call: its sound is mixed in, and its mute switch is respected.
    page.evaluate("""() => {
      const ctx=new AudioContext(),osc=ctx.createOscillator(),out=ctx.createMediaStreamDestination();
      osc.connect(out);osc.start();window.call={inCall:true,mic:false,tracks:[]};window.tone=out.stream.getAudioTracks()[0];
      window.mbLivekitPanel={callAudio:()=>window.call};
    }""")
    for tracks, silent in [("[]", True), ("[tone]", False)]:
        page.evaluate(f"call.tracks={tracks}")
        page.evaluate("const t=document.getElementById('theme');t.value='dark';t.onchange()")
        button.click()
        expect(button).to_contain_text("Стоп")
        page.wait_for_timeout(2500)
        with page.expect_download() as got:
            button.click()
        file = work / ("call" + Path(got.value.suggested_filename).suffix)
        got.value.save_as(file)
        info = inspect(page, file)
        assert (info["peak"] < 0.01) == silent, (tracks, info)
        assert max(info["corners"]) < 250, ("a dark board stays dark", info)
    print("PASS muted microphone is not recorded, the call's sound is")

    # A closed tab keeps the lesson; the next visit offers it. A tab that is still recording is left alone.
    button.click()
    expect(button).to_contain_text("Стоп 00:11", timeout=20000)
    other = board(ctx)
    other.wait_for_timeout(4000)
    expect(other.locator("#mb-recorder-note")).to_have_count(0)
    assert not page.errors, page.errors
    page.close(run_before_unload=False)
    other.reload(wait_until="domcontentloaded")
    offer = other.locator("#mb-recorder-note")
    expect(offer).to_contain_text("незбережений запис", timeout=15000)
    with other.expect_download() as got:
        offer.locator("button", has_text="Зберегти на ПК").click()
    file = work / ("crash" + Path(got.value.suggested_filename).suffix)
    got.value.save_as(file)
    assert inspect(other, file)["w"] > 0
    other.reload(wait_until="domcontentloaded")
    other.wait_for_timeout(4000)
    expect(offer).to_have_count(0)
    assert not other.errors, other.errors
    ctx.close()
    print("PASS an interrupted recording can be saved on the next visit")

    # No microphone: the recording still works and says so.
    ctx = context(browser, viewport={"width": 1366, "height": 768})
    page = board(ctx)
    page.evaluate("() => {navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('no','NotAllowedError')}}")
    page.locator("#mb-recorder").click()
    expect(page.locator("#mb-recorder-note")).to_contain_text("без вашого голосу")
    # The full screen works as usual during a recording.
    page.evaluate("mb72Fullscreen()")
    page.wait_for_function("!!document.fullscreenElement")
    page.evaluate("mb72Fullscreen()")
    page.wait_for_function("!document.fullscreenElement")
    with page.expect_download():
        page.locator("#mb-recorder").click()
    expect(page.locator("#mb-recorder")).to_have_text("Запис")
    # Pupils: shared copies, student mode and rooms where they are not the owner.
    page.evaluate("document.body.classList.add('mb128-student-mode')")
    expect(page.locator("#mb-recorder")).to_be_hidden()
    page.evaluate("document.body.classList.remove('mb128-student-mode');window.mbRoomAccess=()=>({role:'viewer'});void history.replaceState(null,'','?mbOnlineRoom=x')")
    expect(page.locator("#mb-recorder")).to_be_hidden()
    page.evaluate("() => {window.mbRoomAccess=()=>({role:'owner'})}")
    expect(page.locator("#mb-recorder")).to_be_visible()
    ctx.close()
    # An iPhone gets no button. An Android phone records a smaller file; the format that it only promises is passed over.
    agent = "Mozilla/5.0 (%s) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36"
    for system, records in (("iPhone; CPU iPhone OS 18_0 like Mac OS X", False), ("Linux; Android 15; K", True)):
        ctx = context(browser, viewport={"width": 360, "height": 634}, is_mobile=True, has_touch=True, user_agent=agent % system, permissions=["microphone"])
        ctx.add_init_script("""delete MediaDevices.prototype.getDisplayMedia;
          const real=MediaRecorder.prototype.start;window.tried=[];
          MediaRecorder.prototype.start=function(...a){tried.push(this.mimeType);if(tried.length===1){this.onerror?.(new Event('error'));return;}return real.apply(this,a)};
          window.locks=0;navigator.wakeLock.request=async()=>{locks++;return {released:false,release:async()=>{locks--}}}""")
        page = ctx.new_page()
        page.errors = []
        page.on("pageerror", lambda e: page.errors.append(str(e)))
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        page.wait_for_function("typeof window.mb19?.selectTool==='function' && !!window.mbStudents")
        page.wait_for_timeout(1500)
        button = page.locator("#mb-recorder")
        assert button.count() == int(records)
        if records:
            page.click("#mb1708-toolbar [data-menu]")
            button.click()
            expect(button).to_contain_text("Стоп 00:0", timeout=10000)
            # The menu closes, the stop button stays above the board, and the screen does not go out.
            assert not page.evaluate("document.body.classList.contains('mb1708-open')") and button.is_visible()
            page.wait_for_function("locks===1")
            expect(page.locator("#mb-recorder-note")).to_contain_text("Не вимикайте екран")
            page.evaluate("mb19.selectTool('line')")
            page.mouse.move(60, 300)
            page.mouse.down()
            page.mouse.move(250, 400, steps=6)
            page.mouse.up()
            page.wait_for_timeout(5000)
            if SHOTS:
                page.screenshot(path=str(SHOTS / "telefon.png"))
            with page.expect_download() as got:
                button.click()
            file = work / ("phone" + Path(got.value.suggested_filename).suffix)
            got.value.save_as(file)
            info = inspect(page, file)
            assert (info["w"], info["h"]) == (1280, 720) and min(info["corners"]) > 500, info
            assert info["darkest"] < 250 and info["level"] > 0.01, info
            tried = page.evaluate("tried")
            assert len(tried) == 3 and tried[0] != tried[1] == tried[2], tried
            page.wait_for_function("locks===0")
            if SHOTS:
                shutil.copy(file, SHOTS / file.name)
        assert not page.errors, page.errors
        ctx.close()
    browser.close()
    print("PASS limits for pupils and iPhones, refusals, recording on an Android phone")

    # A hissing microphone, as loud as in a real recording. The filter needs some seconds to learn the noise. Without the clean-up the noise is there, with it the recording is quiet.
    hiss = work / "hiss.wav"
    rnd = random.Random(1)
    with wave.open(str(hiss), "wb") as w:
        w.setparams((1, 2, 48000, 0, "NONE", ""))
        w.writeframes(array.array("h", [int(rnd.gauss(0, 120)) for _ in range(48000 * 10)]).tobytes())
    assert (ROOT / "vendor/noise-0.4.2/gtcrn.wasm").exists(), "run scripts/build-noise.sh first"
    browser = p.chromium.launch(channel="chromium", args=["--screen-info={1366x768}", "--use-fake-device-for-media-stream", f"--use-file-for-fake-audio-capture={hiss}"])
    levels = []
    for clean in (False, True):
        ctx = context(browser, viewport={"width": 1366, "height": 768}, permissions=["microphone"])
        if not clean:
            ctx.route("**/vendor/noise-*/**", lambda r: r.abort())
        page = board(ctx)
        page.locator("#mb-recorder").click()
        expect(page.locator("#mb-recorder")).to_contain_text("Стоп 00:08", timeout=20000)
        with page.expect_download() as got:
            page.locator("#mb-recorder").click()
        file = work / (f"hiss-{clean}" + Path(got.value.suggested_filename).suffix)
        got.value.save_as(file)
        levels.append(inspect(page, file)["level"])
        assert not page.errors, page.errors
        ctx.close()
    browser.close()
    assert levels[0] > 0.0005 and levels[1] < levels[0] / 5, levels
    print("PASS microphone noise is removed, and a missing filter does not stop the recording", levels)
shutil.rmtree(work, ignore_errors=True)
