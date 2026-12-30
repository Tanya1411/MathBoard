"""A lesson in stages: answers shown together, homework, a pupil's phone and a corrected file of the same lesson."""
import copy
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


def text(n, x, y, words, **more):
    return {"_id": n, "type": "text", "a": {"x": x, "y": y}, "text": words, "fs": 26, "color": "#172033", **more}


def held(page):
    """The whole board as this browser holds it."""
    return page.evaluate("JSON.parse(mb78CloudBoard.snapshot())")


def stored(owner):
    return json.loads(call(action="board-read", **owner)["raw"])


def draw(page, tool, y, x0=100, x1=340):
    page.evaluate("t=>mb19.selectTool(t)", tool)
    a, b = page.evaluate("""([y,x0,x1])=>{const v=mb311RoomBoard.cursorView();return [x0,x1].map(x=>{const p=mb311RoomBoard.cursorProject({page:v.page,x,y});return [v.left+p.x,v.top+p.y]})}""", [y, x0, x1])
    page.mouse.move(*a)
    page.mouse.down()
    page.mouse.move((a[0] + b[0]) / 2, a[1], steps=6)
    page.mouse.move(*b, steps=6)
    page.mouse.up()
    page.wait_for_timeout(200)


def open_lesson(page, lesson):
    page.evaluate("raw=>{mb54Board.openFiles([new File([raw],'Урок.json',{type:'application/json'})])}", json.dumps(lesson))


def wait_for(check, page, seconds=10):
    for _ in range(int(seconds * 5)):
        if check():
            return
        page.wait_for_timeout(200)
    raise AssertionError("did not happen in time")


NAMES = ["Розминка", "Самостійна робота", "Домашнє завдання"]


def lesson():
    """Three closed stages of two columns; each has two answers with marks of their own."""
    numbers, things, blocks = itertools.count(1), [], []
    for n, name in enumerate(NAMES):
        stage, y = f"s{n + 1}", 40 + n * 760
        mine = {"lessonStage": stage, "teacherOnly": stage}
        things.append(text(next(numbers), 60, y, name, **mine))
        for r in range(4):
            things.append(text(next(numbers), 60, y + 100 + r * 140, f"{r + 1}. Розв’яжіть рівняння: {r + 2}x + {n + 3} = {r * 3 + 10}", **mine))
            things.append(text(next(numbers), 660, y + 100 + r * 140, f"{r + 5}. Знайдіть корінь: {r + 3}(x − {n + 1}) = {r * 6 + 12}", **mine))
        things.append(text(next(numbers), 60, y + 150, f"x = {n}1", lessonStage=stage, teacherOnly=stage + "a"))
        things.append(text(next(numbers), 1100, y + 240, f"x = {n}2", teacherOnly=stage + "b"))
        blocks.append({"name": name, "x": 0, "y": y, "w": 1200, "h": 700, "stage": stage, **({"minutes": 12} if n == 1 else {})})
    return {"pi": 0, "pages": [things, []], "lessonV4": {"title": "Рівняння", "grade": "7", "goal": "", "pages": [{"title": "Лінійні рівняння", "notes": "", "blocks": blocks}, {"title": "Чернетка", "notes": ""}]}}


def words(page):
    return [o["text"] for o in held(page)["pages"][0] if o["type"] == "text"]


