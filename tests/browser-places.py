"""The teacher sees where every pupil is looking and goes there and back in one tap, against the real Worker code."""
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


def view(page):
    return page.evaluate("({page:mb311RoomBoard.cursorView().page,...mb311RoomBoard.presentationView()})")


def cut(page, stay=False):
    """The connection of this page breaks; it connects again after five seconds unless it has to stay away."""
    if stay:
        page.evaluate("window.WebSocket=undefined")
    key = lines[page]
    ws = sockets.pop(key)
    exchange({"action": "fixture-socket", "key": key, "closed": True})
    ws.close()


def look(page, number, x=None, y=None, w=600, h=400):
    """Turn to a page and, when asked, to a place on it."""
    page.evaluate("([n,v])=>{mb311RoomBoard.goPage(n);if(v)mb311RoomBoard.followView(n,v)}", [number, x is not None and {"x": x, "y": y, "w": w, "h": h}])


def apart(pupil, number):
    """While the teacher was on this pupil's page, an idle pupil may have joined the teacher again (comeBack in rooms.js).
    Here the pupil goes on working alone, however slow the computer is."""
    pupil.wait_for_timeout(1200)
    look(pupil, number)


def chip(page, words, timeout=6000):
    """The button with these visible words."""
    key = page.wait_for_function("t=>[...document.querySelectorAll('#mb-room-places button')].find(b=>b.innerText.replace(/\\s+/g,' ').includes(t))?.dataset.place", arg=words, timeout=timeout).json_value()
    return page.locator(f"#mb-room-places [data-place='{key}']")


def none(page, timeout=6000):
    page.wait_for_function("!document.querySelector('#mb-room-places')", timeout=timeout)


def reachable(page):
    """Every button of the strip is on the screen and nothing covers it."""
    assert page.evaluate("""[...document.querySelectorAll('#mb-room-places button')].every(b=>{const r=b.getBoundingClientRect();
      return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))})""")


def task(n, text):
    return {"_id": n, "type": "text", "a": {"x": 80, "y": 90}, "text": text, "fs": 26, "color": "#172033"}


