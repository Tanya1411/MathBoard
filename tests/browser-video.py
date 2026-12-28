"""A YouTube video on the board: added by a link, played above its cover, and watched together in a shared room.
YouTube itself is replaced by a small page that answers the same messages as the real player."""
import itertools
import json
import os
import re
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from room_api import request_json

ROOT = Path(__file__).resolve().parents[1]
API = "https://rooms.fixture.invalid"
SHOTS = os.environ.get("MB_SHOTS")
TUBE = "https://www.youtube-nocookie.com"
LINK = "https://youtu.be/dQw4w9WgXcQ?t=1m5s"
COVER = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360"/><rect y="45" width="480" height="270" fill="#1d7a4b"/><text x="240" y="100" font-family="sans-serif" font-size="28" fill="#fff" text-anchor="middle">Теорема Піфагора</text></svg>'
PLAYER = """<!DOCTYPE html><meta charset="utf-8"><body style="margin:0;background:#1d7a4b;color:#fff;font:600 22px sans-serif;display:grid;place-items:center;height:100vh"><p id="t"></p><script>
const q=new URLSearchParams(location.search);let state=-1,at=+q.get('start'),since=0,heard=false;window.log=[];
const time=()=>at+(state===1?(performance.now()-since)/1000:0);
const say=(event,info)=>heard&&parent.postMessage(JSON.stringify({event,info,id:1,channel:'widget'}),q.get('origin'));
function set(s,t=time()){at=t;since=performance.now();state=s;say('infoDelivery',{playerState:s});say('infoDelivery',{currentTime:at})}
window.user=set;window.look=()=>({state,at:time(),log});
addEventListener('message',e=>{if(e.origin!==q.get('origin'))return;const d=JSON.parse(e.data);
 if(d.event==='listening'){if(!heard){heard=true;say('initialDelivery',{playerState:state,currentTime:time()});if(q.get('autoplay')==='1'&&!window.name.includes('blocked'))setTimeout(()=>set(1),50)}return}
 log.push(d.func);if(d.func==='playVideo')set(1);if(d.func==='pauseVideo')set(2);if(d.func==='seekTo')set(state,d.args[0])});
setInterval(()=>{document.querySelector('#t').textContent=(state===1?'▶ ':'❚❚ ')+time().toFixed(1);if(state===1)say('infoDelivery',{currentTime:time()})},250);
</script>"""


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
api = subprocess.Popen(["node", str(ROOT / "tests/room-browser-api.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
sockets, keys, messages = {}, itertools.count(1), []
frames, errors, covers = [], [], True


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
        result = exchange(data)
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    if url.startswith(TUBE + "/embed/"):
        frames.append((url, r.request.headers.get("referer")))
        return r.fulfill(content_type="text/html", body=PLAYER)
    if url.startswith("https://i.ytimg.com/"):
        return r.fulfill(content_type="image/svg+xml", headers={"Access-Control-Allow-Origin": "*"}, body=COVER) if covers else r.abort()
    return r.continue_() if url.startswith((base, "blob:")) else r.abort()


def member(browser, room, token, role, touch=False):
    ctx = browser.new_context(viewport={"width": 1180, "height": 820}, has_touch=touch, service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1)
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
            messages.append((role, json.loads(data)))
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
    page.goto(f"{base}/board.html?mbWorkspace={room['room'][:32]}&mbOnlineRoom={room['room']}", wait_until="domcontentloaded")
    page.wait_for_function("window.mb19?.selectTool&&document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')", timeout=20000)
    page.wait_for_timeout(700)
    return page


def paste(page, text):
    page.evaluate("""t=>{const d=new DataTransfer();d.setData('text/plain',t);document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))}""", text)


def items(page):
    return page.evaluate("JSON.parse(mb311RoomBoard.read()).pages[0]")


def player(page, label="player"):
    page.locator(".mb-video-player iframe").wait_for(timeout=8000)
    for _ in range(50):
        found = [f for f in page.frames if f.url.startswith(TUBE)]
        # The frame has its address before its script has run.
        if found:
            found[-1].wait_for_function("typeof window.look==='function'")
            return found[-1]
        page.wait_for_timeout(100)
    raise AssertionError(label)


def until(page, test, label):
    value = None
    for _ in range(80):
        value = test()
        if value:
            return value
        page.wait_for_timeout(100)
    raise AssertionError(label)


def look(page):
    return player(page).evaluate("look()")


def shot(page, name):
    if SHOTS:
        page.screenshot(path=f"{SHOTS}/{name}.png")


try:
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        # A frame from another site is drawn at half size in double-density screenshots unless it shares the process.
        options = {"args": ["--disable-site-isolation-trials", "--disable-features=IsolateOrigins,site-per-process"]} if SHOTS else {}
        if os.environ.get("MB_SANDBOX") and os.path.exists(path):
            options["executable_path"] = path
        browser = pw.chromium.launch(**options)

        # Alone: a pasted link becomes a video; other text does not.
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1)
        ctx.route("**/*", route)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        page.wait_for_function("typeof window.mb311RoomBoard?.read==='function'&&!!window.mbRelease112&&!!document.querySelector('#mb19-quick-dock')")
        page.wait_for_timeout(1500)
        paste(page, "дивись " + LINK)
        paste(page, "https://example.com/watch?v=dQw4w9WgXcQ")
        page.wait_for_timeout(300)
        assert items(page) == []
        paste(page, LINK)
        play = page.locator(".mb-video-play")
        play.wait_for()
        assert items(page)[0]["type"] == "img" and items(page)[0]["video"] == {"id": "dQw4w9WgXcQ", "start": 65}, items(page)[0].get("video")
        assert not frames, "nothing of the player may load before ▶"
        page.wait_for_timeout(300)
        shot(page, "dodano")

        # The cover is a picture: a drag that begins on ▶ moves it, with the pen it writes.
        def centre():
            b = play.bounding_box()
            return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2

        def drag(dx, dy):
            x, y = centre()
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + dx, y + dy, steps=8)
            page.mouse.up()
            page.wait_for_timeout(200)

        x, y = centre()
        drag(60, 30)
        nx, ny = centre()
        assert abs(nx - x - 60) < 16 and abs(ny - y - 30) < 16, (nx - x, ny - y)
        assert not frames and page.locator(".mb-video-player").count() == 0
        page.evaluate("mb19.selectTool('pen')")
        drag(80, 10)
        assert [o["type"] for o in items(page)] == ["img", "pen"]
        page.keyboard.press("Control+z")
        page.wait_for_timeout(200)

        # ▶ opens the player exactly above the cover, whatever tool is on; it follows the zoom.
        play.click()
        assert look(page)["at"] >= 65
        url, referer = frames[-1]
        assert url.startswith(TUBE + "/embed/dQw4w9WgXcQ?") and "start=65" in url and referer and referer.startswith(base), frames
        until(page, lambda: look(page)["state"] == 1, "plays")
        shot(page, "hraie")

        def same_place():
            it = items(page)[0]
            want = page.evaluate("([a,b])=>{const v=mb311RoomBoard.cursorView(),p=mb311RoomBoard.cursorProject({...a,page:0}),q=mb311RoomBoard.cursorProject({...b,page:0});return [v.left+p.x,v.top+p.y,q.x-p.x,q.y-p.y]}", [it["a"], it["b"]])
            b = page.locator(".mb-video-player").bounding_box()
            assert all(abs(u - v) < 2 for u, v in zip(want, [b["x"], b["y"], b["width"], b["height"]])), (want, b)
            return b["width"]

        wide = same_place()
        inner = player(page).evaluate("[innerWidth,devicePixelRatio]")
        assert abs(inner[0] - wide) < 2, (inner, wide)
        page.mouse.move(100, 500)
        page.mouse.wheel(0, -240)
        page.wait_for_timeout(200)
        assert same_place() > wide * 1.05
        page.get_by_role("button", name="Закрити відео").click()
        assert page.locator(".mb-video-player").count() == 0 and play.is_visible()
        # Undo takes the video away together with its button and a playing player.
        play.click()
        player(page)
        page.locator(".mb-video-bar").hover()
        for _ in range(8):
            if not items(page):
                break
            page.keyboard.press("Control+z")
            page.wait_for_timeout(150)
        assert items(page) == [] and page.locator("#mb-video-layer > *").count() == 0

        # The button in the dock asks for a link; without a cover from YouTube the video is still added.
        covers = False
        page.get_by_role("button", name="+ Додати", exact=True).click()
        page.locator("#mb19-quick-dock [aria-label='Відео YouTube']").click()
        shot(page, "knopka")
        page.locator("#mb-action-dialog input").fill("https://example.com")
        page.keyboard.press("Enter")
        page.locator("#mb-action-dialog", has_text="Це не схоже").get_by_role("button", name="Гаразд").click()
        page.locator("#mb19-quick-dock [aria-label='Відео YouTube']").click()
        page.locator("#mb-action-dialog input").fill("https://www.youtube.com/shorts/dQw4w9WgXcQ")
        page.keyboard.press("Enter")
        play.wait_for()
        it = items(page)[0]
        assert it["b"]["y"] - it["a"]["y"] > it["b"]["x"] - it["a"]["x"], "a short is tall"
        covers = True
        ctx.close()
        print("PASS a video is added by a link, moves like a picture and plays above its cover", flush=True)

        # Phone: the same through the menu.
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1)
        ctx.route("**/*", route)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        page.wait_for_function("!!window.mbRelease112")
        page.wait_for_timeout(2500)
        page.locator("#mb18-board-btn").tap()
        page.locator("#mb18-board-pop").get_by_role("button", name="Відео YouTube").tap()
        page.locator("#mb-action-dialog input").fill(LINK)
        page.keyboard.press("Enter")
        page.locator(".mb-video-play").wait_for()
        page.locator(".mb-video-play").tap()
        until(page, lambda: look(page)["state"] == 1, "plays on a phone")
        assert page.locator(".mb-video-player").bounding_box()["width"] > 330, "the video takes the width of a phone"
        shot(page, "telefon")
        ctx.close()
        print("PASS a video on a phone", flush=True)

        # Together: the pupil may not even write here, and sees what the teacher plays.
        room = call(action="create", teacherToken="fixture")
        owner = {"room": room["room"], "token": room["token"]}
        call(action="board-write", base=0, raw=json.dumps({"pi": 0, "pages": [[]]}), **owner)
        guest = call(action="join", room=room["room"], token=room["invite"])
        teacher = member(browser, room, room["token"], "owner")
        pupil = member(browser, room, guest["token"], "viewer")
        paste(teacher, LINK)
        pupil.locator(".mb-video-play").wait_for(timeout=15000)
        assert items(pupil)[0]["video"]["id"] == "dQw4w9WgXcQ"
        teacher.wait_for_function("document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')")

        # On their own the pupil can watch and close it; the teacher's board stays as it was.
        pupil.locator(".mb-video-play").click()
        until(pupil, lambda: look(pupil)["state"] == 1, "the pupil plays")
        pupil.get_by_role("button", name="Закрити відео").click()
        assert teacher.locator(".mb-video-player").count() == 0

        teacher.locator(".mb-video-play").click()
        until(teacher, lambda: look(teacher)["state"] == 1, "the teacher plays")
        until(pupil, lambda: look(pupil)["state"] == 1, "the pupil follows")
        assert abs(look(pupil)["at"] - look(teacher)["at"]) < 1.5
        shot(pupil, "uchen")
        player(teacher).evaluate("user(1,300)")
        until(pupil, lambda: abs(look(pupil)["at"] - look(teacher)["at"]) < 1.5, "a jump")
        player(teacher).evaluate("user(2)")
        until(pupil, lambda: look(pupil)["state"] == 2, "a pause")
        assert abs(look(pupil)["at"] - look(teacher)["at"]) < 1
        player(teacher).evaluate("user(1)")
        until(pupil, lambda: look(pupil)["state"] == 1, "goes on")
        # The pupil closed it: the beat does not bring it back, a new start does.
        pupil.get_by_role("button", name="Закрити відео").click()
        pupil.wait_for_timeout(6500)
        assert pupil.locator(".mb-video-player").count() == 0
        teacher.get_by_role("button", name="Закрити відео").click()
        teacher.locator(".mb-video-play").click()
        until(pupil, lambda: look(pupil)["state"] == 1, "a new start")
        # One who comes later joins at the same place.
        pupil.reload()
        pupil.wait_for_function("document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')", timeout=20000)
        until(pupil, lambda: pupil.locator(".mb-video-player").count() and look(pupil)["state"] == 1, "a late pupil")
        assert abs(look(pupil)["at"] - look(teacher)["at"]) < 2
        # A browser that forbids sound without a touch shows what to press.
        player(pupil).evaluate("window.playable=set;set=(s,t)=>s===1?0:playable(s,t);playable(-1)")
        pupil.locator(".mb-video-bar", has_text="Натисніть ▶ у відео").wait_for(timeout=9000)
        player(pupil).evaluate("set=playable;user(1,65)")
        until(pupil, lambda: abs(look(pupil)["at"] - look(teacher)["at"]) < 2, "catches up after the touch")
        teacher.get_by_role("button", name="Закрити відео").click()
        until(pupil, lambda: pupil.locator(".mb-video-player").count() == 0, "closed for all")
        assert len(items(teacher)) == len(items(pupil)) == 1
        print("PASS the pupil's video follows the teacher's start, pause, jump and end", flush=True)
        browser.close()
        assert not errors, errors
finally:
    api.stdin.close()
    api.wait(timeout=5)
    server.shutdown()
