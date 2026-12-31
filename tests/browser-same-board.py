"""A shared board looks and works like a personal one: the row of tabs with its pages, and one background for everybody."""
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


ABOVE = """()=>{const row=document.getElementById('mb709-board-tabs'),a=row.getBoundingClientRect(),bar=document.querySelector('.bar').getBoundingClientRect(),c=document.getElementById('c').getBoundingClientRect();
 return row.nextElementSibling?.id==='wrap'&&row.checkVisibility()&&a.top>=bar.bottom-1&&a.bottom<=c.top+1&&a.height<48}"""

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


def task(n, text, y=90):
    return {"_id": n, "type": "text", "a": {"x": 80, "y": y}, "text": text, "fs": 26, "color": "#172033"}


def held(page):
    """The whole board as this browser holds it."""
    return page.evaluate("JSON.parse(mb78CloudBoard.snapshot())")


def stored(owner):
    return json.loads(call(action="board-read", **owner)["raw"])


def go(page, n):
    # A person turns pages by hand: whoever has just touched the board is not taken back to the teacher.
    page.evaluate("n=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:'Shift'}));mb311RoomBoard.goPage(n)}", n)
    page.wait_for_function("n=>mb311RoomBoard.cursorView().page===n", arg=n)


def draw(page, tool, y, x0=100, x1=340):
    page.evaluate("t=>mb19.selectTool(t)", tool)
    a, b = page.evaluate("""([y,x0,x1])=>{const v=mb311RoomBoard.cursorView();return [x0,x1].map(x=>{const p=mb311RoomBoard.cursorProject({page:v.page,x,y});return [v.left+p.x,v.top+p.y]})}""", [y, x0, x1])
    page.mouse.move(*a)
    page.mouse.down()
    page.mouse.move((a[0] + b[0]) / 2, a[1], steps=6)
    page.mouse.move(*b, steps=6)
    page.mouse.up()
    page.wait_for_timeout(200)


def titles(page):
    return page.locator("#mb709-board-tabs [role=tab]").all_inner_texts()


def tab(page, name):
    return page.locator("#mb709-board-tabs").get_by_role("tab", name=name, exact=True)


def shows(page, title, count):
    page.wait_for_function("""([title,count])=>{const row=document.querySelector('#mb709-board-tabs');
      return row?.querySelector('[data-active=true] [role=tab]')?.textContent===title&&row.querySelectorAll('[role=tab]').length===count}""", arg=[title, count], timeout=10000)


