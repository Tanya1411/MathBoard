"""The "put the solution in order" exercises: the window, drags with a mouse and a finger, the check, and a pupil on a shared board against the real Worker code."""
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
    found = [o for o in json.loads(page.evaluate("mb311RoomBoard.read()"))["pages"][0] if o.get("kind") == "order-steps"]
    assert len(found) == 1
    return found[0]


def spot(page, wanted):
    """The middle of a part of the exercise on the screen: the number of a line, its "grip", "check" or "again"."""
    found = page.evaluate("""([o,wanted])=>{const v=mb311RoomBoard.presentationView(),r=document.querySelector('#c').getBoundingClientRect(),z=r.width/v.w,
      box={x:o.a.x,y:o.a.y,w:o.b.x-o.a.x,h:o.b.y-o.a.y},c=document.createElement('canvas').getContext('2d'),all=[];
      for(let y=box.y;y<box.y+box.h;y+=2)for(let x=box.x;x<box.x+box.w;x+=6){
       const p=mbOrderSteps.partAt(c,o.orderTask,o.orderRows,o.orderChecked,box,{x,y},undefined,true);
       if(p&&(p.button===wanted||p.row===wanted[0]&&!!p.mark===wanted[1]))all.push([x,y])}
      if(!all.length)return null;const mid=i=>{const s=all.map(q=>q[i]);return (Math.min(...s)+Math.max(...s))/2};
      return [r.left+(mid(0)-v.x)*z+r.width/2,r.top+(mid(1)-v.y)*z+r.height/2]}""", [exercise(page), wanted])
    return found


def settled(page):
    """A board that has just opened covers itself for a moment and then moves its view."""
    before = None
    for _ in range(60):
        now = spot(page, "check")
        if now and now == before and page.evaluate("([x,y])=>document.elementFromPoint(x,y)?.id==='c'", now):
            return
        before = now
        page.wait_for_timeout(150)
    raise AssertionError("the board does not come to rest")


def state(page, rows, checked):
    page.wait_for_function("w=>{const o=JSON.parse(mb311RoomBoard.read()).pages[0].find(o=>o.kind==='order-steps');return JSON.stringify([o?.orderRows,o?.orderChecked])===w}",
                           arg=json.dumps([rows, checked], separators=(",", ":")), timeout=8000)


def set_rows(page, rows):
    """The mixed order is random: the test starts from a known one."""
    page.evaluate("rows=>{mbOrderSteps.shuffle=()=>rows}", rows)


def beyond(page, row, target, before):
    """A point that puts the held line just before or after the target line."""
    a, b = spot(page, [target, True]), spot(page, [row, True])
    return a[0], a[1] + (-6 if before else 6), b


def drag(page, row, target, before=True, grip=True):
    x, y, _ = beyond(page, row, target, before)
    sx, sy = spot(page, [row, grip])
    page.mouse.move(sx, sy)
    page.mouse.down()
    page.mouse.move(sx, (sy + y) / 2, steps=4)
    page.mouse.move(sx + 5, y, steps=4)