try:
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(**({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))
        room = call(action="create", teacherToken="fixture")
        owner = {"room": room["room"], "token": room["token"]}
        pages = [[task(1, "Умова: розв’яжіть рівняння")], [task(2, "Оля: x² − 5x + 6 = 0")], [task(3, "Марко: 2x + 7 = 15")]]
        call(action="board-write", base=0, raw=json.dumps({"pi": 0, "pages": pages}), **owner)
        guests = []
        for alias in ("Оля", "Марко"):
            guest = call(action="join", room=room["room"], token=room["invite"])
            call(action="alias-set", room=room["room"], token=guest["token"], alias=alias)
            guests.append(guest)
        for m in call(action="status", **owner)["members"]:
            if m["role"] != "owner":
                call(action="role-set", id=m["id"], role="editor", **owner)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1366, "height": 768})
        phone = member(browser, room, guests[0]["token"], "editor", viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        laptop = member(browser, room, guests[1]["token"], "editor", viewport={"width": 1100, "height": 720})
        teacher.wait_for_timeout(1500)
        assert not teacher.locator("#mb-room-places").count(), "everyone is together, so there is nothing to show"

        look(phone, 1, 500, 900, 390, 700)
        look(laptop, 2)
        chip(teacher, "Марко стор. 3")
        go = chip(teacher, "Оля стор. 2")
        reachable(teacher)
        shot(teacher, "uchni-na-storinkakh")
        for pupil in (phone, laptop):
            assert not pupil.locator("#mb-room-places").count(), "pupils are not told about each other"

        # One tap shows what the pupil sees, without blowing up the narrow screen of a phone.
        home = view(teacher)
        revision = call(action="board-read", **owner)["revision"]
        go.click()
        here, there = view(teacher), view(phone)
        assert here["page"] == 1 and abs(here["x"] - there["x"]) < 2 and abs(here["y"] - there["y"]) < 2, (here, there)
        assert here["w"] >= there["w"] and here["h"] >= min(there["h"], 600), (here, there)
        chip(teacher, "Назад · стор. 1")
        shot(teacher, "u-uchnia")
        # From one pupil to another: the way back still leads to the teacher's own place.
        chip(teacher, "Марко стор. 3").click()
        assert view(teacher)["page"] == 2
        chip(teacher, "Оля стор. 2")
        chip(teacher, "Назад · стор. 1").click()
        back = view(teacher)
        assert back["page"] == 0 and all(abs(back[k] - home[k]) < 2 for k in "xywh"), (home, back)
        assert not teacher.locator("#mb-room-places [data-place=back]").count()
        assert call(action="board-read", **owner)["revision"] == revision, "looking around changes nothing on the board"
        print("PASS one tap to a pupil, to another one and back", flush=True)

        # The same page but another part of it; then the pupil comes back by themselves.
        look(laptop, 0)
        look(phone, 0, 300, 4000, 390, 700)
        chip(teacher, "Оля інше місце").click()
        assert abs(view(teacher)["y"] - 4000) < 2
        chip(teacher, "Назад").click()
        look(phone, 0, 300, 350, 390, 700)
        none(teacher)
        # A page turned by the teacher forgets the way back.
        look(phone, 1)
        chip(teacher, "Оля стор. 2").click()
        chip(teacher, "Назад · стор. 1")
        look(teacher, 2)
        chip(teacher, "Оля стор. 2")
        teacher.wait_for_function("!document.querySelector('#mb-room-places [data-place=back]')")
        look(teacher, 0)
        apart(phone, 1)
        chip(teacher, "Оля стор. 2")
        print("PASS another part of the page, return of the pupil, own page turn", flush=True)

        # The list of participants says the same.
        teacher.click("#mb669-menu .mb670-service")
        row = teacher.locator("#mb-room-panel li", has_text="Оля")
        row.locator("[data-visit]").wait_for()
        assert "стор. 2" in row.locator("[data-visit]").inner_text()
        assert "На вашій сторінці" in teacher.locator("#mb-room-panel li", has_text="Марко").inner_text()
        reachable(teacher)
        shot(teacher, "spysok")
        row.locator("[data-visit]").click()
        assert view(teacher)["page"] == 1
        chip(teacher, "Назад · стор. 1").click()
        # Names are hidden together with the names beside the pointers.
        teacher.evaluate("document.querySelector('#mb-room-panel [data-manage]').click()")
        teacher.evaluate("{const n=document.querySelector('#mb310-rooms [data-cursor-names]');n.checked=false;document.querySelector('#mb310-rooms').close()}")
        apart(phone, 1)
        assert "Оля" not in chip(teacher, "Учасник 1 стор. 2").inner_text()
        teacher.evaluate("document.querySelector('#mb310-rooms [data-cursor-names]').checked=true")
        print("PASS list of participants and hidden names", flush=True)

        # An unfinished text of the teacher is kept, not lost.
        teacher.evaluate("mb19.selectTool('text')")
        box = teacher.locator("#c").bounding_box()
        teacher.mouse.click(box["x"] + 420, box["y"] + 300)
        teacher.wait_for_function("getComputedStyle(document.querySelector('#mb698-rich-text')).display!=='none'")
        teacher.keyboard.type("Підказка")
        apart(phone, 1)
        chip(teacher, "Оля стор. 2").click()
        assert view(teacher)["page"] == 1
        teacher.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages[0].some(o=>o.text==='Підказка')", timeout=5000)
        chip(teacher, "Назад · стор. 1").click()
        teacher.evaluate("mb19.selectTool('pen')")
        teacher.wait_for_timeout(1500)

        # An explanation: pupils who follow the teacher are not listed, one who looks around is, and the visit takes the class along.
        call(action="mode-set", mode="demo", **owner)
        none(teacher, 9000)
        look(teacher, 1)
        phone.wait_for_function("mb311RoomBoard.cursorView().page===1", timeout=9000)
        teacher.wait_for_timeout(2500)
        assert not teacher.locator("#mb-room-places").count()
        laptop.locator("#mb-room-participant [data-roam]").click()
        look(laptop, 2)
        chip(teacher, "Марко стор. 3").click()
        phone.wait_for_function("mb311RoomBoard.cursorView().page===2", timeout=9000)
        call(action="mode-set", mode="edit", **owner)
        print("PASS unfinished text and an explanation", flush=True)

        # The teacher whose connection breaks learns the places again; a pupil who leaves disappears.
        look(teacher, 0)
        look(phone, 1)
        chip(teacher, "Оля стор. 2")
        cut(teacher)
        none(teacher)
        chip(teacher, "Оля стор. 2", 12000)
        chip(teacher, "Марко стор. 3")
        cut(laptop, stay=True)
        teacher.wait_for_function("!document.querySelector('#mb-room-places')?.innerText.includes('Марко')", timeout=6000)
        print("PASS reconnection and leaving", flush=True)

        # The teacher's phone.
        cut(teacher, stay=True)
        small = member(browser, room, room["token"], "owner", viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        go = chip(small, "Оля стор. 2")
        reachable(small)
        shot(small, "telefon-vchytelia")
        go.tap()
        assert view(small)["page"] == 1
        chip(small, "Назад · стор. 1")
        reachable(small)
        print("PASS teacher's phone", flush=True)
        for page in (phone, laptop, small, teacher):
            page.context.close()

        # Teacher and pupil see the same place with nothing to switch on, while both may write.
        room = call(action="create", teacherToken="fixture")
        owner = {"room": room["room"], "token": room["token"]}
        call(action="board-write", base=0, raw=json.dumps({"pi": 0, "pages": [[], [], []]}), **owner)
        guest = call(action="join", room=room["room"], token=room["invite"])
        call(action="role-set", id=next(m["id"] for m in call(action="status", **owner)["members"] if m["role"] != "owner"), role="editor", **owner)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1366, "height": 768})
        look(teacher, 1, 900, 500)
        teacher.wait_for_timeout(800)
        pupil = member(browser, room, guest["token"], "editor", viewport={"width": 1100, "height": 720})
        same = "v=>{const c=mb311RoomBoard.cursorView(),w=mb311RoomBoard.presentationView();return c.page===v.page&&Math.abs(w.x-v.x)<2&&Math.abs(w.y-v.y)<2&&w.w>=v.w-3&&w.h>=v.h-3}"
        together = lambda a=None, b=None: (b or pupil).wait_for_function(same, arg=view(a or teacher), timeout=9000)
        near_by = lambda a, b: b.wait_for_function("v=>{const c=mb311RoomBoard.cursorView(),w=mb311RoomBoard.presentationView();return c.page===v.page&&Math.abs(w.x-v.x)<40&&Math.abs(w.y-v.y)<40}", arg=view(a), timeout=9000)
        back = pupil.locator("#mb-room-participant [data-roam]")
        together()
        assert not back.is_visible(), "nothing to press while both see the same"
        teacher.mouse.move(600, 400)
        teacher.mouse.wheel(0, 260)
        teacher.wait_for_timeout(600)
        together()
        teacher.locator("#mb18-page-pill [data-mb18-next]").click()
        together()
        # Writing by either of them moves nothing.
        for page in (pupil, teacher):
            page.evaluate("mb19.selectTool('pen')")
            page.wait_for_timeout(600)
            place = view(page)
            page.mouse.move(500, 300)
            page.mouse.down()
            page.mouse.move(640, 330, steps=8)
            page.mouse.up()
            page.wait_for_timeout(1500)
            assert view(page) == place
            together()
        assert all(len(json.loads(p.evaluate("mb311RoomBoard.read()"))["pages"][2]) == 2 for p in (pupil, teacher))
        # A pupil who zooms in to write stays there; the teacher's next step brings the pupil back.
        look(pupil, 2, 300, 300, 300, 200)
        back.wait_for()
        near = view(pupil)
        pupil.wait_for_timeout(4500)
        assert view(pupil) == near
        shot(pupil, "uchen-nablyzyv")
        look(teacher, 0)
        together()
        back.wait_for(state="hidden")
        # A pupil at work on another page is not pulled away and returns with one button.
        look(pupil, 1)
        back.wait_for()
        pupil.wait_for_timeout(4200)
        look(teacher, 0, 500, 700)
        teacher.wait_for_timeout(1500)
        assert view(pupil)["page"] == 1
        back.click()
        together()
        # Another size of the window is not a step of the pupil.
        pupil.set_viewport_size({"width": 800, "height": 700})
        pupil.wait_for_timeout(1500)
        together()
        assert not back.is_visible()
        # The teacher's second device goes along, and either of them leads.
        tablet = member(browser, room, room["token"], "owner", viewport={"width": 1024, "height": 768}, has_touch=True)
        near_by(teacher, tablet)
        look(tablet, 2)
        tablet.evaluate("mbRoomTouch()")
        near_by(tablet, teacher)
        near_by(tablet, pupil)
        look(teacher, 1)
        teacher.evaluate("mbRoomTouch()")
        near_by(teacher, tablet)
        near_by(teacher, pupil)
        teacher.wait_for_timeout(3000)
        assert [view(p)["page"] for p in (teacher, tablet, pupil)] == [1, 1, 1], "the devices do not argue"
        # Taking turns on screens of different shapes does not zoom the board out little by little.
        zoom = view(teacher)["w"]
        for page, other in ((tablet, teacher), (teacher, tablet)) * 2:
            page.evaluate("{const v=mb311RoomBoard.presentationView();mb311RoomBoard.followView(1,{...v,y:v.y+90});mbRoomTouch()}")
            page.wait_for_timeout(1500)
            other.wait_for_function("y=>Math.abs(mb311RoomBoard.presentationView().y-y)<40", arg=view(page)["y"], timeout=6000)
        assert abs(view(teacher)["w"] - zoom) < 1, (zoom, view(teacher))
        # A phone shows the written part large enough to read, and goes where the teacher adds something.
        for page in (tablet, pupil):
            page.context.close()
        teacher.set_viewport_size({"width": 1366, "height": 768})
        teacher.evaluate("mb311RoomBoard.goPage(2);mb311RoomBoard.followView(2,{x:676,y:331,w:1352,h:663});mbRoomTouch()")
        teacher.wait_for_timeout(1500)
        phone = member(browser, room, guest["token"], "editor", viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        phone.wait_for_function("mb311RoomBoard.cursorView().page===2&&mb311RoomBoard.presentationView().w<900", timeout=9000)
        assert not phone.locator("#mb-room-participant [data-roam]").is_visible()
        shot(phone, "telefon-uchnia")
        seen = """() => {const v=mb311RoomBoard.presentationView();return JSON.parse(mb311RoomBoard.read()).pages[2].every(o=>o.pts.every(p=>Math.abs(p.x-v.x)<=v.w/2&&Math.abs(p.y-v.y)<=v.h/2))}"""
        phone.wait_for_function(seen, timeout=5000)
        teacher.evaluate("mb19.selectTool('pen')")
        teacher.mouse.move(1200, 500)
        teacher.mouse.down()
        teacher.mouse.move(1290, 520, steps=8)
        teacher.mouse.up()
        phone.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages[2].length===3", timeout=9000)
        phone.wait_for_function(seen.replace('.every(o', '.slice(-1).every(o'), timeout=9000)
        assert view(phone)['w'] < 900
        print("PASS teacher and pupil see the same place", flush=True)
        browser.close()
    assert not errors, errors
finally:
    api.kill()
    server.shutdown()
