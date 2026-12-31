"""The "find the mistake" exercises: the window, taps with a mouse, a pen and a finger, and a pupil on a shared board against the real Worker code."""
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


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
api = subprocess.Popen(["node", str(ROOT / "tests/room-browser-api.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
sockets, lines, keys, errors = {}, {}, itertools.count(1), []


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
    return r.continue_() if url.startswith((base, "blob:")) else r.abort()


def member(browser, room, token, role, **options):
    ctx = browser.new_context(service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1, **options)
    session = {"room": room["room"], "token": token, "role": role, "expires": room["expires"], "endpoint": API}
    if role == "owner":
        session["invite"] = room["invite"]
    ctx.add_init_script("if(location.origin!=='null'&&!sessionStorage.getItem('mb310-room-session'))sessionStorage.setItem('mb310-room-session'," + json.dumps(json.dumps(session)) + ")")
    ctx.route("**/*", route)
    ctx.set_default_timeout(12000)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))

    def connect(ws):
        key = next(keys)
        sockets[key] = ws
        lines[page] = key

        def receive(data):
            exchange({"action": "fixture-socket", "key": key, **({"room": room["room"], "ticket": data} if data.startswith("ticket.") else {"data": data})})

        ws.on_message(receive)

    page.route_web_socket(re.compile(r"^wss://rooms\.fixture\.invalid/"), connect)
    # Playwright does not show the requested protocols to the mock; repeat the ticket as the first message.
    page.add_init_script("""{const Native=window.WebSocket;window.WebSocket=class extends Native{constructor(url,protocols){super(url);
      const ticket=[protocols].flat().find(p=>p?.startsWith('ticket.'));if(ticket)this.addEventListener('open',()=>super.send(ticket))}}}""")
    page.goto(f"{base}/board.html?mbWorkspace={room['room'][:32]}&mbOnlineRoom={room['room']}", wait_until="domcontentloaded")
    page.wait_for_function("window.mb19?.selectTool&&/Збережено|перегляд/.test(document.querySelector('#mb311-sync-badge')?.textContent)", timeout=20000)
    page.wait_for_timeout(700)
    return page


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(300)
        page.screenshot(path=f"{SHOTS}/{name}.png")


def exercise(page):
    found = [o for o in json.loads(page.evaluate("mb311RoomBoard.read()"))["pages"][0] if o.get("kind") == "find-error"]
    assert len(found) == 1
    return found[0]


def again(page):
    """The button in the corner of the exercise that starts it again."""
    return page.evaluate("""o=>{const v=mb311RoomBoard.presentationView(),r=document.querySelector('#c').getBoundingClientRect(),z=r.width/v.w;
      return [r.left+(o.b.x-70-v.x)*z+r.width/2,r.top+(o.a.y+20-v.y)*z+r.height/2]}""", exercise(page))


def place(page, n, mark=False):
    """The middle of line n, or its round number, on the screen."""
    return page.evaluate("""([o,n,mark])=>{const v=mb311RoomBoard.presentationView(),r=document.querySelector('#c').getBoundingClientRect(),z=r.width/v.w,
      box={x:o.a.x,y:o.a.y,w:o.b.x-o.a.x,h:o.b.y-o.a.y},c=document.createElement('canvas').getContext('2d'),x=box.x+(mark?box.w*.075:box.w/2),ys=[];
      for(let y=box.y;y<box.y+box.h;y++)if(mbFindError.lineAt(c,o.errorTask,box,{x,y})?.n===n)ys.push(y);
      const y=ys[ys.length>>1];return [r.left+(x-v.x)*z+r.width/2,r.top+(y-v.y)*z+r.height/2]}""", [exercise(page), n, mark])


def settled(page):
    """A board that has just opened covers itself for a moment and then moves its view: wait until the exercise can be tapped where it stands."""
    before = None
    for _ in range(60):
        now = place(page, 1)
        if now == before and page.evaluate("([x,y])=>document.elementFromPoint(x,y)?.id==='c'", now):
            return
        before = now
        page.wait_for_timeout(150)
    raise AssertionError("the board does not come to rest")


def picked(page, wanted):
    page.wait_for_function("w=>JSON.stringify(JSON.parse(mb311RoomBoard.read()).pages[0].find(o=>o.kind==='find-error')?.errorPicks)===w", arg=json.dumps(wanted, separators=(",", ":")), timeout=8000)


def add(page, name):
    page.click('#mb669-menu button[aria-label="Математика"]')
    page.click("text=Знайди помилку >> visible=true")
    shot(page, "window")
    page.click(f'#mb-find-error [data-exercise="{name}"]')
    assert not page.locator("#mb-find-error").is_visible()


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        room = call(action="create", teacherToken="fixture")
        owner = {"room": room["room"], "token": room["token"]}
        call(action="board-write", base=0, raw=json.dumps({"pi": 0, "pages": [[]]}), **owner)
        guest = call(action="join", room=room["room"], token=room["invite"])
        member_id = [m for m in call(action="status", **owner)["members"] if m["role"] != "owner"][0]["id"]
        call(action="role-set", id=member_id, role="editor", **owner)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1366, "height": 768})
        add(teacher, "minus-before-brackets")
        picked(teacher, [])
        shot(teacher, "teacher-new")

        # A drag by a line moves the exercise and chooses nothing; one undo of a choice takes back only the choice.
        before = exercise(teacher)["a"]
        x, y = place(teacher, 1)
        teacher.mouse.move(x, y)
        teacher.mouse.down()
        teacher.mouse.move(x - 120, y + 30, steps=6)
        teacher.mouse.up()
        teacher.wait_for_timeout(200)
        moved = exercise(teacher)
        assert moved["a"]["x"] < before["x"] - 60 and moved["errorPicks"] == []
        teacher.mouse.click(*place(teacher, 1))
        picked(teacher, [1])
        teacher.keyboard.press("Control+z")
        picked(teacher, [])
        assert exercise(teacher)["a"] == moved["a"]
        assert '"errorTask":"minus-before-brackets"' in teacher.evaluate("JSON.stringify(mb408Lesson.validate(mb311RoomBoard.read()))")
        print("PASS the teacher puts, moves and undoes", flush=True)

        # The pupil on a phone taps a right line, then the wrong one; the teacher sees both.
        phone = {**pw.devices["Pixel 7"]}
        phone.pop("default_browser_type", None)
        phone.pop("device_scale_factor")
        pupil = member(browser, room, guest["token"], "editor", **phone)
        pupil.wait_for_function("window.mbPupil&&JSON.parse(mb311RoomBoard.read()).pages[0].length===1")
        settled(pupil)
        shot(pupil, "pupil-new")
        pupil.touchscreen.tap(*place(pupil, 3))
        picked(pupil, [3])
        picked(teacher, [3])
        shot(pupil, "pupil-later")
        # With the pen a line of the solution can be written on, and its round number still answers.
        pupil.evaluate("mb19.selectTool('pen')")
        pupil.touchscreen.tap(*place(pupil, 2, mark=True))
        picked(pupil, [3, 2])
        picked(teacher, [3, 2])
        assert len(json.loads(pupil.evaluate("mb311RoomBoard.read()"))["pages"][0]) == 1, "the pen leaves no dot"
        pupil.touchscreen.tap(*place(pupil, 1, mark=True))
        pupil.wait_for_timeout(400)
        assert exercise(pupil)["errorPicks"] == [3, 2], "after the mistake is found nothing changes"
        shot(pupil, "pupil-found")
        shot(teacher, "teacher-found")
        pupil.evaluate("mbFindError.open()")
        assert pupil.locator("#mb-find-error[open]").count() == 0
        print("PASS the pupil finds the mistake and the teacher sees it", flush=True)

        # The teacher starts the exercise again. A pupil who may only watch changes nothing.
        pupil.touchscreen.tap(*again(pupil))
        pupil.wait_for_timeout(300)
        assert exercise(pupil)["errorPicks"] == [3, 2], "only the teacher starts again"
        teacher.mouse.click(*again(teacher))
        picked(teacher, [])
        picked(pupil, [])
        call(action="role-set", id=member_id, role="viewer", **owner)
        pupil.wait_for_function("mbRoomAccess().canEdit===false", timeout=15000)
        pupil.touchscreen.tap(*place(pupil, 2, mark=True))
        pupil.wait_for_timeout(500)
        assert exercise(pupil)["errorPicks"] == []
        print("PASS again from the start; a viewer only watches", flush=True)
        assert not errors, errors
        browser.close()
    print("Find the mistake: OK")
finally:
    api.kill()
    server.shutdown()