def finger(page, row, target, before=True):
    """A real touch drag."""
    x, y, (sx, sy) = beyond(page, row, target, before)
    cdp = page.context.new_cdp_session(page)
    send = lambda kind, points: cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
    send("touchStart", [{"x": sx, "y": sy}])
    for i in range(1, 7):
        send("touchMove", [{"x": sx, "y": sy + (y - sy) * i / 6}])
    shot(page, "pupil-drag")
    send("touchEnd", [])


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
        set_rows(teacher, [3, 1, 4, 2])
        teacher.click('#mb669-menu button[aria-label="Математика"]')
        teacher.click("text=Склади розв’язок >> visible=true")
        shot(teacher, "window")
        teacher.click('#mb-order-steps [data-exercise="add-fractions"]')
        assert not teacher.locator("#mb-order-steps").is_visible()
        state(teacher, [3, 1, 4, 2], False)
        settled(teacher)
        shot(teacher, "teacher-new")

        # A line is dragged by any place with the arrow; the exercise stays where it is. One undo takes the move back.
        place = exercise(teacher)["a"]
        drag(teacher, 1, 3, grip=False)
        shot(teacher, "teacher-drag")
        teacher.mouse.up()
        state(teacher, [1, 3, 4, 2], False)
        assert exercise(teacher)["a"] == place
        teacher.keyboard.press("Control+z")
        state(teacher, [3, 1, 4, 2], False)
        # The heading moves the whole exercise.
        x, y = teacher.evaluate("""o=>{const v=mb311RoomBoard.presentationView(),r=document.querySelector('#c').getBoundingClientRect(),z=r.width/v.w;
          return [r.left+(o.a.x+60-v.x)*z+r.width/2,r.top+(o.a.y+18-v.y)*z+r.height/2]}""", exercise(teacher))
        teacher.mouse.move(x, y)
        teacher.mouse.down()
        teacher.mouse.move(x - 100, y + 10, steps=6)
        teacher.mouse.up()
        teacher.wait_for_timeout(300)
        assert exercise(teacher)["a"]["x"] < place["x"] - 50 and exercise(teacher)["orderRows"] == [3, 1, 4, 2]
        assert '"orderTask":"add-fractions"' in teacher.evaluate("JSON.stringify(mb408Lesson.validate(mb311RoomBoard.read()))")
        print("PASS the teacher puts, drags and undoes", flush=True)

        # The pupil on a phone drags with a finger, checks, corrects and checks again; the teacher sees it.
        phone = {**pw.devices["Pixel 7"]}
        phone.pop("default_browser_type", None)
        phone.pop("device_scale_factor")
        pupil = member(browser, room, guest["token"], "editor", **phone)
        pupil.wait_for_function("window.mbPupil&&JSON.parse(mb311RoomBoard.read()).pages[0].length===1")
        settled(pupil)
        shot(pupil, "pupil-new")
        finger(pupil, 1, 3)
        state(pupil, [1, 3, 4, 2], False)
        state(teacher, [1, 3, 4, 2], False)
        pupil.touchscreen.tap(*spot(pupil, "check"))
        state(teacher, [1, 3, 4, 2], True)
        shot(pupil, "pupil-wrong")
        # The grip answers to the pen too, and the pen leaves nothing on the board.
        pupil.evaluate("mb19.selectTool('pen')")
        finger(pupil, 2, 3)
        state(teacher, [1, 2, 3, 4], False)
        pupil.touchscreen.tap(*spot(pupil, "check"))
        state(teacher, [1, 2, 3, 4], True)
        assert len(json.loads(pupil.evaluate("mb311RoomBoard.read()"))["pages"][0]) == 1
        assert spot(pupil, [1, True]) is None, "after the right order nothing moves"
        shot(pupil, "pupil-done")
        shot(teacher, "teacher-done")
        pupil.evaluate("mbOrderSteps.open()")
        assert pupil.locator("#mb-order-steps[open]").count() == 0
        print("PASS the pupil puts the lines in order and the teacher sees it", flush=True)

        # Only the teacher starts again. A pupil who may only watch changes nothing.
        pupil.touchscreen.tap(*spot(pupil, "again"))
        pupil.wait_for_timeout(300)
        assert exercise(pupil)["orderChecked"] is True
        teacher.mouse.click(*spot(teacher, "again"))
        teacher.wait_for_timeout(200)
        mixed = exercise(teacher)["orderRows"]
        assert mixed[0] != 1
        state(pupil, mixed, False)
        call(action="role-set", id=member_id, role="viewer", **owner)
        pupil.wait_for_function("mbRoomAccess().canEdit===false", timeout=15000)
        finger(pupil, 1, mixed[0])
        pupil.touchscreen.tap(*spot(pupil, "check"))
        pupil.wait_for_timeout(500)
        assert exercise(pupil)["orderRows"] == mixed and exercise(pupil)["orderChecked"] is False
        print("PASS again from the start; a viewer only watches", flush=True)
        assert not errors, errors
        browser.close()
    print("Put the solution in order: OK")
finally:
    api.kill()
    server.shutdown()
