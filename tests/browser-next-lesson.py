"""The plan of the next lesson: homework not handed in, weak topics, examples without writing, and the lesson that follows."""
import base64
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
        ctx.add_init_script("if(location.origin!=='null')localStorage.setItem('mb-own-lasting-v1'," + json.dumps(json.dumps([{"room": room["room"], "sid": "s1", "label": label}])) + ")")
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


TASK = lambda n, y, reply: text(n, 60, y, f"{n % 100}. 2 + 3 =", mbTask=n % 100, mbTaskKey=base64.b64encode(b"5").decode(), mbTaskRef="8|Раціональні дроби|0", mbTaskReply=reply, lessonStage="a-mine")


def board():
    """Two lessons and a third one that waits. In the first, № 2 has no writing; in the second nothing of «Самостійно» was opened."""
    pages, plans = [], []
    for p, title in enumerate(("Урок 1. Дроби", "Урок 2. Корені", "Урок 3. Рівняння")):
        k, things, blocks = "abc"[p], [], []
        for n, (name, stage) in enumerate((("Разом", "both"), ("Самостійно", "mine"), ("Ще приклади", "more"), ("Домашнє завдання", "home"))):
            mark, y, shut = f"{k}-{stage}", n * 900, p == 2 or p == 1 and stage in ("mine", "more")
            hide = {"lessonStage": mark, **({"teacherOnly": mark} if shut else {})}
            things += [text(100 * p + 10 * n + 1, 60, y, name, **hide), text(100 * p + 10 * n + 2, 60, y + 80, "1. Обчисліть", **hide), text(100 * p + 10 * n + 3, 60, y + 380, "2. Спростіть", **hide)]
            things.append({"_id": 100 * p + 10 * n + 4, "type": "line", "a": {"x": 880, "y": y + 600}, "b": {"x": 892, "y": y + 600}, "color": "#999999", "size": 1, **hide})  # the corner of the stage, as in the course
            blocks.append({"name": name, "x": 0, "y": y, "w": 900, "h": 600, "stage": mark})
        things.append(text(100 * p + 90, 100, 120, "розв’язано", studentWork=True))
        if not p:
            things += [TASK(91, 1500, "6"), TASK(92, 1560, "7"), TASK(93, 1620, "5")]
        pages.append(things)
        plans.append({"title": title, "notes": "", "blocks": blocks, **({"access": "closed"} if p == 2 else {})})
    return {"pi": 0, "pages": pages, "lessonV4": {"title": "", "grade": "", "goal": "", "pages": plans}}


def window(page):
    page.click("#mb18-lesson-btn")
    page.click("#mb-next-lesson-open")
    page.locator("#mb-next-lesson[open]").wait_for()
    page.wait_for_function("!document.querySelector('#mb-next-lesson').textContent.includes('Шукаємо')", timeout=15000)
    return page.locator("#mb-next-lesson")


