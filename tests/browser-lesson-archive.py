"""«Пройдені уроки»: a lesson leaves a lasting board with the pupil's writing and comes back, while the pupil goes on writing."""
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


def stored():
    return json.loads(call(action="board-read", **owner)["raw"])


def thing(page_or_none, kind):
    data = stored() if page_or_none is None else json.loads(page_or_none.evaluate("mb311RoomBoard.read()"))
    return next((o for p in data["pages"] for o in p if o.get("kind") == kind), None)


def titles():
    return [m["title"] for m in stored()["lessonV4"]["pages"]]


def strokes(data, title):
    i = [m["title"] for m in data["lessonV4"]["pages"]].index(title)
    return sum(o["type"] == "pen" for o in data["pages"][i])


def open_archive(page):
    page.evaluate("mbLessonArchive.open()")
    page.locator("#mb-archive[open]").wait_for()
    return page.locator("#mb-archive")


def agree(page, *words):
    ask = page.locator("#mb-action-dialog")
    ask.wait_for()
    for word in words:
        assert word in ask.inner_text(), ask.inner_text()
    shot(page, "ask")
    ask.locator("button").last.click()


def here(page):
    return page.evaluate("mbBoardPages.list()[mbBoardPages.page].title")


def write_all(pages, plan):
    call(action="board-write", base=call(action="board-read", **owner)["revision"], raw=json.dumps({"pi": 0, "pages": pages, "lessonV4": {"title": "", "grade": "", "goal": "", "pages": plan}}, ensure_ascii=False), **owner)


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        room = call(action="lasting-open", teacherToken="fixture", sid="s1")
        owner = {"room": room["room"], "token": room["token"]}
        names = ["Урок 1. Раціональні вирази", "Урок 2. Скорочення дробів", "Урок 3. Додавання дробів", "Урок 4. Множення дробів"]
        find = {"_id": 50, "type": "model", "kind": "find-error", "errorTask": "fraction-add", "errorPicks": [2], "a": {"x": 40, "y": 200}, "b": {"x": 500, "y": 600}, "color": "#1d4ed8", "size": 2}
        pages = [[text(n * 10 + 1, 60, 60, name), text(n * 10 + 2, 60, 120, "Обчисліть значення виразу")] for n, name in enumerate(names)]
        pages[0].append(find)
        plan = [{"title": name, "notes": "", "studentLocked": True, **({"access": "closed"} if n == 3 else {})} for n, name in enumerate(names)]
        plan[0]["blocks"] = [{"name": "Домашнє завдання", "x": 0, "y": 0, "w": 900, "h": 700}]
        write_all(pages, plan)
        kid = call(action="lasting-join", code=room["code"], name="Андрій")
        pending = next(m for m in call(action="status", **owner)["members"] if m["role"] == "pending")
        call(action="role-set", id=pending["id"], role="editor", **owner)
        pupil = {"room": room["room"], "token": kid["token"]}
        # The pupil has written on the first lesson and handed its homework in.
        data = call(action="board-read", **pupil)
        mine = json.loads(data["raw"])
        mine["pages"][0].append({"_id": 77, "type": "pen", "pts": [{"x": 60, "y": 300}, {"x": 160, "y": 330}], "color": "#172033", "size": 3, "studentWork": True})
        call(action="board-write", base=data["revision"], raw=json.dumps(mine), **pupil)
        call(action="work-submit", key="n:" + names[0] + "|Домашнє завдання", **pupil)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1400, "height": 850})
        phone = member(browser, room, kid["token"], "editor", viewport={"width": 390, "height": 780}, has_touch=True, is_mobile=True)
        teacher.evaluate("mbBoardPages.openPage(1);mbRoomTouch()")
        wait_for(lambda: here(phone) == names[1], phone)

        # The button stands in «Урок»; the window tells how full the board is.
        teacher.click("#mb18-lesson-btn")
        teacher.click("#mb-archive-open")
        box = teacher.locator("#mb-archive")
        box.get_by_text("Дошку заповнено").wait_for()
        assert box.locator("input[type=checkbox]").count() == 4
        box.get_by_label(names[0]).check()
        box.get_by_role("button", name="Прибрати з дошки").click()
        # A pupil in the middle of a line on another lesson loses nothing and stays where they are.
        phone.evaluate("mb19.selectTool('pen')")
        spot = phone.locator("#c").bounding_box()
        phone.mouse.move(spot["x"] + 90, spot["y"] + 330)
        phone.mouse.down()
        phone.mouse.move(spot["x"] + 130, spot["y"] + 335, steps=4)
        agree(teacher, names[0], "ще не переглянули")
        wait_for(lambda: titles() == names[1:], teacher)
        phone.mouse.move(spot["x"] + 200, spot["y"] + 345, steps=4)
        phone.mouse.up()
        wait_for(lambda: strokes(stored(), names[1]) == 1, phone)
        assert here(phone) == here(teacher) == names[1]
        wait_for(lambda: phone.evaluate("mbBoardPages.list().length") == 3, phone)
        phone.wait_for_timeout(500)
        assert phone.locator("#mb-room-stopped").count() == 0 and teacher.locator("#mb-room-stopped").count() == 0
        box.get_by_text("Прибрано").first.wait_for()
        assert "із записами учня" in box.inner_text()
        shot(teacher, "window")
        with teacher.expect_download() as got:
            box.get_by_role("button", name="Зберегти у файл").click()
        kept = json.loads(Path(got.value.path()).read_text(encoding="utf-8"))
        assert got.value.suggested_filename == names[0] + ".json" and strokes(kept, names[0]) == 1
        print("PASS a lesson is put away while the pupil writes on another one", flush=True)

        # A mistake made there still counts for the warm-up.
        topics = teacher.evaluate("""async room=>{localStorage.setItem('mb-own-lasting-v1',JSON.stringify([{room,sid:'s1',label:'Андрій'}]));
          const saved=await mbLasting.work('s1');return [mbExerciseTopics(saved.raw),mbExerciseTopics((await mbLasting.read('s1')).raw)]}""", room["room"])
        assert topics == [{"Раціональні дроби": [1, 1]}, {}] or topics == [{"Раціональні дроби": [0, 1]}, {}], topics

        # Back to its own place, with the writing; the board opens at it.
        box.get_by_role("button", name="Повернути на дошку").click()
        wait_for(lambda: titles() == names, teacher)
        wait_for(lambda: here(teacher) == names[0], teacher)
        assert strokes(stored(), names[0]) == 1 and stored()["pages"][0][2]["errorPicks"] == [2]
        box.get_by_text("Тут з’являться уроки").wait_for()
        box.get_by_role("button", name="Закрити").click()
        teacher.keyboard.press("Control+z")
        teacher.wait_for_timeout(600)
        assert titles() == names
        print("PASS the lesson comes back to its place with everything on it", flush=True)

        # From the menu of the page.
        teacher.locator("#mb-page-blocks").click()
        teacher.locator("#mb-page-menu [data-away]").click()
        agree(teacher, names[0])
        wait_for(lambda: titles() == names[1:], teacher)
        wait_for(lambda: here(teacher) == names[1], teacher)
        assert phone.locator("#mb-archive-open").count() == 0
        assert not phone.evaluate("mbLessonArchive.available()")
        # Removed for good only after a question.
        box = open_archive(teacher)
        box.get_by_role("button", name="Видалити назавжди").click()
        agree(teacher, "назавжди", "записами учня")
        box.get_by_text("Тут з’являться уроки").wait_for()
        teacher.context.close()
        phone.context.close()
        print("PASS the menu of the page and the removal for good", flush=True)

        # A full board: the newest line waits on the device until a lesson leaves, and then it is saved.
        room = call(action="lasting-open", teacherToken="fixture", sid="s2")
        owner = {"room": room["room"], "token": room["token"]}
        words = "Записи уроку. " * 250
        heavy = [[text(n * 100 + k + 1, 3000, 3000 + k * 60, words) for k in range(per)] for n, per in enumerate((40, 40, 2))]
        size = lambda: len(json.dumps({"pages": heavy}, ensure_ascii=False, separators=(",", ":")).encode())
        while size() < 2 * 1024 * 1024 - 7500:
            heavy[0].append(text(1000 + len(heavy[0]), 3000, 9000, words))
        room_left = 2 * 1024 * 1024 - size() - 800
        heavy[0].append(text(5000, 3000, 9900, "x" * max(1, room_left)))
        raw = json.dumps({"pi": 0, "pages": heavy, "lessonV4": {"title": "", "grade": "", "goal": "", "pages": [{"title": f"Тема {n}", "notes": ""} for n in (1, 2, 3)]}}, ensure_ascii=False, separators=(",", ":"))
        base_revision = call(action="board-read", **owner)["revision"]
        call(action="board-write", base=base_revision, raw=raw, **owner)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 390, "height": 780}, has_touch=True, is_mobile=True)
        teacher.evaluate("mbBoardPages.openPage(2);mbRoomTouch()")
        teacher.wait_for_timeout(500)
        for n in range(12):
            write(teacher, n * 14)
            teacher.wait_for_timeout(500)
            if teacher.locator("#mb-room-stopped[data-kind=full]").count():
                break
        full = teacher.locator("#mb-room-stopped[data-kind=full]")
        full.wait_for()
        drawn = teacher.evaluate("JSON.parse(mb311RoomBoard.read()).pages[2].filter(o=>o.type==='pen').length")
        assert strokes(stored(), "Тема 3") < drawn
        shot(teacher, "full")
        full.get_by_role("button", name="Прибрати пройдені уроки").click()
        box = teacher.locator("#mb-archive")
        box.get_by_label("Тема 1").check()
        shot(teacher, "phone")
        box.get_by_role("button", name="Прибрати з дошки").click()
        agree(teacher, "Тема 1")
        wait_for(lambda: titles() == ["Тема 2", "Тема 3"] and strokes(stored(), "Тема 3") == drawn, teacher, 20)
        full.wait_for(state="detached")
        assert here(teacher) == "Тема 3"
        print("PASS a full board gets room, and the line that waited is saved", flush=True)
        teacher.context.close()

        # Ahead of time: the board says how much room is left, knows the lessons that were held, and refuses a file that would not fit.
        room = call(action="lasting-open", teacherToken="fixture", sid="s3")
        owner = {"room": room["room"], "token": room["token"]}
        lesson = lambda n, per: [text(n * 100 + k + 1, 3000, 3000 + k * 60, words) for k in range(per)]
        names = [f"Урок {n}" for n in range(1, 10)]
        pages = [lesson(n, 28) for n in range(1, 10)]
        for n in (0, 1, 2, 4):
            pages[n].append({"_id": 90000 + n, "type": "pen", "pts": [{"x": 60, "y": 300}, {"x": 160, "y": 330}], "color": "#172033", "size": 3, "studentWork": True})
        plan = [{"title": name, "notes": "", **({"access": "closed"} if n > 5 else {})} for n, name in enumerate(names)]
        # Lesson 4 was only opened; the time of its stages says that lesson 6 was held.
        plan[5]["blocks"] = [{"name": "Разом", "stage": "st6", "x": 0, "y": 0, "w": 900, "h": 700}]
        plan[5]["taught"] = [{"at": 1, "end": 2, "cur": "st6", "t": {"st6": 1800}, "done": 1}]
        write_all(pages, plan)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1400, "height": 850})
        teacher.wait_for_timeout(1200)
        assert teacher.locator("#mb-room-stopped").count() == 0
        teacher.click("#mb18-lesson-btn")
        assert re.search(r"Вільно \d+ %", teacher.locator("#mb-archive-open").inner_text())
        shot(teacher, "menu")
        teacher.keyboard.press("Escape")

        def add(n, per, name):
            extra = {"pi": 0, "pages": [lesson(n, per)], "imgs": {}, "lessonV4": {"title": "", "grade": "", "goal": "", "pages": [{"title": name, "notes": ""}]}}
            return teacher.evaluate("raw=>{void mb54Board.openFiles([new File([raw],'urok.json',{type:'application/json'})])}", json.dumps(extra, ensure_ascii=False))

        add(30, 28, "Урок 10")
        teacher.locator("#mb-action-dialog").get_by_role("button", name="Додати в кінець").click()
        notice = teacher.locator("#mb-room-stopped[data-kind=space]")
        notice.wait_for()
        assert re.search(r"вільно \d+ % \(0,\d+ МБ\), приблизно на \d урок", notice.inner_text()), notice.inner_text()
        wait_for(lambda: len(titles()) == 10, teacher)
        shot(teacher, "notice")
        if SHOTS:
            small = member(browser, room, room["token"], "owner", viewport={"width": 390, "height": 780}, has_touch=True, is_mobile=True)
            small.locator("#mb-room-stopped[data-kind=space]").wait_for()
            shot(small, "notice-phone")
            small.get_by_role("button", name="Прибрати пройдені уроки").click()
            shot(small, "past-phone")
            small.context.close()
        # Hidden once, it does not come back when the board is opened again.
        notice.get_by_role("button", name="Сховати").click()
        notice.wait_for(state="detached")
        teacher.reload(wait_until="domcontentloaded")
        teacher.wait_for_function("window.mb19?.selectTool&&/Збережено/.test(document.querySelector('#mb311-sync-badge')?.textContent)", timeout=20000)
        teacher.wait_for_timeout(1000)
        assert notice.count() == 0
        # A file that does not fit leaves the board as it was and leads to the lessons that may leave.
        before = teacher.evaluate("mb311RoomBoard.read()")
        add(50, 90, "Завеликий")
        teacher.locator("#mb-action-dialog").get_by_role("button", name="Додати в кінець").click()
        agree(teacher, "На дошці вільно 0,", "приберіть пройдені уроки")
        box = teacher.locator("#mb-archive[open]")
        box.wait_for()
        assert len(json.loads(teacher.evaluate("mb311RoomBoard.read()"))["pages"]) == len(json.loads(before)["pages"]) == 10
        ticked = lambda: box.locator("li:has(input:checked) .mba-name").evaluate_all("list=>list.map(x=>x.firstChild.textContent)")
        page_now = here(teacher)
        # Not the last lesson held, not one only opened, not the page on the screen.
        assert ticked() == [n for n in ("Урок 1", "Урок 2", "Урок 3", "Урок 5") if n != page_now], (ticked(), page_now)
        shot(teacher, "past")
        box.get_by_label(ticked()[0]).first.uncheck()
        box.get_by_role("button", name="Вибрати пройдені").click()
        gone = ticked()
        box.get_by_role("button", name="Прибрати з дошки").click()
        agree(teacher, "Прибрати уроки")
        wait_for(lambda: not set(gone) & set(titles()), teacher)
        box.get_by_role("button", name="Закрити").click()
        add(50, 90, "Завеликий")
        teacher.locator("#mb-action-dialog").get_by_role("button", name="Додати в кінець").click()
        wait_for(lambda: titles()[-1] == "Завеликий", teacher)
        print("PASS the board warns ahead of time and refuses what would not fit", flush=True)
        assert not errors, errors
        browser.close()
    print("Past lessons: OK")
finally:
    api.kill()
    server.shutdown()
