"""«Перевірка перед уроком»: the window names what is wrong before a lesson, and its buttons put it right."""
import itertools
import json
import os
import re
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import TimeoutError, sync_playwright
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
down = []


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
        if down:
            return r.abort()
        headers = {"Access-Control-Allow-Origin": base, "Access-Control-Allow-Methods": "POST,OPTIONS", "Access-Control-Allow-Headers": "content-type", "Content-Type": "application/json"}
        if r.request.method == "OPTIONS":
            return r.fulfill(status=204, headers=headers, body="")
        data = request_json(r.request)
        result = exchange(data)
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    return r.continue_() if url.startswith((base, "blob:")) else r.abort()


def member(browser, room, token, role, label="Андрій", **options):
    ctx = browser.new_context(service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1, **options)
    session = {"room": room["room"], "token": token, "role": role, "expires": room["expires"], "endpoint": API, "permanent": True, "label": label}
    if role == "owner":
        session["invite"] = room["invite"]
        session["code"] = room["code"]
        ctx.add_init_script("if(location.origin!=='null')sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({endpoint:" + json.dumps(API) + ",teacherToken:'fixture',expires:Date.now()+3600000}))")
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


def text(n, x, y, words, **more):
    return {"_id": n, "type": "text", "a": {"x": x, "y": y}, "text": words, "fs": 26, "color": "#172033", **more}


def row(page, title):
    return page.locator("#mb-check li", has=page.locator("strong", has_text=title))


def expect(page, title, state, words):
    """The window repeats the check by itself every few seconds."""
    try:
        page.wait_for_function("""([title,state,words])=>[...document.querySelectorAll('#mb-check li')].some(li=>li.querySelector('strong').textContent===title&&li.dataset.state===state&&li.textContent.includes(words))""", arg=[title, state, words], timeout=15000)
    except TimeoutError:
        raise AssertionError((title, state, words, page.locator("#mb-check").inner_text())) from None


def write(page):
    page.evaluate("mb19.selectTool('pen')")
    box = page.locator("#c").bounding_box()
    page.mouse.move(box["x"] + 90, box["y"] + 330)
    page.mouse.down()
    page.mouse.move(box["x"] + 170, box["y"] + 340, steps=8)
    page.mouse.up()


