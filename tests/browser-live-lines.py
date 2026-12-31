"""Lines and text are seen by the others while they are being written, both ways, against the real Worker code in memory."""
import itertools
import json
import math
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


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
api = subprocess.Popen(["node", str(ROOT / "tests/room-browser-api.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
sockets, keys, messages = {}, itertools.count(1), []
hold_saves = False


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
        if hold_saves and data["action"] == "board-write":
            return r.fulfill(status=503, headers=headers, body='{"error":"held by the test"}')
        result = exchange(data)
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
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
    # A press that rests for half a second moves the page instead of writing. On a busy machine the first
    # movement comes later than that, so this test, which is not about that gesture, gives it more time.
    page.add_init_script("""{const native=window.setTimeout;window.setTimeout=(f,ms,...a)=>
      native.call(window,f,ms===500&&String(f).includes('mb299-hold-pan')?20000:ms,...a)}""")
    page.goto(f"{base}/board.html?mbWorkspace={room['room'][:32]}&mbOnlineRoom={room['room']}", wait_until="domcontentloaded")
    page.wait_for_function("window.mb19?.selectTool&&document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')", timeout=20000)
    page.wait_for_timeout(700)
    return page


def tool(page, name):
    page.evaluate("t=>window.mb19.selectTool(t)", name)


def count(page):
    return page.evaluate("JSON.parse(mb311RoomBoard.read()).pages[0].length")


def spot(page, x, y):
    """A pupil's board follows the teacher's view, so the same point lies elsewhere on a screen of another height."""
    # Another tool may add a row to the toolbar; the board takes its new size a moment later.
    page.wait_for_function("(()=>{const r=document.querySelector('#c').getBoundingClientRect(),[w,h]=mb311RoomBoard.screenSize().split('x');return Math.abs(r.width-w)<4&&Math.abs(r.height-h)<4})()")
    return page.evaluate("""([x,y])=>{const v=mb311RoomBoard.presentationView(),r=document.querySelector('#c').getBoundingClientRect(),z=r.width/v.w;
      return [(x-v.x)*z+r.width/2,(y-v.y)*z+r.height/2,z]}""", [x, y])


def ink(page, x, y, w, h):
    """Dark or coloured pixels in a rectangle of the board, wherever it is on this screen."""
    x, y, zoom = spot(page, x, y)
    w, h = w * zoom, h * zoom
    return page.evaluate("""([x,y,w,h])=>{const c=document.querySelector('#c'),r=c.getBoundingClientRect(),k=c.width/r.width,
      d=c.getContext('2d').getImageData(x*k,y*k,w*k,h*k).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i+3]>100&&Math.min(d[i],d[i+1],d[i+2])<110)n++;return n}""", [x, y, w, h])


def alike(reader, writer, box, extra):
    """The same picture. A slightly smaller scale of the reader's board makes thin lines paler, never darker."""
    seen, drawn = ink(reader, *box), ink(writer, *box)
    scale = spot(reader, 0, 0)[2] / spot(writer, 0, 0)[2]
    return drawn * min(1, scale) ** 6 - extra < seen < drawn * max(1, scale) ** 6 + extra


def until(page, box, test, label):
    n = 0
    for _ in range(60):
        n = ink(page, *box)
        if test(n):
            return n
        page.wait_for_timeout(100)
    raise AssertionError(f"{label}: {n}")


def at(page, x, y):
    x, y, _ = spot(page, x, y)
    box = page.locator("#c").bounding_box()
    return box["x"] + x, box["y"] + y


def half(page, x, y, name="pen"):
    """Press and write a wavy line without lifting the pen."""
    tool(page, name)
    page.mouse.move(*at(page, x, y))
    page.mouse.down()
    for i in range(1, 25):
        page.mouse.move(*at(page, x + i * 8, y + (i % 6) * 4))
        page.wait_for_timeout(12)


errors = []
try:
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(**({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))
        room = call(action="create", teacherToken="fixture")
        owner = {"room": room["room"], "token": room["token"]}
        call(action="board-write", base=0, raw=json.dumps({"pi": 0, "pages": [[]]}), **owner)
        guest = call(action="join", room=room["room"], token=room["invite"])
        call(action="role-set", id=[m for m in call(action="status", **owner)["members"] if m["role"] != "owner"][0]["id"], role="editor", **owner)
        teacher = member(browser, room, room["token"], "owner")
        pupil = member(browser, room, guest["token"], "editor")
        teacher.bring_to_front()

        # Both ways: the line is on the other board before the pen is lifted, and nothing is saved yet.
        for n, (writer, reader, y) in enumerate(((teacher, pupil, 200), (pupil, teacher, 300))):
            box = (300, y - 8, 230, 40)
            assert ink(reader, *box) == 0
            half(writer, 310, y)
            until(reader, box, lambda v: v > 250, "line in progress")
            assert count(reader) == n, "the unfinished line must not become an object"
            if SHOTS:
                reader.screenshot(path=f"{SHOTS}/line-{n}.png")
            writer.mouse.up()
            reader.wait_for_function("n=>JSON.parse(mb311RoomBoard.read()).pages[0].length===n", arg=n + 1, timeout=8000)
            reader.wait_for_timeout(300)
            assert alike(reader, writer, box, 60), "after saving both boards look the same"
        print("PASS a line is seen while it is written, both ways, and saved once", flush=True)

        # The reader is writing too, so the saved board has to wait: the finished line stays visible.
        half(pupil, 310, 420)
        half(teacher, 610, 420)
        until(pupil, (600, 412, 230, 40), lambda v: v > 250, "both write at once")
        teacher.mouse.up()
        teacher.wait_for_timeout(1500)
        assert count(pupil) == 2 and ink(pupil, 600, 412, 230, 40) > 250
        pupil.mouse.up()
        for page in (pupil, teacher):
            page.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages[0].length===4", timeout=10000)
        print("PASS two people write at the same time", flush=True)

        # A cancelled line leaves no ghost.
        half(teacher, 310, 520)
        until(pupil, (300, 512, 230, 40), lambda v: v > 250, "before cancelling")
        teacher.evaluate("document.querySelector('#c').dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:1,isPrimary:true,pointerType:'mouse'}))")
        until(pupil, (300, 512, 230, 40), lambda v: v == 0, "a cancelled line disappears")
        teacher.mouse.up()

        # A straight line, neat writing and the eraser are live as well.
        # Its ends snap to the grid, so the finished line lies at 510, above the pointer.
        half(teacher, 310, 520, "line")
        until(pupil, (300, 500, 230, 52), lambda v: v > 150, "straight line")
        teacher.mouse.up()
        pupil.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages[0].length===5", timeout=8000)
        half(teacher, 610, 520, "smartwrite")
        until(pupil, (600, 512, 230, 40), lambda v: v > 250, "neat writing")
        teacher.mouse.up()
        pupil.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages[0].length===6", timeout=8000)
        teacher.wait_for_timeout(2500)
        before = ink(pupil, 300, 192, 230, 40)
        half(teacher, 310, 200, "eraser")
        until(pupil, (300, 192, 230, 40), lambda v: v < before * .5, "eraser")
        assert count(pupil) == 6
        teacher.mouse.up()
        pupil.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages[0].length===7", timeout=8000)
        print("PASS cancelled line, straight line, neat writing and eraser", flush=True)

        # A figure drawn by hand: the others see the line, then one exact figure and nothing under it.
        for writer, reader, y in ((teacher, pupil, 200), (pupil, teacher, 360)):
            box, saved = (870, y - 10, 180, 140), count(reader)
            assert ink(reader, *box) == 0
            tool(writer, "pen")
            corners = [(880, y + 120), (1030, y + 118), (882, y), (881, y + 116)]
            writer.mouse.move(*at(writer, *corners[0]))
            writer.mouse.down()
            for corner in corners[1:]:
                writer.mouse.move(*at(writer, *corner), steps=14)
            until(reader, box, lambda v: v > 250, "the drawing in progress")
            writer.wait_for_timeout(850)
            assert count(reader) == saved
            writer.mouse.up()
            reader.wait_for_function("n=>JSON.parse(mb311RoomBoard.read()).pages[0].slice(n).map(o=>o.type).join()==='rtri'", arg=saved, timeout=8000)
            reader.wait_for_timeout(1500)
            assert count(reader) == saved + 1
            assert alike(reader, writer, box, 60), "no handwriting is left under the figure"
        print("PASS a figure drawn by hand reaches the others as one live figure", flush=True)

        # Text is seen letter by letter, both ways; the finished text replaces it without a double.
        def typing(page, x, y, text):
            tool(page, "text")
            page.mouse.click(*at(page, x, y))
            page.wait_for_function("getComputedStyle(document.querySelector('#mb698-rich-text')).display!=='none'")
            page.keyboard.type(text, delay=60)

        saved = count(pupil)
        for writer, reader, y in ((teacher, pupil, 60), (pupil, teacher, 110)):
            box = (330, y + 20, 420, 50)  # the words stand on the grid line below the click
            assert ink(reader, *box) == 0
            typing(writer, 340, y, "Розв")
            part = until(reader, box, lambda v: v > 60, "text in progress")
            assert count(reader) == saved, "unfinished text must not become an object"
            writer.keyboard.type("’яжіть √(16)", delay=60)
            until(reader, box, lambda v: v > part * 1.6, "more text")
            if SHOTS:
                reader.screenshot(path=f"{SHOTS}/text-{y}.png")
            writer.keyboard.press("Control+Enter")
            saved += 1
            reader.wait_for_function("n=>JSON.parse(mb311RoomBoard.read()).pages[0].length===n", arg=saved, timeout=8000)
            writer.mouse.move(*at(writer, 900, 600))
            tool(writer, "pen")
            reader.wait_for_timeout(400)
            assert alike(reader, writer, box, 80), "the saved text looks the same on both boards"

        # Escape removes it. Editing an existing text shows the new wording instead of the old one.
        typing(teacher, 640, 160, "Зайве")
        box = (630, 155, 420, 45)
        until(pupil, box, lambda v: v > 60, "before Escape")
        teacher.keyboard.press("Escape")
        until(pupil, box, lambda v: v == 0, "abandoned text disappears")
        assert count(pupil) == saved
        box = (330, 80, 420, 50)
        whole = ink(pupil, *box)
        tool(teacher, "select")
        teacher.mouse.dblclick(*at(teacher, 360, 105))
        teacher.wait_for_function("getComputedStyle(document.querySelector('#mb698-rich-text')).display!=='none'")
        teacher.keyboard.press("Control+A")
        teacher.keyboard.type("Ні", delay=60)
        until(pupil, box, lambda v: 0 < v < whole * .5, "edited text replaces the old one")
        teacher.keyboard.press("Control+Enter")
        pupil.wait_for_function("mb311RoomBoard.read().includes('Ні')", timeout=8000)
        assert count(pupil) == saved
        print("PASS text while it is typed, abandoned and edited", flush=True)

        # A pupil who may only watch sends nothing; the teacher's line still arrives during a demonstration.
        call(action="mode-set", mode="demo", **owner)
        pupil.wait_for_function("mbRoomAccess().canEdit===false", timeout=8000)
        teacher.wait_for_timeout(1500)
        sent = len([1 for role, m in messages if role == "editor" and m["type"] == "ink"])
        half(teacher, 310, 620)
        # Follow the point, because the pupil's view may be scaled to the teacher's.
        until(pupil, (0, 560, 900, 180), lambda v: v > 200, "demonstration")
        teacher.mouse.up()
        half(pupil, 610, 620)
        pupil.mouse.up()
        pupil.wait_for_timeout(500)
        assert len([1 for role, m in messages if role == "editor" and m["type"] == "ink"]) == sent
        call(action="mode-set", mode="edit", **owner)
        pupil.wait_for_function("mbRoomAccess().canEdit===true", timeout=8000)
        print("PASS demonstration and view only", flush=True)

        # Writing costs no more messages than moving the pointer did: about eight a second.
        pupil.wait_for_timeout(1500)
        messages.clear()
        tool(teacher, "pen")
        teacher.mouse.move(*at(teacher, 320, 360))
        teacher.mouse.down()
        started = teacher.evaluate("performance.now()")
        while (spent := teacher.evaluate("performance.now()") - started) < 4000:
            teacher.mouse.move(*at(teacher, 320 + spent / 10, 360 + (spent // 40) % 9))
        teacher.mouse.up()
        teacher.wait_for_timeout(600)
        mine = [m for role, m in messages if role == "owner" and m["type"] != "ping"]
        print("messages in 4 s of writing:", len(mine), "longest:", max(len(json.dumps(m)) for m in mine), flush=True)
        assert len(mine) <= 40
        # If the server refuses to save, the line is still seen, and it is saved later without a ghost.
        pupil.wait_for_timeout(1500)
        total = count(pupil)
        hold_saves = True
        half(teacher, 620, 200)
        teacher.mouse.up()
        until(pupil, (610, 192, 230, 40), lambda v: v > 250, "not saved yet")
        assert count(pupil) == total
        hold_saves = False
        pupil.wait_for_function("n=>JSON.parse(mb311RoomBoard.read()).pages[0].length===n", arg=total + 1, timeout=20000)

        # The point of a trigonometric circle turns on the other board while it is dragged, both ways.
        saved = total + 1
        x, y = 900, 460
        teacher.evaluate("([x,y])=>{window.mb19.addTrigCircle({x,y})}", [x, y])
        pupil.wait_for_function("n=>JSON.parse(mb311RoomBoard.read()).pages[0].length===n", arg=saved + 1, timeout=8000)
        circle = "JSON.parse(mb311RoomBoard.read()).pages[0].find(o=>o.kind==='trig-circle')"
        o = pupil.evaluate(circle)
        w, h = o["b"]["x"] - o["a"]["x"], o["b"]["y"] - o["a"]["y"]
        cx, cy, r = o["a"]["x"] + w / 2, o["a"]["y"] + (h - 58) / 2 + 4, min(w, h - 66) * .38

        def turn(page, deg):
            page.mouse.move(*at(page, cx + r * math.cos(math.radians(deg)), cy - r * math.sin(math.radians(deg))), steps=4)

        shown = "([id,deg])=>Math.abs(mb311RoomBoard.turnOf(id)-deg)<=2"
        now = 30
        for writer, reader, stops in ((teacher, pupil, (100, 200)), (pupil, teacher, (250, 340))):
            tool(writer, "select")
            turn(writer, now)
            writer.mouse.down()
            for deg in stops:
                turn(writer, deg)
                reader.wait_for_function(shown, arg=[o["_id"], deg], timeout=4000)
                assert reader.evaluate(circle)["trigDeg"] == now, "the angle is not saved before the point is let go"
            if SHOTS:
                reader.screenshot(path=f"{SHOTS}/turn-{now}.png")
            writer.mouse.up()
            now = writer.evaluate(circle)["trigDeg"]
            assert abs(now - stops[-1]) <= 2
            reader.wait_for_function(f"n=>{circle}.trigDeg===n", arg=now, timeout=8000)
            reader.wait_for_timeout(800)
            assert reader.evaluate("id=>mb311RoomBoard.turnOf(id)", o["_id"]) == now
        assert count(pupil) == count(teacher) == saved + 1
        print("PASS a trigonometric circle turns live, both ways, and is saved once", flush=True)
        assert not errors, errors
        browser.close()
    print("Lines and text are live on a shared board.")
finally:
    api.kill()
    server.shutdown()
