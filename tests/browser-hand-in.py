"""Homework on a permanent board: made in the right-click menu, handed in by the pupil, told to the teacher."""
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
    session = {"room": room["room"], "token": token, "role": role, "expires": room["expires"], "endpoint": API, "permanent": True, "label": "Андрій"}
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


def telegram(**data):
    return exchange({"action": "fixture-telegram", **data})["body"]


def wait_for(ready, page, seconds=12):
    for _ in range(seconds * 10):
        if ready():
            return
        page.wait_for_timeout(100)
    raise AssertionError("not in time")


def write(page, dy=0):
    page.evaluate("mb19.selectTool('pen')")
    box = page.locator("#c").bounding_box()
    page.mouse.move(box["x"] + 90, box["y"] + 230 + dy)
    page.mouse.down()
    page.mouse.move(box["x"] + 170, box["y"] + 240 + dy, steps=8)
    page.mouse.up()


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        room = call(action="lasting-open", teacherToken="fixture", sid="s1")
        owner = {"room": room["room"], "token": room["token"]}
        start = call(action="board-read", **owner)
        tasks = [text(1, 60, 60, "Разом"), text(2, 60, 200, "1. x + 2 = 5"), text(3, 60, 1700, "Розкладіть на множники"), text(4, 60, 1800, "a² − 4 ="), text(5, 420, 1800, "(a − 2)(a + 2)", teacherOnly="q1")]
        call(action="board-write", base=start["revision"], raw=json.dumps({"pi": 0, "pages": [tasks], "lessonV4": {"title": "", "grade": "", "goal": "", "pages": [{"title": "Урок 1. Формули", "notes": ""}]}}), **owner)
        kid = call(action="lasting-join", code=room["code"], name="Андрій")
        pending = next(m for m in call(action="status", **owner)["members"] if m["role"] == "pending")
        call(action="role-set", id=pending["id"], role="editor", **owner)

        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1500, "height": 850})
        phone = member(browser, room, kid["token"], "editor", viewport={"width": 360, "height": 740}, has_touch=True, is_mobile=True)
        home, done = phone.locator("#mb-homework-go"), phone.locator("#mb-homework-done")
        assert not home.is_visible() and not done.is_visible()

        # «На домашнє» in the right-click menu makes the homework, open to the pupil at once; the answer stays hidden.
        teacher.evaluate("(()=>{const b=mbBoardPages;b.showBlock({x:0,y:1650,w:900,h:300})})()")
        spot = lambda x, y: teacher.evaluate("([x,y])=>{const v=mb311RoomBoard.cursorView(),p=mb311RoomBoard.cursorProject({page:0,x,y});return [v.left+p.x,v.top+p.y]}", [x, y])
        teacher.evaluate("mb19.selectTool('select')")
        (x0, y0), (x1, y1) = spot(20, 1670), spot(860, 1880)
        teacher.mouse.move(x0, y0)
        teacher.mouse.down()
        teacher.mouse.move(x1, y1, steps=8)
        teacher.mouse.up()
        teacher.mouse.click(*spot(80, 1712), button="right")
        item = teacher.get_by_role("button", name="На домашнє", exact=True)
        item.wait_for()
        shot(teacher, "na-domashnie")
        item.click()
        teacher.locator("#mb-stages .list button", has_text="Домашнє завдання").wait_for()
        home.wait_for()
        stored = json.loads(call(action="board-read", **owner)["raw"])
        stage = stored["lessonV4"]["pages"][0]["blocks"][0]["stage"]
        assert [(o["_id"], o.get("lessonStage") == stage, o.get("teacherOnly")) for o in stored["pages"][0]] == [(1, False, None), (2, False, None), (3, True, None), (4, True, None), (5, True, "q1")]
        # What is there already is not offered again; another task joins the same homework.
        teacher.evaluate("mb19.selectTool('select')")
        teacher.mouse.click(*spot(80, 1712), button="right")
        teacher.get_by_role("button", name="Етап уроку", exact=True).wait_for()
        assert not item.is_visible()
        teacher.keyboard.press("Escape")
        teacher.mouse.click(*spot(700, 1900))
        teacher.evaluate("mbBoardPages.showBlock({x:0,y:0,w:900,h:300})")
        teacher.mouse.click(*spot(90, 212), button="right")
        item.click()
        wait_for(lambda: sum(o.get("lessonStage") == stage for o in json.loads(call(action="board-read", **owner)["raw"])["pages"][0]) == 4, teacher)

        # The pupil goes there, writes and hands in. An empty board asks first.
        home.tap()
        done.wait_for()
        assert done.inner_text() == "Здати"
        shot(phone, "zdaty")
        done.tap()
        ask = phone.locator("#mb-action-dialog")
        ask.wait_for()
        assert "ще немає вашого" in ask.inner_text()
        ask.get_by_role("button", name="Скасувати").tap()
        assert call(action="status", **owner)["handed"] == []
        write(phone)
        done.tap()
        wait_for(lambda: done.inner_text() == "✓ Здано", phone)
        assert "Учитель отримає сповіщення" in phone.locator("#mb-room-write-feedback").inner_text()
        shot(phone, "zdano")
        phone.wait_for_timeout(2500)
        assert done.inner_text() == "✓ Здано", "saving the last line does not undo it"
        assert any(o.get("studentWork") for o in json.loads(call(action="board-read", **owner)["raw"])["pages"][0]), "the writing came first"
        done.tap()
        wait_for(lambda: "Домашнє здано" in phone.locator("#mb-room-write-feedback").inner_text(), phone)

        # The teacher on the board sees it, «Учні» counts it, and one tap leads there.
        note = teacher.locator("#mb-room-handed > button")
        note.wait_for()
        assert note.inner_text() == "✓ Андрій: домашнє здано"
        wait_for(lambda: teacher.locator("#mb-students-open").inner_text() == "Учні · 1", teacher)
        shot(teacher, "vchytel-na-doshtsi")
        note.click()
        note.wait_for(state="detached")
        wait_for(lambda: teacher.locator("#mb-students-open").inner_text() == "Учні", teacher)

        # The result is written down where the work was read, and the warm-up can use it.
        teacher.locator("#mb-room-handed [data-grade] button").first.click()
        grade = teacher.locator("#mb-homework")
        grade.locator(".mbh-grade select").wait_for()
        assert grade.locator("input[list]").input_value() == "Андрій"
        grade.locator(".mbh-grade select").select_option("Розкладання на множники")
        grade.get_by_label("Правильно").fill("0")
        grade.get_by_label("Усього задач").fill("2")
        grade.get_by_text("Зберегти", exact=True).click()
        grade.locator("summary", has_text="Андрій").wait_for()
        grade.locator("[data-close]").click()
        assert not teacher.locator("#mb-room-handed").count()
        teacher.click("#mb-topic-tasks-btn")
        teacher.click(".mbtt-warm")
        teacher.wait_for_function("mbTaskBoard.view().tasks.length===3")
        assert "Андрій: Розкладання на множники (0 з 2)" in teacher.locator(".mbtt-status").inner_text()
        teacher.click("#mb-topic-tasks [data-close]")

        # Tasks given after that begin new homework, and changed work can be handed in again.
        # A photo of the notebook instead of writing: added next to «Здати», unseen by the teacher until then.
        exchange({"action": "fixture-clock", "ms": 20000})
        camera = phone.locator("#mb-homework-photo")
        assert camera.inner_text() == "📷 Фото" and teacher.locator("#mb-homework-photo").is_hidden()
        sheet = browser.new_page(viewport={"width": 900, "height": 1200})
        sheet.set_content("""<body style="margin:0;height:100vh;background:#fbfaf3 repeating-linear-gradient(#0000 0 38px,#b9cde8 38px 40px);font:italic 40px/80px cursive;color:#1b3f94;padding:40px;box-sizing:border-box">a² − 4 = a² − 2² =<br>= (a − 2)(a + 2)</body>""")
        picture = {"name": "zoshyt.png", "mimeType": "image/png", "buffer": sheet.screenshot()}
        sheet.close()
        camera.tap()
        phone.wait_for_timeout(300); window = phone.locator(".mbn-edit")
        window.locator("input[type=file]").set_input_files([picture, picture])
        phone.wait_for_function("document.querySelectorAll('.mbn-photos figure:not(.busy) img[src]').length===2")
        wait_for(lambda: "Здати ще раз" in window.inner_text(), phone)
        assert phone.evaluate("(()=>{const r=document.querySelector('.mbn-edit').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()")
        shot(phone, "doshka-foto-uchen")
        window.get_by_role("button", name="Готово").tap()
        window.wait_for(state="detached")
        wait_for(lambda: camera.inner_text() == "📷 2", phone)
        shot(phone, "doshka-telefon")
        look = teacher.locator("#mb-homework-photo")
        wait_for(lambda: look.is_visible() and look.inner_text() == "📷 2", teacher)
        look.click()
        teacher.wait_for_function("document.querySelector('.mbn-viewer img')?.naturalWidth===900")
        assert "Андрій · фото 1 з 2" in teacher.locator(".mbn-viewer").inner_text()
        shot(teacher, "doshka-foto-vchytel")
        teacher.keyboard.press("Escape")
        teacher.locator(".mbn-viewer").wait_for(state="detached")
        # A ready task joins the homework on a page locked for pupils, and the pupil still types a wrong answer under it.
        now = call(action="board-read", **owner)
        lesson = json.loads(now["raw"])
        lesson["lessonV4"]["pages"][0]["studentLocked"] = True
        lesson["pages"][0].append(text(900, 60, 1950, "9. Піднесіть до квадрата: (x − 7)²", lessonStage=stage, mbTask=9, mbTaskRef="7|Формули скороченого множення|0", mbTaskKey=base64.b64encode("x² − 14x + 49".encode()).decode()))
        call(action="board-write", base=now["revision"], raw=json.dumps(lesson), **owner)
        phone.wait_for_function("mb142.items.some(o=>o.mbTask===9)") if phone.evaluate("!!window.mb142?.items") else phone.wait_for_timeout(1500)
        phone.evaluate("mbTaskBoard.focus(900)")
        reply = phone.get_by_label("Відповідь до задачі 9")
        reply.fill("x² − 49")
        reply.press("Enter")
        wait_for(lambda: any(o.get("mbTaskReply") for o in json.loads(call(action="board-read", **owner)["raw"])["pages"][0]), phone)
        exchange({"action": "fixture-clock", "ms": 40000})
        write(phone, 60)
        wait_for(lambda: done.inner_text() == "Здати ще раз", phone)
        telegram()
        link = call(action="remind-link", teacherToken="fixture", me=True)["url"]
        telegram(chat=9, text="/start " + link.split("=")[1])
        telegram(chat=1, text="/start " + call(action="remind-link", teacherToken="fixture", sid="s1")["url"].split("=")[1])
        done.tap()
        wait_for(lambda: done.inner_text() == "✓ Здано", phone)
        heard = telegram()["messages"]
        assert len(heard) == 1 and heard[0]["chat_id"] == 9 and "Андрій: домашнє здано ще раз" in heard[0]["text"] and "Урок 1. Формули" in heard[0]["text"], heard
        # The mistake waits for the pupil's Telegram. The teacher's own grade, given on this very board without Drive, joins it.
        waiting = lambda: next(dict(row[1:]) for row in json.loads(telegram()["stored"]) if row[0].startswith("reminders:")).get("remind-again", [])
        assert [(x["sid"], x["miss"]) for x in waiting()] == [("s1", ["7|Формули скороченого множення|0"])], waiting()
        note.click()
        teacher.locator("#mb-room-handed [data-grade] button").first.click()
        grade.locator(".mbh-grade select").select_option("Розкладання на множники")
        grade.get_by_label("Правильно").fill("1")
        grade.get_by_label("Усього задач").fill("2")
        grade.get_by_text("Зберегти", exact=True).click()
        grade.get_by_text("Схожі задачі бот надішле учневі").wait_for()
        shot(teacher, "otsineno-na-doshtsi")
        grade.locator("[data-close]").click()
        assert [x["miss"] for x in waiting()] == [["7|Формули скороченого множення|0", "Розкладання на множники"]], waiting()
        # Another change and another hand-in wait for the teacher's look in «Учні» below.
        exchange({"action": "fixture-clock", "ms": 80000})
        write(phone, 20)
        wait_for(lambda: done.inner_text() == "Здати ще раз", phone)
        done.tap()
        wait_for(lambda: done.inner_text() == "✓ Здано", phone)
        teacher.evaluate("mbBoardPages.showBlock({x:0,y:0,w:900,h:300})")
        teacher.evaluate("mb19.selectTool('select')")
        teacher.mouse.click(*spot(80, 72), button="right")
        item.click()
        teacher.locator("#mb-stages .list button", has_text="Домашнє завдання 2").wait_for()

        # On a personal board the teacher finds it in «Учні» and takes it off the list there.
        ctx = browser.new_context(viewport={"width": 1366, "height": 768}, service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1)
        ctx.set_default_timeout(12000)
        ctx.route("**/*", route)
        ctx.add_init_script("if(location.origin!=='null')sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({endpoint:" + json.dumps(API) + ",teacherToken:'fixture',expires:Date.now()+3600000}))")
        own = ctx.new_page()
        own.on("pageerror", lambda e: errors.append(str(e)))
        own.goto(base + "/board.html", wait_until="domcontentloaded")
        people = own.locator("#mb-students-open")
        wait_for(lambda: people.count() and people.inner_text() == "Учні · 1", own, 20)
        people.click()
        own.locator("#mb-students [data-st-tab=week]").click()
        row = own.get_by_label("Домашнє здано: Андрій")
        row.wait_for()
        assert "Домашнє завдання · Урок 1. Формули" in row.inner_text()
        shot(own, "uchni")
        row.get_by_role("button", name="Фото із зошита").click()
        own.wait_for_function("document.querySelector('.mbn-viewer img')?.naturalWidth===900")
        own.get_by_role("button", name="Закрити фото").click()
        own.locator(".mbn-viewer").wait_for(state="detached")
        row.get_by_role("button", name="Переглянуто").click()
        row.wait_for(state="detached")
        assert people.inner_text() == "Учні"
        wait_for(lambda: not teacher.locator("#mb-room-handed").count(), teacher)
        assert not errors, errors
        browser.close()
    print("PASS: homework from the right-click menu, handed in by the pupil, told to the teacher on the board, in «Учні» and in Telegram")
finally:
    api.kill()
    server.shutdown()