NAMES = ["Вправи", "Урок 2", "Підсумок"]
PLACE = "(()=>{const b=document.querySelector('#c').getBoundingClientRect();return [b.x,b.y,b.width,b.height].map(Math.round)})()"
try:
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(**({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))
        room = call(action="create", teacherToken="fixture")
        owner = {"room": room["room"], "token": room["token"]}
        lesson = {"pi": 0, "pages": [[task(1, "Перша")], [task(2, "Друга")], [task(3, "Третя")]],
                  "lessonV4": {"title": "Урок", "grade": "", "goal": "", "pages": [{"title": t, "notes": ""} for t in NAMES]}}
        lesson["lessonV4"]["pages"][1]["access"] = "closed"
        call(action="board-write", base=0, raw=json.dumps(lesson), **owner)
        guest = call(action="join", room=room["room"], token=room["invite"])
        member_id = next(m["id"] for m in call(action="status", **owner)["members"] if m["role"] != "owner")
        call(action="role-set", id=member_id, role="editor", **owner)
        wide = {"width": 1440, "height": 900}
        teacher = member(browser, room, room["token"], "owner", viewport=wide)
        pupil = member(browser, room, guest["token"], "editor", viewport=wide)

        # The same row in the same place, so the board itself begins at the same point.
        ctx = browser.new_context(service_workers="block", locale="uk-UA", viewport=wide)
        ctx.route("**/*", route)
        own = ctx.new_page()
        own.goto(base + "/board.html", wait_until="domcontentloaded")
        own.wait_for_function("document.documentElement.dataset.mbStartup==='ready'&&!!document.querySelector('#mb-students-open')")
        own.wait_for_timeout(1000)
        assert own.evaluate(PLACE) == teacher.evaluate(PLACE) == pupil.evaluate(PLACE)
        ctx.close()
        assert titles(teacher) == titles(pupil) == NAMES
        for button in ("#mb-students-open", "#mb-recorder"):
            assert teacher.locator(button).is_visible() and not pupil.locator(button).is_visible(), button
        # They stand at the right edge under «Увійти»: in the toolbar on a wide screen, in the row of tabs on a narrower one. An object
        # that is chosen brings its own buttons and moves nothing.
        edge = """()=>{const [a,b]=['mb-students-open','mb-recorder'].map(id=>document.getElementById(id)),r=a.getBoundingClientRect(),q=b.getBoundingClientRect();
            const free=[...document.querySelectorAll('#mb669-ribbon button,.mb709-tab,.mb709-plus')].filter(e=>e!==a&&e!==b&&e.checkVisibility()).every(e=>{const t=e.getBoundingClientRect();return t.right<=r.left||t.left>=q.right||t.bottom<=r.top||t.top>=r.bottom});
            return {row:a.parentNode.id,same:a.parentNode===b.parentNode,x:Math.round(r.x),y:Math.round(r.y),free,right:Math.round(innerWidth-q.right),canvas:document.getElementById('c').getBoundingClientRect().y}}"""
        size = teacher.viewport_size
        for width, row in ((1880, "mb669-ribbon"), (1480, "mb669-ribbon"), (1366, "mb709-board-tabs"), (1024, "mb709-board-tabs")):
            teacher.set_viewport_size({"width": width, "height": 800})
            teacher.wait_for_function("row=>document.getElementById('mb-recorder').parentNode.id===row", arg=row)
            teacher.wait_for_timeout(300)
            still = teacher.evaluate(edge)
            assert still["same"] and still["free"] and 0 <= still["right"] < 20, (width, still)
            teacher.evaluate("document.body.classList.add('mb-has-selection')")
            chosen = teacher.evaluate(edge)
            assert chosen == still, (width, still, chosen)
            teacher.evaluate("document.body.classList.remove('mb-has-selection')")
        teacher.set_viewport_size(size)
        teacher.wait_for_timeout(500)
        assert teacher.locator("#mb709-board-tabs [data-closed]").all_inner_texts()[0].startswith("Урок 2")
        shot(teacher, "vkladky-vchytel")

        # One tap turns the page for both.
        tab(teacher, "Підсумок").click()
        shows(teacher, "Підсумок", 3)
        shows(pupil, "Підсумок", 3)
        # A double tap renames, Escape keeps the name.
        for key, name in (("Escape", "Підсумок"), ("Enter", "Домашня робота")):
            tab(teacher, "Підсумок").dblclick()
            teacher.get_by_label("Назва сторінки").fill("Домашня робота")
            teacher.keyboard.press(key)
            shows(teacher, name, 3)
        shows(pupil, "Домашня робота", 3)
        # «+» adds a page, «×» is only on the open one; undo brings a deleted page back to everybody.
        teacher.click("#mb709-board-tabs .mb709-plus")
        shows(teacher, "Сторінка 4", 4)
        shows(pupil, "Сторінка 4", 4)
        tab(teacher, "Домашня робота").click()
        shows(pupil, "Домашня робота", 4)
        assert teacher.locator("#mb709-board-tabs .mb709-close:visible").count() == 1 and not pupil.locator("#mb709-board-tabs .mb709-close:visible").count()
        # A page with something on it is not deleted by one accidental tap; an empty one goes at once.
        ask = teacher.locator("#mb-action-dialog")
        teacher.click("#mb709-board-tabs .mb709-close:visible")
        assert "Домашня робота" in ask.inner_text()
        ask.get_by_role("button", name="Не видаляти").click()
        ask.wait_for(state="detached")
        assert len(titles(teacher)) == 4
        teacher.click("#mb709-board-tabs .mb709-close:visible")
        ask.get_by_role("button", name="Видалити", exact=True).click()
        pupil.wait_for_function("document.querySelectorAll('#mb709-board-tabs [role=tab]').length===3")
        teacher.wait_for_timeout(500)
        teacher.keyboard.press("Control+z")
        pupil.wait_for_function("document.querySelectorAll('#mb709-board-tabs [role=tab]').length===4")
        assert "Домашня робота" in titles(pupil) and stored(owner)["pages"][2][0]["text"] == "Третя"

        # A pupil opens another page without moving the teacher, and does not rename a closed one.
        before = teacher.evaluate("mb311RoomBoard.cursorView().page")
        tab(pupil, "Вправи").click()
        shows(pupil, "Вправи", 4)
        pupil.wait_for_timeout(1500)
        assert teacher.evaluate("mb311RoomBoard.cursorView().page") == before and pupil.evaluate("mb311RoomBoard.cursorView().page") == 0
        tab(pupil, "Урок 2").dblclick()
        assert not pupil.get_by_label("Назва сторінки").count()
        shot(pupil, "vkladky-uchen")

        # The background is one for everybody and stays after a reload.
        teacher.evaluate("(()=>{const s=document.getElementById('bg');s.value='lines';s.dispatchEvent(new Event('change'))})()")
        pupil.wait_for_function("document.getElementById('bg').value==='lines'")
        assert stored(owner)["lessonV4"]["background"] == "lines"
        teacher.reload(wait_until="domcontentloaded")
        teacher.wait_for_function("window.mb311RoomBoard?.read&&document.getElementById('bg').value==='lines'")
        teacher.wait_for_function("document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')")
        tab(pupil, "Вправи").click()
        draw(pupil, "pen", 300)
        pupil.wait_for_timeout(1500)
        assert len(stored(owner)["pages"][0]) == 2 and stored(owner)["lessonV4"]["background"] == "lines"

        # Whoever only watches turns pages by the tabs, but has no «+».
        call(action="role-set", id=member_id, role="viewer", **owner)
        pupil.wait_for_function("window.mbRoomAccess().canEdit===false", timeout=15000)
        pupil.wait_for_function("document.querySelector('#mb709-board-tabs .mb709-plus').hidden", timeout=5000)
        tab(pupil, "Домашня робота").click()
        shows(pupil, "Домашня робота", 4)

        # On both boards the row stands between the tools and the canvas, never in the row of menus.
        for who in (teacher, pupil):
            assert who.evaluate(ABOVE), "the tabs stand right above the canvas"

        # On a phone several tabs stay above the canvas too.
        phone = member(browser, room, room["token"], "owner", viewport={"width": 390, "height": 664}, has_touch=True, is_mobile=True)
        assert phone.evaluate(ABOVE)
        tab(phone, "Вправи").click()
        shows(phone, "Вправи", 4)
        shot(phone, "vkladky-telefon")

        # On a pupil's phone only the hand stands over the task; the rest is behind «⋯», and «М» holds what a pupil needs.
        small = member(browser, room, guest["token"], "viewer", viewport={"width": 390, "height": 664}, has_touch=True, is_mobile=True)
        mine, badge = small.locator("#mb-room-participant button:visible"), small.locator("#mb311-sync-badge")
        small.locator("[data-more-mine]").wait_for()
        assert mine.all_inner_texts() == ["✋ Рука", "⋯"] and not badge.is_visible(), mine.all_inner_texts()
        shot(small, "telefon-uchnia")
        small.locator("[data-more-mine]").tap()
        badge.wait_for()
        assert small.locator("[data-my-name]").is_visible() and small.locator("[data-ask-write]").is_visible()
        shot(small, "telefon-uchnia-shche")
        small.locator("#c").tap(position={"x": 200, "y": 200})
        badge.wait_for(state="hidden")
        assert len(mine.all_inner_texts()) == 2
        small.locator("#mb18-board-btn").tap()
        # The menu opens a moment after the tap.
        menu = small.locator("#mb18-board-pop button:visible")
        menu.first.wait_for()
        assert menu.all_inner_texts() == ["Експорт PDF"], menu.all_inner_texts()
        browser.close()
    assert not errors, errors
    print("PASS a shared board has the row, the pages and the background of a personal one")
finally:
    api.kill()
    server.shutdown()