try:
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(**({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))
        room = call(action="create", teacherToken="fixture")
        owner = {"room": room["room"], "token": room["token"]}
        call(action="board-write", base=0, raw=json.dumps(lesson()), **owner)
        guest = call(action="join", room=room["room"], token=room["invite"])
        for m in call(action="status", **owner)["members"]:
            if m["role"] != "owner":
                call(action="role-set", id=m["id"], role="editor", **owner)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1100, "height": 760})
        phone = member(browser, room, guest["token"], "editor", viewport={"width": 390, "height": 780}, has_touch=True, is_mobile=True)
        names = teacher.locator("#mb-stages .list button")
        answers, again = teacher.locator("#mb-stages .answers"), teacher.locator("#mb-stages .again")

        # A stage opens although its answers stay hidden, and every name is seen, whatever word it is.
        assert not answers.is_visible() and names.nth(1).is_visible()
        names.nth(0).click()
        wait_for(lambda: len(words(phone)) == 9, phone)
        assert names.all_inner_texts() == ["Розминка", "Відкрити: Самостійна робота", "Домашнє завдання"], names.all_inner_texts()
        assert not any(w.startswith("x =") for w in words(phone))

        # The timer of the lesson takes the names from the same row.
        teacher.click("#mb18-lesson-btn")
        teacher.locator("#mb18-lesson-pop").get_by_role("button", name="Етапи й таймер уроку", exact=True).click()
        plan = teacher.locator("#mb169-lab").inner_text()
        for n, name in enumerate(teacher.evaluate("[...document.querySelectorAll('#mb-stages .list button')].map(b=>b.textContent.replace(/^Відкрити: /,''))"), 1):
            assert f"{n}. {name} · {12 if n == 2 else 5} хв" in plan, (name, plan)
        # A changed time is kept in the lesson, and the field is not rebuilt under the hand.
        field = teacher.get_by_label("Тривалість (хв)")
        field.fill("8")
        field.press("Tab")
        teacher.wait_for_timeout(600)
        assert teacher.evaluate("document.activeElement!==document.body&&!!document.activeElement.closest('#mb169-lab')")
        # A started timer goes on over the board after the window is closed, and nothing covers its buttons.
        teacher.locator("#mb169-lab [data-toggle]").click()
        teacher.keyboard.press("Escape")
        teacher.locator("#mb169-lab").wait_for(state="hidden")
        dock = teacher.locator("#mb169-dock")
        dock.wait_for()
        wait_for(lambda: json.loads(call(action="board-read", **owner)["raw"])["lessonV4"]["pages"][0]["blocks"][0].get("minutes") == 8, teacher)
        first = dock.locator("[data-clock]").inner_text()
        teacher.wait_for_timeout(2300)
        assert dock.locator("[data-clock]").inner_text() != first, "the timer goes on"
        shot(teacher, "taimer-na-doshtsi")
        dock.locator("[data-toggle]").click()
        assert dock.locator("[data-toggle]").inner_text() == "▶"
        dock.locator("[data-toggle]").click()
        assert dock.locator("[data-toggle]").inner_text() == "Ⅱ"
        # Opening a stage takes the running timer along; closing it again brings the timer back.
        names.nth(1).click()
        wait_for(lambda: "2 / 3 · Самостійна робота" in dock.inner_text(), teacher)
        assert dock.locator("[data-clock]").inner_text().startswith(("12:00", "11:5")) and dock.locator("[data-toggle]").inner_text() == "Ⅱ"
        again.click()
        wait_for(lambda: "1 / 3 · Розминка" in dock.inner_text(), teacher)
        assert dock.locator("[data-clock]").inner_text().startswith("7:")
        dock.get_by_role("button", name="Сховати таймер").click()

        # The phone shows the stage in readable parts, and turning them does not leave the teacher.
        steps = phone.locator("#mb-block-steps")
        zoom = lambda: 390 / phone.evaluate("mb311RoomBoard.presentationView().w")
        wait_for(lambda: steps.locator("span").inner_text() == "1/2", phone)
        assert zoom() > .55, zoom()
        shot(phone, "telefon-chastyna-1")
        left = phone.evaluate("mb311RoomBoard.presentationView().x")
        steps.locator("[data-step='1']").tap()
        wait_for(lambda: steps.locator("span").inner_text() == "2/2", phone)
        phone.wait_for_timeout(3000)
        assert phone.evaluate("mb311RoomBoard.presentationView().x") > left + 300 and steps.locator("span").inner_text() == "2/2"
        assert not phone.locator("#mb-room-participant [data-roam]").is_visible(), "still with the teacher"

        # Both answers of the stage with one tap, and back with another.
        assert "(2)" in answers.inner_text()
        shot(teacher, "vidpovidi-etapu")
        answers.click()
        wait_for(lambda: sum(w.startswith("x =") for w in words(phone)) == 2, phone)
        assert again.inner_text() == "Сховати знову"
        again.click()
        wait_for(lambda: not any(w.startswith("x =") for w in words(phone)), phone)
        answers.click()
        wait_for(lambda: sum(w.startswith("x =") for w in words(phone)) == 2, phone)

        # Homework: the pupil has the button once the stage is open, and it leads there from anywhere.
        home = phone.locator("#mb-homework-go")
        assert not home.is_visible()
        names.nth(2).click()
        home.wait_for()
        names.nth(0).click()
        middle = lambda: phone.evaluate("mb311RoomBoard.presentationView().y")
        wait_for(lambda: middle() < 800, phone, 15)
        home.tap()
        wait_for(lambda: middle() > 1500, phone)
        shot(phone, "domashnie-uchen")
        assert not teacher.locator("#mb-homework-go").is_visible()
        phone.locator("#mb-room-participant [data-roam]").tap()

        # A corrected file takes the place of the tasks and leaves the rest.
        teacher.wait_for_timeout(800)
        wait_for(lambda: middle() < 800, phone)
        phone.evaluate("mb19.selectTool('pen')")
        box = phone.locator("#c").bounding_box()
        phone.mouse.move(box["x"] + 60, box["y"] + 90)
        phone.mouse.down()
        phone.mouse.move(box["x"] + 180, box["y"] + 100, steps=8)
        phone.mouse.up()
        wait_for(lambda: any(o.get("studentWork") for o in stored(owner)["pages"][0]), phone)
        draw(teacher, "pen", 260)
        wait_for(lambda: sum(o["type"] == "pen" for o in stored(owner)["pages"][0]) == 2, teacher)
        before = stored(owner)
        fixed = copy.deepcopy(lesson())
        tasks = fixed["pages"][0]
        for o in tasks:
            o["_id"] += 500
        next(o for o in tasks if o["text"].startswith("1. "))["text"] = "1. Виправлена умова"
        tasks.remove(next(o for o in tasks if o["text"].startswith("4. ")))
        tasks.append(text(990, 60, 700, "9. Нова задача", lessonStage="s1", teacherOnly="s1"))
        fixed["pages"].insert(1, [text(995, 60, 60, "Контрольна")])
        fixed["lessonV4"]["pages"].insert(1, {"title": "Контрольна", "notes": ""})
        open_lesson(teacher, fixed)
        ask = teacher.locator("#mb-action-dialog")
        ask.wait_for()
        assert "Лінійні рівняння" in ask.inner_text()
        shot(teacher, "onovyty-zavdannia")
        ask.get_by_role("button", name="Оновити завдання").click()
        wait_for(lambda: len(stored(owner)["pages"]) == 3, teacher)
        after = stored(owner)
        assert [p["title"] for p in after["lessonV4"]["pages"]] == ["Лінійні рівняння", "Контрольна", "Чернетка"]
        assert [b.get("minutes") for b in after["lessonV4"]["pages"][0]["blocks"]] == [8, 12, None], "the time of a stage stays"
        old, new = [{o["_id"]: o for o in board["pages"][0]} for board in (before, after)]
        assert {i for i, o in old.items() if o["type"] == "pen"} <= set(new), "everything written by hand stays"
        assert [old[i]["text"] for i in set(old) - set(new)] == ["4. Розв’яжіть рівняння: 5x + 3 = 19"]
        assert [new[i]["text"] for i in set(new) - set(old)] == ["9. Нова задача"]
        wait_for(lambda: "1. Виправлена умова" in words(phone) and "9. Нова задача" in words(phone), phone)
        # What was closed is closed, what was shown is shown.
        assert sum(w.startswith("x =") for w in words(phone)) == 2 and "Самостійна робота" not in words(phone)
        teacher.evaluate("document.activeElement?.blur()")
        teacher.keyboard.press("Control+z")
        wait_for(lambda: len(stored(owner)["pages"]) == 2, teacher)
        assert stored(owner)["pages"] == before["pages"]
        # Another lesson is not taken for this one.
        other = {"pi": 0, "pages": [[text(1, 60, 60, "Розминка"), text(2, 60, 200, "Площа трикутника")]], "lessonV4": {"title": "Г", "grade": "", "goal": "", "pages": [{"title": "Площі", "notes": "", "blocks": [{"name": "Розминка", "x": 0, "y": 0, "w": 90, "h": 90}]}]}}
        open_lesson(teacher, other)
        ask.wait_for()
        assert not ask.get_by_role("button", name="Оновити завдання").count()

        # Lines to write on and between columns make no part of their own, and a short stage fills the phone.
        # What stands above the bottom of the pupil's board does not cover the end of a stage.
        def line(n, x0, y0, x1, y1, **more):
            return {"_id": n, "type": "line", "a": {"x": x0, "y": y0}, "b": {"x": x1, "y": y1}, "color": "#999999", "size": 1, **more}

        rule, ruled, short = ({"lessonStage": s, "teacherOnly": s} for s in ("r1", "r2", "r3"))
        things = [text(1, 60, 40, "Правило", **rule)] + [text(10 + r, 60, 100 + r * 62, f"Рядок {r + 1}: щоб розв’язати рівняння, перенесіть доданок в іншу частину зі знаком мінус", **rule) for r in range(9)]
        for r in range(4):
            for c, x in enumerate((60, 640)):
                things += [text(40 + r * 2 + c, x, 1080 + r * 150, f"{r + c * 4 + 1}. 3x + {r} = 15", **ruled), line(60 + r * 2 + c, x, 1150 + r * 150, x + 500, 1150 + r * 150, **ruled)]
        things += [line(90, 600, 1000, 600, 1720, **ruled), line(91, 60, 1800, 1140, 1800, **ruled)]
        # Sides of a figure stay content although they are level and upright.
        things += [text(95, 60, 2600, "Квадрат", **short)] + [line(96 + k, *p, **short) for k, p in enumerate(((60, 2700, 200, 2700), (200, 2700, 200, 2840), (200, 2840, 60, 2840), (60, 2840, 60, 2700)))]
        blocks = [{"name": n, "x": 0, "y": 0, "w": 9, "h": 9, "stage": s} for n, s in (("Правило", "r1"), ("Практика", "r2"), ("Фігура", "r3"))]
        other = call(action="create", teacherToken="fixture")
        boss = {"room": other["room"], "token": other["token"]}
        call(action="board-write", base=0, raw=json.dumps({"pi": 0, "pages": [things, []], "lessonV4": {"title": "", "grade": "", "goal": "", "pages": [{"title": "Урок", "notes": "", "blocks": blocks}, {"title": "Чернетка", "notes": ""}]}}), **boss)
        seats = [call(action="join", room=other["room"], token=other["invite"])["token"] for _ in range(2)]
        lead = member(browser, other, other["token"], "owner", viewport={"width": 1366, "height": 768})
        laptop = member(browser, other, seats[0], "viewer", viewport={"width": 1366, "height": 768})
        small = member(browser, other, seats[1], "viewer", viewport={"width": 390, "height": 780}, has_touch=True, is_mobile=True)
        stage, count = lead.locator("#mb-stages .list button"), small.locator("#mb-block-steps span")
        seen = lambda page: 390 / page.evaluate("mb311RoomBoard.presentationView().w")
        on = lambda page, x, y: page.evaluate("([x,y])=>{const v=mb311RoomBoard.cursorView(),p=mb311RoomBoard.cursorProject({page:v.page,x,y});return v.top+p.y}", [x, y])
        stage.nth(0).click()
        wait_for(lambda: len(words(laptop)) == 10 and on(laptop, 60, 640) < laptop.locator("#mb-room-participant").bounding_box()["y"], laptop)
        shot(laptop, "pravylo-uchen")
        wait_for(lambda: len(words(small)) == 10, small)
        small.wait_for_timeout(800)
        assert not count.is_visible(), "lines too long for a phone come together, not one by one"
        stage.nth(1).click()
        wait_for(lambda: count.is_visible() and count.inner_text() == "1/2", small)
        assert seen(small) > .55, seen(small)
        shot(small, "praktyka-1")
        small.locator("#mb-block-steps [data-step='1']").tap()
        wait_for(lambda: count.inner_text() == "2/2", small)
        assert seen(small) > .55, seen(small)
        shot(small, "praktyka-2")
        stage.nth(2).click()
        wait_for(lambda: seen(small) > 1.1, small)
        small.wait_for_timeout(800)
        assert 140 < on(small, 60, 2600) and on(small, 60, 2840) < small.locator("#mb-room-participant").bounding_box()["y"]
        shot(small, "figura")
        # Going on from a short stage does not start the lesson again.
        assert small.locator("#mb-block-steps [data-step='1']").is_disabled()

        # The question about a page promises nothing that opening a stage takes away.
        lead.evaluate("void mbBoardPages.deletePage()")
        ask = lead.locator("#mb-action-dialog")
        ask.wait_for()
        assert "Скасувати" not in ask.inner_text() and ask.get_by_role("button", name="Видалити", exact=True).count()
        shot(lead, "vydalennia")
        ask.get_by_role("button", name="Не видаляти").click()
        assert len(stored(boss)["pages"]) == 2
        browser.close()
    assert not errors, errors
finally:
    api.kill()
    server.shutdown()
print("PASS a lesson in stages: answers, homework, a phone and a corrected file")
