"""A solution line by line: the teacher gives a task, the pupil on a phone types the lines, both see the first wrong one. Against the real Worker code."""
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


def solution(page):
    found = [o for o in json.loads(page.evaluate("mb311RoomBoard.read()"))["pages"][0] if o.get("kind") == "steps113"]
    assert len(found) == 1
    return found[0]


def lines_are(page, wanted):
    page.wait_for_function("w=>JSON.stringify(JSON.parse(mb311RoomBoard.read()).pages[0].find(o=>o.kind==='steps113')?.steps113.rows.map(r=>r.expr))===w", arg=json.dumps(wanted, separators=(",", ":"), ensure_ascii=False), timeout=8000)


def button(page):
    """The middle of the button on the card, on the screen."""
    return page.evaluate("""o=>{const v=mb311RoomBoard.presentationView(),r=document.querySelector('#c').getBoundingClientRect(),z=r.width/v.w,
      box={x:o.a.x,y:o.a.y,w:o.b.x-o.a.x,h:o.b.y-o.a.y},c=document.createElement('canvas').getContext('2d'),on=[];
      for(let y=box.y;y<box.y+box.h;y+=3)for(let x=box.x;x<box.x+box.w;x+=3)if(mbSteps.writeAt(c,o.steps113,box,{x,y}))on.push([x,y]);
      const mid=i=>(Math.min(...on.map(p=>p[i]))+Math.max(...on.map(p=>p[i])))/2;
      return [r.left+(mid(0)-v.x)*z+r.width/2,r.top+(mid(1)-v.y)*z+r.height/2]}""", solution(page))


def settled(page):
    """A board that has just opened covers itself for a moment and then moves its view."""
    before = None
    for _ in range(60):
        now = button(page)
        if now == before and page.evaluate("([x,y])=>document.elementFromPoint(x,y)?.id==='c'", now):
            return
        before = now
        page.wait_for_timeout(150)
    raise AssertionError("the board does not come to rest")


def write(page, text):
    page.fill("#mb-steps .mbf-field input >> nth=0", text)
    page.press("#mb-steps .mbf-field input >> nth=0", "Enter")


def marks(page):
    return page.evaluate("[...document.querySelectorAll('#mb-steps li')].map(n=>n.dataset.s).join(' ')")


TASK = "(x^2-16)/(x^2+4x)"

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
        teacher.click('#mb669-menu button[aria-label="Математика"]')
        teacher.click("text=Розв’язання по рядках >> visible=true")
        write(teacher, "(x^2-16")
        assert "дужки" in teacher.inner_text("#mb-steps [role=status]")
        teacher.fill("#mb-steps .mbf-field input >> nth=0", TASK)
        shot(teacher, "teacher-task")
        teacher.click("#mb-steps [data-save]")
        assert not teacher.locator("#mb-steps").is_visible()
        lines_are(teacher, [TASK])
        shot(teacher, "teacher-new")
        assert '"steps113"' in teacher.evaluate("JSON.stringify(mb408Lesson.validate(mb311RoomBoard.read()))")
        print("PASS the teacher gives a task", flush=True)

        # The pupil on a phone opens the solution with the pen in hand, uses the keys of the window and makes a mistake.
        phone = {**pw.devices["Pixel 7"]}
        phone.pop("default_browser_type", None)
        phone.pop("device_scale_factor")
        pupil = member(browser, room, guest["token"], "editor", **phone)
        pupil.wait_for_function("window.mbPupil&&JSON.parse(mb311RoomBoard.read()).pages[0].length===1")
        settled(pupil)
        shot(pupil, "pupil-new")
        pupil.evaluate("mb19.selectTool('pen')")
        pupil.touchscreen.tap(*button(pupil))
        pupil.wait_for_selector("#mb-steps[open]")
        assert pupil.locator("#mb-steps li button").count() == 0, "the task belongs to the teacher"
        pupil.tap('#mb-steps button[aria-label="Дріб"]')
        pupil.keyboard.type("(x-4)(x+4)")
        pupil.tap('#mb-steps button[aria-label="До наступних дужок"]')
        pupil.keyboard.type("x(x+4)")
        shot(pupil, "pupil-typing")
        pupil.tap("#mb-steps [data-save]")
        first = "((x-4)(x+4))/(x(x+4))"
        lines_are(teacher, [TASK, first])
        write(pupil, "-4")
        write(pupil, "-4+0")
        assert marks(pupil) == "task ok bad after"
        assert "x = 2" in pupil.inner_text("#mb-steps li:nth-child(3) small")
        lines_are(teacher, [TASK, first, "-4", "-4+0"])
        shot(pupil, "pupil-wrong")
        shot(teacher, "teacher-wrong")
        assert len(json.loads(pupil.evaluate("mb311RoomBoard.read()"))["pages"][0]) == 1, "the pen leaves no dot"
        print("PASS the pupil writes, the first wrong line is shown", flush=True)

        # The teacher removes a line while the window of the pupil is open; the pupil corrects the wrong one.
        teacher.mouse.click(*button(teacher))
        teacher.click("#mb-steps li:nth-child(4) .mbsc-drop")
        pupil.wait_for_function("document.querySelectorAll('#mb-steps li').length===3")
        pupil.tap("#mb-steps li:nth-child(3) button")
        write(pupil, "(x-4)/x")
        assert marks(pupil) == "task ok ok"
        lines_are(teacher, [TASK, first, "(x-4)/x"])
        teacher.wait_for_function("[...document.querySelectorAll('#mb-steps li')].map(n=>n.dataset.s).join(' ')==='task ok ok'")
        shot(teacher, "teacher-window")
        teacher.click('#mb-steps button[aria-label="Закрити"]')
        pupil.tap('#mb-steps button[aria-label="Закрити"]')
        shot(pupil, "pupil-done")
        teacher.mouse.click(*button(teacher))
        write(teacher, "1-4/x")
        teacher.click('#mb-steps button[aria-label="Закрити"]')
        lines_are(pupil, [TASK, first, "(x-4)/x", "1-4/x"])
        teacher.keyboard.press("Control+z")
        lines_are(teacher, [TASK, first, "(x-4)/x"])
        lines_are(pupil, [TASK, first, "(x-4)/x"])
        print("PASS a line is corrected on both sides", flush=True)

        # A pupil who may only watch has no button.
        call(action="role-set", id=member_id, role="viewer", **owner)
        pupil.wait_for_function("mbRoomAccess().canEdit===false", timeout=15000)
        pupil.touchscreen.tap(*button(pupil))
        pupil.wait_for_timeout(400)
        assert pupil.locator("#mb-steps[open]").count() == 0
        print("PASS a viewer only watches", flush=True)
        assert not errors, errors
        browser.close()
    print("Solution line by line: OK")
finally:
    api.kill()
    server.shutdown()