def step(win, title):
    return win.locator("li", has=win.page.locator("h3", has_text=title))


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        room = call(action="lasting-open", teacherToken="fixture", sid="s1")
        owner = {"room": room["room"], "token": room["token"]}
        call(action="board-write", base=call(action="board-read", **owner)["revision"], raw=json.dumps(board()), **owner)
        kid = call(action="lasting-join", code=room["code"], name="Андрій", person={"name": "Андрій"})
        pending = next(m for m in call(action="status", **owner)["members"] if m["role"] == "pending")
        call(action="role-set", id=pending["id"], role="editor", **owner)
        me = {"room": kid["room"], "token": kid["token"]}
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1400, "height": 850})

        # Without a record of time the lesson is the last one with something open; it is not the page in front of the teacher.
        assert teacher.evaluate("mbBoardPages.page") == 0
        win = window(teacher)
        shot(teacher, "kompiuter")
        words = win.inner_text()
        assert win.locator("select").evaluate("e=>e.selectedOptions[0].textContent") == "Урок 2. Корені"
        assert "Урок 2. Корені: Домашнє завдання" in step(win, "Почати з домашнього").inner_text() and "Урок 1. Дроби: Домашнє завдання" in words and "Урок 3. Рівняння: " not in words
        assert "Раціональні дроби, правильно 1 з 3" in step(win, "Повторити в розминці").inner_text()
        left = step(win, "Закінчити приклади").inner_text()
        assert "Разом: № 2\n" in left and "Самостійно: № 1, № 2 (етап не відкривали)" in left and "Ще приклади" not in left, left
        assert "Урок 3. Рівняння" in step(win, "Перейти до нового").inner_text()
        # Reading another page leaves the open one alone, and tells the same as when it is open.
        seen = teacher.evaluate("""()=>{const flat=l=>l.map(g=>[g.name,g.closed,g.units.map(u=>[u.id,u.n,u.done,u.cell])]),far=flat(mbBoardPages.unfinished(1)),page=mbBoardPages.page;
          mbBoardPages.openPage(1);const near=flat(mbBoardPages.unfinished());mbBoardPages.openPage(0);return [JSON.stringify(far)===JSON.stringify(near),page,far.length]}""")
        assert seen == [True, 0, 3], seen

        # The pupil hands in both works while the window is open; the board goes on under it.
        for key in ("s:a-home", "s:b-home"):
            call(action="work-submit", key=key, **me)
        teacher.wait_for_function("mbRoomWork.known('s:b-home')&&mbRoomWork.known('s:a-home')", timeout=15000)
        win.locator("select").select_option(label="Урок 1. Дроби")
        words = win.inner_text()
        assert "Почати з домашнього" not in words and "Самостійно: № 1, № 2" in words and "не відкривали" not in words and "Урок 2. Корені" in step(win, "Перейти до нового").inner_text(), words
        win.locator("select").select_option(label="Урок 2. Корені")

        # The examples go to the homework from here, and the plan forgets them.
        step(win, "Закінчити приклади").get_by_role("button", name="Перенести в домашнє").click()
        teacher.locator("#mb-carry .main").click()
        teacher.wait_for_function("!document.querySelector('#mb-carry')")
        assert teacher.evaluate("mbBoardPages.page") == 1
        win = window(teacher)
        words = win.inner_text()
        assert "Закінчити приклади" not in words and "Почати з домашнього" in words, words
        # The warm-up stands on the page of the next lesson, which the pupil does not see yet.
        step(win, "Повторити в розминці").get_by_role("button", name="Розминка на наступний урок").click()
        teacher.wait_for_function("mbBoardPages.page===2&&JSON.parse(mb311RoomBoard.read()).pages[2].filter(o=>o.mbTask).length>=3", timeout=15000)
        first = teacher.evaluate("(b=>[b.name,b.minutes,b.closed])(mbBoardPages.list()[2].blocks[0])")
        assert first == ["Розминка зі слабких тем", 5, False] and teacher.evaluate("mbBoardPages.list()[2].closed"), first
        # It stands below everything else on the page, over nothing.
        places = teacher.evaluate("mbBoardPages.list()[2].blocks.map(b=>[b.y,b.y+b.h])")
        assert places[0][0] > max(b for _, b in places[1:]) - 40, places
        teacher.wait_for_function("/Збережено/.test(document.querySelector('#mb311-sync-badge')?.textContent)")
        win = window(teacher)
        step(win, "Повторити в розминці").get_by_role("button", name="Показати розминку").click()
        shot(teacher, "rozmynka")

        # The end of a lesson leads straight to its plan.
        teacher.evaluate("mbBoardPages.keepTaught(0,[{at:Date.now()-3e6,end:Date.now()-1e5,cur:'a-both',t:{'a-both':1800},done:1}])")
        teacher.evaluate("mbBoardPages.openPage(0);mbLessonTime.open()")
        shot(teacher, "pislia-uroku")
        teacher.locator("#mb-lesson-time").get_by_role("button", name="План наступного уроку").click()
        assert win.locator("select").evaluate("e=>e.selectedOptions[0].textContent") == "Урок 1. Дроби"
        # What could not be loaded is named, and nobody is praised.
        win.get_by_role("button", name="Закрити").click()
        teacher.evaluate("void(mbHomework.progress=()=>Promise.reject(Error('fixture')))")
        win = window(teacher)
        assert "Не вдалося завантажити: домашні роботи" in win.inner_text() and "Боргів немає" not in win.inner_text(), win.inner_text()
        teacher.context.close()

        phone = member(browser, room, room["token"], "owner", viewport={"width": 390, "height": 780}, has_touch=True, is_mobile=True)
        phone.evaluate("mbNextLesson.open()")
        phone.wait_for_function("!document.querySelector('#mb-next-lesson').textContent.includes('Шукаємо')", timeout=15000)
        assert phone.locator("#mb-next-lesson").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        shot(phone, "telefon")
        phone.context.close()
        pupil = member(browser, room, kid["token"], "editor", viewport={"width": 1200, "height": 800})
        assert pupil.locator("#mb-next-lesson-open").count() == 0
        pupil.evaluate("mbNextLesson.open()")
        assert pupil.locator("#mb-next-lesson").count() == 0
        assert not errors, errors
        browser.close()
    print("The plan of the next lesson names every debt and leads to it.")
finally:
    api.kill()
    server.shutdown()