LINK, SAVED, WRITE = "Зв’язок", "Збереження", "Учень може писати"
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        room = call(action="lasting-open", teacherToken="fixture", sid="s1")
        owner = {"room": room["room"], "token": room["token"]}
        pages = [[text(11, 60, 60, "Урок 1"), text(12, 60, 120, "Розминка", lessonStage="g-etap-1"), text(13, 60, 420, "Вправи", lessonStage="g-etap-2", teacherOnly="g-etap-2")]]
        plan = [{"title": "Урок 1", "notes": "", "access": "closed", "blocks": [{"name": n, "x": 0, "y": 0, "w": 1, "h": 1, "stage": k} for n, k in (("Розминка", "g-etap-1"), ("Вправи", "g-etap-2"))]}]
        call(action="board-write", base=call(action="board-read", **owner)["revision"], raw=json.dumps({"pi": 0, "pages": pages, "lessonV4": {"title": "", "grade": "", "goal": "", "pages": plan}}), **owner)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1400, "height": 850})
        teacher.click("#mb18-lesson-btn")
        shot(teacher, "menu")
        teacher.click("#mb-check-open")
        expect(teacher, "Вхід", "warn", "Вхід закінчиться о")
        expect(teacher, LINK, "ok", "Андрій")
        expect(teacher, SAVED, "ok", "Усе збережено")
        expect(teacher, WRITE, "warn", "ще ніхто не заходив")
        # Somebody asks to come in while the window is open.
        kid = call(action="lasting-join", code=room["code"], name="Андрій")
        expect(teacher, WRITE, "warn", "Чекає на ваш дозвіл увійти: Андрій")
        pending = next(m for m in call(action="status", **owner)["members"] if m["role"] == "pending")
        call(action="role-set", id=pending["id"], role="editor", **owner)
        call(action="mode-set", mode="demo", **owner)
        expect(teacher, WRITE, "warn", "Зараз пишете лише ви")
        shot(teacher, "shcho-vypravyty")
        phone = member(browser, room, kid["token"], "editor", viewport={"width": 390, "height": 780}, has_touch=True, is_mobile=True)
        assert phone.locator("#mb-check-open").count() == 0
        assert phone.evaluate("mbRoomAccess().canEdit") is False
        row(teacher, WRITE).get_by_role("button", name="Дозволити писати").click()
        expect(teacher, WRITE, "warn", "ще закрита")
        row(teacher, WRITE).get_by_role("button", name="Відкрити сторінку").click()
        expect(teacher, WRITE, "ok", "Відкрито етапів: 1 з 2")
        expect(teacher, WRITE, "ok", "Зараз на дошці: Андрій")
        # What the window promises is true: the pupil writes, and the teacher gets it with the window still open.
        phone.wait_for_function("mbRoomAccess().canEdit&&JSON.parse(mb311RoomBoard.read()).pages[0].length===2")
        write(phone)
        teacher.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages[0].some(o=>o.type==='pen')", timeout=15000)
        # No connection: the last «Збережено» is not repeated.
        down.append(1)
        expect(teacher, LINK, "bad", "Немає зв’язку із сервером")
        expect(teacher, SAVED, "none", "Перевіримо")
        down.clear()
        expect(teacher, LINK, "ok", "Андрій")
        # A pupil who may only look, and has left the board.
        seat = next(m for m in call(action="status", **owner)["members"] if m["role"] == "editor")
        phone.context.close()
        call(action="role-set", id=seat["id"], role="viewer", **owner)
        exchange({"action": "fixture-clock", "ms": 11 * 60000})
        expect(teacher, WRITE, "warn", "коли учень зайде")
        teacher.locator("#mb-check").get_by_role("button", name="Закрити").click()
        teacher.context.close()

        # A tab that has lost the board, and the teacher's own board. Here the sign-in lasts the whole lesson.
        def alone(signed, query="", **options):
            ctx = browser.new_context(service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1, **options)
            session = {"endpoint": API, "teacherToken": "fixture", "expires": 0}
            ctx.add_init_script("if(location.origin!=='null'){localStorage.setItem('mb-own-lasting-v1'," + json.dumps(json.dumps([{"room": room["room"], "sid": "s1", "label": "Андрій"}])) + ");" + ("sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({..." + json.dumps(session) + ",expires:Date.now()+8*3600000}))" if signed else "") + "}")
            ctx.route("**/*", route)
            ctx.set_default_timeout(12000)
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{base}/board.html{query}", wait_until="domcontentloaded")
            page.wait_for_function("window.mb19?.selectTool&&document.getElementById('mb-check-open')", timeout=20000)
            page.wait_for_timeout(700)
            page.evaluate("mbBoardCheck.open()")
            return page

        here = f"?mbWorkspace={room['room'][:32]}&mbOnlineRoom={room['room']}"
        lost = alone(False, here, viewport={"width": 1400, "height": 850})
        expect(lost, "Вхід", "bad", "не ввійшли")
        expect(lost, LINK, "bad", "Дошку від’єднано")
        shot(lost, "vidiednano")
        row(lost, "Вхід").get_by_role("button", name="Увійти").click()
        lost.locator("#mb310-rooms[open]").wait_for()
        assert not lost.locator("#mb-check").is_visible()
        lost.context.close()
        own = alone(True, viewport={"width": 390, "height": 780}, has_touch=True, is_mobile=True)
        expect(own, "Вхід", "ok", "Вхід діє до")
        expect(own, LINK, "bad", "особиста дошка")
        assert own.locator("#mb-check").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        shot(own, "osobysta-telefon")
        row(own, LINK).get_by_role("button", name="Відкрити «Учні»").click()
        own.locator("#mb-students[open]").wait_for()
        own.context.close()

        # Everything in order, on a computer and on the teacher's phone.
        fresh = call(action="lasting-join", code=room["code"], name="Марія")
        for m in call(action="status", **owner)["members"]:
            if m["role"] == "pending":
                call(action="role-set", id=m["id"], role="editor", **owner)
        for p in call(action="status", **owner)["people"]:
            if p["name"] == "Андрій":
                call(action="person-remove", id=p["id"], **owner)
        for name, options in (("hotovo", {"viewport": {"width": 1400, "height": 850}}), ("hotovo-telefon", {"viewport": {"width": 390, "height": 780}, "has_touch": True, "is_mobile": True})):
            page = alone(True, here, **options)
            page.wait_for_function("/Збережено/.test(document.querySelector('#mb311-sync-badge')?.textContent)", timeout=20000)
            page.evaluate("document.querySelector('#mb-check[open]')||mbBoardCheck.open()")
            page.get_by_text("Усе готово до уроку.").wait_for(timeout=15000)
            expect(page, WRITE, "ok", "Дозволено: Марія")
            shot(page, name)
            page.context.close()
        assert not errors, errors
        browser.close()
    print("The check before a lesson tells the truth and its buttons help.")
finally:
    api.kill()
    server.shutdown()
